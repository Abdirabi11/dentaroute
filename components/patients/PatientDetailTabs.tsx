"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { PatientDto, PatientEnquiryDto, PatientMedicalAnswerDto, PatientTreatmentPlanDto } from "@/app/actions/patients";
import type { ConversationListRowDto } from "@/app/actions/messages";
import { PatientRecordTab } from "./PatientRecordTab";
import { PatientEnquiriesTab } from "./PatientEnquiriesTab";
import { PatientPlansTab } from "./PatientPlansTab";
import { PatientMedicalTab } from "./PatientMedicalTab";
import { PatientMessagesTab } from "./PatientMessagesTab";

// The first 4 tabs swap already-loaded content client-side (no re-fetch —
// see this component's own note below); Media (Task 3.1e) is a genuinely
// separate route (plan-phase3.md §3.1's own Pages list:
// `/patients/[id]/media`), with its own dropzone and presigned-read grid,
// so it's rendered as a real `<Link>` in the strip below instead of a 5th
// entry here.
const TABS = [
  { id: "record", label: "Record" },
  { id: "enquiries", label: "Enquiry History" },
  { id: "plans", label: "Treatment Plans" },
  { id: "medical", label: "Medical" },
  // Task 3.4c — metadata-only list is preloaded like every other tab here;
  // the transcript itself is fetched on demand (PatientMessagesTab's own
  // note explains why).
  { id: "messages", label: "Messages" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function isTabId(value: string | null): value is TabId {
  return TABS.some((tab) => tab.id === value);
}

interface PatientDetailTabsProps {
  patient: PatientDto;
  enquiries: PatientEnquiryDto[];
  plans: PatientTreatmentPlanDto[];
  medicalAnswers: PatientMedicalAnswerDto[];
  conversations: ConversationListRowDto[];
}

/** URL-driven (`?tab=`) — same reasoning as components/leads/LeadDetailTabs.tsx:
 * a URL param makes a given tab shareable/refreshable. Defaults to
 * "record". */
export function PatientDetailTabs({ patient, enquiries, plans, medicalAnswers, conversations }: PatientDetailTabsProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const rawTab = searchParams.get("tab");
  const activeTab: TabId = isTabId(rawTab) ? rawTab : "record";

  const setTab = (tab: TabId) => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "record") params.delete("tab");
    else params.set("tab", tab);
    router.push(params.size > 0 ? `${pathname}?${params.toString()}` : pathname);
  };

  return (
    <div>
      <div className="mb-6 flex gap-1 border-b border-slate-200">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setTab(tab.id)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-bold transition ${
              activeTab === tab.id ? "border-navy-800 text-navy-800" : "border-transparent text-slate-400 hover:text-navy-800"
            }`}
          >
            {tab.label}
          </button>
        ))}
        <Link
          href={`/patients/${patient.id}/media`}
          className="-mb-px border-b-2 border-transparent px-4 py-2.5 text-sm font-bold text-slate-400 transition hover:text-navy-800"
        >
          Media
        </Link>
      </div>

      {activeTab === "record" ? <PatientRecordTab patient={patient} /> : null}
      {activeTab === "enquiries" ? <PatientEnquiriesTab enquiries={enquiries} /> : null}
      {activeTab === "plans" ? <PatientPlansTab patientId={patient.id} plans={plans} /> : null}
      {activeTab === "medical" ? <PatientMedicalTab answers={medicalAnswers} /> : null}
      {activeTab === "messages" ? <PatientMessagesTab conversations={conversations} /> : null}
    </div>
  );
}
