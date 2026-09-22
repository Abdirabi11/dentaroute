import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { getActiveHotels } from "@/lib/services/definitions";
import { getPatientSummaryForOperation } from "@/app/actions/operations";
import { CreateOperationForm } from "@/components/operations/CreateOperationForm";

export const dynamic = "force-dynamic";

interface NewOperationPageProps {
  searchParams: Promise<{ patientId?: string }>;
}

/**
 * Entry point is always `/operations/new?patientId=` — the Lead Detail
 * page's "Schedule Trip" button (Task 17 Step 4) never links here without
 * one. A missing or unresolvable `patientId` is treated as a genuinely
 * broken link (404), the same way `/leads/[id]` treats a missing lead —
 * there's no "pick a patient" fallback flow in this task's scope.
 */
export default async function NewOperationPage({ searchParams }: NewOperationPageProps) {
  const { patientId } = await searchParams;
  if (!patientId) notFound();

  const t = await getTranslations("Operations.newPage");
  const sessionUser = await requireSessionUser();
  const [patient, hotels] = await Promise.all([getPatientSummaryForOperation(patientId), getActiveHotels(sessionUser.clinicId)]);
  if (!patient) notFound();

  const hotelOptions = hotels.map((hotel) => ({ id: hotel.id, label: hotel.name }));

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <Link href="/operations" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        {t("backToOperations")}
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
        <p className="m-0 text-sm font-semibold text-slate-500">{t("forPatient", { name: patient.fullName })}</p>
      </div>

      <CreateOperationForm patientId={patient.id} hotels={hotelOptions} />
    </main>
  );
}
