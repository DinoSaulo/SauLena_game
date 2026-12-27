import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { GAME_MODE_ID_PATTERN, type GameModeInfo } from '@saulena/shared';
import type { GameMode, GameModeCatalog, QuestionBank } from '../domain/types.js';

export const gameModesFileSchema = z.object({
  defaultMode: z.string(),
  modes: z
    .array(
      z.object({
        id: z.string().regex(GAME_MODE_ID_PATTERN, 'IDs de modo: letras minúsculas, números e hífens'),
        name: z.string().trim().min(1),
        description: z.string().trim().min(1),
        questionsPerLevel: z.array(z.number().int().min(1, 'cada nível precisa de pelo menos 1 pergunta')),
      }),
    )
    .min(1),
});

export type GameModesFile = z.infer<typeof gameModesFileSchema>;

export class GameModesError extends Error {
  constructor(readonly problems: string[]) {
    super(`Modos de jogo inválidos:\n- ${problems.join('\n- ')}`);
    this.name = 'GameModesError';
  }
}

/**
 * Checks that every mode can actually be played with this question bank:
 * one quota per level (so no level is skipped) and enough questions in each level.
 */
export function validateGameModes(file: GameModesFile, bank: QuestionBank): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const mode of file.modes) {
    if (ids.has(mode.id)) problems.push(`Modo duplicado: ${mode.id}.`);
    ids.add(mode.id);
    if (mode.questionsPerLevel.length !== bank.levels.length) {
      problems.push(
        `Modo ${mode.id}: define ${mode.questionsPerLevel.length} níveis, mas o banco tem ${bank.levels.length}.`,
      );
    }
    mode.questionsPerLevel.forEach((quota, level) => {
      const available = bank.levels[level]?.questions.length ?? 0;
      if (quota > available) {
        problems.push(`Modo ${mode.id}: o nível ${level} precisa de ${quota} perguntas, mas só tem ${available}.`);
      }
    });
  }
  if (!ids.has(file.defaultMode)) problems.push(`O modo predefinido "${file.defaultMode}" não existe.`);
  return problems;
}

export function createGameModeCatalog(file: GameModesFile, bank: QuestionBank): GameModeCatalog {
  const problems = validateGameModes(file, bank);
  if (problems.length > 0) throw new GameModesError(problems);

  const modes: GameMode[] = file.modes.map((m) => ({
    ...m,
    totalQuestions: m.questionsPerLevel.reduce((sum, n) => sum + n, 0),
  }));
  const byId = new Map(modes.map((m) => [m.id, m]));
  const defaultMode = byId.get(file.defaultMode)!;

  return {
    modes,
    defaultMode,
    find: (id) => byId.get(id),
    // A room keeps working even if its mode is later removed from the configuration.
    resolve: (id) => (id ? byId.get(id) : undefined) ?? defaultMode,
  };
}

export function readGameModesFile(filePath: string): GameModesFile {
  const parsed = gameModesFileSchema.safeParse(JSON.parse(readFileSync(filePath, 'utf8')));
  if (!parsed.success) {
    throw new GameModesError(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  return parsed.data;
}

export function loadGameModes(filePath: string, bank: QuestionBank): GameModeCatalog {
  return createGameModeCatalog(readGameModesFile(filePath), bank);
}

export function toGameModeInfo({ id, name, description, totalQuestions }: GameMode): GameModeInfo {
  return { id, name, description, totalQuestions };
}
