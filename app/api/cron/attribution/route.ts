import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { rollupClinicAttribution, type RollupResult } from "@/lib/services/attribution";

// Prisma's driver adapter needs Node APIs, same reasoning every other cron
// route in this app already gives.
export const runtime = "nodejs";

const DEFAULT_WINDOW_DAYS = 90;
const MAX_WINDOW_DAYS = 1095;

/**
 * Task 4.6 — the nightly `AttributionDaily` rollup (see
 * lib/services/attribution.ts for the join, FX and dating rules). Global,
 * not clinic-scoped, same reasoning as every other cron route here: no
 * session to scope by, and the job's point is to sweep every tenant.
 *
 * Rewrites a rolling window (default 90 days) rather than just "yesterday":
 * platforms restate recent spend, and a lead's qualified status changes
 * after its creation day. `?days=N` (max 1095) widens it for a one-off
 * backfill — e.g. the first run after deploy.
 *
 * One clinic failing (e.g. an unknown currency with no FX rate) doesn't
 * stop the others; its error is returned in the response.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const requestedDays = Number(request.nextUrl.searchParams.get("days") ?? DEFAULT_WINDOW_DAYS);
  const days = Number.isInteger(requestedDays) && requestedDays > 0 ? Math.min(requestedDays, MAX_WINDOW_DAYS) : DEFAULT_WINDOW_DAYS;

  const clinics = await prisma.clinic.findMany({ select: { id: true, timezone: true } });

  const results: RollupResult[] = [];
  const failures: { clinicId: string; error: string }[] = [];
  for (const clinic of clinics) {
    try {
      results.push(await rollupClinicAttribution(clinic.id, clinic.timezone, days));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error("[ATTRIBUTION ROLLUP FAILED]", clinic.id, error);
      failures.push({ clinicId: clinic.id, error });
    }
  }

  return NextResponse.json({ days, results, failures, ranAt: new Date().toISOString() }, { status: failures.length > 0 ? 500 : 200 });
}
