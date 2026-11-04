// Duplicata provável por similaridade de Jaccard entre os tokens do relato
// novo e os de cada relato conhecido. Determinístico: mesma entrada, mesma
// saída, sem modelo no caminho.
import { tokens } from "./normalize.js";
import type { BugReport, DuplicateMatch, KnownReport } from "./schema.js";

export const DUPLICATE_THRESHOLD = 0.6;

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let intersection = 0;
  for (const t of a) if (b.has(t)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Dois relatos são parecidos quando os títulos se parecem ou quando o texto
 * inteiro se parece: duplicatas reais costumam ter o mesmo título e
 * descrições diferentes, e às vezes o contrário.
 */
export function similarity(a: Pick<KnownReport, "title" | "description">, b: Pick<KnownReport, "title" | "description">): number {
  const byTitle = jaccard(tokens(a.title), tokens(b.title));
  const byText = jaccard(tokens(`${a.title} ${a.description}`), tokens(`${b.title} ${b.description}`));
  return Math.max(byTitle, byText);
}

export function findDuplicate(
  report: Pick<BugReport, "title" | "description">,
  known: KnownReport[],
  threshold = DUPLICATE_THRESHOLD,
): DuplicateMatch | null {
  let best: DuplicateMatch | null = null;
  for (const candidate of known) {
    const score = similarity(report, candidate);
    if (score >= threshold && (best === null || score > best.similarity)) {
      best = { id: candidate.id, similarity: Math.round(score * 100) / 100 };
    }
  }
  return best;
}
