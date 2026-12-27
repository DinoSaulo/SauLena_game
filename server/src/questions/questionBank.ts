import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { Level, Question, QuestionBank } from '../domain/types.js';
import { normalizeText } from './textSimilarity.js';

export const LEVEL_FILE_PATTERN = /^level-\d{2}\.json$/;

export const levelFileSchema = z.object({
  level: z.number().int().min(0),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  questions: z.array(
    z.object({
      id: z.string().regex(/^L\d+-\d{3,}$/, 'IDs devem seguir o formato L<nível>-<número>, ex.: L0-001'),
      text: z.string().trim().min(5),
    }),
  ),
});

export type LevelFile = z.infer<typeof levelFileSchema>;

export class QuestionBankError extends Error {
  constructor(readonly problems: string[]) {
    super(`Banco de perguntas inválido:\n- ${problems.join('\n- ')}`);
    this.name = 'QuestionBankError';
  }
}

export function levelFileName(level: number): string {
  return `level-${String(level).padStart(2, '0')}.json`;
}

/** Reads every `level-XX.json` file of a directory, without validating cross-file rules. */
export function readLevelFiles(directory: string): LevelFile[] {
  const files = readdirSync(directory).filter((f) => LEVEL_FILE_PATTERN.test(f)).sort();
  const problems: string[] = [];
  const levels: LevelFile[] = [];
  for (const file of files) {
    const raw: unknown = JSON.parse(readFileSync(path.join(directory, file), 'utf8'));
    const parsed = levelFileSchema.safeParse(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) problems.push(`${file} › ${issue.path.join('.')}: ${issue.message}`);
      continue;
    }
    levels.push(parsed.data);
  }
  if (problems.length > 0) throw new QuestionBankError(problems);
  return levels;
}

/** Checks the rules that make a set of levels playable. Returns a list of problems (empty = valid). */
export function validateLevels(levels: readonly LevelFile[]): string[] {
  const problems: string[] = [];
  if (levels.length === 0) problems.push('Nenhum nível encontrado.');

  const sorted = [...levels].sort((a, b) => a.level - b.level);
  sorted.forEach((level, index) => {
    if (level.level !== index) problems.push(`Os níveis devem ser contínuos a partir de 0; esperado ${index}, encontrado ${level.level}.`);
  });

  const seenIds = new Map<string, number>();
  const seenTexts = new Map<string, string>();
  for (const level of sorted) {
    if (level.questions.length === 0) problems.push(`Nível ${level.level}: não tem perguntas.`);
    for (const question of level.questions) {
      if (!question.id.startsWith(`L${level.level}-`)) {
        problems.push(`Nível ${level.level}: o ID ${question.id} deveria começar com L${level.level}-.`);
      }
      const previousLevel = seenIds.get(question.id);
      if (previousLevel !== undefined) problems.push(`ID duplicado: ${question.id}.`);
      seenIds.set(question.id, level.level);

      const normalized = normalizeText(question.text);
      const previousId = seenTexts.get(normalized);
      if (previousId) problems.push(`Texto duplicado: ${question.id} repete ${previousId}.`);
      seenTexts.set(normalized, question.id);
    }
  }
  return problems;
}

export function createQuestionBank(levelFiles: readonly LevelFile[]): QuestionBank {
  const problems = validateLevels(levelFiles);
  if (problems.length > 0) throw new QuestionBankError(problems);

  const levels: Level[] = [...levelFiles]
    .sort((a, b) => a.level - b.level)
    .map(({ level, title, description, questions }) => ({
      level,
      title,
      description,
      questions: questions.map((q) => ({ id: q.id, text: q.text })),
    }));
  const questionsById = new Map<string, Question>();
  for (const level of levels) for (const q of level.questions) questionsById.set(q.id, q);

  return {
    levels,
    maxLevel: levels.length - 1,
    getLevel(level: number): Level {
      const found = levels[level];
      if (!found) throw new Error(`Unknown level ${level}`);
      return found;
    },
    findQuestion: (id) => questionsById.get(id),
  };
}

export function loadQuestionBank(directory: string): QuestionBank {
  return createQuestionBank(readLevelFiles(directory));
}
