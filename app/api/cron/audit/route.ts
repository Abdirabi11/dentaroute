import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { runClinicAudit, type ClinicAuditResult } from "@/lib/services/audit";

// Prisma's driver adapter needs Node APIs, same reasoning every other cron
// route in this app already gives.
export const runtime = "nodejs";

/**
 * The overnight audit behind the owner's "Things to check" cards. Once a
 * night (vercel.json), audits every clinic's previous local day for ghost
 * calls and fake progress — rules in lib/services/audit.ts. Safe to re-run:
 * an alert already raised for the same rule, agent, lead and day is skipped.
 *
 * One clinic failing doesn't stop the others; its error is returned in the
 * response.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const now = new Date();
  const clinics = await prisma.clinic.findMany({ select: { id: true, timezone: true } });

  const results: ClinicAuditResult[] = [];
  const failures: { clinicId: string; error: string }[] = [];
  for (const clinic of clinics) {
    try {
      results.push(await runClinicAudit(clinic, now));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error("[AUDIT FAILED]", clinic.id, error);
      failures.push({ clinicId: clinic.id, error });
    }
  }

  return NextResponse.json({ results, failures, ranAt: now.toISOString() }, { status: failures.length > 0 ? 500 : 200 });
}
