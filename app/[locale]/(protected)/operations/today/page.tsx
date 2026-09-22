import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { getTodaysLegs } from "@/app/actions/operations";
import { TodayBoard } from "@/components/operations/TodayBoard";
import { OperationsTabs } from "@/components/operations/OperationsTabs";

export const dynamic = "force-dynamic";

/**
 * Day-to-day airport/hotel coordination board — every flight and transfer
 * leg scheduled *today, in the clinic's own timezone* (see `getTodaysLegs`,
 * lib/services/operations.ts, for the boundary math), across every
 * operation, with no ownership scoping — same "visible to every agent"
 * posture as `/operations` itself.
 */
export default async function OperationsTodayPage() {
  const t = await getTranslations("Operations.todayPage");
  await requireSessionUser();
  const legs = await getTodaysLegs();

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("description")}</p>
      </div>

      <OperationsTabs active="today" />

      <TodayBoard legs={legs} />
    </main>
  );
}
