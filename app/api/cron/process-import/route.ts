import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { processImportBatch } from "@/lib/services/import/importer";

// Prisma's driver adapter needs Node APIs, same reasoning as the PDF
// export routes and `expire-offers`.
export const runtime = "nodejs";

/**
 * Phase 2 Task 21 — the cron tick that drives a MedicalCRM import to
 * completion one page at a time. Same "standard Vercel Cron" security as
 * `expire-offers`: a bare `Authorization: Bearer $CRON_SECRET` header,
 * checked against the `CRON_SECRET` project env var (an operator step, not
 * a code one — until it's set, every request here is correctly rejected).
 *
 * Deliberately global, not scoped to one clinic — same reasoning as
 * `expire-offers`: there's no session on a cron-triggered request to scope
 * by, and this job's whole point is to advance whichever tenant's import
 * is oldest, one tick at a time, across every tenant in the system.
 *
 * `processImportBatch` (Task 20) already updates `ImportBatch.status` to
 * `COMPLETED` itself the moment its cursor has no next page left — this
 * route doesn't re-implement that transition, only reports whatever status
 * that call left the batch in.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const batch = await prisma.importBatch.findFirst({
    where: { status: "RUNNING" },
    orderBy: { startedAt: "asc" },
    select: { id: true, clinicId: true },
  });

  if (!batch) {
    return NextResponse.json({ processed: 0, status: "idle", ranAt: new Date().toISOString() });
  }

  const result = await processImportBatch(batch.clinicId, batch.id);

  return NextResponse.json({
    batchId: batch.id,
    processed: result.fetched,
    created: result.created,
    updated: result.updated,
    skipped: result.skipped,
    errored: result.errored,
    status: result.isComplete ? "COMPLETED" : "RUNNING",
    ranAt: new Date().toISOString(),
  });
}
