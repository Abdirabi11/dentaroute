import crypto from "node:crypto";
import { prisma } from "@/lib/db";
import { processHydratedLead } from "./processor";
import type { LeadIngestionAdapter, NormalizedLead } from "./types";

/* -------------------------------------------------------------------------
 * Task 3.3b — the Meta adapter: webhook signature verification, payload
 * extraction, and Graph API hydration. Verified against Meta's live
 * webhook/Graph API docs at implementation time (2026-09), per
 * plan-phase3.md §3.0's own warning that "this API has changed before" —
 * not assumed from training data alone.
 * ---------------------------------------------------------------------- */

// Meta deprecates a Graph API version roughly two years after release —
// this will need bumping well before this app's own next major version.
const GRAPH_API_VERSION = "v21.0";
const GRAPH_API_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

/** Scoped to this module, same reasoning lib/s3.ts's/lib/services/media.ts's
 * own `requireEnv` already give: this shouldn't be one of lib/env.ts's
 * app-wide fail-fast checks, since most deployments of this app won't have
 * Meta ingestion configured at all. */
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`CRITICAL: ${name} is missing — required for Meta lead ingestion.`);
  }
  return value;
}

/* -------------------------------------------------------------------------
 * Meta's own webhook/Graph API response shapes — kept local to this file,
 * not shared with lib/ingestion/types.ts's channel-agnostic ones.
 * ---------------------------------------------------------------------- */

interface MetaLeadgenChangeValue {
  leadgen_id: string;
  page_id: string;
  form_id?: string;
  adgroup_id?: string;
  ad_id?: string;
  created_time?: number;
}

interface MetaWebhookChange {
  field: string;
  value: MetaLeadgenChangeValue;
}

interface MetaWebhookEntry {
  id: string;
  time?: number;
  changes: MetaWebhookChange[];
}

interface MetaWebhookPayload {
  object: string;
  entry: MetaWebhookEntry[];
}

interface GraphFieldDatum {
  name: string;
  values: string[];
}

interface GraphLeadResponse {
  id: string;
  created_time: string;
  ad_id?: string;
  form_id?: string;
  is_organic?: boolean;
  field_data: GraphFieldDatum[];
}

interface GraphAdResponse {
  name?: string;
  adset?: { id: string; name: string };
  campaign?: { id: string; name: string };
}

interface GraphFormResponse {
  name?: string;
}

// Task 3.3b follow-up — Graph API calls run inside `after()` (see
// app/api/ingest/meta/route.ts's own note), well past the point this
// server has already ack'd the webhook, so there's no request-latency
// budget this retry loop needs to respect — a transient failure (a
// dropped connection, Meta's own rate limiting) gets a real chance to
// clear before this hydration is given up on and marked `FAILED`.
const MAX_GRAPH_API_ATTEMPTS = 5;
const GRAPH_API_BACKOFF_BASE_MS = 500;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Every Graph API call in this file (lead, ad, form lookups — `hydrate`
 * below calls this three times) goes through here, so the retry applies
 * uniformly to all of them. Retries *every* failure the same way, not
 * just ones that look transient (rate limiting vs. a genuinely invalid
 * access token) — Meta's own error payload shape isn't parsed for a
 * retryable/non-retryable distinction here, so a permanently broken
 * token still costs the full backoff before landing on `FAILED`, same
 * tradeoff `sendToMetaCapi`'s own "log, don't parse Meta's error format"
 * stance already accepts elsewhere in this app.
 */
async function graphGet<T>(path: string, accessToken: string): Promise<T> {
  const url = new URL(`${GRAPH_API_BASE}/${path}`);
  url.searchParams.set("access_token", accessToken);

  let lastError: Error = new Error("Meta Graph API request failed for an unknown reason");

  for (let attempt = 1; attempt <= MAX_GRAPH_API_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url.toString());
      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Meta Graph API request failed (${response.status}): ${body}`);
      }
      return (await response.json()) as T;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt === MAX_GRAPH_API_ATTEMPTS) break;
      // 500ms, 1s, 2s, 4s.
      await sleep(GRAPH_API_BACKOFF_BASE_MS * 2 ** (attempt - 1));
    }
  }

  throw lastError;
}

// Meta's own "standard" Lead Ads question keys — a clinic's custom
// questions (e.g. "which treatment are you interested in?") have no fixed
// key and simply flow through in `answers` verbatim; promoting specific
// ones to real columns is Task 3.3d's own job, not this one's.
const FULL_NAME_KEYS = new Set(["full_name"]);
const FIRST_NAME_KEYS = new Set(["first_name"]);
const LAST_NAME_KEYS = new Set(["last_name"]);
const EMAIL_KEYS = new Set(["email"]);
const PHONE_KEYS = new Set(["phone_number"]);

function findFieldValue(fieldData: GraphFieldDatum[], keys: Set<string>): string | undefined {
  return fieldData.find((field) => keys.has(field.name.toLowerCase()))?.values?.[0];
}

export class MetaAdapter implements LeadIngestionAdapter {
  readonly channel = "meta";

  /**
   * HMAC-SHA256 over the *raw* request body, keyed with the app secret —
   * Meta's own documented scheme for `X-Hub-Signature-256`. Reads the body
   * itself (the interface takes a plain `Request`, not a pre-read string),
   * so callers that also need the body afterward must pass a `.clone()` —
   * see app/api/ingest/meta/route.ts's own note on why.
   */
  async verify(req: Request): Promise<boolean> {
    const signatureHeader = req.headers.get("x-hub-signature-256");
    if (!signatureHeader?.startsWith("sha256=")) return false;

    const rawBody = await req.text();
    const expected = crypto.createHmac("sha256", requireEnv("META_APP_SECRET")).update(rawBody).digest("hex");
    const provided = signatureHeader.slice("sha256=".length);

    // Constant-time comparison — a signature check is exactly the kind of
    // comparison a naive `===` timing side-channel can leak, and
    // `crypto.timingSafeEqual` throws on mismatched lengths, so that's
    // checked explicitly first.
    const expectedBuf = Buffer.from(expected, "hex");
    const providedBuf = Buffer.from(provided, "hex");
    return expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);
  }

  /**
   * Meta's leadgen webhook nests `object` -> `entry[]` -> `changes[]`,
   * each with a `field`/`value` pair — only `field: "leadgen"` changes are
   * ever relevant (a page can be subscribed to other change types this
   * app doesn't handle). `accountRef` is Meta's own `page_id`, not this
   * app's internal `AdAccount.id` — `hydrate` resolves that lookup itself,
   * keeping this method's output channel-native, matching every other
   * adapter this interface is meant to support.
   */
  extract(payload: unknown): { externalId: string; accountRef: string }[] {
    const parsed = payload as Partial<MetaWebhookPayload> | null | undefined;
    if (!parsed?.entry) return [];

    return parsed.entry.flatMap((entry) =>
      (entry.changes ?? [])
        .filter((change) => change.field === "leadgen" && change.value?.leadgen_id && change.value?.page_id)
        .map((change) => ({ externalId: change.value.leadgen_id, accountRef: change.value.page_id })),
    );
  }

  /**
   * Fetches the full lead from the Graph API (`GET /{leadgen_id}`) using
   * the matching `AdAccount`'s page access token, plus its ad and form
   * for the attribution fields the lead endpoint alone doesn't carry
   * (campaign/adset/ad/form *names*, not just ids). The ad/form lookups
   * are best-effort (`.catch(() => null)`) — a lead is still worth
   * ingesting with a partial attribution if either side-lookup fails, and
   * this task's own scope stops at producing a `NormalizedLead`, not at
   * deciding what to do when attribution is incomplete (Task 3.3c's job).
   */
  async hydrate(externalId: string, accountRef: string): Promise<NormalizedLead> {
    const adAccount = await prisma.adAccount.findFirst({
      where: { channel: this.channel, externalId: accountRef, isActive: true },
    });
    if (!adAccount) {
      throw new Error(`No active Meta AdAccount configured for page_id=${accountRef}`);
    }

    const lead = await graphGet<GraphLeadResponse>(
      `${externalId}?fields=${encodeURIComponent("id,created_time,ad_id,form_id,is_organic,field_data")}`,
      adAccount.accessToken,
    );

    const [ad, form] = await Promise.all([
      lead.ad_id
        ? graphGet<GraphAdResponse>(`${lead.ad_id}?fields=${encodeURIComponent("name,adset{id,name},campaign{id,name}")}`, adAccount.accessToken).catch(
            () => null,
          )
        : Promise.resolve(null),
      lead.form_id ? graphGet<GraphFormResponse>(`${lead.form_id}?fields=name`, adAccount.accessToken).catch(() => null) : Promise.resolve(null),
    ]);

    const fullNameField = findFieldValue(lead.field_data, FULL_NAME_KEYS);
    const firstName = findFieldValue(lead.field_data, FIRST_NAME_KEYS);
    const lastName = findFieldValue(lead.field_data, LAST_NAME_KEYS);
    const fullName = fullNameField ?? (firstName || lastName ? `${firstName ?? ""} ${lastName ?? ""}`.trim() : undefined);

    return {
      externalId,
      fullName,
      phoneRaw: findFieldValue(lead.field_data, PHONE_KEYS),
      email: findFieldValue(lead.field_data, EMAIL_KEYS),
      attribution: {
        channel: this.channel,
        // Not exposed on this Graph API endpoint — Meta's lead object
        // carries no "fb"/"ig" platform field directly; deriving it (from
        // the ad/campaign naming convention plan-phase3.md §3.3 describes)
        // is Task 3.3c's own job, not this one's.
        platform: undefined,
        campaignId: ad?.campaign?.id,
        campaignName: ad?.campaign?.name,
        adsetId: ad?.adset?.id,
        adsetName: ad?.adset?.name,
        adId: lead.ad_id,
        adName: ad?.name,
        formId: lead.form_id,
        formName: form?.name,
        isOrganic: lead.is_organic,
      },
      answers: lead.field_data.map((field) => ({ key: field.name, value: field.values?.[0] ?? "" })),
      submittedAt: new Date(lead.created_time),
      raw: lead,
    };
  }
}

export const metaAdapter = new MetaAdapter();

/**
 * The webhook route's own "asynchronously trigger the hydration process"
 * step (Task 3.3a Step 3.6), run via `after()` so it survives past the
 * response being sent even on a serverless deployment (see
 * app/api/ingest/meta/route.ts's own note on why `after` over a bare
 * `void` call).
 *
 * Hydrates via the adapter, then hands the result to
 * `processHydratedLead` (lib/ingestion/processor.ts, Task 3.3c) to
 * actually become a `Lead` — that function owns the `CONVERTED` transition
 * (and the routing/attribution/qualifying-answer logic behind it); this
 * function's own job is just "run the two stages and record which one
 * failed if either did."
 */
export async function hydrateMetaLead(ingestedLeadId: string, externalId: string, accountRef: string): Promise<void> {
  await prisma.ingestedLead.update({
    where: { id: ingestedLeadId },
    data: { status: "HYDRATING", attempts: { increment: 1 } },
  });

  let normalized: NormalizedLead;
  try {
    normalized = await metaAdapter.hydrate(externalId, accountRef);
  } catch (err) {
    await prisma.ingestedLead.update({
      where: { id: ingestedLeadId },
      data: { status: "FAILED", lastError: err instanceof Error ? err.message : "Unknown hydration error", processedAt: new Date() },
    });
    return;
  }

  const adAccount = await prisma.adAccount.findFirst({ where: { channel: "meta", externalId: accountRef, isActive: true } });
  if (!adAccount) {
    // Hydration itself already re-verified this and would have thrown —
    // reaching here would mean the AdAccount was deactivated in the
    // narrow window between that check and this one. Treated as a normal
    // hydration failure, not a crash.
    await prisma.ingestedLead.update({
      where: { id: ingestedLeadId },
      data: { status: "FAILED", lastError: `AdAccount for page_id=${accountRef} is no longer active`, processedAt: new Date() },
    });
    return;
  }

  try {
    await processHydratedLead(adAccount.clinicId, adAccount.id, ingestedLeadId, normalized);
  } catch (err) {
    await prisma.ingestedLead.update({
      where: { id: ingestedLeadId },
      data: { status: "FAILED", lastError: err instanceof Error ? err.message : "Unknown processing error", processedAt: new Date() },
    });
  }
}
