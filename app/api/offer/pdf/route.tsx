import { NextResponse, type NextRequest } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { OfferDocument } from "@/lib/pdf/OfferDocument";
import { offerRequestSchema } from "@/lib/validation/offer-schema";

// @react-pdf/renderer relies on Node APIs and cannot run on the Edge runtime.
export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const body = await request.json();
  const parsed = offerRequestSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { clinicName, patient, currency, headlineDiscountPercent, visits, teeth, validUntil } =
    parsed.data;

  const buffer = await renderToBuffer(
    <OfferDocument
      clinicName={clinicName}
      patient={patient}
      currency={currency}
      headlineDiscountPercent={headlineDiscountPercent}
      visits={visits}
      teeth={teeth}
      validUntil={validUntil}
    />,
  );

  const fileName = `${patient.lastName || "patient"}-treatment-offer.pdf`.replace(/\s+/g, "-");
  const arrayBuffer = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(arrayBuffer).set(buffer);

  return new NextResponse(arrayBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
    },
  });
}
