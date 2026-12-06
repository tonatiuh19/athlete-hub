/** Pure helpers for the sponsor editor rows (unit-tested). */

/** "marca.com" → "https://marca.com"; leaves empty / already-schemed values alone. */
export function normalizeWebsiteInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/** Shift pending logo files after removing row `removed`, so files stay with their sponsor. */
export function reindexPendingAfterRemoval(
  pending: Map<number, File>,
  removed: number,
): Map<number, File> {
  const next = new Map<number, File>();
  for (const [idx, file] of pending) {
    if (idx < removed) next.set(idx, file);
    else if (idx > removed) next.set(idx - 1, file);
  }
  return next;
}
