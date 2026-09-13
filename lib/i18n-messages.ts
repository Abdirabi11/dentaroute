/**
 * Deep-merges `overrides` onto `base`, key by key, recursing into plain
 * nested objects (not arrays — an array value in `overrides` replaces the
 * corresponding array in `base` wholesale, it's never spliced together).
 *
 * Runtime half of the translation fallback: a locale's messages are always
 * merged onto the complete English set, so any message key genuinely
 * missing from that locale's JSON file still resolves to its English text
 * instead of a raw dotted key or a crash. The compile-time half — making a
 * missing key a `tsc` error in the first place — is `lib/i18n-key-check.ts`.
 */
export function deepMergeMessages<T extends Record<string, unknown>>(base: T, overrides: Partial<T>): T {
  const result: Record<string, unknown> = { ...base };

  for (const key of Object.keys(overrides)) {
    const overrideValue = overrides[key];
    const baseValue = base[key];

    if (isPlainObject(overrideValue) && isPlainObject(baseValue)) {
      result[key] = deepMergeMessages(baseValue, overrideValue);
    } else if (overrideValue !== undefined) {
      result[key] = overrideValue;
    }
  }

  return result as T;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
