import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { findLeadIdForPatient } from "@/app/actions/leads";
import { getTranslations } from "next-intl/server";
import { getPatientById, listPatientEnquiries, listPatientMedicalAnswers, listPatientTreatmentPlans } from "@/app/actions/patients";
import { listPatientConversations } from "@/app/actions/messages";
import { listPatientDocuments } from "@/app/actions/documents";
import { PatientDetailTabs } from "@/components/patients/PatientDetailTabs";

export const dynamic = "force-dynamic";

interface PatientDetailPageProps {
  params: Promise<{ id: string }>;
}

/**
 * Task 3.1d — the patient detail view. `getPatientById` is the
 * `createSafeAction`-wrapped form (Task 3.1b) — calling it here (rather
 * than the raw service) both enforces clinic ownership and fires the
 * `VIEWED` audit entry the plan's own acceptance criteria requires
 * ("opening a patient record writes an audit entry naming the viewer").
 */
export default async function PatientDetailPage({ params }: PatientDetailPageProps) {
  const { id } = await params;

  // A patient with a lead is worked entirely from that lead's page.
  const leadId = await findLeadIdForPatient(id);
  if (leadId) redirect(`/leads/${leadId}`);

  const patientResult = await getPatientById({ patientId: id });
  if ("error" in patientResult) notFound();
  const patient = patientResult.data;

  const [enquiries, plans, medicalAnswers, conversations, documents, t] = await Promise.all([
    listPatientEnquiries(id),
    listPatientTreatmentPlans(id),
    listPatientMedicalAnswers(id),
    listPatientConversations(id),
    listPatientDocuments(id),
    getTranslations("Patients"),
  ]);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <Link href="/patients" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        {t("detail.backToPatients")}
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">
          {`${patient.firstName} ${patient.lastName}`.trim() || t("detail.unnamedPatient")}
        </h1>
        <p className="m-0 text-sm font-semibold text-slate-500 tabular-nums">
          {patient.phoneE164 || patient.phoneRaw || t("detail.noPhoneOnFile")}
          {patient.phoneInvalid ? <span className="ml-2 text-xs font-bold uppercase text-red-500">{t("detail.invalidPhone")}</span> : null}
          {patient.countryCode ? ` · ${patient.countryCode}` : ""}
        </p>
        {patient.email ? <p className="m-0 text-sm text-slate-500">{patient.email}</p> : null}
      </div>

      <PatientDetailTabs
        patient={patient}
        enquiries={enquiries}
        plans={plans}
        medicalAnswers={medicalAnswers}
        conversations={conversations}
        documents={documents}
      />
    </main>
  );
}
