import Link from "next/link";
import { notFound } from "next/navigation";
import { getFormatter } from "next-intl/server";
import { getLeadById } from "@/app/actions/leads";

export const dynamic = "force-dynamic";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const FIELD_VALUE = "mt-1 text-sm font-bold text-navy-800";

interface LeadDetailPageProps {
  params: Promise<{ id: string }>;
}

/**
 * Deliberately minimal, read-only — no stage-change UI, no activity
 * timeline (that's a future task). Exists so the create form's duplicate-
 * check `<Link>` (LeadCreateForm.tsx) has somewhere real to point a
 * matched lead to, instead of a dead link.
 */
export default async function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { id } = await params;
  const lead = await getLeadById(id);
  if (!lead) notFound();

  const format = await getFormatter();
  const genderLabel: Record<string, string> = { MALE: "Male", FEMALE: "Female", OTHER: "Other", UNDISCLOSED: "Undisclosed" };

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
      <Link href="/leads" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800">
        &larr; Back to Leads
      </Link>

      <div className="mt-4 mb-8 flex flex-col gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">CRM</span>
        <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{lead.fullName || "Unnamed lead"}</h1>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] text-slate-500">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: lead.stage.color }} />
          {lead.stage.name}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-5 rounded-4xl bg-white p-7 shadow-card sm:grid-cols-2">
        <div>
          <span className={FIELD_LABEL}>Phone</span>
          <p className={FIELD_VALUE}>
            {lead.phoneRaw}
            {lead.phoneInvalid ? <span className="ml-2 text-xs font-semibold text-red-500">Could not be normalized</span> : null}
          </p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Email</span>
          <p className={FIELD_VALUE}>{lead.email || "—"}</p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Country</span>
          <p className={FIELD_VALUE}>{lead.country || "—"}</p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Gender</span>
          <p className={FIELD_VALUE}>{lead.gender ? (genderLabel[lead.gender] ?? lead.gender) : "—"}</p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Source</span>
          <p className={FIELD_VALUE}>{lead.source.name}</p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Team</span>
          <p className={FIELD_VALUE}>{lead.team?.name || "—"}</p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Assigned to</span>
          <p className={FIELD_VALUE}>{lead.assignedTo?.name || lead.assignedTo?.email || "Unassigned"}</p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Created</span>
          <p className={FIELD_VALUE}>{format.dateTime(lead.createdAt, { day: "numeric", month: "short", year: "numeric" })}</p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Last activity</span>
          <p className={FIELD_VALUE}>
            {lead.lastActivityAt ? format.dateTime(lead.lastActivityAt, { day: "numeric", month: "short", year: "numeric" }) : "Never contacted"}
          </p>
        </div>
        <div>
          <span className={FIELD_LABEL}>Touch count</span>
          <p className={FIELD_VALUE}>{lead.touchCount}</p>
        </div>
        <div className="sm:col-span-2">
          <span className={FIELD_LABEL}>Services</span>
          <p className={FIELD_VALUE}>
            {lead.services.length > 0 ? lead.services.map((link) => link.service.nameEn).join(", ") : "—"}
          </p>
        </div>
      </div>
    </main>
  );
}
