import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { checkAdAccountHealth } from "@/lib/ingestion/alarms";

// Prisma's driver adapter needs Node APIs, same reasoning as `expire-offers`
// and `process-import`.
export const runtime = "nodejs";

/**
 * Task 3.3e — the ad-account heartbeat. `AdAccount.lastLeadAt`'s own schema
 * comment already names this job; this is that job.
 *
 * All the actual health logic — token-expiry and median-based "silent
 * death" detection (a channel that historically delivers a lead every ~2
 * days but has gone quiet for 10 is almost certainly broken, not just
 * having a slow week), plus firing each failing account's own
 * `console.error` alarm — lives in `checkAdAccountHealth`
 * (lib/ingestion/alarms.ts). This route is just that function's auth-gated
 * HTTP entry point; it used to carry a second, simpler copy of these same
 * thresholds, which only meant an account's health could disagree
 * depending on which of the two ever got called.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  // Deliberately global, not scoped to one clinic — same reasoning
  // `expire-offers`/`process-import` already give: there's no session on a
  // cron-triggered request to scope by, and this job's whole point is to
  // sweep every tenant's ad accounts in one pass. `checkAdAccountHealth`
  // itself already applies `isActive: true`; the count here is only for
  // this response's own "how many did we look at" summary.
  const [checkedAccounts, results] = await Promise.all([
    prisma.adAccount.count({ where: { isActive: true } }),
    checkAdAccountHealth(),
  ]);

  return NextResponse.json({
    checkedAccounts,
    alarmCount: results.reduce((sum, result) => sum + result.issues.length, 0),
    results,
    ranAt: new Date().toISOString(),
  });
}
