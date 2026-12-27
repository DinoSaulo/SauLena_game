import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { GameError } from '../src/domain/errors.js';
import { openDatabase } from '../src/persistence/database.js';
import { RoomRepository } from '../src/persistence/roomRepository.js';
import { RoomService } from '../src/services/roomService.js';
import { makeBank, makeModes, makeService, seededRandom, type BankShape } from './helpers.js';

const always = () => true;

function errorCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    if (error instanceof GameError) return error.code;
    throw error;
  }
  return undefined;
}

function setupPlayingRoom(shape?: BankShape) {
  const ctx = makeService(shape);
  const host = ctx.service.createRoom('Ana');
  const guest = ctx.service.joinRoom(host.code, 'Bruno');
  const { room } = ctx.service.authenticate(host.code, host.playerToken);
  ctx.service.startGame(room.id);
  return { ...ctx, host, guest, roomId: room.id };
}

describe('rooms: create and join', () => {
  it('creates a room with a unique 6-char code and seats the creator at 0', () => {
    const { service } = makeService();
    const session = service.createRoom('  Ana  ');
    expect(session.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(session.seat).toBe(0);
    expect(session.playerToken.length).toBeGreaterThanOrEqual(32);
    const { player } = service.authenticate(session.code, session.playerToken);
    expect(player.name).toBe('Ana');
  });

  it('generates different codes for different rooms', () => {
    const { service } = makeService();
    const codes = new Set(Array.from({ length: 50 }, () => service.createRoom('X').code));
    expect(codes.size).toBe(50);
  });

  it('lets the partner join with the code (case and spacing insensitive)', () => {
    const { service } = makeService();
    const host = service.createRoom('Ana');
    const typed = ` ${host.code.slice(0, 3).toLowerCase()}-${host.code.slice(3)} `;
    expect(service.joinRoom(typed, 'Bruno')).toMatchObject({ code: host.code, seat: 1 });
  });

  it('accepts at most two participants', () => {
    const { service } = makeService();
    const host = service.createRoom('Ana');
    service.joinRoom(host.code, 'Bruno');
    expect(errorCode(() => service.joinRoom(host.code, 'Intruso'))).toBe('ROOM_FULL');
  });

  it('rejects unknown or malformed codes', () => {
    const { service } = makeService();
    expect(errorCode(() => service.joinRoom('ZZZZZZ', 'Bruno'))).toBe('ROOM_NOT_FOUND');
    expect(errorCode(() => service.joinRoom('abc', 'Bruno'))).toBe('ROOM_NOT_FOUND');
  });

  it('validates player names', () => {
    const { service } = makeService();
    expect(errorCode(() => service.createRoom('   '))).toBe('VALIDATION_ERROR');
    expect(errorCode(() => service.createRoom('x'.repeat(50)))).toBe('VALIDATION_ERROR');
    expect(errorCode(() => service.createRoom(42))).toBe('VALIDATION_ERROR');
  });

  it('rejects a valid code with a wrong token', () => {
    const { service } = makeService();
    const host = service.createRoom('Ana');
    expect(errorCode(() => service.authenticate(host.code, 'not-the-real-token-at-all'))).toBe('UNAUTHORIZED');
  });
});

describe('game flow', () => {
  it('cannot start with a single player', () => {
    const { service } = makeService();
    const host = service.createRoom('Ana');
    const { room } = service.authenticate(host.code, host.playerToken);
    expect(errorCode(() => service.startGame(room.id))).toBe('WAITING_FOR_PARTNER');
  });

  it('shares the same state with both players, personalised by seat', () => {
    const { service, roomId } = setupPlayingRoom();
    const a = service.getState(roomId, 0, always);
    const b = service.getState(roomId, 1, always);
    expect(a.you).toBe(0);
    expect(b.you).toBe(1);
    expect({ ...a, you: 1 }).toEqual(b);
    expect(a.currentTurn?.turnNumber).toBe(1);
    expect(a.players.map((p) => p.name)).toEqual(['Ana', 'Bruno']);
  });

  it('alternates turns and only the asker can complete', () => {
    const { service, roomId } = setupPlayingRoom();
    const first = service.getState(roomId, 0, always).currentTurn!;
    const listener = first.askerSeat === 0 ? 1 : 0;
    expect(errorCode(() => service.completeTurn(roomId, listener, 1))).toBe('NOT_YOUR_TURN');
    service.completeTurn(roomId, first.askerSeat, 1);
    expect(service.getState(roomId, 0, always).currentTurn!.askerSeat).toBe(listener);
  });

  it('rejects completing the same turn twice without skipping questions', () => {
    const { service, roomId } = setupPlayingRoom();
    const turn = service.getState(roomId, 0, always).currentTurn!;
    service.completeTurn(roomId, turn.askerSeat, 1);
    expect(errorCode(() => service.completeTurn(roomId, turn.askerSeat, 1))).toBe('STALE_TURN');
    const state = service.getState(roomId, 0, always);
    expect(state.totalCompleted).toBe(1);
    expect(state.currentTurn!.turnNumber).toBe(2);
  });

  it('plays the whole game: every level in order, no repeated question, then finishes', () => {
    const { service, roomId } = setupPlayingRoom({ levels: 4, questionsPerLevel: 3, questionsPerGame: 3 });
    const seenQuestions: string[] = [];
    const levelsPerTurn: number[] = [];
    let state = service.getState(roomId, 0, always);
    while (state.status === 'playing') {
      const turn = state.currentTurn!;
      seenQuestions.push(turn.question.id);
      levelsPerTurn.push(turn.level);
      service.completeTurn(roomId, turn.askerSeat, turn.turnNumber);
      state = service.getState(roomId, 0, always);
    }
    expect(state.status).toBe('finished');
    expect(state.totalCompleted).toBe(12);
    expect(state.totalQuestions).toBe(12);
    expect(new Set(seenQuestions).size).toBe(seenQuestions.length);
    expect(levelsPerTurn).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect(service.getHistory(roomId).map((h) => h.question.id)).toEqual(seenQuestions);
    expect(errorCode(() => service.completeTurn(roomId, 0, 12))).toBe('GAME_FINISHED');
  });

  it('reports presence through the injected connection check', () => {
    const { service, roomId } = setupPlayingRoom();
    const state = service.getState(roomId, 0, (seat) => seat === 0);
    expect(state.players.map((p) => p.connected)).toEqual([true, false]);
  });
});

describe('game modes', () => {
  it('creates the room with the chosen mode, or the default one', () => {
    const { service, repository } = makeService({ levels: 3, questionsPerGame: 2 });
    const chosen = service.createRoom('Ana', 'curto');
    const fallback = service.createRoom('Bia');
    expect(repository.findRoomByCode(chosen.code)?.mode).toBe('curto');
    expect(repository.findRoomByCode(fallback.code)?.mode).toBe('normal');
    expect(errorCode(() => service.createRoom('Ana', 'inexistente'))).toBe('VALIDATION_ERROR');
  });

  it('exposes the mode, its total and per-level quotas in the state', () => {
    const { service } = makeService({ levels: 3, questionsPerGame: 2 });
    const host = service.createRoom('Ana', 'curto');
    const { room } = service.authenticate(host.code, host.playerToken);
    const state = service.getState(room.id, 0, always);
    expect(state.mode).toMatchObject({ id: 'curto', totalQuestions: 3 });
    expect(state.modes.map((m) => m.id)).toEqual(['normal', 'curto']);
    expect(state.totalQuestions).toBe(3);
    expect(state.levels.map((l) => l.questionsPerGame)).toEqual([1, 1, 1]);
  });

  it('lets only the room owner change the mode, and only before the game starts', () => {
    const { service, roomId } = (() => {
      const ctx = makeService({ levels: 3, questionsPerGame: 2 });
      const host = ctx.service.createRoom('Ana');
      ctx.service.joinRoom(host.code, 'Bruno');
      return { ...ctx, roomId: ctx.service.authenticate(host.code, host.playerToken).room.id };
    })();
    expect(errorCode(() => service.setGameMode(roomId, 1, 'curto'))).toBe('NOT_ROOM_OWNER');
    expect(errorCode(() => service.setGameMode(roomId, 0, 'nada'))).toBe('VALIDATION_ERROR');
    service.setGameMode(roomId, 0, 'curto');
    expect(service.getState(roomId, 1, always).mode.id).toBe('curto');
    service.startGame(roomId);
    expect(errorCode(() => service.setGameMode(roomId, 0, 'normal'))).toBe('GAME_ALREADY_STARTED');
  });

  it('plays a full game with the number of questions of the mode', () => {
    const { service } = makeService({ levels: 4, questionsPerLevel: 5, questionsPerGame: 3 });
    const host = service.createRoom('Ana', 'curto');
    service.joinRoom(host.code, 'Bruno');
    const roomId = service.authenticate(host.code, host.playerToken).room.id;
    service.startGame(roomId);
    let state = service.getState(roomId, 0, always);
    const levels: number[] = [];
    while (state.status === 'playing') {
      levels.push(state.currentTurn!.level);
      service.completeTurn(roomId, state.currentTurn!.askerSeat, state.currentTurn!.turnNumber);
      state = service.getState(roomId, 0, always);
    }
    expect(levels).toEqual([0, 1, 2, 3]);
    expect(state.totalCompleted).toBe(4);
  });
});

describe('avoiding repeated questions across games', () => {
  // 3 levels × 6 questions, 2 per level per game: three games cover the whole bank.
  function setup() {
    const db = openDatabase(':memory:');
    const repository = new RoomRepository(db);
    const questionBank = makeBank({ levels: 3, questionsPerLevel: 6 });
    let tick = Date.parse('2026-01-01T00:00:00Z');
    const service = new RoomService({
      repository,
      questionBank,
      gameModes: makeModes(questionBank, 2),
      random: seededRandom(7),
      now: () => new Date((tick += 1000)),
    });

    /** Plays a whole game between two devices and returns the question ids, in order. */
    function playGame(hostDevice?: string, guestDevice?: string): string[] {
      const host = service.createRoom('Ana', undefined, hostDevice);
      service.joinRoom(host.code, 'Bruno', guestDevice);
      const roomId = service.authenticate(host.code, host.playerToken).room.id;
      service.startGame(roomId);
      const asked: string[] = [];
      let state = service.getState(roomId, 0, always);
      while (state.status === 'playing') {
        asked.push(state.currentTurn!.question.id);
        service.completeTurn(roomId, state.currentTurn!.askerSeat, state.currentTurn!.turnNumber);
        state = service.getState(roomId, 0, always);
      }
      return asked;
    }
    return { service, repository, playGame };
  }

  const ANA = 'device-ana-0000000001';
  const BRUNO = 'device-bruno-00000001';

  it('does not repeat any question until the couple has seen the whole bank', () => {
    const { playGame } = setup();
    const games = [playGame(ANA, BRUNO), playGame(ANA, BRUNO), playGame(ANA, BRUNO)];
    const all = games.flat();
    expect(all).toHaveLength(18);
    expect(new Set(all).size).toBe(18);
  });

  it('then repeats the questions seen the longest ago, never the most recent ones', () => {
    const { playGame } = setup();
    const first = playGame(ANA, BRUNO);
    playGame(ANA, BRUNO);
    const third = playGame(ANA, BRUNO);
    const fourth = playGame(ANA, BRUNO);
    expect(fourth.some((id) => third.includes(id))).toBe(false);
    // The first question of every level comes from the oldest game.
    for (const level of [0, 1, 2]) {
      expect(first).toContain(fourth.find((id) => id.startsWith(`L${level}-`)));
    }
  });

  it('uses the history of either device, even with a new partner or with roles swapped', () => {
    const { playGame } = setup();
    const first = playGame(ANA, BRUNO);
    const withNewPartner = playGame('device-carla-0000001', ANA);
    expect(withNewPartner.some((id) => first.includes(id))).toBe(false);
  });

  it('keeps games of unrelated devices, or without a device id, independent', () => {
    const { playGame, repository, service } = setup();
    playGame(ANA, BRUNO);
    const host = service.createRoom('Outra', undefined, 'device-outro-casal-01');
    const room = service.authenticate(host.code, host.playerToken).room;
    expect(repository.questionHistory(room.id).size).toBe(0);
    const anonymous = service.createRoom('Sem id');
    expect(repository.questionHistory(service.authenticate(anonymous.code, anonymous.playerToken).room.id).size).toBe(0);
  });

  it('ignores malformed device ids', () => {
    const { service, repository } = setup();
    const host = service.createRoom('Ana', undefined, "x'; DROP TABLE players; --");
    const room = service.authenticate(host.code, host.playerToken).room;
    expect(repository.questionHistory(room.id).size).toBe(0);
  });
});

describe('persistence', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it('keeps rooms, players, progress and history after the server restarts', () => {
    dir = mkdtempSync(path.join(tmpdir(), 'saulena-'));
    const file = path.join(dir, 'game.db');
    const bank = makeBank();

    const db1 = openDatabase(file);
    const service1 = new RoomService({ repository: new RoomRepository(db1), questionBank: bank, gameModes: makeModes(bank), random: seededRandom() });
    const host = service1.createRoom('Ana');
    const guest = service1.joinRoom(host.code, 'Bruno');
    const roomId = service1.authenticate(host.code, host.playerToken).room.id;
    service1.startGame(roomId);
    const firstTurn = service1.getState(roomId, 0, always).currentTurn!;
    service1.completeTurn(roomId, firstTurn.askerSeat, 1);
    const before = service1.getState(roomId, 0, always);
    db1.close();

    const db2 = openDatabase(file);
    const service2 = new RoomService({ repository: new RoomRepository(db2), questionBank: bank, gameModes: makeModes(bank), random: seededRandom() });
    expect(service2.authenticate(guest.code, guest.playerToken).player.seat).toBe(1);
    expect(service2.getState(roomId, 0, always)).toEqual(before);
    expect(service2.getHistory(roomId)).toHaveLength(1);
    db2.close();
  });

  it('never stores the raw player token', () => {
    const { service, db } = makeService();
    const host = service.createRoom('Ana');
    const rows = db.prepare('SELECT token_hash FROM players').all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).not.toBe(host.playerToken);
  });
});
