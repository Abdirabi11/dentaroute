/** What every channel provider returns. A provider-side rejection is an
 * `{ ok: false }` result; a missing configuration or network error is a
 * thrown `Error` — the router folds both into a `FAILED` ledger row and
 * falls through to the next channel. */
export type ProviderResult =
  | { ok: true; providerRef: string; costMinor?: number; costCurrency?: string }
  | { ok: false; reason: string };

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
}

/** Wazzup and Netgsm both want the international number as bare digits —
 * no leading `+`, spaces or punctuation. */
export function toBareDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}
