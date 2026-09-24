import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";

// Prisma's driver adapter needs Node APIs, same reasoning every other cron
// route in this app already gives.
export const runtime = "nodejs";

/**
 * Task 4.3d — the appointment reminder sender. Deliberately not scoped to
 * one `clinicId`, same reasoning `expire-offers`/`process-import`/
 * `heartbeat` already give: there's no session on a cron-triggered request
 * to scope by, and this job's whole point is to sweep every tenant's due
 * reminders in one pass.
 *
 * There is no real outbound channel yet — the Notification Router
 * (plan-phase4.md §4.4) hasn't been built — so this is a placeholder send:
 * `console.log` stands in for the real call, same "log what would have
 * been sent" pattern `sendToMetaCapi` (lib/ingestion/meta-capi.ts) already
 * uses for its own not-yet-built external call. Whichever future task
 * wires up the real router replaces the body of the loop below, not this
 * route's own query/auth/status-transition shape.
 *
 * Triggered by Vercel Cron with an `Authorization: Bearer $CRON_SECRET`
 * header, same standard gate every other cron route in this app uses —
 * see `expire-offers`'s own note on why an unset `CRON_SECRET` correctly
 * rejects every request, including a legitimate scheduled one.
 */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || request.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const dueReminders = await prisma.appointmentReminder.findMany({
    where: { status: "QUEUED", scheduledFor: { lte: new Date() } },
    orderBy: { scheduledFor: "asc" },
  });

  let sentCount = 0;
  for (const reminder of dueReminders) {
    // Claim the row before sending: the `status: "QUEUED"` filter makes this
    // a compare-and-set, so if an overlapping run already claimed it,
    // `count` is 0 here and this run skips it instead of double-sending.
    const { count } = await prisma.appointmentReminder.updateMany({
      where: { id: reminder.id, status: "QUEUED" },
      data: { status: "SENT", sentAt: new Date() },
    });
    if (count === 0) continue;

    // Stands in for the real send — see this route's own doc comment on
    // why.
    console.log("[REMINDER SENT]", reminder);
    sentCount++;
  }

  return NextResponse.json({ sentCount, ranAt: new Date().toISOString() });
}
