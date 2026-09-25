import { hashEmail, hashPhoneE164, type ConversionSourceLead } from "./identifiers";

/* -------------------------------------------------------------------------
 * Task 4.5 — TikTok Events API payload for a CRM conversion
 * (`POST /open_api/v1.3/event/track/`, `event_source: "crm"`).
 * plan-phase4.md §4.5 allowlist: event, value, currency, click id (ttclid),
 * hashed identifiers — never treatment names, service ids or plan ids. The
 * builder only reads `ConversionSourceLead` fields and returns a fixed
 * shape. Not wired to a sender yet.
 * ---------------------------------------------------------------------- */

export interface TikTokEventUser {
  ttclid?: string;
  email?: string;
  phone?: string;
}

export interface TikTokEventPayload {
  event_source: "crm";
  /** The CRM event set id configured in TikTok Events Manager. */
  event_source_id: string;
  data: {
    event: "CompletePayment";
    event_time: number;
    event_id: string;
    user: TikTokEventUser;
    properties: { value: number; currency: string };
  }[];
}

export function buildTikTokConversionEvent(
  lead: ConversionSourceLead,
  input: { eventSourceId: string; ttclid?: string | null; amountMinor: number; currency: string; convertedAt: Date },
): TikTokEventPayload {
  const user: TikTokEventUser = {};
  if (input.ttclid) user.ttclid = input.ttclid;
  const email = hashEmail(lead.email);
  if (email) user.email = email;
  const phone = hashPhoneE164(lead.phoneE164);
  if (phone) user.phone = phone;

  return {
    event_source: "crm",
    event_source_id: input.eventSourceId,
    data: [
      {
        event: "CompletePayment",
        event_time: Math.floor(input.convertedAt.getTime() / 1000),
        event_id: `lead_${lead.id}`,
        user,
        properties: { value: input.amountMinor / 100, currency: input.currency },
      },
    ],
  };
}
