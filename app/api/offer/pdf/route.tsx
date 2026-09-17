import { NextResponse, type NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { OfferDocument } from "@/lib/pdf/OfferDocument";
import { offerRequestSchema } from "@/lib/validation/offer-schema";
import { requireSessionUser } from "@/lib/session";
import { resolveOfferAssignments } from "@/app/actions/treatments";
import { logAuditEvent } from "@/lib/audit";
import { getClinicSettings } from "@/app/actions/settings";
import { resolvePdfLocale } from "@/lib/pdf/resolve-locale";
import { getPdfTranslator } from "@/lib/pdf/get-pdf-translator";
import { buildContentDisposition } from "@/lib/pdf/build-pdf-filename";
import { formatPdfDate } from "@/lib/pdf/format-pdf-date";

// @react-pdf/renderer relies on Node APIs and cannot run on the Edge runtime.
export const runtime = "nodejs";

/**
 * SEC-01: this route previously accepted and rendered any POST body from
 * any caller, no session required — an unauthenticated PDF-generation and
 * PII-exfiltration endpoint (uploaded patient photos/X-rays travel through
 * this exact request body, per `media` below). Every other data-fetching
 * path in this app funnels through `requireSessionUser()`
 * (lib/session.ts) — used here too (not a bare `getServerSession` check)
 * both for consistency and because SEC-07's export audit log below needs
 * `clinicId`, which only a fresh, re-verified lookup provides (`clinicId`
 * is deliberately never attached to the JWT/session itself — see
 * lib/session.ts). This route builds its PDF straight from the request
 * body instead of a clinic-scoped DB record, so there's no ownership check
 * to piggyback on beyond "is someone logged in" — same floor as its
 * sibling `[id]/route.tsx`, which gets a real ownership check for free via
 * `getTreatmentPlanById()`.
 */
export async function POST(request: NextRequest) {
  let sessionUser;
  try {
    sessionUser = await requireSessionUser();
  } catch {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const body = await request.json();
  const parsed = offerRequestSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  // SAAS-04: `clinicName`/`agentName`/`doctorName` still arrive in the
  // request body (offerRequestSchema still accepts them — the client that
  // sends this, components/offer/OfferBuilder.tsx, is outside this task's
  // scope to change) but are no longer trusted for what actually renders.
  // They're overwritten with the clinic's real, admin-managed settings
  // below, so every export reflects one shared identity instead of
  // whatever this one browser's Zustand state happened to hold.
  const { patient, currency, headlineDiscountPercent, visits, teeth, media, validUntil, doctorId, hospitalId, bankAccountId } =
    parsed.data;
  const [clinicSettings, assignments] = await Promise.all([
    getClinicSettings(),
    resolveOfferAssignments(sessionUser.clinicId, { doctorId, hospitalId, bankAccountId }),
  ]);

  // Locale for this export: `?locale=` (sent by the caller's own current
  // language, see lib/pdf/export-client.ts) takes priority; the `NEXT_LOCALE`
  // cookie next-intl itself writes on a manual language switch (see
  // lib/i18n-navigation.ts) is the fallback for a caller that didn't send
  // one. `resolvePdfLocale` validates either against the app's supported
  // locales and defaults to "en" — never trusts a raw, unvalidated string.
  const rawLocale = request.nextUrl.searchParams.get("locale") ?? request.cookies.get("NEXT_LOCALE")?.value;
  const locale = resolvePdfLocale(rawLocale);
  const t = getPdfTranslator(locale);

  // Unlike `[id]/route.tsx`'s `validUntil` (a raw ISO string straight from
  // Postgres), this route's `validUntil` is whatever string the client
  // already sent (offerRequestSchema: `z.string().optional()`, currently
  // never actually populated by components/offer/OfferBuilder.tsx) — it was
  // never parsed/formatted here before, so it still isn't; only
  // `generatedAt`, which already had a `.toLocaleDateString()` call, gets
  // the locale fix.
  const generatedAt = formatPdfDate(new Date(), locale);

  const buffer = await renderToBuffer(
    <OfferDocument
      clinicName={clinicSettings.name}
      agentName={clinicSettings.agentName}
      doctorName={clinicSettings.doctorName ?? ""}
      doctor={assignments.doctor}
      hospital={assignments.hospital}
      bankAccount={assignments.bankAccount}
      patient={patient}
      currency={currency}
      headlineDiscountPercent={headlineDiscountPercent}
      visits={visits}
      teeth={teeth}
      media={media}
      validUntil={validUntil}
      generatedAt={generatedAt}
      t={t}
      locale={locale}
    />,
  );

  const arrayBuffer = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(arrayBuffer).set(buffer);

  // SEC-07 (optional): this ad-hoc export has no saved `TreatmentPlan` row
  // to reference — `patient.caseId` is the closest thing to a stable
  // identifier this request has, so it's used as `entityId` with the
  // patient's name captured in `details` for a still-useful record even
  // without a real foreign key to look up.
  await logAuditEvent({
    userId: sessionUser.id,
    clinicId: sessionUser.clinicId,
    action: "EXPORT_PDF",
    entityType: "TREATMENT_PLAN",
    entityId: patient.caseId || "unsaved",
    details: { patientName: `${patient.firstName} ${patient.lastName}`.trim() },
  });

  return new NextResponse(arrayBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": buildContentDisposition(patient.lastName, locale),
    },
  });
}
