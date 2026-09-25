/** What every channel provider returns. A provider-side rejection is an
 * `{ ok: false }` result and a missing configuration a thrown `Error` —
 * the router records either as `FAILED` and falls through to the next
 * channel. An `AmbiguousSendError` is also recorded as `FAILED`, but stops
 * the chain (see below). */
export type ProviderResult =
  | { ok: true; providerRef: string; costMinor?: number; costCurrency?: string }
  | { ok: false; reason: string };

/** A send whose outcome is unknown — the request may have reached the
 * provider (a dropped connection, a timeout mid-response). The router
 * stops the fallback chain on this rather than risk delivering the same
 * message twice on two channels. */
export class AmbiguousSendError extends Error {}

/** `fetch`, but a network-level failure — where the provider may or may not
 * have received the request — surfaces as `AmbiguousSendError`. */
export async function sendRequest(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    throw new AmbiguousSendError(`Network error, delivery unknown: ${err instanceof Error ? err.message : String(err)}`);
  }
}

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
