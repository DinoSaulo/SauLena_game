/**
 * Expands the question bank with AI-generated questions (offline, never during a game).
 *
 *   npm run questions:generate -- --level=3 --count=40
 *   npm run questions:generate -- --level=3 --count=40 --dry-run
 *   npm run questions:generate -- --all --count=20
 *
 * Requires Anthropic credentials (ANTHROPIC_API_KEY or an `ant auth login` profile).
 * Every candidate is checked against the WHOLE bank: exact duplicates and
 * near-duplicates (lexical similarity >= --threshold, default 0.6) are dropped,
 * so each question belongs to exactly one level. Review the diff before committing.
 */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { loadConfig } from '../src/config.js';
import { levelFileName, readLevelFiles, validateLevels, type LevelFile } from '../src/questions/questionBank.js';
import { normalizeText, similarity } from '../src/questions/textSimilarity.js';

const MODEL = 'claude-opus-5-5';

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const count = Number(arg('count') ?? 30);
const threshold = Number(arg('threshold') ?? 0.6);
const dryRun = flag('dry-run');

const GenerationSchema = z.object({
  questions: z.array(z.string()).describe('Perguntas novas, uma por item, em português europeu.'),
});

const SYSTEM_PROMPT = `Escreves perguntas para um jogo de conversa para casais. Uma pessoa lê a pergunta em voz alta e a outra responde verbalmente.

O jogo tem 11 níveis (0 a 10) que vão do riso à intimidade profunda. Cada pergunta pertence a um único nível e deve ter a profundidade emocional daquele nível — nem mais leve, nem mais intensa.

Regras de escrita:
- Português europeu (de Portugal), tom natural e próximo de como um casal conversa: trata o parceiro por "tu" (ex.: "O que achas…?", "a tua", "contigo") e fala do casal como "nós". Nunca uses "você" nem construções do português do Brasil (gerúndio como "estou fazendo", "a gente", "celular", "time").
- Linguagem neutra em género: evita adjetivos flexionados que se refiram a "eu" ou "tu" (por exemplo, prefere "sentiste orgulho" a "ficaste orgulhoso").
- Perguntas abertas, específicas e com um ângulo interessante; nada genérico como "Amas-me?".
- Não induzas a resposta nem pressuponhas factos (ex.: não assumas filhos, casamento ou viver juntos como certos).
- Varia temas, estruturas e perspetivas; nada de reformular perguntas já existentes.
- Uma pergunta por item, terminando com "?", com no máximo ~25 palavras.`;

function buildPrompt(target: LevelFile, all: LevelFile[], howMany: number): string {
  const levelOverview = all.map((l) => `Nível ${l.level} — ${l.title}: ${l.description}`).join('\n');
  const existing = target.questions.map((q) => `- ${q.text}`).join('\n');
  return `Níveis do jogo:
${levelOverview}

Escreve ${howMany} perguntas NOVAS para o nível ${target.level} — ${target.title}.
Descrição do nível: ${target.description}

Perguntas que já existem neste nível (não repitas nem reformules):
${existing}`;
}

interface Candidate {
  text: string;
  reason?: string;
}

/** Keeps candidates that are well-formed and not (near-)duplicates of the bank or each other. */
function filterCandidates(raw: string[], bank: LevelFile[]): { accepted: string[]; rejected: Candidate[] } {
  const known = bank.flatMap((l) => l.questions.map((q) => q.text));
  const knownNormalized = new Set(known.map(normalizeText));
  const accepted: string[] = [];
  const rejected: Candidate[] = [];

  for (const candidate of raw.map((t) => t.trim().replace(/\s+/g, ' '))) {
    if (candidate.length < 10 || !candidate.endsWith('?')) {
      rejected.push({ text: candidate, reason: 'formato' });
      continue;
    }
    if (knownNormalized.has(normalizeText(candidate))) {
      rejected.push({ text: candidate, reason: 'duplicada' });
      continue;
    }
    const closest = [...known, ...accepted].find((existing) => similarity(existing, candidate) >= threshold);
    if (closest) {
      rejected.push({ text: candidate, reason: `parecida com "${closest}"` });
      continue;
    }
    accepted.push(candidate);
    knownNormalized.add(normalizeText(candidate));
  }
  return { accepted, rejected };
}

async function generateForLevel(client: Anthropic, levels: LevelFile[], target: LevelFile, questionsDir: string) {
  console.log(`\nNível ${target.level} (${target.title}): a pedir ${count} perguntas ao ${MODEL}...`);

  let response;
  try {
    response = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'high', format: zodOutputFormat(GenerationSchema) },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildPrompt(target, levels, count) }],
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new Error('Credenciais da Anthropic inválidas ou ausentes (define ANTHROPIC_API_KEY ou usa `ant auth login`).');
    }
    if (error instanceof Anthropic.RateLimitError) throw new Error('Limite de pedidos atingido; tenta mais tarde.');
    throw error;
  }

  if (response.stop_reason === 'refusal') {
    console.warn(`  Pedido recusado (${response.stop_details?.category ?? 'sem categoria'}); nível ignorado.`);
    return;
  }
  if (response.stop_reason === 'max_tokens') console.warn('  Resposta truncada por max_tokens; reduz --count.');
  const generated = response.parsed_output?.questions ?? [];

  const { accepted, rejected } = filterCandidates(generated, levels);
  for (const r of rejected) console.log(`  ✗ ${r.text}  (${r.reason})`);
  for (const text of accepted) console.log(`  ✓ ${text}`);
  console.log(`  ${accepted.length} aceitas, ${rejected.length} descartadas.`);

  if (dryRun || accepted.length === 0) return;

  const lastNumber = Math.max(0, ...target.questions.map((q) => Number(q.id.split('-')[1])));
  accepted.forEach((text, i) => {
    target.questions.push({ id: `L${target.level}-${String(lastNumber + i + 1).padStart(3, '0')}`, text });
  });

  const problems = validateLevels(levels);
  if (problems.length > 0) throw new Error(`O resultado ficaria inválido:\n- ${problems.join('\n- ')}`);
  writeFileSync(path.join(questionsDir, levelFileName(target.level)), `${JSON.stringify(target, null, 2)}\n`);
  console.log(`  Guardado em ${levelFileName(target.level)}.`);
}

async function main() {
  const { questionsDir } = loadConfig();
  const levels = readLevelFiles(questionsDir);
  const levelArg = arg('level');
  const targets = flag('all') ? levels : levels.filter((l) => String(l.level) === levelArg);
  if (targets.length === 0 || !Number.isInteger(count) || count < 1) {
    console.error('Utilização: npm run questions:generate -- --level=<0-10>|--all [--count=30] [--threshold=0.6] [--dry-run]');
    process.exit(1);
  }

  const client = new Anthropic();
  for (const target of targets) await generateForLevel(client, levels, target, questionsDir);
  if (dryRun) console.log('\n--dry-run: nenhum ficheiro foi alterado.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
