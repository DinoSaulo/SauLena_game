import { createServer, type Server as HttpServer } from 'node:http';
import type { GameModeCatalog, QuestionBank, RandomSource } from './domain/types.js';
import { createHttpApp } from './http/httpApp.js';
import type { Database } from './persistence/database.js';
import { RoomRepository } from './persistence/roomRepository.js';
import { createSocketServer } from './realtime/socketServer.js';
import { RoomService } from './services/roomService.js';

export interface GameServerOptions {
  db: Database;
  questionBank: QuestionBank;
  gameModes: GameModeCatalog;
  roomRateLimitPerMinute: number;
  clientDistDir?: string;
  trustProxy?: number;
  random?: RandomSource;
}

export interface GameServer {
  httpServer: HttpServer;
  roomService: RoomService;
  close(): Promise<void>;
}

/** Wires every layer together. Used by the entry point and by integration tests. */
export function createGameServer(options: GameServerOptions): GameServer {
  const roomService = new RoomService({
    repository: RoomRepository.create(options.db),
    questionBank: options.questionBank,
    gameModes: options.gameModes,
    random: options.random,
  });
  const app = createHttpApp({
    roomService,
    roomRateLimitPerMinute: options.roomRateLimitPerMinute,
    clientDistDir: options.clientDistDir,
    trustProxy: options.trustProxy,
  });
  const httpServer = createServer(app);
  const io = createSocketServer(httpServer, { roomService });

  return {
    httpServer,
    roomService,
    close: () =>
      new Promise<void>((resolve) => {
        // io.close() also closes the underlying HTTP server.
        void io.close(() => resolve());
      }),
  };
}
