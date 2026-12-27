/**
 * Helpers used to keep the question bank free of duplicates and near-duplicates.
 * The comparison is lexical (normalised word sets), which catches rephrasings such as
 * "Qual é a tua mania mais engraçada?" vs "Qual a mania mais engraçada que tu tens?".
 */

const STOPWORDS = new Set([
  'a', 'o', 'as', 'os', 'um', 'uma', 'uns', 'umas', 'de', 'da', 'do', 'das', 'dos', 'e', 'é',
  'em', 'no', 'na', 'nos', 'nas', 'que', 'qual', 'quais', 'se', 'pra', 'para', 'por', 'com',
  'você', 'voce', 'tu', 'teu', 'tua', 'teus', 'tuas', 'contigo', 'comigo', 'vos', 'vosso', 'vossa',
  'eu', 'me', 'te', 'mim', 'ti', 'gente', 'nós', 'nos', 'nossa', 'nosso',
  'nossas', 'nossos', 'sua', 'seu', 'suas', 'seus', 'minha', 'meu', 'mais', 'ao', 'à', 'já',
  'foi', 'ser', 'ter', 'tem', 'isso', 'esse', 'essa', 'como', 'quando', 'onde', 'outro', 'outra',
]);

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NORMALIZED_STOPWORDS = new Set([...STOPWORDS].map(normalizeText));

export function contentWords(text: string): Set<string> {
  return new Set(
    normalizeText(text)
      .split(' ')
      .filter((word) => word.length > 2 && !NORMALIZED_STOPWORDS.has(word)),
  );
}

/** Jaccard similarity between the content words of two texts, in [0, 1]. */
export function similarity(a: string, b: string): number {
  const wordsA = contentWords(a);
  const wordsB = contentWords(b);
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let shared = 0;
  for (const word of wordsA) if (wordsB.has(word)) shared++;
  return shared / (wordsA.size + wordsB.size - shared);
}

export interface SimilarPair {
  a: { id: string; text: string };
  b: { id: string; text: string };
  score: number;
}

export function findSimilarPairs(
  questions: ReadonlyArray<{ id: string; text: string }>,
  threshold: number,
): SimilarPair[] {
  const words = questions.map((q) => contentWords(q.text));
  const pairs: SimilarPair[] = [];
  for (let i = 0; i < questions.length; i++) {
    for (let j = i + 1; j < questions.length; j++) {
      const wordsA = words[i]!;
      const wordsB = words[j]!;
      if (wordsA.size === 0 || wordsB.size === 0) continue;
      let shared = 0;
      for (const word of wordsA) if (wordsB.has(word)) shared++;
      const score = shared / (wordsA.size + wordsB.size - shared);
      if (score >= threshold) pairs.push({ a: questions[i]!, b: questions[j]!, score });
    }
  }
  return pairs.sort((x, y) => y.score - x.score);
}
