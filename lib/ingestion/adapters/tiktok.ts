import crypto from "node:crypto";
import { loadRawPayload, normalizeFieldKey, toCountryCode } from "../hydrate";
import type { LeadIngestionAdapter, NormalizedLead } from "../types";

/* -------------------------------------------------------------------------
 * Task 4.5 — TikTok Lead Generation webhook adapter (Business API
 * subscription, `subscribe_entity: LEAD`).
 *
 * TikTok's LEAD webhook carries the full lead, not just an id: each
 * `entry` has the lead `id`, the advertiser/campaign/ad group/ad ids *and
 * names*, and the form answers as `changes[{ field, value }]`. The Business
 * API also has no fetch-one-lead-by-id endpoint for live leads (only bulk
 * CSV download tasks), so `hydrate` normalizes the persisted webhook
 * payload rather than calling out — same as the Google adapter.
 *
 * Signature: TikTok's documented webhook scheme — `TikTok-Signature:
 * t=<unix>,s=<hex>`, where `s` is HMAC-SHA256 over `${t}.${rawBody}` keyed
 * with the app's client secret (`TIKTOK_APP_SECRET`). Fails closed: an
 * unsigned or stale delivery is rejected.
 *
 * Tenant mapping: a TikTok `AdAccount` is the advertiser account
 * (`externalId = advertiser_id`), falling back to `library_id` for leads
 * from a Business Center form library.
 * ---------------------------------------------------------------------- */

/** Replay window for a signed delivery. */
const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

interface TikTokLeadEntry {
  id?: string;
  lead_source?: string; // "INSTANT_FORM" | "DIRECT_MESSAGE"
  page_id?: string;
  page_name?: string;
  advertiser_id?: string;
  advertiser_name?: string;
  library_id?: string;
  campaign_id?: string;
  campaign_name?: string;
  adgroup_id?: string;
  adgroup_name?: string;
  ad_id?: string;
  ad_name?: string;
  create_time?: number | string;
  changes?: { field?: string; value?: string }[];
}

interface TikTokWebhookPayload {
  request_id?: string;
  /** Subscription object type — 1 is LEAD. */
  object?: number | string;
  time?: number;
  entry?: TikTokLeadEntry[];
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`CRITICAL: ${name} is missing — required for TikTok lead ingestion.`);
  }
  return value;
}

function accountRefOf(entry: TikTokLeadEntry): string | undefined {
  return entry.advertiser_id ?? entry.library_id;
}

function parseCreateTime(value: number | string | undefined): Date {
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
}

export class TikTokAdapter implements LeadIngestionAdapter {
  readonly channel = "tiktok";

  async verify(req: Request): Promise<boolean> {
    const header = req.headers.get("tiktok-signature");
    if (!header) return false;

    const parts = Object.fromEntries(
      header.split(",").map((part) => {
        const [key, ...rest] = part.trim().split("=");
        return [key, rest.join("=")];
      }),
    );
    const timestamp = Number(parts.t);
    const provided = parts.s;
    if (!Number.isFinite(timestamp) || !provided) return false;
    if (Math.abs(Date.now() / 1000 - timestamp) > SIGNATURE_TOLERANCE_SECONDS) return false;

    const rawBody = await req.text();
    const expected = crypto.createHmac("sha256", requireEnv("TIKTOK_APP_SECRET")).update(`${parts.t}.${rawBody}`).digest();
    const providedBuf = Buffer.from(provided, "hex");
    return providedBuf.length === expected.length && crypto.timingSafeEqual(providedBuf, expected);
  }

  extract(payload: unknown): { externalId: string; accountRef: string }[] {
    const parsed = payload as TikTokWebhookPayload | null | undefined;
    // Only LEAD notifications — the same callback URL can be subscribed to
    // other entities (ad review status, etc.).
    if (!parsed?.entry || Number(parsed.object) !== 1) return [];

    return parsed.entry.flatMap((entry) => {
      const accountRef = accountRefOf(entry);
      return entry.id && accountRef ? [{ externalId: entry.id, accountRef }] : [];
    });
  }

  async hydrate(externalId: string): Promise<NormalizedLead> {
    const payload = (await loadRawPayload(this.channel, externalId)) as TikTokWebhookPayload;
    const entry = payload.entry?.find((e) => e.id === externalId);
    if (!entry) {
      throw new Error(`TikTok lead ${externalId} not found in its stored webhook payload`);
    }

    const answers = (entry.changes ?? []).map((change) => ({
      key: normalizeFieldKey(change.field ?? ""),
      value: change.value ?? "",
    }));
    const find = (...keys: string[]) => answers.find((a) => keys.includes(a.key) && a.value)?.value;

    const firstName = find("first_name");
    const lastName = find("last_name");
    const fullName = find("name", "full_name") ?? (firstName || lastName ? `${firstName ?? ""} ${lastName ?? ""}`.trim() : undefined);
    // Not a documented LEAD webhook field — picked up only if the form or
    // TikTok includes it among the lead's fields.
    const ttclid = find("ttclid");

    return {
      externalId,
      fullName,
      phoneRaw: find("phone_number", "phone"),
      email: find("email"),
      countryCode: toCountryCode(find("country", "country_region")),
      attribution: {
        channel: this.channel,
        campaignId: entry.campaign_id,
        campaignName: entry.campaign_name,
        adsetId: entry.adgroup_id,
        adsetName: entry.adgroup_name,
        adId: entry.ad_id,
        adName: entry.ad_name,
        formId: entry.page_id,
        formName: entry.page_name,
        isOrganic: !entry.ad_id,
        clickId: ttclid,
        clickIdKind: ttclid ? "ttclid" : undefined,
      },
      answers,
      submittedAt: parseCreateTime(entry.create_time),
      raw: entry,
    };
  }
}

export const tiktokAdapter = new TikTokAdapter();
