import type { AdAccount } from "@prisma/client";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 4.6a — daily ad spend ingestion (plan-phase4.md §4.6, "Ad spend
 * ingestion"). One fetcher per platform, each returning ad-level, per-day
 * rows in the AD ACCOUNT's own currency (conversion happens later, in the
 * attribution rollup), with spend already in minor units.
 *
 * Which id each platform reports under — `reportingAccountId`, falling back
 * to `externalId` (see the schema note on `AdAccount.reportingAccountId`):
 *   Meta    ad account id (`act_…`)   token: account.accessToken (needs ads_read)
 *   Google  customer id (no dashes)    token: account.accessToken is the OAuth
 *                                      *refresh* token; app-level credentials
 *                                      come from GOOGLE_ADS_* env vars
 *   TikTok  advertiser id              token: account.accessToken
 * ---------------------------------------------------------------------- */

export interface SpendDateRange {
  /** Inclusive `YYYY-MM-DD`, in the ad account's own reporting timezone
   * (every platform buckets days that way). */
  from: string;
  to: string;
}

/** One `AdSpendDaily` row, minus the generated columns. `adId` is required:
 * every fetcher reports at ad level, and it's part of the upsert key. */
export interface SpendRow {
  clinicId: string;
  channel: string;
  accountRef: string;
  campaignId: string;
  adsetId: string | null;
  adId: string;
  date: Date;
  spendMinor: number;
  currency: string;
  impressions: number | null;
  clicks: number | null;
  leads: number | null;
}

type SpendFetcher = (account: AdAccount, range: SpendDateRange) => Promise<SpendRow[]>;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is missing — required for ad spend ingestion.`);
  }
  return value;
}

/** The id this account's spend is reported — and stored in
 * `AdSpendDaily.accountRef` — under. Google customer ids are written with
 * dashes in its UI but used without them in the API. */
export function reportingRefOf(account: AdAccount): string {
  const ref = account.reportingAccountId ?? account.externalId;
  return account.channel === "google" ? ref.replace(/-/g, "") : ref;
}

/** Minor-unit digits for a currency (2 for EUR/GBP/TRY/USD, 0 for JPY…),
 * from the runtime's own ISO 4217 data rather than a hard-coded 100. */
function minorDigits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

/** "12.34" (major units, as Meta/TikTok report spend) → 1234. */
function majorToMinor(value: string | number | undefined, currency: string): number {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.round(amount * 10 ** minorDigits(currency)) : 0;
}

function toInt(value: string | number | undefined): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function dbDate(dateKey: string): Date {
  return new Date(`${dateKey.slice(0, 10)}T00:00:00Z`);
}

/** Platforms often return a row for every ad-day, delivering or not. */
function hasActivity(row: SpendRow): boolean {
  return row.spendMinor > 0 || (row.impressions ?? 0) > 0 || (row.clicks ?? 0) > 0;
}

async function fetchJson<T>(url: string, init: RequestInit, label: string): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`${label} request failed (${response.status}): ${body.slice(0, 500)}`);
  }
  return (await response.json()) as T;
}

/* -------------------------------------------------------------------------
 * Meta — Graph API Insights, ad level, one row per day (`time_increment=1`).
 * ---------------------------------------------------------------------- */

// Same version the Meta lead adapter pins (lib/ingestion/meta-adapter.ts) —
// bump both together.
const META_GRAPH_BASE = "https://graph.facebook.com/v21.0";

interface MetaInsightsRow {
  campaign_id?: string;
  adset_id?: string;
  ad_id?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  account_currency?: string;
  date_start?: string;
}

interface MetaInsightsPage {
  data?: MetaInsightsRow[];
  paging?: { next?: string };
}

const fetchMetaSpend: SpendFetcher = async (account, range) => {
  const ref = reportingRefOf(account);
  const actId = ref.startsWith("act_") ? ref : `act_${ref}`;

  const url = new URL(`${META_GRAPH_BASE}/${actId}/insights`);
  url.searchParams.set("level", "ad");
  url.searchParams.set("time_increment", "1");
  url.searchParams.set("time_range", JSON.stringify({ since: range.from, until: range.to }));
  url.searchParams.set("fields", "campaign_id,adset_id,ad_id,spend,impressions,clicks,account_currency");
  url.searchParams.set("limit", "500");
  url.searchParams.set("access_token", account.accessToken);

  const rows: SpendRow[] = [];
  // `paging.next` is a complete URL (token included) — follow it verbatim.
  let next: string | undefined = url.toString();
  while (next) {
    const page: MetaInsightsPage = await fetchJson<MetaInsightsPage>(next, {}, "Meta Insights");
    for (const row of page.data ?? []) {
      if (!row.ad_id || !row.campaign_id || !row.date_start || !row.account_currency) continue;
      rows.push({
        clinicId: account.clinicId,
        channel: account.channel,
        accountRef: ref,
        campaignId: row.campaign_id,
        adsetId: row.adset_id ?? null,
        adId: row.ad_id,
        date: dbDate(row.date_start),
        spendMinor: majorToMinor(row.spend, row.account_currency),
        currency: row.account_currency,
        impressions: toInt(row.impressions),
        clicks: toInt(row.clicks),
        leads: null,
      });
    }
    next = page.paging?.next;
  }
  return rows;
};

/* -------------------------------------------------------------------------
 * Google Ads — REST `googleAds:search` with GAQL. v25 (released 2026-07,
 * sunsets 2027-08). Cost arrives in micros of the account currency.
 * ---------------------------------------------------------------------- */

const GOOGLE_ADS_API_BASE = "https://googleads.googleapis.com/v25";

interface GoogleTokenResponse {
  access_token?: string;
}

interface GoogleAdsRow {
  customer?: { currencyCode?: string };
  campaign?: { id?: string };
  adGroup?: { id?: string };
  adGroupAd?: { ad?: { id?: string } };
  metrics?: { costMicros?: string; impressions?: string; clicks?: string };
  segments?: { date?: string };
}

interface GoogleAdsSearchPage {
  results?: GoogleAdsRow[];
  nextPageToken?: string;
}

/** Google OAuth access tokens live an hour, so each sync trades the
 * stored refresh token for a fresh one. */
async function googleAccessToken(refreshToken: string): Promise<string> {
  const token = await fetchJson<GoogleTokenResponse>(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: requireEnv("GOOGLE_ADS_CLIENT_ID"),
        client_secret: requireEnv("GOOGLE_ADS_CLIENT_SECRET"),
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    },
    "Google OAuth",
  );
  if (!token.access_token) throw new Error("Google OAuth returned no access token");
  return token.access_token;
}

const fetchGoogleSpend: SpendFetcher = async (account, range) => {
  const customerId = reportingRefOf(account);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${await googleAccessToken(account.accessToken)}`,
    "developer-token": requireEnv("GOOGLE_ADS_DEVELOPER_TOKEN"),
  };
  // Only needed when access is granted through a manager (MCC) account.
  if (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) {
    headers["login-customer-id"] = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID.replace(/-/g, "");
  }

  // `segments.date` splits the metrics per day; without it GAQL returns one
  // total for the whole range.
  const query = `
    SELECT customer.currency_code, campaign.id, ad_group.id, ad_group_ad.ad.id,
           metrics.cost_micros, metrics.impressions, metrics.clicks, segments.date
    FROM ad_group_ad
    WHERE segments.date BETWEEN '${range.from}' AND '${range.to}'`;

  const rows: SpendRow[] = [];
  let pageToken: string | undefined;
  do {
    const page: GoogleAdsSearchPage = await fetchJson<GoogleAdsSearchPage>(
      `${GOOGLE_ADS_API_BASE}/customers/${customerId}/googleAds:search`,
      { method: "POST", headers, body: JSON.stringify({ query, pageToken }) },
      "Google Ads",
    );
    for (const row of page.results ?? []) {
      const currency = row.customer?.currencyCode;
      const adId = row.adGroupAd?.ad?.id;
      const campaignId = row.campaign?.id;
      const date = row.segments?.date;
      if (!currency || !adId || !campaignId || !date) continue;
      rows.push({
        clinicId: account.clinicId,
        channel: account.channel,
        accountRef: customerId,
        campaignId,
        adsetId: row.adGroup?.id ?? null,
        adId,
        date: dbDate(date),
        // micros → minor units: 1 major = 1,000,000 micros = 10^digits minor.
        spendMinor: Math.round(Number(row.metrics?.costMicros ?? 0) / 10 ** (6 - minorDigits(currency))),
        currency,
        impressions: toInt(row.metrics?.impressions),
        clicks: toInt(row.metrics?.clicks),
        leads: null,
      });
    }
    pageToken = page.nextPageToken || undefined;
  } while (pageToken);
  return rows;
};

/* -------------------------------------------------------------------------
 * TikTok — Business API integrated report, ad level, per day. Request shape
 * from TikTok's reporting endpoint as modelled by the bububa/tiktok-business
 * client; `currency` is only returned when an id dimension is present.
 * ---------------------------------------------------------------------- */

const TIKTOK_REPORT_URL = "https://business-api.tiktok.com/open_api/v1.3/report/integrated/get/";
const TIKTOK_PAGE_SIZE = 1000;

interface TikTokReportRow {
  dimensions?: { ad_id?: string; stat_time_day?: string };
  metrics?: {
    campaign_id?: string;
    adgroup_id?: string;
    spend?: string;
    impressions?: string;
    clicks?: string;
    currency?: string;
  };
}

interface TikTokReportResponse {
  code?: number;
  message?: string;
  data?: { list?: TikTokReportRow[]; page_info?: { page?: number; total_page?: number } };
}

const fetchTikTokSpend: SpendFetcher = async (account, range) => {
  const advertiserId = reportingRefOf(account);
  const rows: SpendRow[] = [];

  for (let page = 1, totalPages = 1; page <= totalPages; page++) {
    const url = new URL(TIKTOK_REPORT_URL);
    url.searchParams.set("advertiser_id", advertiserId);
    url.searchParams.set("report_type", "BASIC");
    url.searchParams.set("data_level", "AUCTION_AD");
    url.searchParams.set("dimensions", JSON.stringify(["ad_id", "stat_time_day"]));
    url.searchParams.set("metrics", JSON.stringify(["campaign_id", "adgroup_id", "spend", "impressions", "clicks", "currency"]));
    url.searchParams.set("start_date", range.from);
    url.searchParams.set("end_date", range.to);
    url.searchParams.set("page", String(page));
    url.searchParams.set("page_size", String(TIKTOK_PAGE_SIZE));

    const body = await fetchJson<TikTokReportResponse>(url.toString(), { headers: { "Access-Token": account.accessToken } }, "TikTok report");
    // TikTok answers HTTP 200 even on failure; the envelope `code` is the truth.
    if (body.code !== 0) {
      throw new Error(`TikTok report error ${body.code}: ${body.message ?? "unknown"}`);
    }

    for (const row of body.data?.list ?? []) {
      const adId = row.dimensions?.ad_id;
      const day = row.dimensions?.stat_time_day; // "YYYY-MM-DD 00:00:00"
      const currency = row.metrics?.currency;
      const campaignId = row.metrics?.campaign_id;
      if (!adId || !day || !currency || !campaignId) continue;
      rows.push({
        clinicId: account.clinicId,
        channel: account.channel,
        accountRef: advertiserId,
        campaignId,
        adsetId: row.metrics?.adgroup_id ?? null,
        adId,
        date: dbDate(day),
        spendMinor: majorToMinor(row.metrics?.spend, currency),
        currency,
        impressions: toInt(row.metrics?.impressions),
        clicks: toInt(row.metrics?.clicks),
        leads: null,
      });
    }
    totalPages = body.data?.page_info?.total_page ?? 1;
  }
  return rows;
};

/* -------------------------------------------------------------------------
 * Sync
 * ---------------------------------------------------------------------- */

const FETCHERS: Record<string, SpendFetcher> = {
  meta: fetchMetaSpend,
  google: fetchGoogleSpend,
  tiktok: fetchTikTokSpend,
};

export interface SpendSyncResult {
  accountId: string;
  channel: string;
  accountRef: string;
  upserted: number;
  removed: number;
}

/**
 * Fetches one account's spend for `range` and writes it to `AdSpendDaily`
 * in one transaction:
 * - upsert on `@@unique([clinicId, channel, adId, date])`, so re-fetching
 *   an overlapping window updates restated figures in place;
 * - then delete this account's rows in the window the platform no longer
 *   returned — an ad-day restated down to nothing must not keep its old
 *   spend.
 */
export async function syncAdSpend(clinicId: string, account: AdAccount, range: SpendDateRange): Promise<SpendSyncResult> {
  if (account.clinicId !== clinicId) {
    throw new Error("AdAccount does not belong to this clinic");
  }
  const fetcher = FETCHERS[account.channel];
  if (!fetcher) {
    throw new Error(`No spend fetcher for channel "${account.channel}"`);
  }

  const rows = (await fetcher(account, range)).filter(hasActivity);
  const accountRef = reportingRefOf(account);
  const fetchedAt = new Date();

  return prisma.$transaction(
    async (tx) => {
      const keptIds: string[] = [];
      for (const row of rows) {
        const { clinicId: rowClinicId, channel, adId, date, ...values } = row;
        const saved = await tx.adSpendDaily.upsert({
          where: { clinicId_channel_adId_date: { clinicId: rowClinicId, channel, adId, date } },
          create: { ...row, fetchedAt },
          update: { ...values, fetchedAt },
          select: { id: true },
        });
        keptIds.push(saved.id);
      }

      const { count: removed } = await tx.adSpendDaily.deleteMany({
        where: {
          clinicId,
          channel: account.channel,
          accountRef,
          date: { gte: dbDate(range.from), lte: dbDate(range.to) },
          id: { notIn: keptIds },
        },
      });

      return { accountId: account.id, channel: account.channel, accountRef, upserted: keptIds.length, removed };
    },
    // Hundreds of ad-days per account is normal; the 5s default is too tight.
    { timeout: 60_000 },
  );
}
