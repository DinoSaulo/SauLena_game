import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { createQuestionBank, QuestionBankError, readLevelFiles, validateLevels } from '../src/questions/questionBank.js';
import { findSimilarPairs, similarity } from '../src/questions/textSimilarity.js';
import { createGameModeCatalog, GameModesError, loadGameModes, validateGameModes } from '../src/questions/gameModes.js';
import { makeBank, makeLevelFiles } from './helpers.js';

describe('question bank validation', () => {
  it('accepts a well-formed bank and exposes totals', () => {
    const bank = createQuestionBank(makeLevelFiles({ levels: 3 }));
    expect(bank.maxLevel).toBe(2);
    expect(bank.findQuestion('L1-002')?.text).toContain('nível 1');
  });

  it('rejects gaps in the level sequence', () => {
    const files = makeLevelFiles({ levels: 3 }).filter((l) => l.level !== 1);
    expect(validateLevels(files).join()).toMatch(/contínuos/);
  });

  it('rejects levels without questions', () => {
    const files = makeLevelFiles({ levels: 1, questionsPerLevel: 0 });
    expect(() => createQuestionBank(files)).toThrow(QuestionBankError);
  });

  it('rejects duplicated ids and duplicated texts', () => {
    const files = makeLevelFiles({ levels: 2 });
    files[1]!.questions.push({ id: 'L1-001', text: files[0]!.questions[0]!.text.toUpperCase() });
    const problems = validateLevels(files).join('\n');
    expect(problems).toMatch(/ID duplicado: L1-001/);
    expect(problems).toMatch(/Texto duplicado/);
  });

  it('rejects ids that belong to another level', () => {
    const files = makeLevelFiles({ levels: 2 });
    files[0]!.questions[0]!.id = 'L1-999';
    expect(validateLevels(files).join()).toMatch(/deveria começar com L0-/);
  });
});

describe('game modes', () => {
  const bank = makeBank({ levels: 3, questionsPerLevel: 4 });
  const mode = (id: string, questionsPerLevel: number[]) => ({ id, name: id, description: id, questionsPerLevel });

  it('computes totals, finds modes and falls back to the default for unknown ids', () => {
    const catalog = createGameModeCatalog({ defaultMode: 'b', modes: [mode('a', [1, 1, 1]), mode('b', [2, 3, 4])] }, bank);
    expect(catalog.find('b')?.totalQuestions).toBe(9);
    expect(catalog.defaultMode.id).toBe('b');
    expect(catalog.resolve('removido').id).toBe('b');
    expect(catalog.find('removido')).toBeUndefined();
  });

  it('rejects modes that skip levels, need more questions than exist, or a missing default', () => {
    const problems = validateGameModes(
      { defaultMode: 'x', modes: [mode('a', [1, 1]), mode('b', [1, 5, 1]), mode('b', [1, 1, 1])] },
      bank,
    ).join('\n');
    expect(problems).toMatch(/Modo a: define 2 níveis, mas o banco tem 3/);
    expect(problems).toMatch(/Modo b: o nível 1 precisa de 5 perguntas, mas só tem 4/);
    expect(problems).toMatch(/Modo duplicado: b/);
    expect(problems).toMatch(/predefinido "x" não existe/);
    expect(() => createGameModeCatalog({ defaultMode: 'x', modes: [mode('a', [1, 1, 1])] }, bank)).toThrow(GameModesError);
  });
});

describe('shipped question bank (data/questions)', () => {
  const config = loadConfig();
  const levels = readLevelFiles(config.questionsDir);

  it('is structurally valid: levels 0-10, unique ids', () => {
    expect(validateLevels(levels)).toEqual([]);
    expect(levels.map((l) => l.level)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('ships the Rápido (18), Equilibrado (28) and Longo (56) modes, all playable', () => {
    const catalog = loadGameModes(config.gameModesFile, createQuestionBank(levels));
    expect(catalog.modes.map((m) => [m.id, m.name, m.totalQuestions])).toEqual([
      ['rapido', 'Rápido', 18],
      ['equilibrado', 'Equilibrado', 28],
      ['longo', 'Longo', 56],
    ]);
    expect(catalog.defaultMode.id).toBe('equilibrado');
    for (const m of catalog.modes) expect(m.questionsPerLevel.every((n) => n >= 1)).toBe(true);
  });

  it('has no near-duplicate questions across the whole bank', () => {
    const pairs = findSimilarPairs(
      levels.flatMap((l) => l.questions),
      0.6,
    );
    expect(pairs.map((p) => `${p.a.id} ~ ${p.b.id}`)).toEqual([]);
  });
});

describe('text similarity', () => {
  it('scores rephrasings as similar and different topics as different', () => {
    expect(similarity('Qual é a mania mais engraçada que tu tens?', 'Qual a tua mania mais engraçada?')).toBeGreaterThan(0.6);
    expect(similarity('Onde nos vês daqui a cinco anos?', 'Qual foi o nosso pior encontro?')).toBe(0);
  });

  it('lists near-duplicate pairs above a threshold', () => {
    const pairs = findSimilarPairs(
      [
        { id: 'a', text: 'Que comida comerias todos os dias?' },
        { id: 'b', text: 'Que comida comerias todos os dias sem enjoar?' },
        { id: 'c', text: 'Para onde viajaríamos se ganhássemos o Euromilhões?' },
      ],
      0.5,
    );
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.a.id).toBe('a');
  });
});
