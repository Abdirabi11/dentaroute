"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { PatientDto, PatientEnquiryDto, PatientMedicalAnswerDto, PatientTreatmentPlanDto } from "@/app/actions/patients";
import type { ConversationListRowDto } from "@/app/actions/messages";
import type { PatientDocumentDto } from "@/app/actions/documents";
import { PatientRecordTab } from "./PatientRecordTab";
import { PatientEnquiriesTab } from "./PatientEnquiriesTab";
import { PatientPlansTab } from "./PatientPlansTab";
import { PatientMedicalTab } from "./PatientMedicalTab";
import { PatientMessagesTab } from "./PatientMessagesTab";
import { PatientDocumentsTab } from "./PatientDocumentsTab";

const TAB_IDS = ["record", "enquiries", "plans", "medical", "documents", "messages"] as const;

type TabId = (typeof TAB_IDS)[number];

function isTabId(value: string | null): value is TabId {
  return (TAB_IDS as readonly string[]).includes(value ?? "");
}

interface PatientDetailTabsProps {
  patient: PatientDto;
  enquiries: PatientEnquiryDto[];
  plans: PatientTreatmentPlanDto[];
  medicalAnswers: PatientMedicalAnswerDto[];
  conversations: ConversationListRowDto[];
  documents: PatientDocumentDto[];
}

/** URL-driven (`?tab=`) — same reasoning as components/leads/LeadDetailTabs.tsx:
 * a URL param makes a given tab shareable/refreshable. Defaults to
 * "record". */
export function PatientDetailTabs({ patient, enquiries, plans, medicalAnswers, conversations, documents }: PatientDetailTabsProps) {
  const t = useTranslations("Patients");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // The first 4 tabs swap already-loaded content client-side (no re-fetch —
  // see this component's own note below); Media (Task 3.1e) is a genuinely
  // separate route (plan-phase3.md §3.1's own Pages list:
  // `/patients/[id]/media`), with its own dropzone and presigned-read grid,
  // so it's rendered as a real `<Link>` below instead of a 5th entry here.
  // Built inside the component body (not module scope) since the labels
  // need `t(...)`, same refactor every other tab strip in this i18n pass
  // has already gone through.
  const TABS: { id: TabId; label: string }[] = [
    { id: "record", label: t("detail.tabs.record") },
    { id: "enquiries", label: t("detail.tabs.enquiries") },
    { id: "plans", label: t("detail.tabs.plans") },
    { id: "medical", label: t("detail.tabs.medical") },
    // Phase 3 gap-closure — passports/consent forms/invoices, preloaded
    // the same way every other inline tab here is. Deliberately its own
    // tab, not folded into Media (unlike Media, this is a genuine
    // `TabId`, not a `<Link>` to a separate route) — Documents has no
    // presigned-read grid to justify a page of its own the way Media's
    // thumbnail-heavy layout does.
    { id: "documents", label: t("detail.tabs.documents") },
    // Task 3.4c — metadata-only list is preloaded like every other tab here;
    // the transcript itself is fetched on demand (PatientMessagesTab's own
    // note explains why).
    { id: "messages", label: t("detail.tabs.messages") },
  ];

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
          {t("detail.tabs.media")}
        </Link>
      </div>

      {activeTab === "record" ? <PatientRecordTab patient={patient} /> : null}
      {activeTab === "enquiries" ? <PatientEnquiriesTab enquiries={enquiries} /> : null}
      {activeTab === "plans" ? <PatientPlansTab patientId={patient.id} plans={plans} /> : null}
      {activeTab === "medical" ? <PatientMedicalTab answers={medicalAnswers} /> : null}
      {activeTab === "documents" ? <PatientDocumentsTab patientId={patient.id} documents={documents} /> : null}
      {activeTab === "messages" ? <PatientMessagesTab conversations={conversations} /> : null}
    </div>
  );
}
