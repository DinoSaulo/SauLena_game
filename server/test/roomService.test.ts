import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GameError } from '../src/domain/errors.js';
import { openDatabase, type Database } from '../src/persistence/database.js';
import { RoomRepository } from '../src/persistence/roomRepository.js';
import { RoomService } from '../src/services/roomService.js';
import { makeBank, makeModes, makeService as makeServiceOn, seededRandom, type BankShape } from './helpers.js';

const always = () => true;

// One embedded PostgreSQL for the whole file; every test works in its own rooms.
let db: Database;
beforeAll(async () => {
  db = await openDatabase();
});
afterAll(async () => {
  await db.close();
});
const makeService = (shape?: BankShape) => makeServiceOn(shape, db);

async function errorCode(fn: () => Promise<unknown>): Promise<string | undefined> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof GameError) return error.code;
    throw error;
  }
  return undefined;
}

async function setupPlayingRoom(shape?: BankShape) {
  const ctx = await makeService(shape);
  const host = await ctx.service.createRoom('Ana');
  const guest = await ctx.service.joinRoom(host.code, 'Bruno');
  const { room } = await ctx.service.authenticate(host.code, host.playerToken);
  await ctx.service.startGame(room.id);
  return { ...ctx, host, guest, roomId: room.id };
}

describe('rooms: create and join', () => {
  it('creates a room with a unique 6-char code and seats the creator at 0', async () => {
    const { service } = await makeService();
    const session = await service.createRoom('  Ana  ');
    expect(session.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(session.seat).toBe(0);
    expect(session.playerToken.length).toBeGreaterThanOrEqual(32);
    const { player } = await service.authenticate(session.code, session.playerToken);
    expect(player.name).toBe('Ana');
  });

  it('generates different codes for different rooms', async () => {
    const { service } = await makeService();
    const codes = new Set<string>();
    for (let i = 0; i < 50; i++) codes.add((await service.createRoom('X')).code);
    expect(codes.size).toBe(50);
  });

  it('lets the partner join with the code (case and spacing insensitive)', async () => {
    const { service } = await makeService();
    const host = await service.createRoom('Ana');
    const typed = ` ${host.code.slice(0, 3).toLowerCase()}-${host.code.slice(3)} `;
    expect(await service.joinRoom(typed, 'Bruno')).toMatchObject({ code: host.code, seat: 1 });
  });

  it('accepts at most two participants', async () => {
    const { service } = await makeService();
    const host = await service.createRoom('Ana');
    await service.joinRoom(host.code, 'Bruno');
    expect(await errorCode(() => service.joinRoom(host.code, 'Intruso'))).toBe('ROOM_FULL');
  });

  it('accepts only one partner when several people join at the same time', async () => {
    const { service, repository } = await makeService();
    const host = await service.createRoom('Ana');
    const attempts = await Promise.allSettled(['Bruno', 'Carla', 'Duda'].map((name) => service.joinRoom(host.code, name)));
    expect(attempts.filter((a) => a.status === 'fulfilled')).toHaveLength(1);
    const room = (await repository.findRoomByCode(host.code))!;
    expect(await repository.listPlayers(room.id)).toHaveLength(2);
  });

  it('rejects unknown or malformed codes', async () => {
    const { service } = await makeService();
    expect(await errorCode(() => service.joinRoom('ZZZZZZ', 'Bruno'))).toBe('ROOM_NOT_FOUND');
    expect(await errorCode(() => service.joinRoom('abc', 'Bruno'))).toBe('ROOM_NOT_FOUND');
  });

  it('validates player names', async () => {
    const { service } = await makeService();
    expect(await errorCode(() => service.createRoom('   '))).toBe('VALIDATION_ERROR');
    expect(await errorCode(() => service.createRoom('x'.repeat(50)))).toBe('VALIDATION_ERROR');
    expect(await errorCode(() => service.createRoom(42))).toBe('VALIDATION_ERROR');
  });

  it('rejects a valid code with a wrong token', async () => {
    const { service } = await makeService();
    const host = await service.createRoom('Ana');
    expect(await errorCode(() => service.authenticate(host.code, 'not-the-real-token-at-all'))).toBe('UNAUTHORIZED');
  });
});

describe('game flow', () => {
  it('cannot start with a single player', async () => {
    const { service } = await makeService();
    const host = await service.createRoom('Ana');
    const { room } = await service.authenticate(host.code, host.playerToken);
    expect(await errorCode(() => service.startGame(room.id))).toBe('WAITING_FOR_PARTNER');
  });

  it('shares the same state with both players, personalised by seat', async () => {
    const { service, roomId } = await setupPlayingRoom();
    const a = await service.getState(roomId, 0, always);
    const b = await service.getState(roomId, 1, always);
    expect(a.you).toBe(0);
    expect(b.you).toBe(1);
    expect({ ...a, you: 1 }).toEqual(b);
    expect(a.currentTurn?.turnNumber).toBe(1);
    expect(a.players.map((p) => p.name)).toEqual(['Ana', 'Bruno']);
  });

  it('alternates turns and only the asker can complete', async () => {
    const { service, roomId } = await setupPlayingRoom();
    const first = (await service.getState(roomId, 0, always)).currentTurn!;
    const listener = first.askerSeat === 0 ? 1 : 0;
    expect(await errorCode(() => service.completeTurn(roomId, listener, 1))).toBe('NOT_YOUR_TURN');
    await service.completeTurn(roomId, first.askerSeat, 1);
    expect((await service.getState(roomId, 0, always)).currentTurn!.askerSeat).toBe(listener);
  });

  it('rejects completing the same turn twice without skipping questions', async () => {
    const { service, roomId } = await setupPlayingRoom();
    const turn = (await service.getState(roomId, 0, always)).currentTurn!;
    await service.completeTurn(roomId, turn.askerSeat, 1);
    expect(await errorCode(() => service.completeTurn(roomId, turn.askerSeat, 1))).toBe('STALE_TURN');
    const state = await service.getState(roomId, 0, always);
    expect(state.totalCompleted).toBe(1);
    expect(state.currentTurn!.turnNumber).toBe(2);
  });

  it('completes a turn only once when the button is pressed several times at once', async () => {
    const { service, roomId } = await setupPlayingRoom();
    const turn = (await service.getState(roomId, 0, always)).currentTurn!;
    const clicks = await Promise.allSettled([1, 2, 3].map(() => service.completeTurn(roomId, turn.askerSeat, 1)));
    expect(clicks.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
    const state = await service.getState(roomId, 0, always);
    expect(state.totalCompleted).toBe(1);
    expect(state.currentTurn!.turnNumber).toBe(2);
  });

  it('plays the whole game: every level in order, no repeated question, then finishes', async () => {
    const { service, roomId } = await setupPlayingRoom({ levels: 4, questionsPerLevel: 3, questionsPerGame: 3 });
    const seenQuestions: string[] = [];
    const levelsPerTurn: number[] = [];
    let state = await service.getState(roomId, 0, always);
    while (state.status === 'playing') {
      const turn = state.currentTurn!;
      seenQuestions.push(turn.question.id);
      levelsPerTurn.push(turn.level);
      await service.completeTurn(roomId, turn.askerSeat, turn.turnNumber);
      state = await service.getState(roomId, 0, always);
    }
    expect(state.status).toBe('finished');
    expect(state.totalCompleted).toBe(12);
    expect(state.totalQuestions).toBe(12);
    expect(new Set(seenQuestions).size).toBe(seenQuestions.length);
    expect(levelsPerTurn).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect((await service.getHistory(roomId)).map((h) => h.question.id)).toEqual(seenQuestions);
    expect(await errorCode(() => service.completeTurn(roomId, 0, 12))).toBe('GAME_FINISHED');
  });

  it('reports presence through the injected connection check', async () => {
    const { service, roomId } = await setupPlayingRoom();
    const state = await service.getState(roomId, 0, (seat) => seat === 0);
    expect(state.players.map((p) => p.connected)).toEqual([true, false]);
  });
});

describe('game modes', () => {
  it('creates the room with the chosen mode, or the default one', async () => {
    const { service, repository } = await makeService({ levels: 3, questionsPerGame: 2 });
    const chosen = await service.createRoom('Ana', 'curto');
    const fallback = await service.createRoom('Bia');
    expect((await repository.findRoomByCode(chosen.code))?.mode).toBe('curto');
    expect((await repository.findRoomByCode(fallback.code))?.mode).toBe('normal');
    expect(await errorCode(() => service.createRoom('Ana', 'inexistente'))).toBe('VALIDATION_ERROR');
  });

  it('exposes the mode, its total and per-level quotas in the state', async () => {
    const { service } = await makeService({ levels: 3, questionsPerGame: 2 });
    const host = await service.createRoom('Ana', 'curto');
    const { room } = await service.authenticate(host.code, host.playerToken);
    const state = await service.getState(room.id, 0, always);
    expect(state.mode).toMatchObject({ id: 'curto', totalQuestions: 3 });
    expect(state.modes.map((m) => m.id)).toEqual(['normal', 'curto']);
    expect(state.totalQuestions).toBe(3);
    expect(state.levels.map((l) => l.questionsPerGame)).toEqual([1, 1, 1]);
  });

  it('lets only the room owner change the mode, and only before the game starts', async () => {
    const { service } = await makeService({ levels: 3, questionsPerGame: 2 });
    const host = await service.createRoom('Ana');
    await service.joinRoom(host.code, 'Bruno');
    const roomId = (await service.authenticate(host.code, host.playerToken)).room.id;
    expect(await errorCode(() => service.setGameMode(roomId, 1, 'curto'))).toBe('NOT_ROOM_OWNER');
    expect(await errorCode(() => service.setGameMode(roomId, 0, 'nada'))).toBe('VALIDATION_ERROR');
    await service.setGameMode(roomId, 0, 'curto');
    expect((await service.getState(roomId, 1, always)).mode.id).toBe('curto');
    await service.startGame(roomId);
    expect(await errorCode(() => service.setGameMode(roomId, 0, 'normal'))).toBe('GAME_ALREADY_STARTED');
  });

  it('plays a full game with the number of questions of the mode', async () => {
    const { service } = await makeService({ levels: 4, questionsPerLevel: 5, questionsPerGame: 3 });
    const host = await service.createRoom('Ana', 'curto');
    await service.joinRoom(host.code, 'Bruno');
    const roomId = (await service.authenticate(host.code, host.playerToken)).room.id;
    await service.startGame(roomId);
    let state = await service.getState(roomId, 0, always);
    const levels: number[] = [];
    while (state.status === 'playing') {
      levels.push(state.currentTurn!.level);
      await service.completeTurn(roomId, state.currentTurn!.askerSeat, state.currentTurn!.turnNumber);
      state = await service.getState(roomId, 0, always);
    }
    expect(levels).toEqual([0, 1, 2, 3]);
    expect(state.totalCompleted).toBe(4);
  });
});

describe('avoiding repeated questions across games', () => {
  // 3 levels × 6 questions, 2 per level per game: three games cover the whole bank.
  // Each test gets a fresh database so device histories never leak between tests.
  async function setup() {
    const ownDb = await openDatabase();
    const repository = RoomRepository.create(ownDb);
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
    async function playGame(hostDevice?: string, guestDevice?: string): Promise<string[]> {
      const host = await service.createRoom('Ana', undefined, hostDevice);
      await service.joinRoom(host.code, 'Bruno', guestDevice);
      const roomId = (await service.authenticate(host.code, host.playerToken)).room.id;
      await service.startGame(roomId);
      const asked: string[] = [];
      let state = await service.getState(roomId, 0, always);
      while (state.status === 'playing') {
        asked.push(state.currentTurn!.question.id);
        await service.completeTurn(roomId, state.currentTurn!.askerSeat, state.currentTurn!.turnNumber);
        state = await service.getState(roomId, 0, always);
      }
      return asked;
    }
    return { service, repository, playGame, close: () => ownDb.close() };
  }

  const ANA = 'device-ana-0000000001';
  const BRUNO = 'device-bruno-00000001';

  it('does not repeat any question until the couple has seen the whole bank', async () => {
    const { playGame, close } = await setup();
    const all = [...(await playGame(ANA, BRUNO)), ...(await playGame(ANA, BRUNO)), ...(await playGame(ANA, BRUNO))];
    expect(all).toHaveLength(18);
    expect(new Set(all).size).toBe(18);
    await close();
  });

  it('then repeats the questions seen the longest ago, never the most recent ones', async () => {
    const { playGame, close } = await setup();
    const first = await playGame(ANA, BRUNO);
    await playGame(ANA, BRUNO);
    const third = await playGame(ANA, BRUNO);
    const fourth = await playGame(ANA, BRUNO);
    expect(fourth.some((id) => third.includes(id))).toBe(false);
    // The first question of every level comes from the oldest game.
    for (const level of [0, 1, 2]) {
      expect(first).toContain(fourth.find((id) => id.startsWith(`L${level}-`)));
    }
    await close();
  });

  it('uses the history of either device, even with a new partner or with roles swapped', async () => {
    const { playGame, close } = await setup();
    const first = await playGame(ANA, BRUNO);
    const withNewPartner = await playGame('device-carla-0000001', ANA);
    expect(withNewPartner.some((id) => first.includes(id))).toBe(false);
    await close();
  });

  it('keeps games of unrelated devices, or without a device id, independent', async () => {
    const { playGame, repository, service, close } = await setup();
    await playGame(ANA, BRUNO);
    const host = await service.createRoom('Outra', undefined, 'device-outro-casal-01');
    const room = (await service.authenticate(host.code, host.playerToken)).room;
    expect((await repository.questionHistory(room.id)).size).toBe(0);
    const anonymous = await service.createRoom('Sem id');
    const anonymousRoom = (await service.authenticate(anonymous.code, anonymous.playerToken)).room;
    expect((await repository.questionHistory(anonymousRoom.id)).size).toBe(0);
    await close();
  });

  it('ignores malformed device ids', async () => {
    const { service, repository, close } = await setup();
    const host = await service.createRoom('Ana', undefined, "x'; DROP TABLE players; --");
    const room = (await service.authenticate(host.code, host.playerToken)).room;
    expect((await repository.questionHistory(room.id)).size).toBe(0);
    await close();
  });
});

describe('persistence', () => {
  it('keeps rooms, players, progress and history after the server restarts', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'saulena-'));
    const bank = makeBank();
    const newService = (database: Database) =>
      new RoomService({ repository: RoomRepository.create(database), questionBank: bank, gameModes: makeModes(bank), random: seededRandom() });

    try {
      const db1 = await openDatabase({ dataDir: dir });
      const service1 = newService(db1);
      const host = await service1.createRoom('Ana');
      const guest = await service1.joinRoom(host.code, 'Bruno');
      const roomId = (await service1.authenticate(host.code, host.playerToken)).room.id;
      await service1.startGame(roomId);
      const firstTurn = (await service1.getState(roomId, 0, always)).currentTurn!;
      await service1.completeTurn(roomId, firstTurn.askerSeat, 1);
      const before = await service1.getState(roomId, 0, always);
      await db1.close();

      const db2 = await openDatabase({ dataDir: dir });
      const service2 = newService(db2);
      expect((await service2.authenticate(guest.code, guest.playerToken)).player.seat).toBe(1);
      expect(await service2.getState(roomId, 0, always)).toEqual(before);
      expect(await service2.getHistory(roomId)).toHaveLength(1);
      await db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // Boots an on-disk embedded PostgreSQL twice, which is slow on some machines (Windows disks).
  }, 30_000);

  it('never stores the raw player token', async () => {
    const { service, repository } = await makeService();
    const host = await service.createRoom('Ana');
    const room = (await repository.findRoomByCode(host.code))!;
    const { rows } = await db.query<{ token_hash: string }>('SELECT token_hash FROM players WHERE room_id = $1', [room.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.token_hash).not.toBe(host.playerToken);
  });

  it('protects every table with Row Level Security (blocks Supabase public APIs)', async () => {
    const { rows } = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `SELECT relname, relrowsecurity FROM pg_class
        WHERE relname IN ('rooms', 'players', 'turns', 'schema_migrations') ORDER BY relname`,
    );
    expect(rows).toEqual([
      { relname: 'players', relrowsecurity: true },
      { relname: 'rooms', relrowsecurity: true },
      { relname: 'schema_migrations', relrowsecurity: true },
      { relname: 'turns', relrowsecurity: true },
    ]);
  });
});
