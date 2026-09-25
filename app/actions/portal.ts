"use server";

import crypto from "node:crypto";
import { z, type ZodType } from "zod";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction, type SafeActionResult } from "@/lib/safe-action";
import {
  createPortalToken,
  verifyPortalToken,
  verifyPortalChallengeAnswer,
  getValidPortalSession,
  type VerifiedPortalToken,
} from "@/lib/services/portal-auth";
import { submitPortalMedicalAnswers, type PortalMedicalAnswerInput } from "@/lib/services/patients";
import { submitPlanDecision as submitPlanDecisionService } from "@/lib/services/portal";

/* -------------------------------------------------------------------------
 * Task 4.4 — lets a signed-in clinic member generate a Patient Portal link
 * to hand a patient (e.g. paste into WhatsApp via `ChatInput`).
 * `requireSessionUser` only, same day-to-day-agent-action boundary
 * `sendOutboundMessage` (app/actions/messages.ts) already uses — any
 * clinic member who can message a patient can also send them their own
 * portal link. `createPortalToken` (lib/services/portal-auth.ts) has no
 * `clinicId` of its own to check against — it documents that the caller
 * must verify ownership first, which is exactly this action's own job
 * before it ever mints a token.
 *
 * Plan review always requires the second factor (plan-phase4.md acceptance
 * criteria), so the link is gated on the patient's birth date, or their
 * passport's last 4 when no birth date is on file. A patient with neither
 * gets a questionnaire-only link — `planReview: false` in the result lets
 * the agent know the patient won't see their plan through it.
 * ---------------------------------------------------------------------- */

const generatePortalLinkSchema = z.object({ patientId: z.string().min(1) });

export interface GeneratePortalLinkResult {
  url: string;
  expiresAt: string;
  /** False when the patient has no birth date or passport on file — the
   * link then covers the questionnaire only, never plan review. */
  planReview: boolean;
}

export const generatePortalLink = createSafeAction(generatePortalLinkSchema, requireSessionUser, async ({ patientId }, user) => {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { clinicId: true, deletedAt: true, birthDate: true, passportNo: true },
  });
  if (!patient || patient.clinicId !== user.clinicId || patient.deletedAt) {
    throw new Error("Patient not found");
  }

  const challenge = patient.birthDate ? "BIRTHDATE" : patient.passportNo && patient.passportNo.trim().length >= 4 ? "PASSPORT_LAST4" : null;
  const { token, expiresAt } = await createPortalToken(
    patientId,
    challenge ? { purpose: "BOTH", challenge } : { purpose: "QUESTIONNAIRE", challenge: "NONE" },
  );

  // `routing.localePrefix: "never"` (lib/i18n.ts) means the portal page's
  // real URL is never locale-prefixed, even though the route file lives
  // under `app/[locale]/portal/[token]/page.tsx` — same reasoning every
  // other `Link`/`redirect` in this app already relies on. `NEXT_PUBLIC_APP_URL`
  // isn't configured in this deployment yet, so this currently returns the
  // relative path; once it's set, the same code returns a full absolute
  // URL with no other change needed.
  const path = `/portal/${token}`;
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  const url: GeneratePortalLinkResult["url"] = baseUrl ? `${baseUrl}${path}` : path;

  return { url, expiresAt: expiresAt.toISOString(), planReview: challenge !== null } satisfies GeneratePortalLinkResult;
});

/* -------------------------------------------------------------------------
 * Task 4.3/4.4 — the actions the portal page itself calls, from
 * `/portal/[token]` with no CRM session at all. Deliberately NOT built on
 * `createSafeAction` (lib/safe-action.ts) despite every other action in
 * this app using it: that wrapper's `authFn` slot is typed
 * `() => Promise<SessionUser>` — it exists to gate a *cookie-authenticated*
 * caller, and a portal request has no session to check at all. Here, the
 * token IS the auth, and it travels as part of the payload (`parsed.token`),
 * not as a cookie `authFn` could read before the schema is even parsed —
 * so verification has to happen *after* parsing, the reverse of
 * `createSafeAction`'s own "auth before shape" order, for exactly that
 * reason. `createPortalSafeAction` mirrors `createSafeAction`'s contract as
 * closely as that difference allows: same `SafeActionResult<TOutput>`
 * return shape, same "never throw, always resolve to a discriminated
 * result" guarantee, so every call site (`PortalMedicalForm`,
 * `PortalChallengeAuth`, `PortalOfferList`) uses the identical `"error" in
 * result` pattern the rest of this app's client code already relies on.
 * ---------------------------------------------------------------------- */

function createPortalSafeAction<TInput extends { token: string }, TOutput>(
  schema: ZodType<TInput>,
  handler: (input: TInput, verified: VerifiedPortalToken) => Promise<TOutput>,
) {
  return async (rawInput: TInput): Promise<SafeActionResult<TOutput>> => {
    try {
      const parsed = schema.safeParse(rawInput);
      if (!parsed.success) {
        return { error: "Invalid input", fieldErrors: parsed.error.flatten().fieldErrors };
      }

      const verified = await verifyPortalToken(parsed.data.token);
      if (!verified) {
        return { error: "This link has expired or is no longer valid." };
      }

      const data = await handler(parsed.data, verified);
      return { data };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Something went wrong" };
    }
  };
}

/** `x-forwarded-for` (Vercel's own documented header for the originating
 * client), same fallback chain `proxy.ts`'s own login rate-limiter already
 * uses — hashed, never stored raw, matching `PortalSession.ipHash`/
 * `PlanDecision.ipHash`'s own schema comment on why. */
async function getPortalRequestContext(): Promise<{ ipHash: string; userAgent: string | null }> {
  const headerList = await headers();
  const forwardedFor = headerList.get("x-forwarded-for");
  const ip = forwardedFor?.split(",")[0]?.trim() || "127.0.0.1";
  const ipHash = crypto.createHash("sha256").update(ip).digest("hex");
  return { ipHash, userAgent: headerList.get("user-agent") };
}

const PORTAL_SESSION_COOKIE = "portal_session";

const portalMedicalAnswerSchema = z.object({
  questionId: z.string().min(1),
  value: z.string().trim().max(2000).optional(),
  detail: z.string().trim().max(2000).optional(),
}) satisfies ZodType<PortalMedicalAnswerInput>;

const submitPortalMedicalHistorySchema = z.object({
  token: z.string().min(1),
  answers: z.array(portalMedicalAnswerSchema).min(1).max(200),
});

/** Called by `PortalMedicalForm` on submit. Never challenge/session-gated
 * — `PortalTokenPurpose`'s own schema comment explains why: a challenge
 * protects *plan review*, not the questionnaire. `submitPortalMedicalAnswers`
 * (lib/services/patients.ts) does the actual write, including validating
 * every `questionId` against this patient's own clinic and the
 * clinician-answer conflict/revision handling. */
export const submitPortalMedicalHistory = createPortalSafeAction(submitPortalMedicalHistorySchema, async ({ answers }, verified) => {
  await submitPortalMedicalAnswers(verified.patientId, answers);
  return { success: true as const };
});

const verifyPortalChallengeSchema = z.object({
  token: z.string().min(1),
  answer: z.string().trim().min(1).max(50),
});

/**
 * Called by `PortalChallengeAuth` before any plan is ever shown. On a
 * correct answer, opens a `PortalSession` and sets it as an HttpOnly
 * cookie scoped to `/portal` — never returns the raw session id to the
 * client as page data, only as a cookie the browser can't read via script,
 * matching the "possessing the token is the auth" discipline this whole
 * module already applies to `PortalToken.token` itself.
 */
export const verifyPortalChallenge = createPortalSafeAction(verifyPortalChallengeSchema, async ({ answer }, verified) => {
  const { ipHash, userAgent } = await getPortalRequestContext();
  const session = await verifyPortalChallengeAnswer(verified.tokenId, answer, { ipHash, userAgent });

  const cookieStore = await cookies();
  cookieStore.set(PORTAL_SESSION_COOKIE, session.sessionId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/portal",
    expires: session.expiresAt,
  });

  return { verified: true as const };
});

const submitPlanDecisionSchema = z.object({
  token: z.string().min(1),
  planId: z.string().min(1),
  decision: z.enum(["ACCEPTED", "DECLINED"]),
  declineReason: z.string().trim().max(500).optional(),
});

/**
 * Called by `PortalOfferList` when the patient clicks Accept/Decline. If
 * this token's own `challenge` isn't `"NONE"`, requires a `PortalSession`
 * matching *this* token and *this* patient (read from the HttpOnly cookie
 * `verifyPortalChallenge` set) — a stale session cookie from a different
 * patient's portal link browsed earlier on the same device is rejected by
 * `getValidPortalSession`'s own token/patient check, not just its expiry
 * check. `submitPlanDecision` (lib/services/portal.ts) re-verifies the
 * plan actually belongs to this patient and is still `SENT` before writing
 * anything.
 */
export const submitPlanDecision = createPortalSafeAction(submitPlanDecisionSchema, async ({ planId, decision, declineReason }, verified) => {
  // Plan review always requires the second factor — a token with no
  // challenge (or a questionnaire-only one) can never accept or decline.
  if (verified.purpose === "QUESTIONNAIRE" || verified.challenge === "NONE") {
    throw new Error("This link cannot be used to respond to an offer.");
  }
  const cookieStore = await cookies();
  const sessionId = cookieStore.get(PORTAL_SESSION_COOKIE)?.value;
  const hasValidSession = sessionId ? await getValidPortalSession(sessionId, verified.tokenId, verified.patientId) : false;
  if (!hasValidSession) {
    throw new Error("Please verify your identity before responding to this offer.");
  }

  const { ipHash, userAgent } = await getPortalRequestContext();
  return submitPlanDecisionService(verified.patientId, {
    planId,
    decision,
    declineReason,
    ipHash,
    userAgent,
    tokenId: verified.tokenId,
  });
});
