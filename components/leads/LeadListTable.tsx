"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  CircleDot,
  Check,
  Eye,
  Headset,
  HeartPulse,
  Link as LinkIcon,
  LogIn,
  Mail,
  MapPin,
  MessageCircle,
  PhoneCall,
  Smartphone,
  User,
  Video,
} from "lucide-react";
import {
  AgentPicker,
  EditPopover,
  QuickAction,
  ServicesPicker,
  SourcePicker,
  StatusPicker,
  countryName,
  digitsOnly,
  humanize,
  type PickerOption,
  type PickerServiceOption,
} from "./inline-pickers";
import { addLeadServiceLink, assignLead, removeLeadServiceLink, updateLeadSource, updateLeadStage, type LeadListRowDto } from "@/app/actions/leads";

/* -------------------------------------------------------------------------
 * The leads list: dense, one row per lead, every field that can be changed
 * editable in place (pencil → small popover), plus call / video / WhatsApp
 * quick actions. Edits go through the same Server Actions as the lead
 * detail page, then refresh the list.
 * ---------------------------------------------------------------------- */

export type LeadListOption = PickerOption;
export type LeadListServiceOption = PickerServiceOption;

export type LeadListSort = "created_desc" | "created_asc" | "name_asc" | "name_desc";

export interface LeadListTableProps {
  rows: LeadListRowDto[];
  total: number;
  page: number;
  perPage: number;
  sort: LeadListSort;
  clinicTimezone: string;
  /** Server "now", so the first client render matches the server's
   * relative times exactly (no hydration mismatch); ticks every minute. */
  now: string;
  stages: (LeadListOption & { color: string })[];
  sources: LeadListOption[];
  agents: LeadListOption[];
  services: LeadListServiceOption[];
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** DD.MM.YYYY HH:mm in the clinic's timezone, whatever the viewer's locale. */
function formatStamp(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}.${get("month")}.${get("year")} ${get("hour")}:${get("minute")}`;
}

/* ---------------------------------------------------------------- header */

function SortHeader({ label, field, sort }: { label: string; field: "name" | "created"; sort: LeadListSort }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = sort.startsWith(field);
  const ascending = sort.endsWith("_asc");
  // Name defaults to A→Z on first click, date to newest first.
  const next: LeadListSort = active ? (`${field}_${ascending ? "desc" : "asc"}` as LeadListSort) : field === "name" ? "name_asc" : "created_desc";

  const params = new URLSearchParams(searchParams.toString());
  params.set("sort", next);
  params.delete("page");

  const Icon = !active ? ChevronsUpDown : ascending ? ChevronUp : ChevronDown;
  return (
    <Link href={`${pathname}?${params.toString()}`} className={`inline-flex items-center gap-1 transition hover:text-slate-700 ${active ? "text-slate-700" : ""}`}>
      {label}
      <Icon size={13} aria-hidden="true" />
    </Link>
  );
}

/* ------------------------------------------------------------------- row */

interface RowProps {
  lead: LeadListRowDto;
  now: number;
  clinicTimezone: string;
  locale: string;
  selected: boolean;
  onToggleSelected: () => void;
  options: Pick<LeadListTableProps, "stages" | "sources" | "agents" | "services">;
}

function LeadRow({ lead, now, clinicTimezone, locale, selected, onToggleSelected, options }: RowProps) {
  const t = useTranslations("Leads.list");
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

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

  const serviceName = (service: { nameEn: string; nameTr: string | null }) => (locale === "tr" && service.nameTr ? service.nameTr : service.nameEn);
  const linkedServiceIds = new Set(lead.services.map((service) => service.id));
  const servicesLabel =
    lead.services.length > 0 ? lead.services.map(serviceName).join(", ") : lead.treatmentInterest ? humanize(lead.treatmentInterest) : null;

  const elapsedMs = Math.max(0, now - new Date(lead.createdAt).getTime());
  const elapsed =
    elapsedMs < MINUTE_MS
      ? t("elapsed.justNow")
      : elapsedMs < HOUR_MS
        ? t("elapsed.minutes", { minutes: Math.floor(elapsedMs / MINUTE_MS) })
        : elapsedMs < DAY_MS
          ? t("elapsed.hoursMinutes", { hours: Math.floor(elapsedMs / HOUR_MS), minutes: Math.floor((elapsedMs % HOUR_MS) / MINUTE_MS) })
          : t("elapsed.daysHours", { days: Math.floor(elapsedMs / DAY_MS), hours: Math.floor((elapsedMs % DAY_MS) / HOUR_MS) });

  const [copied, setCopied] = useState(false);
  const copyLeadLink = () => {
    void navigator.clipboard.writeText(`${window.location.origin}/leads/${lead.id}`).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  const phone = lead.phoneE164 ?? (lead.phoneRaw || null);
  const callable = Boolean(phone) && !lead.phoneInvalid;
  const agentName = lead.assignedTo?.name || lead.assignedTo?.email || null;
  const country = countryName(lead.country, locale);

  return (
    <tr className={`group border-b border-slate-100 align-top transition last:border-0 ${selected ? "bg-blue-50/40" : "hover:bg-slate-50/60"} ${isPending ? "opacity-60" : ""}`}>
      <td className="py-4 pl-5 pr-2">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggleSelected}
          aria-label={t("selectLead", { name: lead.fullName || t("unnamedLead") })}
          className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
      </td>

      {/* Name, then location | source | agent (each divided by a hairline) */}
      <td className="min-w-[340px] px-4 py-4">
        <Link href={`/leads/${lead.id}`} className="group/name inline-flex items-center gap-2">
          <User size={16} aria-hidden="true" className="shrink-0 text-blue-600" />
          <span className="text-[15px] font-bold text-slate-900 group-hover/name:text-blue-700 group-hover/name:underline">{lead.fullName || t("unnamedLead")}</span>
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-y-1.5 divide-x divide-slate-200 text-sm text-slate-500">
          <span className="inline-flex items-center gap-1.5 pr-3">
            <MapPin size={13} aria-hidden="true" className="shrink-0 text-slate-400" />
            {country ?? <span className="text-slate-400">{t("noCountry")}</span>}
          </span>
          <span className="inline-flex items-center gap-1.5 px-3">
            <LogIn size={13} aria-hidden="true" className="shrink-0 text-slate-400" />
            <span className="whitespace-nowrap">{lead.source.name}</span>
            <EditPopover label={t("editSource")} title={t("popover.source")} disabled={isPending}>
              {(close) => (
                <SourcePicker
                  sources={options.sources}
                  currentId={lead.source.id}
                  disabled={isPending}
                  onSelect={(sourceId) => (sourceId === lead.source.id ? close() : run(() => updateLeadSource({ id: lead.id, sourceId }), close))}
                />
              )}
            </EditPopover>
          </span>
          <span className="inline-flex items-center gap-1.5 pl-3">
            <Headset size={13} aria-hidden="true" className="shrink-0 text-slate-400" />
            <span className="whitespace-nowrap">{agentName ?? <span className="text-slate-400">{t("unassigned")}</span>}</span>
            <EditPopover label={t("editAgent")} title={t("popover.agent")} disabled={isPending}>
              {(close) => (
                <AgentPicker
                  agents={options.agents}
                  currentId={lead.assignedTo?.id ?? null}
                  disabled={isPending}
                  // "" = unassign (same convention as the lead detail page).
                  onSelect={(agentId) => ((lead.assignedTo?.id ?? "") === agentId ? close() : run(() => assignLead({ id: lead.id, assignedToId: agentId }), close))}
                />
              )}
            </EditPopover>
          </span>
        </div>
        {error ? <p className="mt-1.5 text-xs font-medium text-red-600">{error}</p> : null}
      </td>

      {/* Status */}
      <td className="px-3 py-4">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <CircleDot size={15} aria-hidden="true" style={{ color: lead.stage.color }} className="shrink-0" />
          {lead.stage.name}
          <EditPopover label={t("editStatus")} title={t("popover.status")} disabled={isPending}>
            {(close) => (
              <StatusPicker
                stages={options.stages}
                currentId={lead.stage.id}
                disabled={isPending}
                onSelect={(stageId) => (stageId === lead.stage.id ? close() : run(() => updateLeadStage({ id: lead.id, stageId }), close))}
              />
            )}
          </EditPopover>
        </span>
      </td>

      {/* Email & phone */}
      <td className="px-3 py-4">
        <div className="flex items-center gap-1.5 text-sm font-medium text-slate-800 tabular-nums">
          <Smartphone size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
          {phone ?? <span className="text-slate-400">—</span>}
          {lead.phoneInvalid ? <span className="rounded bg-red-50 px-1.5 text-[10px] font-bold uppercase text-red-600">{t("invalid")}</span> : null}
        </div>
        <div className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-slate-500">
          <Mail size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
          <span className="truncate">{lead.email || <span className="text-slate-400">—</span>}</span>
        </div>
      </td>

      {/* Services */}
      <td className="px-3 py-4">
        <span className="inline-flex items-start gap-1.5 text-sm text-slate-700">
          <HeartPulse size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-rose-500" />
          <span className={servicesLabel ? "" : "text-slate-400"}>{servicesLabel ?? t("notSelected")}</span>
          <EditPopover label={t("editServices")} title={t("popover.services")} disabled={isPending}>
            {() => (
              <ServicesPicker
                services={options.services}
                linkedIds={linkedServiceIds}
                serviceName={serviceName}
                disabled={isPending}
                onToggle={(serviceId, linked) =>
                  run(() => (linked ? removeLeadServiceLink({ id: lead.id, serviceId }) : addLeadServiceLink({ id: lead.id, serviceId })))
                }
              />
            )}
          </EditPopover>
        </span>
      </td>

      {/* Dates */}
      <td className="whitespace-nowrap px-3 py-4 text-sm tabular-nums">
        <div className="font-medium text-slate-800">{formatStamp(lead.createdAt, clinicTimezone)}</div>
        <div className="mt-0.5 text-xs text-slate-400">{t("updated", { date: formatStamp(lead.updatedAt, clinicTimezone) })}</div>
        <div className="mt-0.5 text-xs font-semibold text-blue-600">{elapsed}</div>
      </td>

      {/* Quick actions */}
      <td className="py-4 pl-3 pr-5">
        <div className="flex items-center justify-end gap-1.5">
          <QuickAction href={callable ? `tel:${phone}` : undefined} label={t("actions.call")} className="bg-green-700 hover:bg-green-800">
            <PhoneCall size={15} aria-hidden="true" />
          </QuickAction>
          <QuickAction href="https://meet.google.com/new" external label={t("actions.video")} className="bg-blue-600 hover:bg-blue-700">
            <Video size={15} aria-hidden="true" />
          </QuickAction>
          <QuickAction
            href={callable && phone ? `https://wa.me/${digitsOnly(phone)}` : undefined}
            external
            label={t("actions.whatsapp")}
            className="bg-[#25D366] hover:bg-[#1FB855]"
          >
            <MessageCircle size={15} aria-hidden="true" />
          </QuickAction>
          <QuickAction href={`/leads/${lead.id}`} label={t("actions.view")} className="bg-orange-500 hover:bg-orange-600">
            <Eye size={15} aria-hidden="true" />
          </QuickAction>
          <QuickAction onClick={copyLeadLink} label={copied ? t("actions.copied") : t("actions.copyLink")} className="bg-sky-500 hover:bg-sky-600">
            {copied ? <Check size={15} aria-hidden="true" /> : <LinkIcon size={15} aria-hidden="true" />}
          </QuickAction>
        </div>
      </td>
    </tr>
  );
}

/* ----------------------------------------------------------------- table */

export function LeadListTable({ rows, total, page, perPage, sort, clinicTimezone, now: serverNow, stages, sources, agents, services }: LeadListTableProps) {
  const t = useTranslations("Leads.list");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const locale = useLocale();
  const [now, setNow] = useState(() => new Date(serverNow).getTime());
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Keep "x hours y minutes ago" live without a reload.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => window.clearInterval(timer);
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const hasPrev = page > 1;
  const hasNext = page < totalPages;

  const pageHref = (targetPage: number) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("page", String(targetPage));
    return `${pathname}?${params.toString()}`;
  };

  // Only rows on the current page count as selected.
  const visibleSelected = rows.filter((row) => selected.has(row.id));
  const allSelected = rows.length > 0 && visibleSelected.length === rows.length;
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((row) => row.id)));
  const toggleOne = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <span className="text-sm font-semibold text-slate-500">{t("noMatch")}</span>
      </div>
    );
  }

  const TH = "px-3 py-3.5 text-left text-[11px] font-bold uppercase tracking-[.12em] text-slate-400";
  const ariaSort = (field: "name" | "created") => (sort.startsWith(field) ? (sort.endsWith("_asc") ? "ascending" : "descending") : undefined);

  return (
    <div>
      {visibleSelected.length > 0 ? (
        <div className="mb-3 flex items-center justify-between rounded-2xl border border-blue-100 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800">
          <span>{t("selectedCount", { count: visibleSelected.length })}</span>
          <button type="button" onClick={() => setSelected(new Set())} className="text-xs font-bold uppercase tracking-[.1em] hover:underline">
            {t("clearSelection")}
          </button>
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[1200px] border-collapse">
          <thead className="border-b border-slate-200 bg-slate-50/70">
            <tr>
              <th className="w-10 py-3.5 pl-5 pr-2 text-left">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleAll}
                  aria-label={t("selectAll")}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
              </th>
              <th className={TH} aria-sort={ariaSort("name")}>
                <SortHeader label={t("name")} field="name" sort={sort} />
              </th>
              <th className={TH}>{t("status")}</th>
              <th className={TH}>{t("emailPhone")}</th>
              <th className={TH}>{t("services")}</th>
              <th className={TH} aria-sort={ariaSort("created")}>
                <SortHeader label={t("date")} field="created" sort={sort} />
              </th>
              <th className={`${TH} pr-5 text-right`}>
                <span className="sr-only">{t("quickActions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((lead) => (
              <LeadRow
                key={lead.id}
                lead={lead}
                now={now}
                clinicTimezone={clinicTimezone}
                locale={locale}
                selected={selected.has(lead.id)}
                onToggleSelected={() => toggleOne(lead.id)}
                options={{ stages, sources, agents, services }}
              />
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <span className="text-xs font-semibold text-slate-400">{t("pagination", { page, totalPages, count: total })}</span>
        <div className="flex items-center gap-2">
          <Link
            href={pageHref(page - 1)}
            aria-disabled={!hasPrev}
            tabIndex={hasPrev ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasPrev ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            {t("previous")}
          </Link>
          <Link
            href={pageHref(page + 1)}
            aria-disabled={!hasNext}
            tabIndex={hasNext ? undefined : -1}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold uppercase tracking-[.1em] transition ${
              hasNext ? "border-navy-800/20 text-navy-800 hover:bg-navy-50" : "pointer-events-none border-slate-100 text-slate-300"
            }`}
          >
            {t("next")}
          </Link>
        </div>
      </div>
    </div>
  );
}
