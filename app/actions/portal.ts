"use server";

import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/session";
import { createSafeAction } from "@/lib/safe-action";
import { createPortalToken } from "@/lib/services/portal-auth";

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
