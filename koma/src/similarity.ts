/** Words carrying no meaning for matching (mirrors `koma-core::similar`). */
const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "into", "when", "then", "than", "are",
  "was", "not", "but", "all", "any", "can", "has", "have", "its", "our", "you", "your",
])

/** Lowercase meaningful words (three characters or more, no stop words), without repeats. */
export function meaningfulWords(text: string): string[] {
  const seen = new Set<string>()
  const words: string[] = []
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if ([...raw].length >= 3 && !STOP_WORDS.has(raw) && !seen.has(raw)) {
      seen.add(raw)
      words.push(raw)
    }
  }
  return words
}

/** Share of the query's title words found in the candidate's title (prefix match both ways). */
export function titleOverlap(queryWords: ReadonlyArray<string>, candidateTitle: string): number {
  if (queryWords.length === 0) {
    return 0
  }
  const candidate = meaningfulWords(candidateTitle)
  const shared = queryWords.filter((q) =>
    candidate.some((c) => c.startsWith(q) || q.startsWith(c)),
  ).length
  return shared / queryWords.length
}

/** Minimum overlap for a suggestion. */
export const MIN_SIMILARITY = 0.5

/** Waits for typing to pause before looking up similar tasks. */
export const SIMILAR_LOOKUP_DELAY_MS = 350
