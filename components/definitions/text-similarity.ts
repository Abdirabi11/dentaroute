/**
 * Case-insensitive, whitespace-normalized Levenshtein distance — small and
 * dependency-free, since a single "does this look like a near-duplicate?"
 * check doesn't justify pulling in a fuzzy-matching library.
 */
function levenshteinDistance(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previousRow = Array.from({ length: b.length + 1 }, (_, j) => j);
  const currentRow = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    currentRow[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const substitutionCost = a[i - 1] === b[j - 1] ? 0 : 1;
      currentRow[j] = Math.min(
        currentRow[j - 1] + 1, // insertion
        previousRow[j] + 1, // deletion
        previousRow[j - 1] + substitutionCost, // substitution
      );
    }
    previousRow = [...currentRow];
  }

  return previousRow[b.length];
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Finds the closest existing label to `value`, for a definition create
 * form's "already exists?" warning. A normalized exact match always
 * counts; otherwise the Levenshtein distance must be within 20% of the
 * longer string's length (minimum 1) — close enough to catch a typo or
 * near-duplicate without flagging genuinely different short names against
 * each other. Returns the matched existing label (for the warning message)
 * or `null` if nothing is close.
 */
export function findSimilarLabel(value: string, existingLabels: string[]): string | null {
  const needle = normalize(value);
  if (!needle) return null;

  for (const label of existingLabels) {
    if (normalize(label) === needle) return label;
  }

  let closest: { label: string; distance: number } | null = null;
  for (const label of existingLabels) {
    const haystack = normalize(label);
    const distance = levenshteinDistance(needle, haystack);
    const threshold = Math.max(1, Math.floor(Math.max(needle.length, haystack.length) * 0.2));
    if (distance <= threshold && (!closest || distance < closest.distance)) {
      closest = { label, distance };
    }
  }

  return closest?.label ?? null;
}
