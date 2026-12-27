/**
 * Validates the question bank.
 *
 *   npm run questions:validate                 # structural checks + near-duplicate report
 *   npm run questions:validate -- --strict     # also fail on near-duplicates
 *   npm run questions:validate -- --threshold=0.5
 *
 * Structural problems (bad ids, gaps between levels, exact duplicates, not enough
 * questions per level) always fail. Near-duplicates are compared across the whole
 * bank, because a question must belong to exactly one level.
 */
import { loadConfig } from '../src/config.js';
import { readGameModesFile, validateGameModes } from '../src/questions/gameModes.js';
import { createQuestionBank, readLevelFiles, validateLevels } from '../src/questions/questionBank.js';
import { findSimilarPairs } from '../src/questions/textSimilarity.js';

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const threshold = Number(args.find((a) => a.startsWith('--threshold='))?.split('=')[1] ?? 0.6);

const { questionsDir, gameModesFile } = loadConfig();
const levels = readLevelFiles(questionsDir);
const problems = validateLevels(levels);

for (const level of levels) {
  console.log(
    `Nível ${String(level.level).padStart(2)} · ${level.title.padEnd(32)} ${String(level.questions.length).padStart(4)} perguntas`,
  );
}
const total = levels.reduce((sum, l) => sum + l.questions.length, 0);
console.log(`Total: ${total} perguntas em ${levels.length} níveis\n`);

if (problems.length === 0) {
  const modesFile = readGameModesFile(gameModesFile);
  problems.push(...validateGameModes(modesFile, createQuestionBank(levels)));
  console.log('Modos de jogo (perguntas por nível → total):');
  for (const mode of modesFile.modes) {
    const sum = mode.questionsPerLevel.reduce((a, b) => a + b, 0);
    const marker = mode.id === modesFile.defaultMode ? ' (predefinido)' : '';
    console.log(`  ${mode.name.padEnd(12)} [${mode.questionsPerLevel.join(', ')}] → ${sum}${marker}`);
  }
  console.log();
}

const similar = findSimilarPairs(
  levels.flatMap((l) => l.questions),
  threshold,
);

if (similar.length > 0) {
  console.log(`Perguntas parecidas (similaridade >= ${threshold}):`);
  for (const pair of similar) {
    console.log(`  ${pair.score.toFixed(2)}  ${pair.a.id}: ${pair.a.text}`);
    console.log(`        ${pair.b.id}: ${pair.b.text}`);
  }
  console.log();
}

if (problems.length > 0) {
  console.error(`Erros:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
if (strict && similar.length > 0) {
  console.error(`${similar.length} par(es) de perguntas parecidas (modo --strict).`);
  process.exit(1);
}
console.log('Banco de perguntas válido.');
