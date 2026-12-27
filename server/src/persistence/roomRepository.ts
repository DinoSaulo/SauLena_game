import type { RoomStatus, Seat } from '@saulena/shared';
import type { GameProgress, QuestionHistory } from '../domain/types.js';
import type { Database } from './database.js';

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

type Row = Record<string, unknown>;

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
    presentedAt: String(row.presented_at),
    completedAt: row.completed_at == null ? null : String(row.completed_at),
  };
}

/**
 * All SQL lives here. The service layer works with plain records and never sees rows.
 */
export class RoomRepository {
  constructor(private readonly db: Database) {}

  /** Runs `work` atomically. BEGIN IMMEDIATE takes the write lock up front. */
  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  codeExists(code: string): boolean {
    return this.db.prepare('SELECT 1 FROM rooms WHERE code = ?').get(code) !== undefined;
  }

  insertRoom(room: { id: string; code: string; mode: string; now: string }): void {
    this.db
      .prepare(
        `INSERT INTO rooms (id, code, status, mode, created_at, updated_at)
         VALUES (?, ?, 'waiting', ?, ?, ?)`,
      )
      .run(room.id, room.code, room.mode, room.now, room.now);
  }

  /** Changes the game mode; only allowed before the game starts. Returns false otherwise. */
  updateMode(roomId: string, mode: string, now: string): boolean {
    const result = this.db
      .prepare(`UPDATE rooms SET mode = ?, updated_at = ? WHERE id = ? AND status = 'waiting'`)
      .run(mode, now, roomId);
    return Number(result.changes) === 1;
  }

  findRoomByCode(code: string): RoomRecord | undefined {
    const row = this.db.prepare('SELECT * FROM rooms WHERE code = ?').get(code);
    return row ? this.toRoom(row) : undefined;
  }

  findRoomById(id: string): RoomRecord | undefined {
    const row = this.db.prepare('SELECT * FROM rooms WHERE id = ?').get(id);
    return row ? this.toRoom(row) : undefined;
  }

  /**
   * Persists new progress only if the room is still at `expectedTurnNumber`
   * (optimistic concurrency). Returns false when someone else got there first.
   */
  updateProgress(roomId: string, expectedTurnNumber: number, progress: GameProgress, now: string): boolean {
    const result = this.db
      .prepare(
        `UPDATE rooms
            SET status = ?, current_level = ?, completed_in_level = ?, total_completed = ?,
                turn_number = ?, asker_seat = ?, updated_at = ?
          WHERE id = ? AND turn_number = ?`,
      )
      .run(
        progress.status satisfies RoomStatus,
        progress.currentLevel,
        progress.completedInLevel,
        progress.totalCompleted,
        progress.turnNumber,
        progress.askerSeat,
        now,
        roomId,
        expectedTurnNumber,
      );
    return Number(result.changes) === 1;
  }

  insertPlayer(player: PlayerRecord & { tokenHash: string; deviceId: string | null; now: string }): void {
    this.db
      .prepare(
        `INSERT INTO players (id, room_id, seat, name, token_hash, device_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(player.id, player.roomId, player.seat, player.name, player.tokenHash, player.deviceId, player.now);
  }

  /**
   * Questions shown in other games played on the devices of this room's players,
   * with how many times and when they were last shown.
   */
  questionHistory(roomId: string): QuestionHistory {
    const rows = this.db
      .prepare(
        `SELECT t.question_id, COUNT(*) AS times_seen, MAX(t.presented_at) AS last_seen_at
           FROM turns t
          WHERE t.room_id <> ?
            AND t.room_id IN (
              SELECT other.room_id
                FROM players me
                JOIN players other ON other.device_id = me.device_id
               WHERE me.room_id = ? AND me.device_id IS NOT NULL
            )
          GROUP BY t.question_id`,
      )
      .all(roomId, roomId);
    return new Map(
      rows.map((row) => [
        String(row.question_id),
        { timesSeen: Number(row.times_seen), lastSeenAt: String(row.last_seen_at) },
      ]),
    );
  }

  listPlayers(roomId: string): PlayerRecord[] {
    return this.db
      .prepare('SELECT id, room_id, seat, name FROM players WHERE room_id = ? ORDER BY seat')
      .all(roomId)
      .map((row) => ({
        id: String(row.id),
        roomId: String(row.room_id),
        seat: toSeat(row.seat),
        name: String(row.name),
      }));
  }

  findPlayerByTokenHash(roomId: string, tokenHash: string): PlayerRecord | undefined {
    const row = this.db
      .prepare('SELECT id, room_id, seat, name FROM players WHERE room_id = ? AND token_hash = ?')
      .get(roomId, tokenHash);
    if (!row) return undefined;
    return { id: String(row.id), roomId: String(row.room_id), seat: toSeat(row.seat), name: String(row.name) };
  }

  insertTurn(roomId: string, turn: Omit<TurnRecord, 'completedAt'>): void {
    this.db
      .prepare(
        `INSERT INTO turns (room_id, turn_number, level, asker_seat, question_id, question_text, presented_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(roomId, turn.turnNumber, turn.level, turn.askerSeat, turn.questionId, turn.questionText, turn.presentedAt);
  }

  markTurnCompleted(roomId: string, turnNumber: number, now: string): boolean {
    const result = this.db
      .prepare('UPDATE turns SET completed_at = ? WHERE room_id = ? AND turn_number = ? AND completed_at IS NULL')
      .run(now, roomId, turnNumber);
    return Number(result.changes) === 1;
  }

  findTurn(roomId: string, turnNumber: number): TurnRecord | undefined {
    const row = this.db.prepare('SELECT * FROM turns WHERE room_id = ? AND turn_number = ?').get(roomId, turnNumber);
    return row ? toTurn(row) : undefined;
  }

  usedQuestionIds(roomId: string): Set<string> {
    return new Set(
      this.db
        .prepare('SELECT question_id FROM turns WHERE room_id = ?')
        .all(roomId)
        .map((row) => String(row.question_id)),
    );
  }

  listCompletedTurns(roomId: string): TurnRecord[] {
    return this.db
      .prepare('SELECT * FROM turns WHERE room_id = ? AND completed_at IS NOT NULL ORDER BY turn_number')
      .all(roomId)
      .map(toTurn);
  }

  private toRoom(row: Row): RoomRecord {
    const id = String(row.id);
    const turnNumber = Number(row.turn_number);
    const status = String(row.status) as RoomStatus;
    const currentTurn = status === 'playing' ? this.findTurn(id, turnNumber) : undefined;
    return {
      id,
      code: String(row.code),
      mode: String(row.mode),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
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
