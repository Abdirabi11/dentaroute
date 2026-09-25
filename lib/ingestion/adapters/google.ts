import crypto from "node:crypto";
import { loadRawPayload, normalizeFieldKey, toCountryCode } from "../hydrate";
import type { LeadIngestionAdapter, NormalizedLead } from "../types";

/* -------------------------------------------------------------------------
 * Task 4.5 — Google Ads Lead Form webhook adapter. Payload shape verified
 * against Google's own webhook implementation docs
 * (developers.google.com/google-ads/webhook/docs/implementation, 2026-09).
 *
 * Google posts the complete lead in the webhook body, so there is no
 * hydration fetch — `hydrate` normalizes the raw payload the route already
 * persisted. Authentication is the advertiser-configured `google_key` in the
 * body (Google does not sign the request), compared against
 * `GOOGLE_ADS_WEBHOOK_KEY`.
 *
 * Tenant mapping: Google's payload carries no customer/account id, only
 * `form_id`/`campaign_id`, and a webhook is configured per lead form — so a
 * Google `AdAccount` row represents one lead form (`externalId = form_id`).
 * ---------------------------------------------------------------------- */

interface GoogleUserColumn {
  column_id?: string;
  column_name?: string;
  string_value?: string;
}

// The id fields are documented as 8-byte integers and arrive as JSON
// numbers. Current Google ids are well under 2^53, so `JSON.parse` keeps
// them exact; they're stringified immediately on read.
interface GoogleLeadPayload {
  lead_id?: string;
  user_column_data?: GoogleUserColumn[];
  api_version?: string;
  form_id?: number | string;
  campaign_id?: number | string;
  google_key?: string;
  is_test?: boolean;
  gcl_id?: string;
  adgroup_id?: number | string;
  creative_id?: number | string;
  asset_group_id?: number | string;
  lead_submit_time?: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`CRITICAL: ${name} is missing — required for Google Ads lead ingestion.`);
  }
  return value;
}

function idString(value: number | string | undefined): string | undefined {
  return value === undefined || value === null ? undefined : String(value);
}

export class GoogleAdsAdapter implements LeadIngestionAdapter {
  readonly channel = "google";

  /** Constant-time comparison of the body's `google_key` against ours.
   * Hashing both sides first gives equal-length buffers, so
   * `timingSafeEqual` never throws on a length mismatch. */
  async verify(req: Request): Promise<boolean> {
    let payload: GoogleLeadPayload;
    try {
      payload = (await req.json()) as GoogleLeadPayload;
    } catch {
      return false;
    }
    if (typeof payload.google_key !== "string") return false;

    const digest = (value: string) => crypto.createHash("sha256").update(value).digest();
    return crypto.timingSafeEqual(digest(payload.google_key), digest(requireEnv("GOOGLE_ADS_WEBHOOK_KEY")));
  }

  /** One lead per delivery. Test leads (Google's "Send test data" button)
   * are dropped here, so checking the webhook setup never creates a fake
   * `Lead` in the CRM. */
  extract(payload: unknown): { externalId: string; accountRef: string }[] {
    const parsed = payload as GoogleLeadPayload | null | undefined;
    const formId = idString(parsed?.form_id);
    if (!parsed?.lead_id || !formId || parsed.is_test) return [];
    return [{ externalId: parsed.lead_id, accountRef: formId }];
  }

  async hydrate(externalId: string): Promise<NormalizedLead> {
    const payload = (await loadRawPayload(this.channel, externalId)) as GoogleLeadPayload;
    const columns = payload.user_column_data ?? [];

    // `column_id` is Google's stable key for standard questions; custom
    // questions may only have a `column_name`.
    const answers = columns.map((column) => ({
      key: normalizeFieldKey(column.column_id ?? column.column_name ?? ""),
      value: column.string_value ?? "",
    }));
    const find = (...keys: string[]) => answers.find((a) => keys.includes(a.key) && a.value)?.value;

    const firstName = find("first_name");
    const lastName = find("last_name");
    const fullName = find("full_name") ?? (firstName || lastName ? `${firstName ?? ""} ${lastName ?? ""}`.trim() : undefined);

    return {
      externalId,
      fullName,
      phoneRaw: find("phone_number", "phone_number_verified", "work_phone"),
      email: find("email", "work_email"),
      countryCode: toCountryCode(find("country")),
      attribution: {
        channel: this.channel,
        campaignId: idString(payload.campaign_id),
        adsetId: idString(payload.adgroup_id),
        adId: idString(payload.creative_id),
        formId: idString(payload.form_id),
        isOrganic: false,
        clickId: payload.gcl_id || undefined,
        clickIdKind: payload.gcl_id ? "gclid" : undefined,
      },
      answers,
      submittedAt: payload.lead_submit_time ? new Date(payload.lead_submit_time) : new Date(),
      raw: payload,
    };
  }
}

export const googleAdsAdapter = new GoogleAdsAdapter();
