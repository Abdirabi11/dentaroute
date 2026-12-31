"use client";

import Link from "next/link";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  Bell,
  CircleDot,
  Headset,
  HeartPulse,
  LogIn,
  Mail,
  MapPin,
  MessageCircle,
  PhoneCall,
  Smartphone,
  Stethoscope,
  User,
  Users,
  X,
} from "lucide-react";
import {
  addLeadServiceLink,
  assignLead,
  removeLeadServiceLink,
  setDepositReceived,
  updateLeadSource,
  updateLeadStage,
  updateLeadTeam,
  type LeadDetailDto,
} from "@/app/actions/leads";
import type { TaskDto } from "@/app/actions/tasks";
import type { PatientDto, PatientMedicalAnswerDto } from "@/app/actions/patients";
import type { OperationDetailDto } from "@/app/actions/operations";
import type { PatientMediaDto } from "@/app/actions/media";
import type { PatientDocumentDto } from "@/app/actions/documents";
import type { ConversationListRowDto } from "@/app/actions/messages";
import { sendToDoctor } from "@/app/actions/doctor";
import { ChatInput } from "@/components/messages/ChatInput";
import { PatientRecordTab } from "@/components/patients/PatientRecordTab";
import { PatientMedicalTab } from "@/components/patients/PatientMedicalTab";
import { PatientMediaGrid } from "@/components/patients/PatientMediaGrid";
import { MediaUploadDropzone } from "@/components/patients/MediaUploadDropzone";
import { PatientDocumentsTab } from "@/components/patients/PatientDocumentsTab";
import { AgentPicker, EditPopover, ServicesPicker, SourcePicker, StatusPicker, countryName, digitsOnly, type PickerOption, type PickerServiceOption } from "./inline-pickers";
import { LeadActivityTab } from "./LeadActivityTab";
import { LeadCopilotTab } from "./LeadCopilotTab";
import { LeadInfoTab } from "./LeadInfoTab";
import { LeadOffersTab } from "./LeadOffersTab";
import { LeadTasksTab } from "./LeadTasksTab";
import { LogCallForm } from "./LogCallForm";
import { ProfileTravelTab } from "./ProfileTravelTab";
import { TagPicker } from "./TagPicker";

/* -------------------------------------------------------------------------
 * The lead page: one screen for a person's whole lifecycle — first contact,
 * medical details, offers, trip logistics, files and history. The header
 * carries the contact actions; one card holds the inline-editable pipeline
 * fields and the 12 tabs. Messages and notifications open as side drawers,
 * so the agent never has to leave this page.
 * ---------------------------------------------------------------------- */

const TAB_IDS = [
  "overview",
  "copilot",
  "medical",
  "offers",
  "insurances",
  "surgery",
  "flights",
  "transfers",
  "photos",
  "notes",
  "folders",
  "activities",
] as const;

type TabId = (typeof TAB_IDS)[number];

function isTabId(value: string | null): value is TabId {
  return TAB_IDS.some((id) => id === value);
}

export interface LeadWorkspaceProps {
  lead: LeadDetailDto;
  record: PatientDto;
  stages: (PickerOption & { color: string })[];
  sources: PickerOption[];
  teams: PickerOption[];
  agents: PickerOption[];
  services: PickerServiceOption[];
  tags: { id: string; label: string; color: string }[];
  tasks: TaskDto[];
  medicalAnswers: PatientMedicalAnswerDto[];
  operations: OperationDetailDto[];
  media: PatientMediaDto[];
  documents: PatientDocumentDto[];
  conversations: ConversationListRowDto[];
  currentUserId: string;
  isAdmin: boolean;
  copilotMaxChars: number;
  clinicTimezone: string;
  /** Server "now", so overdue counts match between server and client render. */
  now: string;
}

type Drawer = "messages" | "notifications" | null;

export function LeadWorkspace(props: LeadWorkspaceProps) {
  const { lead, record, stages, sources, teams, agents, services, tasks, conversations, currentUserId, clinicTimezone } = props;
  const t = useTranslations("Leads.workspace");
  const tList = useTranslations("Leads.list");
  const tTabs = useTranslations("Leads.detailTabs");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<Drawer>(null);

  const rawTab = searchParams.get("tab");
  const activeTab: TabId = isTabId(rawTab) ? rawTab : "overview";
  const setTab = (tab: TabId) => {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "overview") params.delete("tab");
    else params.set("tab", tab);
    router.push(params.size > 0 ? `${pathname}?${params.toString()}` : pathname, { scroll: false });
  };

  const run = (action: () => Promise<{ error: string } | { data: unknown }>, close?: () => void) => {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if ("error" in result) {
        setError(result.error);
        return;
      }
      close?.();
      router.refresh();
    });
  };

  const patient = lead.patient;
  const phone = lead.phoneE164 ?? (lead.phoneRaw || null);
  const callable = Boolean(phone) && !lead.phoneInvalid;
  const agentName = lead.assignedTo?.name || lead.assignedTo?.email || null;
  const serviceName = (service: { nameEn: string; nameTr: string | null }) => (locale === "tr" && service.nameTr ? service.nameTr : service.nameEn);
  const linkedServiceIds = new Set(lead.services.map((service) => service.serviceId));
  const linkedServiceNames = services.filter((service) => linkedServiceIds.has(service.id)).map(serviceName);
  const nowMs = new Date(props.now).getTime();
  const dueTasks = tasks.filter((task) => task.status === "OPEN" && new Date(task.dueAt).getTime() <= nowMs).length;
  const isPatient = lead.stage.kind === "WON";

  return (
    <main className="mx-auto w-full max-w-[1600px] px-4 py-8 sm:px-6 lg:px-8">
      <Link href="/leads" className="text-xs font-bold uppercase tracking-[.12em] text-slate-400 transition hover:text-navy-800 dark:hover:text-foreground">
        {t("back")}
      </Link>

      {/* Header: name + contact actions */}
      <header className="mt-3 mb-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="m-0 truncate text-3xl font-extrabold tracking-[-.02em] text-slate-900 dark:text-foreground">{lead.fullName || t("unnamed")}</h1>
          <p className="m-0 mt-1 text-sm font-medium text-slate-500">{t("manageLead")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <SendToDoctor lead={lead} hasMedia={props.media.length > 0} isPending={isPending} run={run} />
          <CircleAction href={callable ? `tel:${phone}` : undefined} label={t("actions.call")} className="text-blue-600">
            <PhoneCall size={18} aria-hidden="true" />
          </CircleAction>
          <CircleAction onClick={() => setDrawer("messages")} label={t("actions.whatsapp")} className="text-[#1FAF55]">
            <MessageCircle size={18} aria-hidden="true" />
          </CircleAction>
          <CircleAction onClick={() => setDrawer("notifications")} label={t("actions.notifications")} className="text-slate-600" badge={dueTasks}>
            <Bell size={18} aria-hidden="true" />
          </CircleAction>
        </div>
      </header>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card dark:border-border dark:bg-card">
        {/* Row 1: Source · Assigned Agent · Status */}
        <div className="grid gap-4 border-b border-slate-100 px-5 py-4 sm:grid-cols-3 dark:border-border">
          <InlineField icon={<LogIn size={15} aria-hidden="true" />} label={t("fields.source")} value={lead.source.name}>
            <EditPopover label={tList("editSource")} title={tList("popover.source")} disabled={isPending}>
              {(close) => (
                <SourcePicker
                  sources={sources}
                  currentId={lead.source.id}
                  disabled={isPending}
                  onSelect={(sourceId) => (sourceId === lead.source.id ? close() : run(() => updateLeadSource({ id: lead.id, sourceId }), close))}
                />
              )}
            </EditPopover>
          </InlineField>
          <InlineField icon={<Headset size={15} aria-hidden="true" />} label={t("fields.agent")} value={agentName} placeholder={tList("unassigned")}>
            <EditPopover label={tList("editAgent")} title={tList("popover.agent")} disabled={isPending}>
              {(close) => (
                <AgentPicker
                  agents={agents}
                  currentId={lead.assignedTo?.id ?? null}
                  disabled={isPending}
                  onSelect={(agentId) => ((lead.assignedTo?.id ?? "") === agentId ? close() : run(() => assignLead({ id: lead.id, assignedToId: agentId }), close))}
                />
              )}
            </EditPopover>
          </InlineField>
          <InlineField
            icon={<CircleDot size={15} aria-hidden="true" style={{ color: lead.stage.color }} />}
            label={t("fields.status")}
            value={lead.stage.name}
          >
            <EditPopover label={tList("editStatus")} title={tList("popover.status")} disabled={isPending}>
              {(close) => (
                <StatusPicker
                  stages={stages}
                  currentId={lead.stage.id}
                  disabled={isPending}
                  onSelect={(stageId) => (stageId === lead.stage.id ? close() : run(() => updateLeadStage({ id: lead.id, stageId }), close))}
                />
              )}
            </EditPopover>
          </InlineField>
        </div>

        {/* Row 2: Services (+ team) */}
        <div className="grid gap-4 border-b border-slate-100 px-5 py-4 sm:grid-cols-3 dark:border-border">
          <div className="sm:col-span-2">
            <InlineField
              icon={<HeartPulse size={15} aria-hidden="true" className="text-rose-500" />}
              label={t("fields.services")}
              value={linkedServiceNames.length > 0 ? linkedServiceNames.join(", ") : null}
              placeholder={tList("notSelected")}
            >
              <EditPopover label={tList("editServices")} title={tList("popover.services")} disabled={isPending}>
                {() => (
                  <ServicesPicker
                    services={services}
                    linkedIds={linkedServiceIds}
                    serviceName={serviceName}
                    disabled={isPending}
                    onToggle={(serviceId, linked) =>
                      run(() => (linked ? removeLeadServiceLink({ id: lead.id, serviceId }) : addLeadServiceLink({ id: lead.id, serviceId })))
                    }
                  />
                )}
              </EditPopover>
            </InlineField>
          </div>
          <InlineField icon={<Users size={15} aria-hidden="true" />} label={t("fields.team")} value={lead.team?.name ?? null} placeholder={t("noTeam")}>
            <EditPopover label={t("editTeam")} title={t("fields.team")} disabled={isPending}>
              {(close) => (
                <SourcePicker
                  sources={[{ id: "", label: t("noTeam") }, ...teams]}
                  currentId={lead.team?.id ?? ""}
                  disabled={isPending}
                  onSelect={(teamId) => ((lead.team?.id ?? "") === teamId ? close() : run(() => updateLeadTeam({ id: lead.id, teamId }), close))}
                />
              )}
            </EditPopover>
          </InlineField>
        </div>
        {error ? <p className="border-b border-slate-100 px-5 py-2 text-xs font-medium text-red-600">{error}</p> : null}

        {/* The 12 tabs */}
        <div role="tablist" aria-label={t("tabsLabel")} className="flex gap-1 overflow-x-auto border-b border-slate-200 px-3 dark:border-border">
          {TAB_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              onClick={() => setTab(id)}
              className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3.5 py-3 text-sm font-semibold transition ${
                activeTab === id ? "border-blue-600 text-blue-700 dark:text-foreground" : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-foreground"
              }`}
            >
              {tTabs(id)}
            </button>
          ))}
        </div>

        <div role="tabpanel" className="p-5">
          {activeTab === "overview" ? (
            <OverviewTab {...props} callable={callable} phone={phone} isPending={isPending} run={run} onOpenMessages={() => setDrawer("messages")} />
          ) : null}
          {activeTab === "copilot" ? <LeadCopilotTab lead={lead} services={services} maxChars={props.copilotMaxChars} isAdmin={props.isAdmin} /> : null}
          {activeTab === "medical" ? (
            <div className="flex flex-col gap-6">
              <PatientRecordTab patient={record} />
              <PatientMedicalTab answers={props.medicalAnswers} />
            </div>
          ) : null}
          {activeTab === "offers" ? <LeadOffersTab lead={lead} /> : null}
          {activeTab === "insurances" && patient ? <PatientDocumentsTab patientId={patient.id} documents={props.documents} onlyKind="INSURANCE" /> : null}
          {(activeTab === "surgery" || activeTab === "flights" || activeTab === "transfers") && patient ? (
            <ProfileTravelTab patientId={patient.id} isPatient={isPatient} operations={props.operations} view={activeTab} />
          ) : null}
          {activeTab === "photos" && patient ? (
            <div className="flex flex-col gap-6">
              <MediaUploadDropzone patientId={patient.id} />
              <PatientMediaGrid media={props.media} />
            </div>
          ) : null}
          {activeTab === "notes" ? <ActivityTab {...props} view="notes" /> : null}
          {activeTab === "folders" && patient ? <PatientDocumentsTab patientId={patient.id} documents={props.documents} /> : null}
          {activeTab === "activities" ? <ActivityTab {...props} view="all" /> : null}
        </div>
      </section>

      <SideDrawer open={drawer === "messages"} title={t("messages.title")} onClose={() => setDrawer(null)}>
        <MessagesPanel conversations={conversations} patientId={patient?.id} phone={callable ? phone : null} isAdmin={props.isAdmin} />
      </SideDrawer>
      <SideDrawer open={drawer === "notifications"} title={t("notifications.title")} onClose={() => setDrawer(null)}>
        <LeadTasksTab lead={lead} tasks={tasks} agents={agents} currentUserId={currentUserId} clinicTimezone={clinicTimezone} />
      </SideDrawer>
    </main>
  );
}

/* ----------------------------------------------------------- doctor handoff */

const DECISION_STYLE: Record<string, string> = {
  PLAN: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  NEED_XRAY: "bg-amber-50 text-amber-800 ring-amber-200",
  NOT_CANDIDATE: "bg-red-50 text-red-700 ring-red-200",
};

/**
 * "Send to Doctor": puts the lead in the doctor's review stack. Needs at
 * least one uploaded X-ray/photo (Photos tab) — disabled with a tooltip
 * until then. While waiting it reads "With the doctor"; afterwards the
 * doctor's last answer is shown beside it and the lead can be re-sent.
 */
function SendToDoctor({
  lead,
  hasMedia,
  isPending,
  run,
}: {
  lead: LeadDetailDto;
  hasMedia: boolean;
  isPending: boolean;
  run: (action: () => Promise<{ error: string } | { data: unknown }>) => void;
}) {
  const t = useTranslations("Leads.workspace.doctor");
  const format = useFormatter();
  const waiting = lead.readyForDoctorAt !== null && lead.doctorDecidedAt === null;
  const decision = !waiting && lead.doctorDecision ? lead.doctorDecision : null;
  const decisionLabel: Record<string, string> = {
    PLAN: t("decision.PLAN"),
    NEED_XRAY: t("decision.NEED_XRAY"),
    NOT_CANDIDATE: t("decision.NOT_CANDIDATE"),
  };

  const base = "inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-bold shadow-sm transition";
  return (
    <div className="flex items-center gap-2">
      {decision && lead.doctorDecidedAt ? (
        <span className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ${DECISION_STYLE[decision] ?? "bg-slate-100 text-slate-600 ring-slate-200"}`}>
          {t("lastDecision", { decision: decisionLabel[decision] ?? decision, when: format.relativeTime(new Date(lead.doctorDecidedAt)) })}
        </span>
      ) : null}
      {waiting ? (
        <span className={`${base} cursor-default bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200`}>
          <Stethoscope size={17} aria-hidden="true" />
          {t("waiting")}
        </span>
      ) : hasMedia ? (
        <button
          type="button"
          disabled={isPending}
          onClick={() => run(() => sendToDoctor({ leadId: lead.id }))}
          className={`${base} bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-60`}
        >
          <Stethoscope size={17} aria-hidden="true" />
          {decision ? t("resend") : t("send")}
        </button>
      ) : (
        // A disabled <button> swallows hover in some browsers, so the
        // tooltip sits on a wrapper; the hint text is for touch screens,
        // which never show tooltips.
        <span title={t("needsMedia")} className="inline-flex items-center gap-2">
          <span className="hidden text-xs font-medium text-slate-400 sm:inline">{t("needsMediaShort")}</span>
          <button type="button" disabled className={`${base} cursor-not-allowed bg-slate-100 text-slate-400`}>
            <Stethoscope size={17} aria-hidden="true" />
            {t("send")}
          </button>
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ building blocks */

function CircleAction({
  href,
  onClick,
  label,
  className,
  badge,
  children,
}: {
  href?: string;
  onClick?: () => void;
  label: string;
  className: string;
  badge?: number;
  children: ReactNode;
}) {
  const base =
    "relative flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white shadow-sm transition hover:border-slate-300 hover:bg-slate-50 dark:border-border dark:bg-card";
  const dot =
    badge && badge > 0 ? (
      <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
        {badge}
      </span>
    ) : null;
  if (onClick) {
    return (
      <button type="button" onClick={onClick} title={label} aria-label={label} className={`${base} ${className}`}>
        {children}
        {dot}
      </button>
    );
  }
  if (!href) {
    return (
      <span aria-disabled="true" title={label} className={`${base} cursor-not-allowed text-slate-300`}>
        {children}
      </span>
    );
  }
  return (
    <a href={href} title={label} aria-label={label} className={`${base} ${className}`}>
      {children}
      {dot}
    </a>
  );
}

function InlineField({ icon, label, value, placeholder, children }: { icon: ReactNode; label: string; value: string | null; placeholder?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="m-0 text-[11px] font-bold uppercase tracking-[.12em] text-slate-400">{label}</p>
      <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-slate-800 dark:text-foreground">
        <span className="shrink-0 text-slate-400">{icon}</span>
        <span className={`truncate ${value ? "" : "font-normal text-slate-400"}`}>{value ?? placeholder}</span>
        {children}
      </div>
    </div>
  );
}

function ActivityTab(props: LeadWorkspaceProps & { view: "notes" | "all" }) {
  const option = (rows: PickerOption[]) => rows.map((row) => ({ id: row.id, label: row.label }));
  return (
    <LeadActivityTab
      lead={props.lead}
      stages={option(props.stages)}
      teams={option(props.teams)}
      agents={option(props.agents)}
      services={props.services.map((service) => ({ id: service.id, label: service.nameEn }))}
      view={props.view}
    />
  );
}

/* ---------------------------------------------------------------- overview */

function OverviewTab({
  lead,
  tags,
  callable,
  phone,
  isPending,
  run,
  onOpenMessages,
}: LeadWorkspaceProps & {
  callable: boolean;
  phone: string | null;
  isPending: boolean;
  run: (action: () => Promise<{ error: string } | { data: unknown }>) => void;
  onOpenMessages: () => void;
}) {
  const t = useTranslations("Leads.workspace");
  const locale = useLocale();
  const [logging, setLogging] = useState(false);
  const patient = lead.patient;
  const hasOffer = (patient?.treatmentPlans.length ?? 0) > 0;
  const answered = (patient?.medicalAnswerCount ?? 0) > 0;
  const deposit = lead.depositReceivedAt !== null;

  const infoRows: { icon: ReactNode; label: string; value: string | null }[] = [
    { icon: <User size={16} aria-hidden="true" />, label: t("info.name"), value: lead.fullName },
    { icon: <Smartphone size={16} aria-hidden="true" />, label: t("info.phone"), value: phone },
    { icon: <Mail size={16} aria-hidden="true" />, label: t("info.email"), value: lead.email },
    { icon: <MapPin size={16} aria-hidden="true" />, label: t("info.location"), value: countryName(lead.country, locale) },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* Patient info */}
        <div className="rounded-2xl border border-slate-200 p-5 dark:border-border">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="m-0 text-base font-bold text-slate-900 dark:text-foreground">{t("info.title")}</h2>
            <EditPopover label={t("info.edit")} title={t("info.title")}>
              {() => <LeadInfoTab lead={lead} />}
            </EditPopover>
          </div>
          <ul className="m-0 flex list-none flex-col gap-3.5 p-0">
            {infoRows.map((row) => (
              <li key={row.label} className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600">{row.icon}</span>
                <div className="min-w-0">
                  <p className="m-0 text-[11px] font-semibold uppercase tracking-[.1em] text-slate-400">{row.label}</p>
                  <p className={`m-0 truncate text-sm font-semibold tabular-nums ${row.value ? "text-slate-800 dark:text-foreground" : "font-normal text-slate-400"}`}>
                    {row.value ?? "—"}
                    {row.label === t("info.phone") && lead.phoneInvalid ? (
                      <span className="ml-2 rounded bg-red-50 px-1.5 text-[10px] font-bold uppercase text-red-600">{t("info.invalid")}</span>
                    ) : null}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {/* Summary + floating actions */}
        <div className="relative rounded-2xl border border-slate-200 p-5 pb-20 dark:border-border">
          <h2 className="m-0 mb-4 text-base font-bold text-slate-900 dark:text-foreground">{t("summary.title")}</h2>
          <dl className="m-0 flex flex-col divide-y divide-slate-100 dark:divide-border">
            <SummaryRow label={t("summary.medicalHistory")} value={answered ? t("summary.answered") : t("summary.notAnswered")} positive={answered} />
            <SummaryRow label={t("summary.hasOffer")} value={hasOffer ? t("summary.yes") : t("summary.no")} positive={hasOffer} />
            <SummaryRow label={t("summary.deposit")} value={deposit ? t("summary.yes") : t("summary.no")} positive={deposit}>
              <button
                type="button"
                role="switch"
                aria-checked={deposit}
                aria-label={t("summary.depositToggle")}
                disabled={isPending}
                onClick={() => run(() => setDepositReceived({ id: lead.id, received: !deposit }))}
                className={`relative h-5 w-9 shrink-0 rounded-full transition disabled:opacity-50 ${deposit ? "bg-emerald-500" : "bg-slate-300"}`}
              >
                <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${deposit ? "left-[18px]" : "left-0.5"}`} />
              </button>
            </SummaryRow>
          </dl>

          {logging ? (
            <div className="absolute inset-x-4 bottom-16 z-10 rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-border dark:bg-card">
              <LogCallForm leadId={lead.id} onDone={() => setLogging(false)} />
            </div>
          ) : null}

          <div className="absolute bottom-4 right-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setLogging((open) => !open);
                if (callable && phone && !logging) window.location.href = `tel:${phone}`;
              }}
              className="inline-flex items-center gap-2 rounded-full bg-orange-500 px-4 py-2.5 text-sm font-bold text-white shadow-lg transition hover:bg-orange-600"
            >
              <PhoneCall size={16} aria-hidden="true" />
              {t("summary.santral")}
            </button>
            <button
              type="button"
              onClick={onOpenMessages}
              className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white shadow-lg transition hover:bg-emerald-600"
            >
              <MessageCircle size={16} aria-hidden="true" />
              {t("summary.messages")}
            </button>
          </div>
        </div>
      </div>

      <TagPicker lead={lead} activeTags={tags} />
    </div>
  );
}

function SummaryRow({ label, value, positive, children }: { label: string; value: string; positive: boolean; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <dt className="text-sm font-medium text-slate-600 dark:text-muted-foreground">{label}</dt>
      <dd className="m-0 flex items-center gap-3">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${positive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>{value}</span>
        {children}
      </dd>
    </div>
  );
}

/* ----------------------------------------------------------------- drawers */

function SideDrawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const t = useTranslations("Leads.list");
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label={t("close")} onClick={onClose} className="absolute inset-0 bg-slate-900/30" />
      <aside role="dialog" aria-modal="true" aria-label={title} className="relative flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-card">
        <div className="flex shrink-0 items-center justify-between bg-blue-500 px-5 py-3.5 text-white">
          <span className="text-sm font-bold">{title}</span>
          <button type="button" onClick={onClose} aria-label={t("close")} className="flex h-7 w-7 items-center justify-center rounded-full transition hover:bg-white/20">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </aside>
    </div>
  );
}

/** Agents reply on existing WhatsApp threads here; reading full transcripts
 * stays admin-only (it writes an audit entry), so only admins get a link. */
function MessagesPanel({
  conversations,
  patientId,
  phone,
  isAdmin,
}: {
  conversations: ConversationListRowDto[];
  patientId: string | undefined;
  phone: string | null;
  isAdmin: boolean;
}) {
  const t = useTranslations("Leads.workspace.messages");
  const format = useFormatter();
  const router = useRouter();

  return (
    <div className="flex flex-col gap-5">
      {conversations.length === 0 ? <p className="m-0 text-sm text-slate-500">{t("none")}</p> : null}
      {conversations.map((conversation) => (
        <div key={conversation.id} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 dark:border-border">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="m-0 text-sm font-bold text-slate-800 tabular-nums dark:text-foreground">{conversation.contactPhone}</p>
              <p className="m-0 text-xs text-slate-400">
                {t("count", { count: conversation.messageCount })}
                {conversation.lastMessageAt ? ` · ${format.relativeTime(new Date(conversation.lastMessageAt))}` : ""}
              </p>
            </div>
            {isAdmin ? (
              <Link href={`/admin/messages/conversations/${conversation.id}`} className="text-xs font-bold text-blue-600 hover:underline">
                {t("transcript")}
              </Link>
            ) : null}
          </div>
          <ChatInput conversationId={conversation.id} patientId={patientId} onSent={() => router.refresh()} />
        </div>
      ))}
      {phone ? (
        <a
          href={`https://wa.me/${digitsOnly(phone)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-fit items-center gap-2 rounded-full bg-[#25D366] px-4 py-2 text-sm font-bold text-white transition hover:bg-[#1FB855]"
        >
          <MessageCircle size={15} aria-hidden="true" />
          {t("openWhatsApp")}
        </a>
      ) : null}
    </div>
  );
}
