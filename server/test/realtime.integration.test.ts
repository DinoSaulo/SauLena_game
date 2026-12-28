import type { AddressInfo } from 'node:net';
import { io as connectClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  AckResponse,
  ClientToServerEvents,
  GameStateView,
  RoomSessionResponse,
  ServerToClientEvents,
} from '@saulena/shared';
import { createGameServer, type GameServer } from '../src/gameServer.js';
import { openDatabase, type Database } from '../src/persistence/database.js';
import { makeBank, makeModes, seededRandom } from './helpers.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: GameServer;
let baseUrl: string;
const sockets: ClientSocket[] = [];

// One embedded PostgreSQL for the file; each test creates its own rooms.
let db: Database;
beforeAll(async () => {
  db = await openDatabase();
});
afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  const questionBank = makeBank({ levels: 2, questionsPerLevel: 4 });
  server = createGameServer({
    db,
    questionBank,
    gameModes: makeModes(questionBank, 2),
    roomRateLimitPerMinute: 1000,
    random: seededRandom(),
  });
  await new Promise<void>((resolve) => server.httpServer.listen(0, resolve));
  baseUrl = `http://localhost:${(server.httpServer.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.disconnect();
  await server.close();
});

/** Connects a client and keeps every state it receives, so tests can wait for a matching one. */
function connect(session: Pick<RoomSessionResponse, 'code' | 'playerToken'>) {
  const socket: ClientSocket = connectClient(baseUrl, {
    auth: { code: session.code, token: session.playerToken },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  const states: GameStateView[] = [];
  const waiters: Array<{ predicate: (s: GameStateView) => boolean; resolve: (s: GameStateView) => void }> = [];
  socket.on('room:state', (state) => {
    states.push(state);
    for (const waiter of [...waiters]) {
      if (waiter.predicate(state)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.resolve(state);
      }
    }
  });
  return {
    socket,
    states,
    /** Resolves with the latest received state matching the predicate, or waits for the next one. */
    waitFor(predicate: (s: GameStateView) => boolean, timeoutMs = 2000): Promise<GameStateView> {
      const latest = states.at(-1);
      if (latest && predicate(latest)) return Promise.resolve(latest);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for state')), timeoutMs);
        waiters.push({
          predicate,
          resolve: (s) => {
            clearTimeout(timer);
            resolve(s);
          },
        });
      });
    },
    start: () => new Promise<AckResponse>((resolve) => socket.emit('game:start', resolve)),
    setMode: (mode: string) => new Promise<AckResponse>((resolve) => socket.emit('room:set-mode', { mode }, resolve)),
    complete: (turnNumber: number) =>
      new Promise<AckResponse>((resolve) => socket.emit('turn:complete', { turnNumber }, resolve)),
  };
}

async function createPair() {
  const host = (await request(baseUrl).post('/api/rooms').send({ name: 'Ana' }).expect(201)).body as RoomSessionResponse;
  const guest = (await request(baseUrl).post(`/api/rooms/${host.code}/join`).send({ name: 'Bruno' }).expect(201))
    .body as RoomSessionResponse;
  return { host, guest };
}

const bothConnected = (s: GameStateView) => s.players.length === 2 && s.players.every((p) => p.connected);

describe('REST API', () => {
  it('creates and joins rooms, and refuses a third participant', async () => {
    const { host, guest } = await createPair();
    expect(host.seat).toBe(0);
    expect(guest.seat).toBe(1);
    const third = await request(baseUrl).post(`/api/rooms/${host.code}/join`).send({ name: 'Carla' });
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('ROOM_FULL');
  });

  it('returns structured validation and not-found errors', async () => {
    const invalid = await request(baseUrl).post('/api/rooms').send({ name: '' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    const missing = await request(baseUrl).post('/api/rooms/ABCDEF/join').send({ name: 'Bruno' });
    expect(missing.status).toBe(404);
    const malformed = await request(baseUrl).post('/api/rooms').set('content-type', 'application/json').send('{oops');
    expect(malformed.status).toBe(400);
  });

  it('requires the player token to read the history', async () => {
    const { host } = await createPair();
    await request(baseUrl).get(`/api/rooms/${host.code}/history`).expect(401);
    const ok = await request(baseUrl)
      .get(`/api/rooms/${host.code}/history`)
      .set('authorization', `Bearer ${host.playerToken}`)
      .expect(200);
    expect(ok.body).toEqual({ entries: [] });
  });

  it('lists the game modes and creates a room in the chosen mode', async () => {
    const modes = await request(baseUrl).get('/api/game-modes').expect(200);
    expect(modes.body.defaultMode).toBe('normal');
    expect(modes.body.modes.map((m: { id: string; totalQuestions: number }) => [m.id, m.totalQuestions])).toEqual([
      ['normal', 4],
      ['curto', 2],
    ]);
    await request(baseUrl).post('/api/rooms').send({ name: 'Ana', mode: 'curto' }).expect(201);
    const unknown = await request(baseUrl).post('/api/rooms').send({ name: 'Ana', mode: 'xpto' });
    expect(unknown.status).toBe(400);
  });

  it('rate limits room creation', async () => {
    const limited = createGameServer({
      db,
      questionBank: makeBank(),
      gameModes: makeModes(makeBank()),
      roomRateLimitPerMinute: 2,
    });
    const agent = request(limited.httpServer);
    await agent.post('/api/rooms').send({ name: 'A' }).expect(201);
    await agent.post('/api/rooms').send({ name: 'A' }).expect(201);
    const third = await agent.post('/api/rooms').send({ name: 'A' });
    expect(third.status).toBe(429);
    expect(third.body.error.code).toBe('RATE_LIMITED');
    await limited.close();
  });
});

describe('real-time game', () => {
  it('syncs the mode chosen by the owner and refuses changes by the partner', async () => {
    const { host, guest } = await createPair();
    const a = connect(host);
    const b = connect(guest);
    await b.waitFor(bothConnected);
    expect(await b.setMode('curto')).toMatchObject({ ok: false, error: { code: 'NOT_ROOM_OWNER' } });
    expect(await a.setMode('curto')).toEqual({ ok: true });
    const synced = await b.waitFor((s) => s.mode.id === 'curto');
    expect(synced.totalQuestions).toBe(2);
    await a.start();
    await a.waitFor((s) => s.status === 'playing');
    expect(await a.setMode('normal')).toMatchObject({ ok: false, error: { code: 'GAME_ALREADY_STARTED' } });
  });

  it('rejects sockets without a valid token', async () => {
    const { host } = await createPair();
    const socket: ClientSocket = connectClient(baseUrl, {
      auth: { code: host.code, token: 'x'.repeat(40) },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    sockets.push(socket);
    const error = await new Promise<Error & { data?: { code: string } }>((resolve) => socket.on('connect_error', resolve));
    expect(error.data?.code).toBe('UNAUTHORIZED');
  });

  it('connects both players and keeps both devices in sync through a full game', async () => {
    const { host, guest } = await createPair();
    const a = connect(host);
    const b = connect(guest);
    await a.waitFor(bothConnected);
    await b.waitFor(bothConnected);

    expect(await a.start()).toEqual({ ok: true });
    expect(await b.start()).toMatchObject({ ok: false, error: { code: 'GAME_ALREADY_STARTED' } });

    const seen = new Set<string>();
    let stateA = await a.waitFor((s) => s.status === 'playing');
    while (stateA.status === 'playing') {
      const turn = stateA.currentTurn!;
      const stateB = await b.waitFor((s) => s.currentTurn?.turnNumber === turn.turnNumber);
      expect(stateB.currentTurn).toEqual(turn);
      expect(seen.has(turn.question.id)).toBe(false);
      seen.add(turn.question.id);

      const asker = turn.askerSeat === 0 ? a : b;
      const listener = turn.askerSeat === 0 ? b : a;
      expect(await listener.complete(turn.turnNumber)).toMatchObject({ ok: false, error: { code: 'NOT_YOUR_TURN' } });
      expect(await asker.complete(turn.turnNumber)).toEqual({ ok: true });
      // A second click on the same turn is harmless (after the last turn the game is already finished).
      const repeated = await asker.complete(turn.turnNumber);
      expect(repeated.ok).toBe(false);
      expect(!repeated.ok && repeated.error.code).toMatch(/^(STALE_TURN|GAME_FINISHED)$/);

      stateA = await a.waitFor((s) => s.totalCompleted === turn.turnNumber);
    }

    expect(stateA.status).toBe('finished');
    expect(seen.size).toBe(4);
    const finalB = await b.waitFor((s) => s.status === 'finished');
    expect(finalB.totalCompleted).toBe(4);

    const history = await request(baseUrl)
      .get(`/api/rooms/${guest.code}/history`)
      .set('authorization', `Bearer ${guest.playerToken}`)
      .expect(200);
    expect(history.body.entries).toHaveLength(4);
  });

  it('shows the partner as offline on disconnect and restores the game on reconnect', async () => {
    const { host, guest } = await createPair();
    const a = connect(host);
    const b = connect(guest);
    await a.waitFor(bothConnected);
    await a.start();
    const playing = await a.waitFor((s) => s.status === 'playing' && bothConnected(s));
    const turn = playing.currentTurn!;
    const asker = turn.askerSeat === 0 ? a : b;
    await asker.complete(turn.turnNumber);
    await a.waitFor((s) => s.totalCompleted === 1);

    b.socket.disconnect();
    const offline = await a.waitFor((s) => s.players[1]?.connected === false);
    expect(offline.status).toBe('playing');

    const bAgain = connect(guest);
    const restored = await bAgain.waitFor((s) => s.status === 'playing');
    expect(restored.you).toBe(1);
    expect(restored.totalCompleted).toBe(1);
    expect(restored.currentTurn?.turnNumber).toBe(2);
    await a.waitFor((s) => s.players[1]?.connected === true);
  });

  it('keeps a player online while another tab is still open', async () => {
    const { host, guest } = await createPair();
    const a = connect(host);
    const tab1 = connect(guest);
    const tab2 = connect(guest);
    await a.waitFor(bothConnected);
    await tab2.waitFor(bothConnected);
    tab1.socket.disconnect();
    // Give the server a moment to process the disconnect, then check presence.
    await new Promise((r) => setTimeout(r, 100));
    expect(a.states.at(-1)!.players[1]!.connected).toBe(true);
  });
});
