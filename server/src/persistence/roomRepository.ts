import type { RoomStatus, Seat } from '@saulena/shared';
import type { GameProgress, QuestionHistory } from '../domain/types.js';
import type { Database, Row, SqlExecutor } from './database.js';

export interface RoomRecord {
  id: string;
  code: string;
  /** Game mode id as stored; resolve it through the mode catalog. */
  mode: string;
  progress: GameProgress;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerRecord {
  id: string;
  roomId: string;
  seat: Seat;
  name: string;
}

export interface TurnRecord {
  turnNumber: number;
  level: number;
  askerSeat: Seat;
  questionId: string;
  questionText: string;
  presentedAt: string;
  completedAt: string | null;
}

/** Postgres drivers return TIMESTAMPTZ as Date; the domain works with ISO strings. */
function toIso(value: unknown): string {
  return (value instanceof Date ? value : new Date(String(value))).toISOString();
}

function toSeat(value: unknown): Seat {
  return Number(value) === 1 ? 1 : 0;
}

function toTurn(row: Row): TurnRecord {
  return {
    turnNumber: Number(row.turn_number),
    level: Number(row.level),
    askerSeat: toSeat(row.asker_seat),
    questionId: String(row.question_id),
    questionText: String(row.question_text),
    presentedAt: toIso(row.presented_at),
    completedAt: row.completed_at == null ? null : toIso(row.completed_at),
  };
}

function toPlayer(row: Row): PlayerRecord {
  return { id: String(row.id), roomId: String(row.room_id), seat: toSeat(row.seat), name: String(row.name) };
}

/**
 * All SQL lives here. The service layer works with plain records and never sees rows.
 * Inside `transaction`, the callback receives a repository bound to that transaction.
 */
export class RoomRepository {
  constructor(
    private readonly db: SqlExecutor,
    private readonly database?: Database,
  ) {}

  static create(database: Database): RoomRepository {
    return new RoomRepository(database, database);
  }

  /** Runs `work` atomically. Nested calls reuse the current transaction. */
  transaction<T>(work: (repository: RoomRepository) => Promise<T>): Promise<T> {
    if (!this.database) return work(this);
    return this.database.transaction((tx) => work(new RoomRepository(tx)));
  }

  async codeExists(code: string): Promise<boolean> {
    const { rows } = await this.db.query('SELECT 1 FROM rooms WHERE code = $1', [code]);
    return rows.length > 0;
  }

  async insertRoom(room: { id: string; code: string; mode: string; now: string }): Promise<void> {
    await this.db.query(
      `INSERT INTO rooms (id, code, status, mode, created_at, updated_at)
       VALUES ($1, $2, 'waiting', $3, $4, $4)`,
      [room.id, room.code, room.mode, room.now],
    );
  }

  /** Changes the game mode; only allowed before the game starts. Returns false otherwise. */
  async updateMode(roomId: string, mode: string, now: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE rooms SET mode = $1, updated_at = $2 WHERE id = $3 AND status = 'waiting'`,
      [mode, now, roomId],
    );
    return rowCount === 1;
  }

  /** `forUpdate` locks the row until the transaction ends, serialising concurrent changes to a room. */
  async findRoomByCode(code: string, { forUpdate = false } = {}): Promise<RoomRecord | undefined> {
    const { rows } = await this.db.query(`SELECT * FROM rooms WHERE code = $1${forUpdate ? ' FOR UPDATE' : ''}`, [code]);
    return rows[0] ? this.toRoom(rows[0]) : undefined;
  }

  async findRoomById(id: string, { forUpdate = false } = {}): Promise<RoomRecord | undefined> {
    const { rows } = await this.db.query(`SELECT * FROM rooms WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`, [id]);
    return rows[0] ? this.toRoom(rows[0]) : undefined;
  }

  /**
   * Persists new progress only if the room is still at `expectedTurnNumber`
   * (optimistic concurrency). Returns false when someone else got there first.
   */
  async updateProgress(roomId: string, expectedTurnNumber: number, progress: GameProgress, now: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE rooms
          SET status = $1, current_level = $2, completed_in_level = $3, total_completed = $4,
              turn_number = $5, asker_seat = $6, updated_at = $7
        WHERE id = $8 AND turn_number = $9`,
      [
        progress.status satisfies RoomStatus,
        progress.currentLevel,
        progress.completedInLevel,
        progress.totalCompleted,
        progress.turnNumber,
        progress.askerSeat,
        now,
        roomId,
        expectedTurnNumber,
      ],
    );
    return rowCount === 1;
  }

  async insertPlayer(player: PlayerRecord & { tokenHash: string; deviceId: string | null; now: string }): Promise<void> {
    await this.db.query(
      `INSERT INTO players (id, room_id, seat, name, token_hash, device_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [player.id, player.roomId, player.seat, player.name, player.tokenHash, player.deviceId, player.now],
    );
  }

  /**
   * Questions shown in other games played on the devices of this room's players,
   * with how many times and when they were last shown.
   */
  async questionHistory(roomId: string): Promise<QuestionHistory> {
    const { rows } = await this.db.query(
      `SELECT t.question_id, COUNT(*)::int AS times_seen, MAX(t.presented_at) AS last_seen_at
         FROM turns t
        WHERE t.room_id <> $1
          AND t.room_id IN (
            SELECT other.room_id
              FROM players me
              JOIN players other ON other.device_id = me.device_id
             WHERE me.room_id = $1 AND me.device_id IS NOT NULL
          )
        GROUP BY t.question_id`,
      [roomId],
    );
    return new Map(
      rows.map((row) => [String(row.question_id), { timesSeen: Number(row.times_seen), lastSeenAt: toIso(row.last_seen_at) }]),
    );
  }

  async listPlayers(roomId: string): Promise<PlayerRecord[]> {
    const { rows } = await this.db.query('SELECT id, room_id, seat, name FROM players WHERE room_id = $1 ORDER BY seat', [
      roomId,
    ]);
    return rows.map(toPlayer);
  }

  async findPlayerByTokenHash(roomId: string, tokenHash: string): Promise<PlayerRecord | undefined> {
    const { rows } = await this.db.query(
      'SELECT id, room_id, seat, name FROM players WHERE room_id = $1 AND token_hash = $2',
      [roomId, tokenHash],
    );
    return rows[0] ? toPlayer(rows[0]) : undefined;
  }

  async insertTurn(roomId: string, turn: Omit<TurnRecord, 'completedAt'>): Promise<void> {
    await this.db.query(
      `INSERT INTO turns (room_id, turn_number, level, asker_seat, question_id, question_text, presented_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [roomId, turn.turnNumber, turn.level, turn.askerSeat, turn.questionId, turn.questionText, turn.presentedAt],
    );
  }

  async markTurnCompleted(roomId: string, turnNumber: number, now: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      'UPDATE turns SET completed_at = $1 WHERE room_id = $2 AND turn_number = $3 AND completed_at IS NULL',
      [now, roomId, turnNumber],
    );
    return rowCount === 1;
  }

  async findTurn(roomId: string, turnNumber: number): Promise<TurnRecord | undefined> {
    const { rows } = await this.db.query('SELECT * FROM turns WHERE room_id = $1 AND turn_number = $2', [roomId, turnNumber]);
    return rows[0] ? toTurn(rows[0]) : undefined;
  }

  async usedQuestionIds(roomId: string): Promise<Set<string>> {
    const { rows } = await this.db.query('SELECT question_id FROM turns WHERE room_id = $1', [roomId]);
    return new Set(rows.map((row) => String(row.question_id)));
  }

  async listCompletedTurns(roomId: string): Promise<TurnRecord[]> {
    const { rows } = await this.db.query(
      'SELECT * FROM turns WHERE room_id = $1 AND completed_at IS NOT NULL ORDER BY turn_number',
      [roomId],
    );
    return rows.map(toTurn);
  }

  private async toRoom(row: Row): Promise<RoomRecord> {
    const id = String(row.id);
    const turnNumber = Number(row.turn_number);
    const status = String(row.status) as RoomStatus;
    const currentTurn = status === 'playing' ? await this.findTurn(id, turnNumber) : undefined;
    return {
      id,
      code: String(row.code),
      mode: String(row.mode),
      createdAt: toIso(row.created_at),
      updatedAt: toIso(row.updated_at),
      progress: {
        status,
        currentLevel: Number(row.current_level),
        completedInLevel: Number(row.completed_in_level),
        totalCompleted: Number(row.total_completed),
        turnNumber,
        askerSeat: row.asker_seat == null ? null : toSeat(row.asker_seat),
        currentQuestion: currentTurn ? { id: currentTurn.questionId, text: currentTurn.questionText } : null,
      },
    };
  }
}
