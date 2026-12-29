import crypto from "node:crypto";
import { prisma } from "@/lib/db";

/* -------------------------------------------------------------------------
 * Task 4.3 — the doctor's calendar feed (plan-phase4.md §4.3: "read-only
 * signed iCal URL per doctor, so their phone calendar shows the schedule
 * without needing a CRM login").
 *
 * Signed, not guessable: the URL carries an HMAC of the doctor id, so
 * knowing (or enumerating) a doctor id is not enough to read a schedule
 * that contains patient names. Rotating `NEXTAUTH_SECRET` invalidates every
 * feed link at once; there is no per-doctor revocation yet.
 *
 * Events come from the doctor's DOCTOR-kind `Resource`s via
 * `AppointmentResource`. Cancelled appointments hold no resources
 * (lib/services/scheduling.ts), so they drop out of the feed and
 * subscribed calendars remove them on the next refresh.
 * ---------------------------------------------------------------------- */

const TOKEN_CONTEXT = "doctor-calendar:v1:";
const PAST_DAYS = 30;
const FUTURE_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

export function doctorCalendarToken(doctorId: string): string {
  return crypto
    .createHmac("sha256", process.env.NEXTAUTH_SECRET!)
    .update(TOKEN_CONTEXT + doctorId)
    .digest("hex")
    .slice(0, 40);
}

export function isValidDoctorCalendarToken(doctorId: string, token: string | null): boolean {
  if (!token) return false;
  const expected = Buffer.from(doctorCalendarToken(doctorId));
  const provided = Buffer.from(token);
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

export function doctorCalendarPath(doctorId: string): string {
  return `/api/calendar/doctor/${encodeURIComponent(doctorId)}?token=${doctorCalendarToken(doctorId)}`;
}

/* ---------------------------------------------------------------- iCal */

/** RFC 5545 §3.3.11 TEXT escaping. */
function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** RFC 5545 §3.1: lines longer than 75 octets are folded with CRLF + space,
 * never splitting a multi-byte UTF-8 character. */
function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74; // continuation lines start with a space
    if (currentBytes + bytes > limit) {
      parts.push(current);
      current = "";
      currentBytes = 0;
    }
    current += char;
    currentBytes += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** UTC basic format: 20260925T093000Z. */
function icsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export interface DoctorCalendar {
  fileName: string;
  ics: string;
}

/** `null` when the doctor doesn't exist or is archived. */
export async function buildDoctorCalendar(doctorId: string, now: Date = new Date()): Promise<DoctorCalendar | null> {
  const doctor = await prisma.doctor.findUnique({
    where: { id: doctorId },
    select: { id: true, fullName: true, isActive: true, clinic: { select: { name: true, timezone: true } } },
  });
  if (!doctor || !doctor.isActive) return null;

  const appointments = await prisma.appointment.findMany({
    where: {
      resources: { some: { resource: { doctorId } } },
      status: { not: "CANCELLED" },
      startsAt: { gte: new Date(now.getTime() - PAST_DAYS * DAY_MS), lt: new Date(now.getTime() + FUTURE_DAYS * DAY_MS) },
    },
    select: {
      id: true,
      title: true,
      startsAt: true,
      endsAt: true,
      status: true,
      patient: { select: { firstName: true, lastName: true } },
      hospital: { select: { name: true } },
    },
    orderBy: { startsAt: "asc" },
  });

  const stamp = icsDate(now);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DentaRoute//Doctor Schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(`${doctor.fullName} — ${doctor.clinic.name}`)}`,
    `X-WR-TIMEZONE:${doctor.clinic.timezone}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const appointment of appointments) {
    // Title + patient name only — never clinical notes.
    const summary = `${appointment.title} — ${appointment.patient.firstName} ${appointment.patient.lastName}`;
    lines.push(
      "BEGIN:VEVENT",
      // The suffix is the project's old name on purpose: calendars match events
      // by UID, so changing it would duplicate them for existing subscribers.
      `UID:${appointment.id}@dental-offer-generator`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(appointment.startsAt)}`,
      `DTEND:${icsDate(appointment.endsAt)}`,
      `SUMMARY:${escapeText(summary)}`,
      ...(appointment.hospital ? [`LOCATION:${escapeText(appointment.hospital.name)}`] : []),
      `STATUS:${appointment.status === "SCHEDULED" ? "TENTATIVE" : "CONFIRMED"}`,
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");

  const slug = doctor.fullName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "doctor";
  return { fileName: `${slug}-schedule.ics`, ics: lines.map(foldLine).join("\r\n") + "\r\n" };
}
