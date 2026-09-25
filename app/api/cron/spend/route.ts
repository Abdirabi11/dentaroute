import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { reportingRefOf, syncAdSpend, type SpendSyncResult } from "@/lib/ingestion/spend";

// Prisma's driver adapter needs Node APIs, same reasoning every other cron
// route in this app already gives.
export const runtime = "nodejs";

/** Platforms restate recent figures, so every run re-fetches a rolling
 * window (plan-phase4.md §4.6): today plus the 7 days before it. */
const WINDOW_DAYS_BACK = 7;

/** Channels whose `externalId` is NOT the spend-reporting id (Meta: a Page,
 * Google: a lead form), so they can't be synced until `reportingAccountId`
 * is set. TikTok's advertiser id serves both purposes. */
const NEEDS_REPORTING_ID = new Set(["meta", "google"]);

function utcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Task 4.6a — nightly ad spend sync into `AdSpendDaily`, scheduled at 01:30
 * UTC so it lands before the 02:30 attribution rollup reads it. Global
 * across tenants, same as every other cron route here.
 *
 * Several `AdAccount` rows can share one reporting account (one Google row
 * per lead form, all under the same customer id) — each reporting account
 * is synced once. One failing account doesn't stop the rest; failures and
 * skips are listed in the response.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const now = new Date();
  const range = {
    from: utcDateKey(new Date(now.getTime() - WINDOW_DAYS_BACK * 24 * 60 * 60 * 1000)),
    to: utcDateKey(now),
  };

  const accounts = await prisma.adAccount.findMany({ where: { isActive: true }, orderBy: { id: "asc" } });

  const synced: SpendSyncResult[] = [];
  const skipped: { accountId: string; reason: string }[] = [];
  const failed: { accountId: string; channel: string; error: string }[] = [];
  const seen = new Set<string>();

  for (const account of accounts) {
    if (NEEDS_REPORTING_ID.has(account.channel) && !account.reportingAccountId) {
      skipped.push({ accountId: account.id, reason: "reportingAccountId not set" });
      continue;
    }
    const key = `${account.clinicId}|${account.channel}|${reportingRefOf(account)}`;
    if (seen.has(key)) {
      skipped.push({ accountId: account.id, reason: "reporting account already synced this run" });
      continue;
    }
    seen.add(key);

    try {
      synced.push(await syncAdSpend(account.clinicId, account, range));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error("[SPEND SYNC FAILED]", account.id, account.channel, error);
      failed.push({ accountId: account.id, channel: account.channel, error });
    }
  }

  return NextResponse.json(
    {
      range,
      syncedCount: synced.length,
      failedCount: failed.length,
      skippedCount: skipped.length,
      synced,
      failed,
      skipped,
      ranAt: now.toISOString(),
    },
    { status: failed.length > 0 ? 500 : 200 },
  );
}
