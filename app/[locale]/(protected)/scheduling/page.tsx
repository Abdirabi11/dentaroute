import { getTranslations } from "next-intl/server";
import { prisma } from "@/lib/db";
import { requireSessionUser } from "@/lib/session";
import { listAppointments, listResources } from "@/app/actions/scheduling";
import { listPatients } from "@/app/actions/patients";
import { CalendarBoard } from "@/components/scheduling/CalendarBoard";

export const dynamic = "force-dynamic";

interface SchedulingPageProps {
  searchParams: Promise<{ date?: string }>;
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** "Today" in the *clinic's* own timezone, as a plain `YYYY-MM-DD` — the
 * `en-CA` locale is a plain trick to get `Intl.DateTimeFormat` to emit
 * that exact ISO ordering without hand-assembling it from `formatToParts`,
 * same reasoning this app already leans on elsewhere for a quick locale
 * choice purely for its formatting shape. */
function todayInTimezone(timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date());
}

/**
 * Task 4.3b/4.3c — the scheduling dashboard. Originally placed under
 * `/admin/scheduling`; moved here, out of `/admin`, because this is a
 * day-to-day coordinator (AGENT) tool, not an admin-only one — plan-
 * phase4.md's own framing. Every action this page's own components call
 * (app/actions/scheduling.ts) was already `requireSessionUser`-gated, not
 * `requireAdminUser`, so the move needed no action-layer change — only
 * this page's own top-level auth (now a plain signed-in-user requirement,
 * matching every other non-admin protected page in this app, e.g.
 * `/leads`/`/patients`/`/operations`) and `proxy.ts`'s own
 * `PROTECTED_PATH_PREFIXES`, which now lists `/scheduling` directly — this
 * route was never in that list before; it only inherited protection by
 * nesting under `/admin`, which was. Moving out of `/admin` without also
 * adding `/scheduling` there would have left this page reachable with no
 * session at all.
 */
export default async function SchedulingPage({ searchParams }: SchedulingPageProps) {
  const t = await getTranslations("Scheduling");

  const sessionUser = await requireSessionUser();
  const clinic = await prisma.clinic.findUniqueOrThrow({ where: { id: sessionUser.clinicId }, select: { timezone: true } });
  const resolvedSearchParams = await searchParams;
  const date = resolvedSearchParams.date && DATE_ONLY_RE.test(resolvedSearchParams.date) ? resolvedSearchParams.date : todayInTimezone(clinic.timezone);

  const [appointments, resources, patientsResult] = await Promise.all([listAppointments(date), listResources(), listPatients({ perPage: "200" })]);

  return (
    <main className="mx-auto w-full max-w-[1400px] px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
        <p className="m-0 max-w-[60ch] text-sm text-slate-500">{t("description")}</p>
      </div>

      <CalendarBoard
        date={date}
        clinicTimezone={clinic.timezone}
        resources={resources}
        appointments={appointments}
        patients={patientsResult.rows.map((patient) => ({ id: patient.id, firstName: patient.firstName, lastName: patient.lastName }))}
      />
    </main>
  );
}
