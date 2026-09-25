import { hashEmail, hashPhoneE164, type ConversionSourceLead } from "./identifiers";

/* -------------------------------------------------------------------------
 * Task 4.5 — Google Ads Offline Conversion Import payload
 * (`customers/{id}:uploadClickConversions`, one `ClickConversion`).
 * plan-phase4.md §4.5 allowlist: event, value, currency, click id, hashed
 * identifiers — never treatment names, service ids or plan ids. The
 * builder only reads `ConversionSourceLead` fields and returns a fixed
 * shape. Not wired to an uploader yet.
 * ---------------------------------------------------------------------- */

export interface GoogleUserIdentifier {
  hashedEmail?: string;
  hashedPhoneNumber?: string;
}

export interface GoogleClickConversion {
  gclid: string;
  /** Resource name: `customers/{customerId}/conversionActions/{actionId}`. */
  conversionAction: string;
  /** `yyyy-mm-dd hh:mm:ss+00:00`. */
  conversionDateTime: string;
  conversionValue: number;
  currencyCode: string;
  /** De-duplicates re-uploads of the same conversion. */
  orderId: string;
  userIdentifiers: GoogleUserIdentifier[];
}

function googleDateTime(date: Date): string {
  return `${date.toISOString().slice(0, 19).replace("T", " ")}+00:00`;
}

export function buildGoogleOfflineConversion(
  lead: ConversionSourceLead,
  input: { gclid: string; conversionAction: string; amountMinor: number; currency: string; convertedAt: Date },
): GoogleClickConversion {
  const userIdentifiers: GoogleUserIdentifier[] = [];
  const hashedEmail = hashEmail(lead.email);
  if (hashedEmail) userIdentifiers.push({ hashedEmail });
  const hashedPhoneNumber = hashPhoneE164(lead.phoneE164);
  if (hashedPhoneNumber) userIdentifiers.push({ hashedPhoneNumber });

  return {
    gclid: input.gclid,
    conversionAction: input.conversionAction,
    conversionDateTime: googleDateTime(input.convertedAt),
    conversionValue: input.amountMinor / 100,
    currencyCode: input.currency,
    orderId: `lead_${lead.id}`,
    userIdentifiers,
  };
}
