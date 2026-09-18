import Link from "next/link";
import { notFound } from "next/navigation";
import { getPatientById } from "@/app/actions/patients";
import { listPatientMedia } from "@/app/actions/media";
import { MediaUploadDropzone } from "@/components/patients/MediaUploadDropzone";
import { PatientMediaGrid } from "@/components/patients/PatientMediaGrid";

export const dynamic = "force-dynamic";

interface PatientMediaPageProps {
  params: Promise<{ id: string }>;
}

// Mirrors the 4 in-page tab labels from components/patients/PatientDetailTabs.tsx
// exactly, as plain `<Link>`s back to `/patients/[id]?tab=...` — this page is
// a real separate route (plan-phase3.md §3.1's own Pages list), not one of
// that component's client-side-swapped tabs, so it renders its own copy of
// the strip rather than sharing a component built around client tab state.
const RECORD_TABS = [
  { tab: "record", label: "Record" },
  { tab: "enquiries", label: "Enquiry History" },
  { tab: "plans", label: "Treatment Plans" },
  { tab: "medical", label: "Medical" },
] as const;

/**
 * Task 3.1e — the Media Manager: direct-to-storage upload dropzone plus a
 * presigned-read grid of everything already uploaded. `getPatientById`
 * (not the raw service) so this view fires the same `VIEWED` audit entry
 * every other patient-detail view does.
 */
export default async function PatientMediaPage({ params }: PatientMediaPageProps) {
  const { id } = await params;

  const patientResult = await getPatientById({ patientId: id });
  if ("error" in patientResult) notFound();
  const patient = patientResult.data;

  const media = await listPatientMedia(id);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <Link href="/patients" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        &larr; Back to Patients
      </Link>

      <div className="mt-4 mb-6 flex flex-col gap-1">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">CRM</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">
          {`${patient.firstName} ${patient.lastName}`.trim() || "Unnamed patient"}
        </h1>
      </div>

      <div className="mb-6 flex gap-1 border-b border-slate-200">
        {RECORD_TABS.map((tab) => (
          <Link
            key={tab.tab}
            href={`/patients/${id}?tab=${tab.tab}`}
            className="-mb-px border-b-2 border-transparent px-4 py-2.5 text-sm font-bold text-slate-400 transition hover:text-navy-800"
          >
            {tab.label}
          </Link>
        ))}
        <span className="-mb-px border-b-2 border-navy-800 px-4 py-2.5 text-sm font-bold text-navy-800">Media</span>
      </div>

      <div className="flex flex-col gap-6">
        <MediaUploadDropzone patientId={id} />
        <PatientMediaGrid media={media} />
      </div>
    </main>
  );
}
