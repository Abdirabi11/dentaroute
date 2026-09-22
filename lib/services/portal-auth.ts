import crypto from "node:crypto";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 4.3, Step 2 — Patient Portal token lifecycle. A `PortalToken` is a
 * passwordless, expiring bearer credential (mailed/texted to a patient as a
 * link, `/portal/[token]`) — possessing the raw token string IS the auth,
 * so it's generated with `crypto.randomBytes`, never a sequential id or
 * anything derived from patient data. This module only manages the token
 * itself; it has no `clinicId` of its own to check against, so a caller
 * minting a token is responsible for having already verified `patientId`
 * belongs to the clinic issuing it.
 * ---------------------------------------------------------------------- */

const PORTAL_TOKEN_BYTES = 32; // 256 bits of entropy, hex-encoded below
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PortalTokenRecord {
  token: string;
  expiresAt: Date;
}

/**
 * Mints a new portal link for a patient. Doesn't revoke any of that
 * patient's other outstanding tokens — each link is independently valid
 * until its own expiry, same model a password-reset email typically uses,
 * not a single-active-session one.
 */
export async function createPortalToken(patientId: string, expiresInDays = 7): Promise<PortalTokenRecord> {
  const token = crypto.randomBytes(PORTAL_TOKEN_BYTES).toString("hex");
  const expiresAt = new Date(Date.now() + expiresInDays * DAY_MS);

  await prisma.portalToken.create({ data: { patientId, token, expiresAt } });
  return { token, expiresAt };
}

/**
 * Resolves a raw token string to the patient it grants access to, or
 * `null` if it doesn't exist or has already expired. Deliberately doesn't
 * also check `Patient.deletedAt` here — that's the caller's job (the
 * portal page's own patient fetch already excludes soft-deleted rows),
 * keeping this function's contract to exactly "is this token itself still
 * valid," not "is everything downstream of it still valid too."
 */
export async function verifyPortalToken(token: string): Promise<string | null> {
  const record = await prisma.portalToken.findUnique({
    where: { token },
    select: { patientId: true, expiresAt: true },
  });
  if (!record || record.expiresAt <= new Date()) return null;
  return record.patientId;
}
