import { createQuestionBank, type LevelFile } from '../src/questions/questionBank.js';
import { createGameModeCatalog } from '../src/questions/gameModes.js';
import type { GameMode, GameModeCatalog, QuestionBank, RandomSource } from '../src/domain/types.js';
import { openDatabase, type Database } from '../src/persistence/database.js';
import { RoomRepository } from '../src/persistence/roomRepository.js';
import { RoomService } from '../src/services/roomService.js';

export interface BankShape {
  levels?: number;
  questionsPerLevel?: number;
  /** Quota of the default test mode ("normal") for every level. */
  questionsPerGame?: number;
}

export function makeLevelFiles({ levels = 3, questionsPerLevel = 6 }: BankShape = {}): LevelFile[] {
  return Array.from({ length: levels }, (_, level) => ({
    level,
    title: `Nível ${level}`,
    description: `Descrição do nível ${level}`,
    questions: Array.from({ length: questionsPerLevel }, (_, i) => ({
      id: `L${level}-${String(i + 1).padStart(3, '0')}`,
      text: `Pergunta número ${i + 1} do nível ${level} sobre tema ${level * 100 + i}?`,
    })),
  }));
}

export function makeBank(shape?: BankShape): QuestionBank {
  return createQuestionBank(makeLevelFiles(shape));
}

/**
 * Test catalog with two modes: "normal" (default, `questionsPerGame` per level)
 * and "curto" (1 per level).
 */
export function makeModes(bank: QuestionBank, questionsPerGame = 2): GameModeCatalog {
  const levels = bank.levels.length;
  return createGameModeCatalog(
    {
      defaultMode: 'normal',
      modes: [
        { id: 'normal', name: 'Normal', description: 'Modo de teste', questionsPerLevel: Array(levels).fill(questionsPerGame) },
        { id: 'curto', name: 'Curto', description: 'Modo curto', questionsPerLevel: Array(levels).fill(1) },
      ],
    },
    bank,
  );
}

export function makeMode(questionsPerLevel: number[]): GameMode {
  return {
    id: 'teste',
    name: 'Teste',
    description: 'Teste',
    questionsPerLevel,
    totalQuestions: questionsPerLevel.reduce((a, b) => a + b, 0),
  };
}

/** Deterministic PRNG (mulberry32) so random choices are reproducible in tests. */
export function seededRandom(seed = 42): RandomSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Service over an in-memory PostgreSQL (PGlite). Pass a shared `db` to avoid booting a new
 * database per test; otherwise a fresh one is created and the caller should close it.
 */
export async function makeService(shape?: BankShape, shared?: Database) {
  const db = shared ?? (await openDatabase());
  const repository = RoomRepository.create(db);
  const questionBank = makeBank(shape);
  const gameModes = makeModes(questionBank, shape?.questionsPerGame);
  const service = new RoomService({ repository, questionBank, gameModes, random: seededRandom() });
  return { db, repository, questionBank, gameModes, service };
}
