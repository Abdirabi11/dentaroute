import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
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
 * Task 4.3b/4.3c — the scheduling dashboard. ADMIN-only per `proxy.ts`'s
 * own `/admin` prefix gate, same as every other page under this route —
 * worth flagging explicitly, since plan-phase4.md frames this as a
 * *coordinator* (day-to-day AGENT) tool: placed here as instructed, an
 * AGENT booking appointments day to day won't be able to reach this page
 * at all under this app's current role gating. Every action this page's
 * own components call (`app/actions/scheduling.ts`) is deliberately
 * `requireSessionUser`-gated, not `requireAdminUser` — so moving this
 * route outside `/admin` later, if that's not the intended access level,
 * needs no change below this page's own auth check.
 */
export default async function SchedulingPage({ searchParams }: SchedulingPageProps) {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "ADMIN") {
    redirect("/dashboard");
  }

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
