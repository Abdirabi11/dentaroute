/* -------------------------------------------------------------------------
 * Pure `{{placeholder}}` helpers for message templates, kept free of any
 * server import so both the template service (save-time validation) and
 * the admin UI (live preview of detected variables) share one definition.
 * ---------------------------------------------------------------------- */

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/** Every distinct `{{token}}` in `text`, in first-use order. */
export function extractPlaceholders(text: string): string[] {
  const seen = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER)) seen.add(match[1]);
  return [...seen];
}

export interface PlaceholderMismatch {
  undeclared: string[];
  unused: string[];
  duplicates: string[];
}

/** Compares declared `variables` with the tokens actually used across a
 * variant's header/body/footer. `null` when they match exactly. */
export function findPlaceholderMismatch(parts: { body: string; header?: string | null; footer?: string | null }, variables: string[]): PlaceholderMismatch | null {
  const used = new Set(extractPlaceholders([parts.header ?? "", parts.body, parts.footer ?? ""].join("\n")));
  const declared = new Set(variables);
  const duplicates = variables.filter((variable, i) => variables.indexOf(variable) !== i);
  const undeclared = [...used].filter((token) => !declared.has(token));
  const unused = [...declared].filter((variable) => !used.has(variable));
  return undeclared.length || unused.length || duplicates.length ? { undeclared, unused, duplicates } : null;
}
