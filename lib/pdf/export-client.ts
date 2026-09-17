"use client";

import { buildPdfFilename } from "@/lib/pdf/build-pdf-filename";
import type { PdfLocale } from "@/lib/pdf/resolve-locale";
import type { Currency, PatientDetails, PatientMediaItem, PlanTooth, Visit } from "@/lib/types";

export interface ExportPdfRequest {
  clinicName: string;
  agentName: string;
  doctorName: string;
  patient: PatientDetails;
  currency: Currency;
  headlineDiscountPercent: number;
  visits: Visit[];
  teeth: PlanTooth[];
  media: PatientMediaItem[];
  /** The exporting page's own current language (`useLocale()`), sent as an
   * explicit `?locale=` query param — the primary source the API route
   * resolves from (see resolve-locale.ts's fallback chain: explicit param,
   * then the `NEXT_LOCALE` cookie, then "en"). Required, not optional: a
   * caller can't forget to say which language this export should render in. */
  locale: PdfLocale;
  /** Selected Doctor/Hospital/BankAccount ids from the Zustand store —
   * plain ids only, mirroring `saveTreatmentPlan`'s own shape. The route
   * resolves each to its full record server-side (`resolveOfferAssignments`,
   * app/actions/treatments.ts), scoped to the caller's clinic. */
  doctorId?: string | null;
  hospitalId?: string | null;
  bankAccountId?: string | null;
}

/**
 * POSTs the current offer to `/api/offer/pdf` and triggers a browser
 * download of the response. Shared by `OfferBuilder`'s primary export
 * button and `OfferHeaderBanner`'s quick-access one, so both stay in sync
 * instead of each carrying its own copy of this fetch/blob/download dance.
 */
export async function exportOfferPdf(request: ExportPdfRequest): Promise<void> {
  const response = await fetch(`/api/offer/pdf?locale=${encodeURIComponent(request.locale)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    throw new Error(`Export failed (${response.status})`);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  // A blob: URL has no server-supplied filename to conflict with, so
  // `download` (not the response's `Content-Disposition`) is what the
  // browser actually shows — no RFC 5987 encoding needed here, unlike the
  // API routes' header, since this is a plain attribute value, not an HTTP
  // header (Unicode last names like "Şahin" are fine as-is).
  link.download = buildPdfFilename(request.patient.lastName, request.locale).utf8;
  link.click();
  URL.revokeObjectURL(url);
}
