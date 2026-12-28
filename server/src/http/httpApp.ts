import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type ErrorRequestHandler, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import type { ErrorResponse, GameModesResponse, HistoryResponse, RoomSessionResponse } from '@saulena/shared';
import { GameError } from '../domain/errors.js';
import type { RoomService } from '../services/roomService.js';

export interface HttpAppOptions {
  roomService: RoomService;
  /** Number of reverse proxies in front of the app (Render, Fly…), so rate limiting sees the real client IP. */
  trustProxy?: number;
  roomRateLimitPerMinute: number;
  clientDistDir?: string;
}

function bearerToken(req: Request): string | undefined {
  const header = req.get('authorization');
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : undefined;
}

function bodyField(req: Request, field: string): unknown {
  return typeof req.body === 'object' && req.body !== null ? (req.body as Record<string, unknown>)[field] : undefined;
}

export function createHttpApp({ roomService, roomRateLimitPerMinute, clientDistDir, trustProxy = 0 }: HttpAppOptions) {
  const app = express();
  app.disable('x-powered-by');
  if (trustProxy > 0) app.set('trust proxy', trustProxy);
  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(express.json({ limit: '10kb' }));

  const roomLimiter = rateLimit({
    windowMs: 60_000,
    limit: roomRateLimitPerMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: { code: 'RATE_LIMITED', message: 'Demasiadas tentativas. Aguarda um minuto e tenta de novo.' },
      } satisfies ErrorResponse);
    },
  });

  const api = express.Router();

  api.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  api.get('/game-modes', (_req, res) => {
    const body: GameModesResponse = roomService.listGameModes();
    res.json(body);
  });

  api.post('/rooms', roomLimiter, async (req, res) => {
    const session: RoomSessionResponse = await roomService.createRoom(
      bodyField(req, 'name'),
      bodyField(req, 'mode'),
      bodyField(req, 'deviceId'),
    );
    res.status(201).json(session);
  });

  api.post('/rooms/:code/join', roomLimiter, async (req, res) => {
    const session: RoomSessionResponse = await roomService.joinRoom(req.params.code, bodyField(req, 'name'), bodyField(req, 'deviceId'));
    res.status(201).json(session);
  });

  api.get('/rooms/:code/history', async (req, res) => {
    const { room } = await roomService.authenticate(req.params.code, bearerToken(req));
    const body: HistoryResponse = { entries: await roomService.getHistory(room.id) };
    res.json(body);
  });

  api.use((_req, res) => {
    res.status(404).json({ error: { code: 'ROOM_NOT_FOUND', message: 'Rota não encontrada.' } } satisfies ErrorResponse);
  });

  app.use('/api', api);

  if (clientDistDir && existsSync(path.join(clientDistDir, 'index.html'))) {
    app.use(express.static(clientDistDir, { index: false, maxAge: '1h' }));
    // Single-page app: every non-API route renders the client.
    app.get(/^(?!\/(api|socket\.io)\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof GameError) {
      res.status(error.httpStatus).json({ error: { code: error.code, message: error.message } } satisfies ErrorResponse);
      return;
    }
    if (error instanceof SyntaxError || (error as { type?: string }).type === 'entity.too.large') {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Pedido inválido.' } } satisfies ErrorResponse);
      return;
    }
    console.error('[http] unexpected error', error);
    res
      .status(500)
      .json({ error: { code: 'INTERNAL_ERROR', message: 'Algo correu mal. Tenta novamente.' } } satisfies ErrorResponse);
  };
  app.use(errorHandler);

  return app;
}
