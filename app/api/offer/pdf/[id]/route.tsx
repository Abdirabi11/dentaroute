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
// Never cache a previous `?locale=` render — every request re-resolves the
// locale (query param override or the plan's saved `pdfLocale`) and must
// regenerate the PDF for it, not reuse a response built for a different one.
export const dynamic = "force-dynamic";

/**
 * Regenerates a saved plan's PDF straight from Postgres — the "Download PDF"
 * link on the history page. `clinicName`/`agentName`/`doctorName` (SAAS-04)
 * come from `getClinicSettings()`, the clinic's real, admin-managed
 * identity — not part of a saved `TreatmentPlan` row, so a regenerated PDF
 * always shows the clinic's *current* settings rather than whatever was
 * configured at save time, same as the ad-hoc export route.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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

  // Locale for this regenerated PDF: an explicit `?locale=` query param — the
  // History page's download-split-button lets an agent override the saved
  // language for a one-off render — takes precedence; otherwise the plan's
  // own saved `pdfLocale` (the language chosen *when this offer was
  // created*) is the fallback. Either way this is read-only — a GET must
  // never mutate `plan.pdfLocale` itself, so an override here never touches
  // the database, and the next default-button download still uses whatever
  // locale was actually saved. `resolvePdfLocale` validates both sources
  // the same way, falling back to the default locale for anything outside
  // `PDF_LOCALES` rather than letting an arbitrary query value through.
  const requestedLocale = request.nextUrl.searchParams.get("locale");
  const locale = requestedLocale ? resolvePdfLocale(requestedLocale) : resolvePdfLocale(offerData.pdfLocale);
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
      doctor={plan.doctor ? { fullName: plan.doctor.fullName, title: plan.doctor.title, specialty: plan.doctor.specialty } : null}
      hospital={plan.hospital ? { name: plan.hospital.name, address: plan.hospital.address } : null}
      bankAccount={
        plan.bankAccount
          ? {
              bankName: plan.bankAccount.bankName,
              accountHolder: plan.bankAccount.accountHolder,
              iban: plan.bankAccount.iban,
              swift: plan.bankAccount.swift,
              currency: plan.bankAccount.currency,
            }
          : null
      }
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
