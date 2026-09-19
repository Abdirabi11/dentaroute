import crypto from "node:crypto";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 3.3f — Meta Conversions API. `buildCapiPayload` is a pure function
 * with a hard allowlist: it only ever reads `id`/`phoneRaw`/`email` off the
 * lead it's given (never a treatment/plan/service field, even if the
 * caller's object happens to carry one), and its return type has a fixed,
 * literal shape — there is no code path through this function that can
 * attach clinical data to what Meta receives.
 * ---------------------------------------------------------------------- */

export interface CapiUserData {
  ph?: string;
  em?: string;
  ctwa_clid?: string;
}

export interface CapiCustomData {
  value: number;
  currency: string;
}

export interface CapiPayload {
  event_name: "Purchase";
  event_time: number;
  action_source: "system_generated";
  event_id: string;
  user_data: CapiUserData;
  custom_data: CapiCustomData;
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** Meta's own documented hashing precondition for `ph`: digits only, no
 * leading `+`, spaces, or punctuation — a raw, unnormalized number hashes
 * to a value that can never match Meta's side of the comparison, silently
 * making the whole `ph` field useless rather than merely imprecise. */
function normalizePhoneForHash(phoneRaw: string): string | undefined {
  const digits = phoneRaw.replace(/[^0-9]/g, "");
  return digits.length > 0 ? digits : undefined;
}

/** Meta's own documented hashing precondition for `em`: lowercased and
 * trimmed before hashing. */
function normalizeEmailForHash(email: string): string | undefined {
  const trimmed = email.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** The only shape this function is allowed to read from a lead — deliberately
 * narrower than the generated Prisma `Lead` type, so passing a full `Lead`
 * row (which also carries `treatmentInterest`, etc.) in is safe by
 * construction: those extra fields are simply never read. */
export interface CapiSourceLead {
  id: string;
  phoneRaw: string | null;
  email: string | null;
}

/**
 * `event_name`/`action_source` are fixed literals (this pipeline only ever
 * reports a completed conversion, triggered server-side); `event_id` is
 * `lead_${leadId}` so a retried send de-duplicates against the same pixel
 * event Meta may also receive client-side. `custom_data` carries exactly
 * `value`/`currency` — `amountMinor` is converted to the major-unit float
 * Meta's API expects, never the minor-unit integer this app stores
 * internally, and never any other pricing field (subtotal, discount, etc.).
 */
export function buildCapiPayload(lead: CapiSourceLead, amountMinor: number, currency: string, ctwaClid?: string): CapiPayload {
  const user_data: CapiUserData = {};

  const normalizedPhone = lead.phoneRaw ? normalizePhoneForHash(lead.phoneRaw) : undefined;
  if (normalizedPhone) user_data.ph = sha256Hex(normalizedPhone);

  const normalizedEmail = lead.email ? normalizeEmailForHash(lead.email) : undefined;
  if (normalizedEmail) user_data.em = sha256Hex(normalizedEmail);

  if (ctwaClid) user_data.ctwa_clid = ctwaClid;

  return {
    event_name: "Purchase",
    event_time: Math.floor(Date.now() / 1000),
    action_source: "system_generated",
    event_id: `lead_${lead.id}`,
    user_data,
    custom_data: {
      value: amountMinor / 100,
      currency,
    },
  };
}

/**
 * Stands in for the real `POST /{pixel_id}/events` call until a "connect a
 * Meta pixel" flow exists to source a real `pixelId`/`accessToken` from
 * (same "no write path yet" state `AdAccount.accessToken`'s own schema
 * comment already flags) — logs what would have been sent instead of
 * throwing, so `triggerCapiForWonLead` below has something real to call.
 */
export async function sendToMetaCapi(payload: CapiPayload, pixelId: string | undefined, accessToken: string | undefined): Promise<void> {
  console.log("[meta-capi] would POST to Conversions API", {
    pixelId: pixelId ?? "(META_PIXEL_ID not configured)",
    hasAccessToken: Boolean(accessToken),
    payload,
  });
}

/**
 * Task 3.3f, Step 3 — called once a Lead lands in a `WON`-kind stage
 * (lib/services/leads.ts's `updateLeadStage` and `convertLead`, the two
 * places a Lead's stage actually changes). Only fires for a Meta-attributed
 * lead, and only once that lead's linked Patient has an `ACCEPTED`
 * treatment plan to report a real `value` for — a Lead can reach `WON`
 * before an offer is ever built (conversion and the Offer Builder are
 * separate flows), and reporting a `Purchase` with no real amount would be
 * worse than not reporting one at all.
 */
export async function triggerCapiForWonLead(clinicId: string, leadId: string): Promise<void> {
  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: {
      id: true,
      clinicId: true,
      phoneRaw: true,
      email: true,
      attribution: { select: { channel: true } },
      patient: {
        select: {
          treatmentPlans: {
            where: { status: "ACCEPTED" },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { totalMinor: true, currency: true },
          },
        },
      },
    },
  });
  if (!lead || lead.clinicId !== clinicId) return;
  if (!lead.attribution || lead.attribution.channel !== "meta") return;

  const plan = lead.patient?.treatmentPlans[0];
  if (!plan || plan.totalMinor <= 0) return;

  // `ctwa_clid` (click-to-WhatsApp attribution) has no column on
  // `LeadAttribution` yet — Meta's lead-ads Graph API response this
  // pipeline hydrates from (lib/ingestion/meta-adapter.ts) doesn't surface
  // it either, so there's nothing to pull today. `buildCapiPayload` still
  // accepts it, ready for whichever future task adds that source.
  const payload = buildCapiPayload({ id: lead.id, phoneRaw: lead.phoneRaw, email: lead.email }, plan.totalMinor, plan.currency);

  await sendToMetaCapi(payload, process.env.META_PIXEL_ID, process.env.META_CAPI_ACCESS_TOKEN);
}
