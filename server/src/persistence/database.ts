import { mkdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

export type Row = Record<string, unknown>;

export interface QueryResult<T = Row> {
  rows: T[];
  rowCount: number;
}

/** Anything that can run a parameterised statement ($1, $2, …): the database or an open transaction. */
export interface SqlExecutor {
  query<T = Row>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface Database extends SqlExecutor {
  /** Runs `work` inside BEGIN/COMMIT; any error rolls everything back. */
  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * Ordered schema migrations, one statement per entry. Append new versions; never edit an applied one.
 *
 * Row Level Security is enabled without policies on every table. On Supabase this blocks the public
 * REST/GraphQL APIs (anon and authenticated roles) from reading game data, while the server, which
 * connects as the table owner, is not affected.
 */
const MIGRATIONS: ReadonlyArray<{ version: number; statements: string[] }> = [
  {
    version: 1,
    statements: [
      `CREATE TABLE rooms (
        id                 UUID PRIMARY KEY,
        code               TEXT NOT NULL UNIQUE,
        status             TEXT NOT NULL CHECK (status IN ('waiting', 'playing', 'finished')),
        mode               TEXT NOT NULL,
        current_level      INTEGER NOT NULL DEFAULT 0,
        completed_in_level INTEGER NOT NULL DEFAULT 0,
        total_completed    INTEGER NOT NULL DEFAULT 0,
        turn_number        INTEGER NOT NULL DEFAULT 0,
        asker_seat         SMALLINT CHECK (asker_seat IN (0, 1)),
        created_at         TIMESTAMPTZ NOT NULL,
        updated_at         TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE players (
        id         UUID PRIMARY KEY,
        room_id    UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        seat       SMALLINT NOT NULL CHECK (seat IN (0, 1)),
        name       TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        -- Anonymous device id: links a couple's games so questions are not repeated across rooms.
        device_id  TEXT,
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (room_id, seat)
      )`,
      `CREATE INDEX players_device_id ON players (device_id) WHERE device_id IS NOT NULL`,
      // One row per question presented in a game. The text is copied so the history survives
      // later edits or removals in the question bank.
      `CREATE TABLE turns (
        room_id       UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        turn_number   INTEGER NOT NULL,
        level         INTEGER NOT NULL,
        asker_seat    SMALLINT NOT NULL CHECK (asker_seat IN (0, 1)),
        question_id   TEXT NOT NULL,
        question_text TEXT NOT NULL,
        presented_at  TIMESTAMPTZ NOT NULL,
        completed_at  TIMESTAMPTZ,
        PRIMARY KEY (room_id, turn_number),
        UNIQUE (room_id, question_id)
      )`,
      `ALTER TABLE rooms ENABLE ROW LEVEL SECURITY`,
      `ALTER TABLE players ENABLE ROW LEVEL SECURITY`,
      `ALTER TABLE turns ENABLE ROW LEVEL SECURITY`,
    ],
  },
];

/** Arbitrary key for the advisory lock that stops two server instances from migrating at once. */
const MIGRATION_LOCK_KEY = 4_247_001;

async function migrate(db: Database): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
    await tx.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
    await tx.query('ALTER TABLE schema_migrations ENABLE ROW LEVEL SECURITY');
    const { rows } = await tx.query<{ version: number }>('SELECT version FROM schema_migrations');
    const applied = new Set(rows.map((r) => Number(r.version)));
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.version)) continue;
      for (const statement of migration.statements) await tx.query(statement);
      await tx.query('INSERT INTO schema_migrations (version) VALUES ($1)', [migration.version]);
    }
  });
}

function postgresDatabase(connectionString: string, ssl: boolean): Database {
  const pool = new pg.Pool({
    connectionString,
    // Supabase requires TLS. Its pooler certificate is not in Node's default CA list,
    // so the chain is not verified; the connection is still encrypted.
    ssl: ssl ? { rejectUnauthorized: false } : undefined,
    max: 5,
    idleTimeoutMillis: 30_000,
  });
  pool.on('error', (error) => console.error('[db] idle client error', error));

  const wrap = (client: pg.Pool | pg.PoolClient): SqlExecutor => ({
    async query<T = Row>(sql: string, params: unknown[] = []) {
      const result = await client.query(sql, params);
      return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 };
    },
  });

  return {
    ...wrap(pool),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await work(wrap(client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

function pgliteDatabase(dataDir: string | undefined): Database {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const pglite = new PGlite(dataDir);

  type Queryable = { query: PGlite['query'] };
  const wrap = (target: Queryable): SqlExecutor => ({
    async query<T = Row>(sql: string, params: unknown[] = []) {
      const result = await target.query<T>(sql, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
  });

  return {
    ...wrap(pglite),
    transaction: (work) => pglite.transaction((tx) => work(wrap(tx))),
    close: () => pglite.close(),
  };
}

export interface OpenDatabaseOptions {
  /** postgres:// connection string (e.g. Supabase). When absent, an embedded PGlite database is used. */
  url?: string;
  /** Directory for the embedded database; omit for an in-memory database (tests). */
  dataDir?: string;
  ssl?: boolean;
}

/** Opens the database and applies pending migrations. */
export async function openDatabase(options: OpenDatabaseOptions = {}): Promise<Database> {
  const db = options.url ? postgresDatabase(options.url, options.ssl ?? true) : pgliteDatabase(options.dataDir);
  await migrate(db);
  return db;
}
