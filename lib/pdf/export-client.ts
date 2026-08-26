"use client";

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
}

/**
 * POSTs the current offer to `/api/offer/pdf` and triggers a browser
 * download of the response. Shared by `OfferBuilder`'s primary export
 * button and `OfferHeaderBanner`'s quick-access one, so both stay in sync
 * instead of each carrying its own copy of this fetch/blob/download dance.
 */
export async function exportOfferPdf(request: ExportPdfRequest): Promise<void> {
  const response = await fetch("/api/offer/pdf", {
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
  link.download = `${request.patient.lastName || "patient"}-treatment-offer.pdf`;
  link.click();
  URL.revokeObjectURL(url);
}
