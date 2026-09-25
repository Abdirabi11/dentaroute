import crypto from "node:crypto";
import type { PortalTokenChallenge, PortalTokenPurpose } from "@prisma/client";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 4.3 / 4.4 — Patient Portal token lifecycle. A `PortalToken` is a
 * passwordless, expiring bearer credential (mailed/texted to a patient as a
 * link, `/portal/[token]`) — possessing the raw token string IS the auth,
 * so it's generated with `crypto.randomBytes`, never a sequential id or
 * anything derived from patient data. This module only manages the token
 * (and, since Task 4.4, the challenge/session layer on top of it); it has
 * no `clinicId` of its own to check against, so a caller minting a token is
 * responsible for having already verified `patientId` belongs to the
 * clinic issuing it.
 * ---------------------------------------------------------------------- */

const PORTAL_TOKEN_BYTES = 32; // 256 bits of entropy, hex-encoded below
const DAY_MS = 24 * 60 * 60 * 1000;
const PORTAL_SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes — a re-auth gate, not a long-lived login

// `NEXTAUTH_SECRET` is already an app-wide fail-fast requirement (lib/env.ts,
// a side effect of importing lib/db.ts — which every server code path,
// this one included, already transitively imports) — guaranteed present by
// the time any of this file's functions run, so no local `requireEnv`
// re-check is needed the way a feature-specific secret (PATIENT_MEDIA_BUCKET,
// META_APP_SECRET) requires elsewhere in this app.
/** What's stored in `PortalToken.tokenHash` — the raw token only ever lives
 * in the link itself. SHA-256 is enough (no salt/KDF): the input is 256
 * random bits, not a guessable secret. */
function hashPortalToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function hashChallengeValue(normalizedValue: string): string {
  return crypto.createHmac("sha256", process.env.NEXTAUTH_SECRET!).update(normalizedValue).digest("hex");
}

/**
 * Turns a raw challenge answer (however the caller/patient typed it) into
 * the canonical string that gets hashed — used identically at token
 * creation (from the patient's own stored `Patient.birthDate`/`passportNo`)
 * and at verification (from the patient's typed answer), so the two sides
 * can only ever agree if the underlying value actually matches. Returns
 * `null` for an answer that doesn't even have the right shape (never
 * hashed — a shape mismatch is rejected before it reaches `hashChallengeValue`
 * at all).
 */
function normalizeChallengeAnswer(challenge: PortalTokenChallenge, raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (challenge === "BIRTHDATE") {
    // Always `YYYY-MM-DD` — an HTML `<input type="date">`'s own value
    // format, and (via `formatBirthDateForChallenge` below) the same
    // format `Patient.birthDate` is rendered into at token-creation time.
    // Never round-tripped through a `Date` object here, which would risk
    // a timezone-driven off-by-one against the stored value.
    return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
  }

  if (challenge === "PASSPORT_LAST4") {
    const normalized = trimmed.toUpperCase();
    return normalized.length >= 4 ? normalized.slice(-4) : null;
  }

  return null;
}

function formatBirthDateForChallenge(birthDate: Date): string {
  return birthDate.toISOString().slice(0, 10);
}

export interface PortalTokenRecord {
  token: string;
  expiresAt: Date;
}

export interface CreatePortalTokenOptions {
  expiresInDays?: number;
  purpose?: PortalTokenPurpose;
  challenge?: PortalTokenChallenge;
}

/**
 * Mints a new portal link for a patient. Doesn't revoke any of that
 * patient's other outstanding tokens — each link is independently valid
 * until its own expiry, same model a password-reset email typically uses,
 * not a single-active-session one.
 *
 * Plan review always requires the second factor: a `PLAN_REVIEW`/`BOTH`
 * token with `challenge: "NONE"` is refused outright. Only the raw token is
 * returned (to build the link); only its hash is stored.
 *
 * When `challenge` isn't `"NONE"`, reads the patient's own stored
 * `birthDate`/`passportNo` to compute `challengeHash` right here, at
 * mint time — never accepts a caller-supplied hash, and throws if the
 * patient's record doesn't actually have the data this challenge type
 * needs (an agent can't gate a link on a passport number the patient
 * record has never had filled in).
 */
export async function createPortalToken(patientId: string, options: CreatePortalTokenOptions = {}): Promise<PortalTokenRecord> {
  const { expiresInDays = 7, purpose = "QUESTIONNAIRE", challenge = "NONE" } = options;
  if (purpose !== "QUESTIONNAIRE" && challenge === "NONE") {
    throw new Error("A plan-review portal link requires a verification challenge.");
  }

  let challengeHash: string | undefined;
  if (challenge !== "NONE") {
    const patient = await prisma.patient.findUnique({
      where: { id: patientId },
      select: { birthDate: true, passportNo: true },
    });
    if (!patient) throw new Error("Patient not found");

    const sourceValue = challenge === "BIRTHDATE" ? (patient.birthDate ? formatBirthDateForChallenge(patient.birthDate) : null) : patient.passportNo;
    const normalized = sourceValue ? normalizeChallengeAnswer(challenge, sourceValue) : null;
    if (!normalized) {
      throw new Error(
        challenge === "BIRTHDATE"
          ? "This patient has no birth date on file — cannot use a birth-date challenge."
          : "This patient has no passport number on file — cannot use a passport challenge.",
      );
    }
    challengeHash = hashChallengeValue(normalized);
  }

  const token = crypto.randomBytes(PORTAL_TOKEN_BYTES).toString("hex");
  const expiresAt = new Date(Date.now() + expiresInDays * DAY_MS);

  await prisma.portalToken.create({ data: { patientId, tokenHash: hashPortalToken(token), expiresAt, purpose, challenge, challengeHash } });
  return { token, expiresAt };
}

export interface VerifiedPortalToken {
  tokenId: string;
  patientId: string;
  purpose: PortalTokenPurpose;
  challenge: PortalTokenChallenge;
}

/**
 * Resolves a raw token string, or `null` if it doesn't exist or has
 * already expired. Deliberately doesn't also check `Patient.deletedAt`
 * here — that's the caller's job (the portal page's own patient fetch
 * already excludes soft-deleted rows), keeping this function's contract
 * to exactly "is this token itself still valid," not "is everything
 * downstream of it still valid too."
 */
export async function verifyPortalToken(token: string): Promise<VerifiedPortalToken | null> {
  const record = await prisma.portalToken.findUnique({
    where: { tokenHash: hashPortalToken(token) },
    select: { id: true, patientId: true, expiresAt: true, purpose: true, challenge: true },
  });
  if (!record || record.expiresAt <= new Date()) return null;
  return { tokenId: record.id, patientId: record.patientId, purpose: record.purpose, challenge: record.challenge };
}

export interface PortalChallengeContext {
  ipHash: string;
  userAgent: string | null;
}

export interface PortalSessionResult {
  sessionId: string;
  expiresAt: Date;
}

/**
 * Task 4.4 — verifies a patient's typed answer against their token's own
 * `challengeHash` and, on success, opens a `PortalSession` scoped to this
 * one token. `usedCount` is incremented on *every* attempt before the
 * comparison even runs — a brute-force loop that aborts on failure (rather
 * than letting this function's own throw stop it) must still burn down its
 * attempt budget — and a correct answer then gives its attempt back, so
 * the counter measures wrong answers only: `maxUses` (10) wrong answers
 * lock the token permanently, while a patient who re-verifies after their
 * 30-minute session lapses is never locked out for answering correctly.
 * Comparison is constant-time (`crypto.timingSafeEqual`), same discipline
 * `metaAdapter.verify`'s own HMAC check already applies elsewhere in this
 * app — a challenge hash is exactly as vulnerable to a timing side-channel
 * as a webhook signature is.
 */
export async function verifyPortalChallengeAnswer(tokenId: string, answer: string, context: PortalChallengeContext): Promise<PortalSessionResult> {
  // The attempt counter has to commit *independently* of whether this
  // specific answer turns out to be right or wrong: a `prisma.$transaction`
  // callback that later throws rolls back everything it did, increment
  // included — confirmed the hard way (a manual end-to-end test showed
  // `usedCount` staying at 0 forever, because every wrong-answer path's own
  // throw was silently undoing it). So this is its own transaction, which
  // only ever throws for a reason that means nothing was written anyway
  // (expired / no challenge / already locked out) — reading and
  // incrementing together still closes the same-instant race two
  // concurrent guesses could otherwise slip through.
  const tokenRow = await prisma.$transaction(async (tx) => {
    const row = await tx.portalToken.findUnique({ where: { id: tokenId } });
    if (!row || row.expiresAt <= new Date()) throw new Error("This link has expired or is no longer valid.");
    if (row.challenge === "NONE" || !row.challengeHash) throw new Error("This link does not require verification.");
    if (row.usedCount >= row.maxUses) throw new Error("Too many attempts. Please request a new link.");

    await tx.portalToken.update({ where: { id: tokenId }, data: { usedCount: { increment: 1 } } });
    return row;
  });

  // Comparison happens outside that transaction — a wrong answer's throw
  // from here must never touch the increment already committed above.
  const normalized = normalizeChallengeAnswer(tokenRow.challenge, answer);
  if (!normalized) throw new Error("That doesn't match our records. Please try again.");

  const providedHash = hashChallengeValue(normalized);
  const expectedBuf = Buffer.from(tokenRow.challengeHash!, "hex");
  const providedBuf = Buffer.from(providedHash, "hex");
  const isMatch = expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);
  if (!isMatch) throw new Error("That doesn't match our records. Please try again.");

  // A correct answer returns the attempt it was charged above.
  await prisma.portalToken.update({ where: { id: tokenId }, data: { usedCount: { decrement: 1 } } });

  const session = await prisma.portalSession.create({
    data: {
      portalTokenId: tokenId,
      patientId: tokenRow.patientId,
      ipHash: context.ipHash,
      userAgent: context.userAgent ?? undefined,
      expiresAt: new Date(Date.now() + PORTAL_SESSION_TTL_MS),
    },
  });

  return { sessionId: session.id, expiresAt: session.expiresAt };
}

/**
 * Re-validates an existing session against the *current* request's token —
 * called both by the portal page itself (deciding whether to show the
 * challenge gate or the plan list) and by `submitPlanDecision`
 * (lib/services/portal.ts, deciding whether to allow the write). Checks
 * more than "does this session id exist": it must belong to *this*
 * `tokenId` and *this* `patientId`, or a session cookie left over from
 * browsing a different patient's portal link on the same device must never
 * grant access here.
 */
export async function getValidPortalSession(sessionId: string, tokenId: string, patientId: string): Promise<boolean> {
  const session = await prisma.portalSession.findUnique({
    where: { id: sessionId },
    select: { portalTokenId: true, patientId: true, expiresAt: true },
  });
  if (!session) return false;
  return session.portalTokenId === tokenId && session.patientId === patientId && session.expiresAt > new Date();
}
