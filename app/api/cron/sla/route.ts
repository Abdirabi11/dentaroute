import { NextResponse, type NextRequest } from "next/server";
import { AUTO_REASSIGN_AFTER_MINUTES, FIRST_CONTACT_SLA_MINUTES, runSlaSweep } from "@/lib/services/sla";

// Prisma's driver adapter needs Node APIs, same reasoning every other cron
// route in this app already gives.
export const runtime = "nodejs";

/**
 * Phase 5 — the SLA sweep, every 5 minutes (vercel.json). Flags assigned
 * NEW leads untouched 15 minutes after assignment as rotting (SLA_BREACH),
 * and returns ones untouched after 2 hours to the unassigned pool
 * (AUTO_REASSIGNED). Rules and idempotency: lib/services/sla.ts. Global
 * across tenants, same as every other cron route here.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const result = await runSlaSweep();
  return NextResponse.json({
    ...result,
    rules: { breachAfterMinutes: FIRST_CONTACT_SLA_MINUTES, reassignAfterMinutes: AUTO_REASSIGN_AFTER_MINUTES },
    ranAt: new Date().toISOString(),
  });
}
