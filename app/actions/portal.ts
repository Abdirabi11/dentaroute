"use server";

import { z, type ZodType } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction, type SafeActionResult } from "@/lib/safe-action";
import { createPortalToken, verifyPortalToken } from "@/lib/services/portal-auth";
import { submitPortalMedicalAnswers, type PortalMedicalAnswerInput } from "@/lib/services/patients";
import { updatePortalOfferStatus as updatePortalOfferStatusService } from "@/lib/services/portal";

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
 * ---------------------------------------------------------------------- */

const generatePortalLinkSchema = z.object({ patientId: z.string().min(1) });

export interface GeneratePortalLinkResult {
  url: string;
  expiresAt: string;
}

export const generatePortalLink = createSafeAction(generatePortalLinkSchema, requireSessionUser, async ({ patientId }, user) => {
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { clinicId: true, deletedAt: true } });
  if (!patient || patient.clinicId !== user.clinicId || patient.deletedAt) {
    throw new Error("Patient not found");
  }

  const { token, expiresAt } = await createPortalToken(patientId);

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

  return { url, expiresAt: expiresAt.toISOString() } satisfies GeneratePortalLinkResult;
});

/* -------------------------------------------------------------------------
 * Task 4.4, Step 2 — the two actions the portal page itself calls, from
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
 * `PortalOfferList`) uses the identical `"error" in result` pattern the
 * rest of this app's client code already relies on.
 * ---------------------------------------------------------------------- */

function createPortalSafeAction<TInput extends { token: string }, TOutput>(
  schema: ZodType<TInput>,
  handler: (input: TInput, patientId: string) => Promise<TOutput>,
) {
  return async (rawInput: TInput): Promise<SafeActionResult<TOutput>> => {
    try {
      const parsed = schema.safeParse(rawInput);
      if (!parsed.success) {
        return { error: "Invalid input", fieldErrors: parsed.error.flatten().fieldErrors };
      }

      const patientId = await verifyPortalToken(parsed.data.token);
      if (!patientId) {
        return { error: "This link has expired or is no longer valid." };
      }

      const data = await handler(parsed.data, patientId);
      return { data };
    } catch (err) {
      return { error: err instanceof Error ? err.message : "Something went wrong" };
    }
  };
}

const portalMedicalAnswerSchema = z.object({
  questionId: z.string().min(1),
  value: z.string().trim().max(2000).optional(),
  detail: z.string().trim().max(2000).optional(),
}) satisfies ZodType<PortalMedicalAnswerInput>;

const submitPortalMedicalHistorySchema = z.object({
  token: z.string().min(1),
  answers: z.array(portalMedicalAnswerSchema).min(1).max(200),
});

/** Called by `PortalMedicalForm` on submit. `submitPortalMedicalAnswers`
 * (lib/services/patients.ts) does the actual write, including validating
 * every `questionId` against this patient's own clinic before trusting it. */
export const submitPortalMedicalHistory = createPortalSafeAction(submitPortalMedicalHistorySchema, async ({ answers }, patientId) => {
  await submitPortalMedicalAnswers(patientId, answers);
  return { success: true as const };
});

const updatePortalOfferStatusSchema = z.object({
  token: z.string().min(1),
  planId: z.string().min(1),
  status: z.enum(["ACCEPTED", "DECLINED"]),
});

/** Called by `PortalOfferList` when the patient clicks Accept/Decline.
 * `updatePortalOfferStatus` (lib/services/portal.ts) re-verifies the plan
 * actually belongs to this patient and is still `SENT` before writing
 * anything — this action's own job is just token verification + input
 * shape, same division of labor `createSafeAction`'s own doc comment
 * establishes for every other action in this app. */
export const updatePortalOfferStatus = createPortalSafeAction(updatePortalOfferStatusSchema, async ({ planId, status }, patientId) =>
  updatePortalOfferStatusService(patientId, planId, status),
);
