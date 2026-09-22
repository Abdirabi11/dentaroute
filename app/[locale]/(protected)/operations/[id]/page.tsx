import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireSessionUser } from "@/lib/session";
import { getActiveHotels } from "@/lib/services/definitions";
import { getOperationById } from "@/app/actions/operations";
import { EditOperationForm } from "@/components/operations/EditOperationForm";

export const dynamic = "force-dynamic";

interface OperationDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function OperationDetailPage({ params }: OperationDetailPageProps) {
  const { id } = await params;
  const t = await getTranslations("Operations.detailPage");
  const sessionUser = await requireSessionUser();

  const [operation, hotels] = await Promise.all([getOperationById(id), getActiveHotels(sessionUser.clinicId)]);
  if (!operation) notFound();

  const hotelOptions = hotels.map((hotel) => ({ id: hotel.id, label: hotel.name }));

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <Link href="/operations" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        {t("backToOperations")}
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{operation.patient.fullName}</h1>
        <p className="m-0 text-sm font-semibold text-slate-500">
          {operation.patient.phone || operation.patient.email || t("noContact")}
          {operation.treatmentPlan ? ` · ${operation.treatmentPlan.title}` : ""}
        </p>
      </div>

      <EditOperationForm operation={operation} hotels={hotelOptions} />
    </main>
  );
}
