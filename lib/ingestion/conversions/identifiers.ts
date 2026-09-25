import crypto from "node:crypto";

/* -------------------------------------------------------------------------
 * Shared identifier hashing for the Google / TikTok offline-conversion
 * builders. Both platforms match on SHA-256 of a normalized value: email
 * trimmed + lowercased, phone as E.164 (`+` and digits only).
 * ---------------------------------------------------------------------- */

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hashEmail(email: string | null | undefined): string | undefined {
  const normalized = email?.trim().toLowerCase();
  return normalized ? sha256Hex(normalized) : undefined;
}

/** Expects an international number; strips everything but digits and
 * prefixes `+`. Returns `undefined` for anything too short to be real. */
export function hashPhoneE164(phone: string | null | undefined): string | undefined {
  const digits = phone?.replace(/\D/g, "") ?? "";
  return digits.length >= 8 ? sha256Hex(`+${digits}`) : undefined;
}

/** The only lead fields a conversion builder may read — narrower than
 * `Lead`, so passing a full row (with treatment interest etc.) is safe by
 * construction. */
export interface ConversionSourceLead {
  id: string;
  phoneE164: string | null;
  email: string | null;
}
