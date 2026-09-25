import { NextResponse, type NextRequest } from "next/server";
import type { DeliveryStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { clinicFormatter } from "@/lib/datetime";
import { DEFAULT_CHANNELS, notify, type Channel } from "@/lib/notify/router";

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
 * Each due reminder is claimed atomically, then handed to the Notification
 * Router (lib/notify/router.ts, plan-phase4.md §4.4), which handles consent,
 * channel fallback and the `OutboundMessage` ledger. The reminder's own
 * `channel` is tried first, then the rest of the default chain. Its final
 * status mirrors the router's outcome: `SENT` (with `outboundId` pointing
 * at the winning ledger row), `BLOCKED_BY_CONSENT` if every attempt was
 * blocked, otherwise `FAILED`.
 *
 * Only reminders for still-live appointments (`SCHEDULED`/`CONFIRMED`) are
 * picked up — a cancelled appointment's reminders are left `QUEUED` and
 * never sent.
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
    where: {
      status: "QUEUED",
      scheduledFor: { lte: new Date() },
      appointment: { status: { in: ["SCHEDULED", "CONFIRMED"] } },
    },
    orderBy: { scheduledFor: "asc" },
    select: {
      id: true,
      channel: true,
      offsetHours: true,
      appointment: {
        select: {
          clinicId: true,
          patientId: true,
          startsAt: true,
          clinic: { select: { name: true, timezone: true } },
          patient: { select: { contactLang: true, nativeLang: true } },
        },
      },
    },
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

    const { appointment } = reminder;
    const locale = appointment.patient.contactLang ?? appointment.patient.nativeLang ?? "en";
    // Deliberately no appointment title/notes — plan-phase4.md §4.4 forbids
    // PHI in an SMS body, and the router may fall back to SMS.
    const variables = {
      clinicName: appointment.clinic.name,
      appointmentTime: clinicFormatter(appointment.clinic, locale).format(appointment.startsAt),
      hoursBefore: String(reminder.offsetHours),
    };

    let finalStatus: DeliveryStatus = "FAILED";
    let outboundId: string | null = null;
    try {
      const attempts = await notify({
        clinicId: appointment.clinicId,
        patientId: appointment.patientId,
        templateKey: "appointment_reminder",
        locale,
        variables,
        purpose: "REMINDER",
        preferredChannels: [reminder.channel as Channel, ...DEFAULT_CHANNELS],
        urgency: reminder.offsetHours <= 2 ? "high" : "normal",
      });
      const sent = attempts.find((a) => a.status === "SENT");
      if (sent) {
        finalStatus = "SENT";
        outboundId = sent.id;
      } else if (attempts.some((a) => a.status === "BLOCKED_BY_BUDGET")) {
        finalStatus = "BLOCKED_BY_BUDGET";
      } else if (attempts.length > 0 && attempts.every((a) => a.status === "BLOCKED_BY_CONSENT")) {
        finalStatus = "BLOCKED_BY_CONSENT";
      }
    } catch (err) {
      // One reminder's failure must not abort the rest of the sweep.
      console.error("[REMINDER FAILED]", reminder.id, err);
    }

    await prisma.appointmentReminder.update({
      where: { id: reminder.id },
      data: { status: finalStatus, outboundId, sentAt: finalStatus === "SENT" ? new Date() : null },
    });
    if (finalStatus === "SENT") sentCount++;
  }

  return NextResponse.json({ sentCount, ranAt: new Date().toISOString() });
}
