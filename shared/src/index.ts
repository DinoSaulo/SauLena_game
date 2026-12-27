/**
 * Contracts shared by the client and the server.
 * Everything that crosses the network (REST payloads and Socket.IO events) is typed here.
 */

/** Alphabet used for room codes: no 0/O, 1/I/L to avoid confusion when dictating a code. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_PATTERN = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);
export const PLAYER_NAME_MAX_LENGTH = 24;
export const MAX_PLAYERS_PER_ROOM = 2;
/** The player who created the room sits at seat 0 and owns its settings (e.g. the game mode). */
export const ROOM_OWNER_SEAT = 0;
export const GAME_MODE_ID_PATTERN = /^[a-z][a-z0-9-]{1,30}$/;
/** Anonymous per-device id, used only to avoid repeating questions across a couple's games. */
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9-]{16,64}$/;

/** Normalises user input ("ab c-12 3") into the canonical code format ("ABC123"). */
export function normalizeRoomCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export type Seat = 0 | 1;

export type RoomStatus = 'waiting' | 'playing' | 'finished';

export interface LevelInfo {
  level: number;
  title: string;
  description: string;
  /** How many questions the couple goes through in this level, in the room's game mode. */
  questionsPerGame: number;
}

/** A game mode decides how many questions each level contributes to the game. */
export interface GameModeInfo {
  id: string;
  name: string;
  description: string;
  totalQuestions: number;
}

export interface PlayerView {
  seat: Seat;
  name: string;
  connected: boolean;
}

export interface QuestionView {
  id: string;
  text: string;
}

export interface TurnView {
  turnNumber: number;
  level: number;
  /** Seat of the player who reads the question aloud and confirms the answer. */
  askerSeat: Seat;
  question: QuestionView;
}

/** Snapshot of a room, personalised for the receiving player (see `you`). */
export interface GameStateView {
  code: string;
  status: RoomStatus;
  you: Seat;
  players: PlayerView[];
  /** Mode chosen by the room owner; can change only while the room is waiting. */
  mode: GameModeInfo;
  modes: GameModeInfo[];
  levels: LevelInfo[];
  currentLevel: number;
  completedInLevel: number;
  totalCompleted: number;
  totalQuestions: number;
  currentTurn: TurnView | null;
}

export interface HistoryEntry {
  turnNumber: number;
  level: number;
  askerSeat: Seat;
  question: QuestionView;
  completedAt: string;
}

// ---------- REST ----------

export interface CreateRoomRequest {
  name: string;
  /** Game mode id; the server default is used when omitted. */
  mode?: string;
  deviceId?: string;
}

export interface GameModesResponse {
  defaultMode: string;
  modes: GameModeInfo[];
}

export interface JoinRoomRequest {
  name: string;
  deviceId?: string;
}

export interface RoomSessionResponse {
  code: string;
  seat: Seat;
  /** Secret that identifies this player in the room. Store it; it is never shown again. */
  playerToken: string;
}

export interface HistoryResponse {
  entries: HistoryEntry[];
}

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'UNAUTHORIZED'
  | 'GAME_NOT_STARTED'
  | 'GAME_ALREADY_STARTED'
  | 'GAME_FINISHED'
  | 'WAITING_FOR_PARTNER'
  | 'NOT_YOUR_TURN'
  | 'NOT_ROOM_OWNER'
  | 'STALE_TURN'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export interface ApiError {
  code: ErrorCode;
  message: string;
}

export interface ErrorResponse {
  error: ApiError;
}

// ---------- Socket.IO ----------

export interface SocketAuth {
  code: string;
  token: string;
}

export type AckResponse = { ok: true } | { ok: false; error: ApiError };

export interface CompleteTurnPayload {
  /** The turn the client believes it is completing; protects against double clicks and stale screens. */
  turnNumber: number;
}

export interface SetModePayload {
  mode: string;
}

export interface ServerToClientEvents {
  'room:state': (state: GameStateView) => void;
}

export interface ClientToServerEvents {
  'game:start': (ack: (response: AckResponse) => void) => void;
  'room:set-mode': (payload: SetModePayload, ack: (response: AckResponse) => void) => void;
  'turn:complete': (payload: CompleteTurnPayload, ack: (response: AckResponse) => void) => void;
}
