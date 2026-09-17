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
  await requireSessionUser();
  const legs = await getTodaysLegs();

  return (
    <main className="mx-auto w-full max-w-[1240px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">CRM</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">Operations</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">
          Every flight and transfer leg happening today, sorted chronologically and shown in each leg&apos;s own local time.
        </p>
      </div>

      <OperationsTabs active="today" />

      <TodayBoard legs={legs} />
    </main>
  );
}
