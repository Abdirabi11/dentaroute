import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { getDoctors } from "@/app/actions/definitions";
import { doctorCalendarPath } from "@/lib/services/doctor-calendar";
import { DoctorsTable } from "./DoctorsTable";
import { DoctorCalendarFeeds } from "./DoctorCalendarFeeds";

export const dynamic = "force-dynamic";

/** ADMIN-only — see services/page.tsx's own note on `getServices()`; same
 * pattern here via `getDoctors()`. */
export default async function DoctorsPage() {
  const [doctors, t, headerList] = await Promise.all([getDoctors(), getTranslations("Definitions"), headers()]);

  // Calendar apps need an absolute URL; prefer the configured public URL,
  // else the host this admin is browsing on.
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? (host ? `${headerList.get("x-forwarded-proto") ?? "https"}://${host}` : "");
  const feeds = doctors
    .filter((doctor) => doctor.isActive)
    .map((doctor) => ({ doctorId: doctor.id, fullName: doctor.fullName, url: `${origin}${doctorCalendarPath(doctor.id)}` }));

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("eyebrow")}</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">{t("tabs.doctors")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("descriptions.doctors")}</p>
      </div>
      <DoctorsTable data={doctors} />
      <DoctorCalendarFeeds feeds={feeds} />
    </div>
  );
}
