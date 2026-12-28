import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Both src/config.ts and the bundled dist/index.js sit one directory below the package root.
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Loads `server/.env` and then the repository's root `.env`, if they exist. Variables already set in
 * the environment (e.g. on Render) always win, and a file never overrides another one loaded earlier.
 */
export function loadEnvFiles(): string[] {
  const loaded: string[] = [];
  for (const file of [path.join(packageRoot, '.env'), path.join(packageRoot, '..', '.env')]) {
    if (!existsSync(file)) continue;
    const before = new Set(Object.keys(process.env));
    const snapshot = { ...process.env };
    process.loadEnvFile(file);
    // Restore anything that was already defined, so earlier sources keep precedence.
    for (const key of before) process.env[key] = snapshot[key];
    loaded.push(file);
  }
  return loaded;
}

function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value)) throw new Error(`Environment variable ${name} must be an integer`);
  return value;
}

export interface AppConfig {
  port: number;
  /** postgres:// connection string (Supabase in production). When empty, an embedded PGlite database is used. */
  databaseUrl: string | undefined;
  /** TLS for DATABASE_URL; on by default, disable only for a local Postgres. */
  databaseSsl: boolean;
  /** Folder of the embedded PGlite database used when DATABASE_URL is not set. */
  localDatabaseDir: string;
  questionsDir: string;
  gameModesFile: string;
  /** Directory with the built client; served by Express when it exists. */
  clientDistDir: string;
  /** Requests per minute per IP for room creation/join. */
  roomRateLimitPerMinute: number;
  /** Reverse proxies in front of the app (1 on Render), so rate limiting sees the client IP. */
  trustProxy: number;
}

export function loadConfig(): AppConfig {
  return {
    port: intFromEnv('PORT', 3001),
    databaseUrl: process.env.DATABASE_URL?.trim() || undefined,
    databaseSsl: process.env.DATABASE_SSL !== 'false',
    localDatabaseDir: path.resolve(packageRoot, process.env.LOCAL_DATABASE_DIR ?? 'data/pglite'),
    questionsDir: path.resolve(packageRoot, process.env.QUESTIONS_DIR ?? 'data/questions'),
    gameModesFile: path.resolve(packageRoot, process.env.GAME_MODES_FILE ?? 'data/game-modes.json'),
    clientDistDir: path.resolve(packageRoot, process.env.CLIENT_DIST_DIR ?? '../client/dist'),
    roomRateLimitPerMinute: intFromEnv('ROOM_RATE_LIMIT_PER_MINUTE', 30),
    trustProxy: intFromEnv('TRUST_PROXY', 0),
  };
}
