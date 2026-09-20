import { getTranslations } from "next-intl/server";
import { getDoctors } from "@/app/actions/definitions";
import { DoctorsTable } from "./DoctorsTable";

export const dynamic = "force-dynamic";

/** ADMIN-only — see services/page.tsx's own note on `getServices()`; same
 * pattern here via `getDoctors()`. */
export default async function DoctorsPage() {
  const [doctors, t] = await Promise.all([getDoctors(), getTranslations("Definitions")]);

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("eyebrow")}</span>
        <h1 className="m-0 text-2xl font-extrabold tracking-[-.02em] text-navy-800">{t("tabs.doctors")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("descriptions.doctors")}</p>
      </div>
      <DoctorsTable data={doctors} />
    </div>
  );
}
