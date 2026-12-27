import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import type { AckResponse, ClientToServerEvents, Seat, ServerToClientEvents } from '@saulena/shared';
import { GameError } from '../domain/errors.js';
import type { RoomService } from '../services/roomService.js';
import { PresenceTracker } from './presenceTracker.js';

interface SocketData {
  roomId: string;
  seat: Seat;
}

type GameServer = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type GameSocket = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;

const completeTurnSchema = z.object({ turnNumber: z.number().int().min(1) });
const setModeSchema = z.object({ mode: z.string().max(40) });

const seatChannel = (roomId: string, seat: Seat) => `room:${roomId}:seat:${seat}`;

function toAckError(error: unknown): AckResponse {
  if (error instanceof GameError) return { ok: false, error: { code: error.code, message: error.message } };
  console.error('[socket] unexpected error', error);
  return { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Algo correu mal. Tenta novamente.' } };
}

export interface SocketServerOptions {
  roomService: RoomService;
  corsOrigin?: string | string[];
}

export function createSocketServer(httpServer: HttpServer, { roomService, corsOrigin }: SocketServerOptions): GameServer {
  const io: GameServer = new Server(httpServer, {
    cors: corsOrigin ? { origin: corsOrigin } : undefined,
    // Detect dropped connections reasonably fast on mobile networks.
    pingInterval: 10_000,
    pingTimeout: 8_000,
    maxHttpBufferSize: 10_000,
  });
  const presence = new PresenceTracker();

  /** Sends each seat its own personalised snapshot of the room. */
  function broadcastState(roomId: string): void {
    for (const seat of [0, 1] as const) {
      const state = roomService.getState(roomId, seat, (s) => presence.isConnected(roomId, s));
      io.to(seatChannel(roomId, seat)).emit('room:state', state);
    }
  }

  // Authentication: every socket must present the room code and the player's secret token.
  io.use((socket, next) => {
    try {
      const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
      const { room, player } = roomService.authenticate(auth.code, auth.token);
      socket.data.roomId = room.id;
      socket.data.seat = player.seat;
      next();
    } catch (error) {
      const err = new Error(error instanceof GameError ? error.message : 'Falha na autenticação.') as Error & {
        data?: unknown;
      };
      err.data = { code: error instanceof GameError ? error.code : 'UNAUTHORIZED' };
      next(err);
    }
  });

  io.on('connection', (socket: GameSocket) => {
    const { roomId, seat } = socket.data;
    presence.connect(roomId, seat);
    void socket.join(seatChannel(roomId, seat));
    broadcastState(roomId);

    /** Runs a mutation, acknowledges the caller and syncs both devices on success. */
    const handle = (ack: unknown, mutation: () => void) => {
      const reply = typeof ack === 'function' ? (ack as (r: AckResponse) => void) : () => undefined;
      try {
        mutation();
        reply({ ok: true });
        broadcastState(roomId);
      } catch (error) {
        reply(toAckError(error));
      }
    };

    socket.on('game:start', (ack) => {
      handle(ack, () => roomService.startGame(roomId));
    });

    socket.on('room:set-mode', (payload, ack) => {
      handle(ack, () => {
        const parsed = setModeSchema.safeParse(payload);
        if (!parsed.success) throw new GameError('VALIDATION_ERROR', 'Modo de jogo inválido.');
        roomService.setGameMode(roomId, seat, parsed.data.mode);
      });
    });

    socket.on('turn:complete', (payload, ack) => {
      handle(ack, () => {
        const parsed = completeTurnSchema.safeParse(payload);
        if (!parsed.success) throw new GameError('VALIDATION_ERROR', 'Turno inválido.');
        roomService.completeTurn(roomId, seat, parsed.data.turnNumber);
      });
    });

    socket.on('disconnect', () => {
      presence.disconnect(roomId, seat);
      broadcastState(roomId);
    });
  });

  return io;
}
