import type { RoomStatus, Seat } from '@saulena/shared';

export interface Question {
  id: string;
  text: string;
}

export interface Level {
  level: number;
  title: string;
  description: string;
  questions: Question[];
}

/** Read-only access to the question bank, independent of how it is stored. */
export interface QuestionBank {
  readonly levels: readonly Level[];
  readonly maxLevel: number;
  getLevel(level: number): Level;
  findQuestion(id: string): Question | undefined;
}

/** How long a game is: the number of questions taken from each level, in level order. */
export interface GameMode {
  id: string;
  name: string;
  description: string;
  questionsPerLevel: readonly number[];
  totalQuestions: number;
}

/** The configured game modes; `resolve` falls back to the default for unknown ids. */
export interface GameModeCatalog {
  readonly modes: readonly GameMode[];
  readonly defaultMode: GameMode;
  find(id: string): GameMode | undefined;
  resolve(id: string | null | undefined): GameMode;
}

/** The part of a room's state that the game rules operate on. */
export interface GameProgress {
  status: RoomStatus;
  currentLevel: number;
  completedInLevel: number;
  totalCompleted: number;
  /** Increases by one every time a new question is presented; 0 before the game starts. */
  turnNumber: number;
  askerSeat: Seat | null;
  currentQuestion: Question | null;
}

/** How often and how recently a couple has already been asked a question, keyed by question id. */
export type QuestionHistory = ReadonlyMap<string, { timesSeen: number; lastSeenAt: string }>;

/** Returns a number in [0, 1), like Math.random. Injected so tests are deterministic. */
export type RandomSource = () => number;
