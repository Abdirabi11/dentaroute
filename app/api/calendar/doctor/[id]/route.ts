import { NextResponse, type NextRequest } from "next/server";
import { buildDoctorCalendar, isValidDoctorCalendarToken } from "@/lib/services/doctor-calendar";

// `crypto` (token check) and Prisma's driver adapter need Node APIs.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Task 4.3 — a doctor's read-only iCal feed, for subscribing from a phone
 * calendar (see lib/services/doctor-calendar.ts). No CRM session: the
 * signed `?token=` is the credential. A wrong token and an unknown doctor
 * both return the same 404, so the endpoint never confirms which doctor
 * ids exist.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const { id } = await ctx.params;
  const doctorId = id.replace(/\.ics$/, "");
  if (!isValidDoctorCalendarToken(doctorId, req.nextUrl.searchParams.get("token"))) {
    return new NextResponse("Not found", { status: 404 });
  }

  const calendar = await buildDoctorCalendar(doctorId);
  if (!calendar) {
    return new NextResponse("Not found", { status: 404 });
  }

  return new NextResponse(calendar.ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${calendar.fileName}"`,
      // Contains patient names: never cache in shared caches.
      "Cache-Control": "private, max-age=300",
    },
  });
}
