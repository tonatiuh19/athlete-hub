/** Lowercase, strip accents and translation tags (`<signup>…</signup>`) for matching. */
export function normalizeFaqText(value: string): string {
  return value
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Keys whose searchable text contains every word of the query (accent-insensitive),
 * ranked so question-title matches come first.
 */
export function searchFaqItems<K extends string>(
  items: { key: K; question: string; body: string }[],
  query: string,
): K[] {
  const words = normalizeFaqText(query).split(" ").filter((w) => w.length > 1);
  if (words.length === 0) return [];
  return items
    .map((item) => {
      const question = normalizeFaqText(item.question);
      const haystack = `${question} ${normalizeFaqText(item.body)}`;
      if (!words.every((w) => haystack.includes(w))) return null;
      const score = words.filter((w) => question.includes(w)).length;
      return { key: item.key, score };
    })
    .filter((x): x is { key: K; score: number } => x !== null)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.key);
}
