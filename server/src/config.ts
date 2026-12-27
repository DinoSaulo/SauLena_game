import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Both src/config.ts and the bundled dist/index.js sit one directory below the package root.
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) throw new Error(`Environment variable ${name} must be an integer`);
  return value;
}

export interface AppConfig {
  port: number;
  databasePath: string;
  questionsDir: string;
  gameModesFile: string;
  /** Directory with the built client; served by Express when it exists. */
  clientDistDir: string;
  /** Requests per minute per IP for room creation/join. */
  roomRateLimitPerMinute: number;
}

export function loadConfig(): AppConfig {
  return {
    port: intFromEnv('PORT', 3001),
    databasePath: path.resolve(packageRoot, process.env.DATABASE_PATH ?? 'data/saulena.db'),
    questionsDir: path.resolve(packageRoot, process.env.QUESTIONS_DIR ?? 'data/questions'),
    gameModesFile: path.resolve(packageRoot, process.env.GAME_MODES_FILE ?? 'data/game-modes.json'),
    clientDistDir: path.resolve(packageRoot, process.env.CLIENT_DIST_DIR ?? '../client/dist'),
    roomRateLimitPerMinute: intFromEnv('ROOM_RATE_LIMIT_PER_MINUTE', 30),
  };
}
