import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Ordered list of schema migrations. Append new entries; never edit an applied one.
 */
const MIGRATIONS: ReadonlyArray<{ version: number; sql: string }> = [
  {
    version: 1,
    sql: `
      CREATE TABLE rooms (
        id                 TEXT PRIMARY KEY,
        code               TEXT NOT NULL UNIQUE,
        status             TEXT NOT NULL CHECK (status IN ('waiting', 'playing', 'finished')),
        current_level      INTEGER NOT NULL DEFAULT 0,
        completed_in_level INTEGER NOT NULL DEFAULT 0,
        total_completed    INTEGER NOT NULL DEFAULT 0,
        turn_number        INTEGER NOT NULL DEFAULT 0,
        asker_seat         INTEGER CHECK (asker_seat IN (0, 1)),
        created_at         TEXT NOT NULL,
        updated_at         TEXT NOT NULL
      );

      CREATE TABLE players (
        id         TEXT PRIMARY KEY,
        room_id    TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        seat       INTEGER NOT NULL CHECK (seat IN (0, 1)),
        name       TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        UNIQUE (room_id, seat)
      );

      -- One row per question presented in a game. The question text is copied so the
      -- history survives later edits or removals in the question bank.
      CREATE TABLE turns (
        room_id       TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        turn_number   INTEGER NOT NULL,
        level         INTEGER NOT NULL,
        asker_seat    INTEGER NOT NULL CHECK (asker_seat IN (0, 1)),
        question_id   TEXT NOT NULL,
        question_text TEXT NOT NULL,
        presented_at  TEXT NOT NULL,
        completed_at  TEXT,
        PRIMARY KEY (room_id, turn_number),
        UNIQUE (room_id, question_id)
      );
    `,
  },
  {
    version: 2,
    // Rooms created before game modes existed get the standard mode.
    sql: `ALTER TABLE rooms ADD COLUMN mode TEXT NOT NULL DEFAULT 'equilibrado';`,
  },
  {
    version: 3,
    // Anonymous device id per player: links a couple's games so questions are not repeated across rooms.
    sql: `
      ALTER TABLE players ADD COLUMN device_id TEXT;
      CREATE INDEX players_device_id ON players (device_id);
    `,
  },
];

export type Database = DatabaseSync;

/** Opens (or creates) the database and applies pending migrations. Use ':memory:' in tests. */
export function openDatabase(location: string): Database {
  if (location !== ':memory:') mkdirSync(path.dirname(location), { recursive: true });
  const db = new DatabaseSync(location);
  db.exec('PRAGMA foreign_keys = ON;');
  if (location !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  migrate(db);
  return db;
}

function migrate(db: Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  );`);
  const applied = new Set(
    db.prepare('SELECT version FROM schema_migrations').all().map((row) => Number(row.version)),
  );
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    db.exec('BEGIN');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        migration.version,
        new Date().toISOString(),
      );
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}
