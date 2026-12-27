import { MAX_PLAYERS_PER_ROOM, type Seat } from '@saulena/shared';
import { GameError } from './errors.js';
import type { GameMode, GameProgress, Question, QuestionBank, RandomSource } from './types.js';

/**
 * Pure game rules. Functions here never touch the database or the network:
 * they receive the current progress and return the next one, so they can be
 * tested exhaustively and reused by any transport.
 */

export type TransitionOutcome = 'started' | 'next-turn' | 'level-up' | 'finished';

export interface Transition {
  progress: GameProgress;
  outcome: TransitionOutcome;
}

export function initialProgress(): GameProgress {
  return {
    status: 'waiting',
    currentLevel: 0,
    completedInLevel: 0,
    totalCompleted: 0,
    turnNumber: 0,
    askerSeat: null,
    currentQuestion: null,
  };
}

export function otherSeat(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

/** Picks a random question of the level that has not been used in this game yet. */
export function pickQuestion(
  bank: QuestionBank,
  level: number,
  usedQuestionIds: ReadonlySet<string>,
  random: RandomSource,
): Question {
  const candidates = bank.getLevel(level).questions.filter((q) => !usedQuestionIds.has(q.id));
  if (candidates.length === 0) {
    // The bank validator guarantees enough questions per level, so this is a configuration bug.
    throw new Error(`No unused questions left for level ${level}`);
  }
  const index = Math.min(Math.floor(random() * candidates.length), candidates.length - 1);
  return candidates[index]!;
}

export interface StartGameInput {
  playerCount: number;
  usedQuestionIds: ReadonlySet<string>;
}

export function startGame(
  progress: GameProgress,
  input: StartGameInput,
  bank: QuestionBank,
  random: RandomSource,
): Transition {
  if (progress.status === 'playing') {
    throw new GameError('GAME_ALREADY_STARTED', 'O jogo já começou.');
  }
  if (progress.status === 'finished') {
    throw new GameError('GAME_FINISHED', 'Este jogo já terminou.');
  }
  if (input.playerCount < MAX_PLAYERS_PER_ROOM) {
    throw new GameError('WAITING_FOR_PARTNER', 'Aguarda que o teu par entre na sala.');
  }

  const firstLevel = bank.levels[0]!.level;
  const askerSeat: Seat = random() < 0.5 ? 0 : 1;
  return {
    outcome: 'started',
    progress: {
      status: 'playing',
      currentLevel: firstLevel,
      completedInLevel: 0,
      totalCompleted: 0,
      turnNumber: 1,
      askerSeat,
      currentQuestion: pickQuestion(bank, firstLevel, input.usedQuestionIds, random),
    },
  };
}

export interface CompleteTurnInput {
  actorSeat: Seat;
  /** Turn the actor saw on screen; must match the current one. */
  turnNumber: number;
  usedQuestionIds: ReadonlySet<string>;
  /** The room's game mode: how many questions each level contributes. */
  mode: GameMode;
}

export function completeTurn(
  progress: GameProgress,
  input: CompleteTurnInput,
  bank: QuestionBank,
  random: RandomSource,
): Transition {
  if (progress.status === 'waiting') {
    throw new GameError('GAME_NOT_STARTED', 'O jogo ainda não começou.');
  }
  if (progress.status === 'finished') {
    throw new GameError('GAME_FINISHED', 'Este jogo já terminou.');
  }
  if (input.turnNumber !== progress.turnNumber) {
    throw new GameError('STALE_TURN', 'Esta pergunta já foi concluída.');
  }
  if (input.actorSeat !== progress.askerSeat) {
    throw new GameError('NOT_YOUR_TURN', 'Só quem está a conduzir a vez pode concluir a pergunta.');
  }

  const completedInLevel = progress.completedInLevel + 1;
  const totalCompleted = progress.totalCompleted + 1;
  // `>=` keeps the game moving even if the mode's quota was lowered mid-game.
  const levelFinished = completedInLevel >= (input.mode.questionsPerLevel[progress.currentLevel] ?? 1);

  if (levelFinished && progress.currentLevel >= bank.maxLevel) {
    return {
      outcome: 'finished',
      progress: {
        ...progress,
        status: 'finished',
        completedInLevel,
        totalCompleted,
        askerSeat: null,
        currentQuestion: null,
      },
    };
  }

  const nextLevel = levelFinished ? progress.currentLevel + 1 : progress.currentLevel;
  return {
    outcome: levelFinished ? 'level-up' : 'next-turn',
    progress: {
      status: 'playing',
      currentLevel: nextLevel,
      completedInLevel: levelFinished ? 0 : completedInLevel,
      totalCompleted,
      turnNumber: progress.turnNumber + 1,
      askerSeat: otherSeat(input.actorSeat),
      currentQuestion: pickQuestion(bank, nextLevel, input.usedQuestionIds, random),
    },
  };
}
