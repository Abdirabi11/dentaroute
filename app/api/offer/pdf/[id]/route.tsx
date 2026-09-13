import { NextResponse, type NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { OfferDocument } from "@/lib/pdf/OfferDocument";
import { getTreatmentPlanById } from "@/app/actions/treatments";
import { mapTreatmentPlanToOfferData } from "@/lib/treatment-plan-mapping";
import { requireSessionUser } from "@/lib/session";
import { logAuditEvent } from "@/lib/audit";
import { getClinicSettings } from "@/app/actions/settings";
import { resolvePdfLocale } from "@/lib/pdf/resolve-locale";
import { getPdfTranslator } from "@/lib/pdf/get-pdf-translator";
import { buildContentDisposition } from "@/lib/pdf/build-pdf-filename";
import { formatPdfDate } from "@/lib/pdf/format-pdf-date";

// @react-pdf/renderer relies on Node APIs and cannot run on the Edge runtime.
export const runtime = "nodejs";

/**
 * Regenerates a saved plan's PDF straight from Postgres — the "Download PDF"
 * link on the history page. `clinicName`/`agentName`/`doctorName` (SAAS-04)
 * come from `getClinicSettings()`, the clinic's real, admin-managed
 * identity — not part of a saved `TreatmentPlan` row, so a regenerated PDF
 * always shows the clinic's *current* settings rather than whatever was
 * configured at save time, same as the ad-hoc export route.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // `getTreatmentPlanById` already calls this internally to gate the fetch
  // itself — called again here (cheap: one indexed lookup) purely to get
  // the *current* actor's id for the SEC-07 export audit log below, which
  // must be whoever is exporting right now, not `plan.userId` (the
  // original creator — an ADMIN can regenerate a PDF for a plan an AGENT
  // created).
  const sessionUser = await requireSessionUser();
  const [plan, clinicSettings] = await Promise.all([getTreatmentPlanById(id), getClinicSettings()]);

  if (!plan) {
    return NextResponse.json({ error: "Treatment plan not found" }, { status: 404 });
  }

  const offerData = mapTreatmentPlanToOfferData(plan);

  // Locale for this regenerated PDF: the plan's own saved `pdfLocale` — the
  // language the agent chose *when this offer was created*, not whatever
  // language the downloading agent's UI happens to be in right now, and
  // not a request-level negotiation either (the history page's link still
  // carries `?locale=` for transparency, but this route doesn't read it —
  // the database, not the query string, is authoritative here). A Turkish
  // agent re-downloading a plan they made in Arabic still gets Arabic.
  // `resolvePdfLocale` is still the validating step, defensive against a
  // future data-shape drift rather than because this value is untrusted.
  const locale = resolvePdfLocale(offerData.pdfLocale);
  const t = getPdfTranslator(locale);

  const generatedAt = formatPdfDate(new Date(), locale);
  // SAAS-07: `OfferDocument` (lib/pdf/OfferDocument.tsx) interpolates
  // `validUntil` into the page verbatim, with no formatting of its own —
  // `offerData.validUntil` is a raw ISO string, so it's formatted here,
  // the same way `generatedAt` above already is, rather than showing a raw
  // timestamp on an otherwise polished document.
  const validUntilFormatted = offerData.validUntil
    ? formatPdfDate(new Date(offerData.validUntil), locale)
    : undefined;

  const buffer = await renderToBuffer(
    <OfferDocument
      clinicName={clinicSettings.name}
      agentName={clinicSettings.agentName}
      doctorName={clinicSettings.doctorName ?? ""}
      patient={offerData.patient}
      currency={offerData.currency}
      headlineDiscountPercent={offerData.headlineDiscountPercent}
      visits={offerData.visits}
      teeth={offerData.teeth}
      media={[]}
      validUntil={validUntilFormatted}
      generatedAt={generatedAt}
      t={t}
      locale={locale}
    />,
  );

  const arrayBuffer = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(arrayBuffer).set(buffer);

  await logAuditEvent({
    userId: sessionUser.id,
    clinicId: sessionUser.clinicId,
    action: "EXPORT_PDF",
    entityType: "TREATMENT_PLAN",
    entityId: plan.id,
  });

  return new NextResponse(arrayBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": buildContentDisposition(offerData.patient.lastName, locale),
    },
  });
}
