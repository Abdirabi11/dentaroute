import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { PlanStatus } from "@/app/generated/prisma/enums";

// Prisma's driver adapter needs Node APIs, same reasoning as the PDF
// export routes.
export const runtime = "nodejs";

/**
 * SAAS-07: sweeps every clinic's `TreatmentPlan`s — deliberately not
 * scoped to one `clinicId` the way every other query in this app is. There
 * is no session on a cron-triggered request to scope by; this job's whole
 * job is to run across every tenant in one pass.
 *
 * Triggered by Vercel Cron (see the root `vercel.json`), which calls this
 * with a GET request and an `Authorization: Bearer $CRON_SECRET` header
 * automatically once `CRON_SECRET` is set as a project env var — the
 * "standard Vercel Cron security" this task asked for. `CRON_SECRET`
 * itself isn't set anywhere by this change (that's an operator step, not
 * a code one — see the summary given alongside this route): until it is,
 * every request here is correctly rejected, including a legitimate
 * scheduled one, rather than silently accepting requests with no real
 * secret configured to check against.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  // `deletedAt: null` (SEC-07): a soft-deleted plan's status is never
  // touched by anything — it's retained, hidden data, not a live offer
  // that can meaningfully "expire".
  const { count } = await prisma.treatmentPlan.updateMany({
    where: {
      validUntil: { lt: new Date() },
      status: { in: [PlanStatus.DRAFT, PlanStatus.SENT] },
      deletedAt: null,
    },
    data: { status: PlanStatus.EXPIRED },
  });

  return NextResponse.json({ expiredCount: count, ranAt: new Date().toISOString() });
}
