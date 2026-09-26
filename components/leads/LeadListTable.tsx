"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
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
  Pencil,
  PhoneCall,
  Search,
  Smartphone,
  User,
  Video,
  X,
} from "lucide-react";
import { addLeadServiceLink, assignLead, removeLeadServiceLink, updateLeadSource, updateLeadStage, type LeadListRowDto } from "@/app/actions/leads";

/* -------------------------------------------------------------------------
 * The leads list: dense, one row per lead, every field that can be changed
 * editable in place (pencil → small popover), plus call / video / WhatsApp
 * quick actions. Edits go through the same Server Actions as the lead
 * detail page, then refresh the list.
 * ---------------------------------------------------------------------- */

export interface LeadListOption {
  id: string;
  label: string;
}

export interface LeadListServiceOption {
  id: string;
  nameEn: string;
  nameTr: string | null;
}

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

function countryName(value: string | null, locale: string): string | null {
  if (!value) return null;
  if (!/^[A-Za-z]{2}$/.test(value)) return value;
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(value.toUpperCase()) ?? value;
  } catch {
    return value;
  }
}

/** A treatment-interest form answer ("full_mouth_implants") as readable text. */
function humanize(value: string): string {
  const text = value.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function digitsOnly(phone: string): string {
  return phone.replace(/\D/g, "");
}

/* --------------------------------------------------------------- popover */

const POPOVER_WIDTH = 500;
/** Space needed below the pencil before the panel opens upwards instead. */
const POPOVER_MIN_SPACE_BELOW = 380;

type PopoverAnchor = { left: number; width: number } & ({ top: number } | { bottom: number });

/**
 * A pencil button that opens a wide editing panel: blue title bar with a
 * close button, white body. `position: fixed` from the trigger's rect, so
 * the table's horizontal-scroll container never clips it; opens upwards
 * when there isn't room below. Closes on outside click, Escape, resize, or
 * a page scroll — but not when the panel's own content scrolls.
 */
function EditPopover({ label, title, children, disabled }: { label: string; title: string; children: (close: () => void) => ReactNode; disabled?: boolean }) {
  const t = useTranslations("Leads.list");
  const [anchor, setAnchor] = useState<PopoverAnchor | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setAnchor(null), []);

  useEffect(() => {
    if (!anchor) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!panelRef.current?.contains(target) && !triggerRef.current?.contains(target)) close();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onScroll = (e: Event) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      close();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [anchor, close]);

  const toggle = () => {
    if (anchor) return close();
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left - 16, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    setAnchor(
      spaceBelow >= POPOVER_MIN_SPACE_BELOW || spaceBelow >= rect.top
        ? { left, width, top: rect.bottom + 8 }
        : { left, width, bottom: window.innerHeight - rect.top + 8 },
    );
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        disabled={disabled}
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={Boolean(anchor)}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-300 transition hover:bg-blue-50 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Pencil size={12} aria-hidden="true" />
      </button>
      {anchor ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label={title}
          style={anchor}
          className="fixed z-50 flex max-h-[70vh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <div className="flex shrink-0 items-center justify-between bg-blue-500 px-5 py-3 text-white">
            <span className="text-sm font-bold">{title}</span>
            <button type="button" onClick={close} aria-label={t("close")} className="flex h-7 w-7 items-center justify-center rounded-full transition hover:bg-white/20">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="overflow-y-auto p-5">{children(close)}</div>
        </div>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------- field pickers */

/** Stages as dashed pills in their own colour; the current one is filled. */
function StatusPicker({ stages, currentId, disabled, onSelect }: { stages: LeadListTableProps["stages"]; currentId: string; disabled: boolean; onSelect: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2.5">
      {stages.map((stage) => {
        const current = stage.id === currentId;
        return (
          <button
            key={stage.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(stage.id)}
            aria-pressed={current}
            style={current ? { borderColor: stage.color, backgroundColor: stage.color } : { borderColor: stage.color, color: stage.color }}
            className={`rounded-full border-2 border-dashed px-4 py-1.5 text-sm font-semibold transition hover:shadow-sm disabled:opacity-50 ${current ? "border-solid text-white" : "bg-white hover:bg-slate-50"}`}
          >
            {stage.label}
          </button>
        );
      })}
    </div>
  );
}

/** Sources as plain grey-bordered pills; the current one is blue. */
function SourcePicker({ sources, currentId, disabled, onSelect }: { sources: LeadListOption[]; currentId: string; disabled: boolean; onSelect: (id: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2.5">
      {sources.map((source) => {
        const current = source.id === currentId;
        return (
          <button
            key={source.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(source.id)}
            aria-pressed={current}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium transition disabled:opacity-50 ${
              current ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 bg-white text-slate-800 hover:border-slate-400 hover:bg-slate-50"
            }`}
          >
            {source.label}
          </button>
        );
      })}
    </div>
  );
}

function SearchInput({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (value: string) => void; placeholder: string; autoFocus?: boolean }) {
  return (
    <div className="relative">
      <Search size={15} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

/** Searchable grid of agent cards, each with an initial avatar. */
function AgentPicker({ agents, currentId, disabled, onSelect }: { agents: LeadListOption[]; currentId: string | null; disabled: boolean; onSelect: (id: string) => void }) {
  const t = useTranslations("Leads.list");
  const [query, setQuery] = useState("");
  const q = query.trim().toLocaleLowerCase();
  const matches = agents.filter((agent) => agent.label.toLocaleLowerCase().includes(q));
  const showUnassigned = !q || t("unassigned").toLocaleLowerCase().includes(q);

  const card = (id: string, name: string, avatar: ReactNode, current: boolean) => (
    <button
      key={id || "unassigned"}
      type="button"
      disabled={disabled}
      onClick={() => onSelect(id)}
      aria-pressed={current}
      className={`flex flex-col items-center gap-2 rounded-xl border p-3 text-center transition disabled:opacity-50 ${
        current ? "border-blue-500 bg-blue-50/60 ring-2 ring-blue-100" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
      }`}
    >
      {avatar}
      <span className="line-clamp-2 text-xs font-semibold text-slate-700">{name}</span>
    </button>
  );

  return (
    <div className="flex flex-col gap-4">
      <SearchInput value={query} onChange={setQuery} placeholder={t("search")} autoFocus />
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {showUnassigned
          ? card(
              "",
              t("unassigned"),
              <span className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-dashed border-slate-300 text-lg font-bold text-slate-400">—</span>,
              currentId === null,
            )
          : null}
        {matches.map((agent) =>
          card(
            agent.id,
            agent.label,
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-pink-50 text-lg font-bold text-pink-600">{initialOf(agent.label)}</span>,
            agent.id === currentId,
          ),
        )}
      </div>
      {matches.length === 0 && !showUnassigned ? <p className="text-center text-sm text-slate-400">{t("noResults")}</p> : null}
    </div>
  );
}

/**
 * Multi-select for services: linked ones as removable chips, then a
 * "Please Select" search box that opens the full list. Each click links or
 * unlinks one service straight away.
 */
function ServicesPicker({
  services,
  linkedIds,
  serviceName,
  disabled,
  onToggle,
}: {
  services: LeadListServiceOption[];
  linkedIds: Set<string>;
  serviceName: (service: LeadListServiceOption) => string;
  disabled: boolean;
  onToggle: (id: string, linked: boolean) => void;
}) {
  const t = useTranslations("Leads.list");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const listboxId = useId();
  const q = query.trim().toLocaleLowerCase();
  const matches = services.filter((service) => serviceName(service).toLocaleLowerCase().includes(q));
  const linked = services.filter((service) => linkedIds.has(service.id));

  if (services.length === 0) return <p className="text-sm text-slate-400">{t("noServicesDefined")}</p>;

  return (
    <div className="flex flex-col gap-3">
      {linked.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {linked.map((service) => (
            <span key={service.id} className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 py-1 pl-3 pr-1.5 text-sm font-medium text-blue-800">
              {serviceName(service)}
              <button
                type="button"
                disabled={disabled}
                onClick={() => onToggle(service.id, true)}
                aria-label={t("removeService", { name: serviceName(service) })}
                className="flex h-5 w-5 items-center justify-center rounded-full text-blue-600 transition hover:bg-blue-100 disabled:opacity-50"
              >
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="relative">
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          placeholder={t("pleaseSelect")}
          className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-9 text-sm text-slate-800 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
        />
        <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
      </div>

      {open ? (
        <ul id={listboxId} role="listbox" aria-multiselectable="true" className="max-h-60 overflow-y-auto rounded-lg border border-slate-200">
          {matches.length === 0 ? <li className="px-3 py-2.5 text-sm text-slate-400">{t("noResults")}</li> : null}
          {matches.map((service) => {
            const isLinked = linkedIds.has(service.id);
            return (
              <li key={service.id} role="option" aria-selected={isLinked}>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onToggle(service.id, isLinked)}
                  className={`flex w-full items-center gap-2 border-b border-slate-100 px-3 py-2.5 text-left text-sm transition last:border-0 hover:bg-blue-50 disabled:opacity-50 ${
                    isLinked ? "font-semibold text-blue-700" : "text-slate-700"
                  }`}
                >
                  <span className="flex-1">{serviceName(service)}</span>
                  {isLinked ? <Check size={14} aria-hidden="true" className="shrink-0" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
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

      {/* Name + country / source / agent */}
      <td className="px-3 py-4">
        <Link href={`/leads/${lead.id}`} className="group/name inline-flex items-center gap-2">
          <User size={16} aria-hidden="true" className="shrink-0 text-blue-600" />
          <span className="text-[15px] font-bold text-slate-900 group-hover/name:text-blue-700 group-hover/name:underline">{lead.fullName || t("unnamedLead")}</span>
        </Link>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
          <span className="inline-flex items-center gap-1">
            <MapPin size={13} aria-hidden="true" className="text-slate-400" />
            {country ?? <span className="text-slate-400">{t("noCountry")}</span>}
          </span>
          <span aria-hidden="true" className="text-slate-300">
            |
          </span>
          <span className="inline-flex items-center gap-1">
            <LogIn size={13} aria-hidden="true" className="text-slate-400" />
            {lead.source.name}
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
          <span aria-hidden="true" className="text-slate-300">
            |
          </span>
          <span className="inline-flex items-center gap-1">
            <Headset size={13} aria-hidden="true" className="text-slate-400" />
            {agentName ?? <span className="text-slate-400">{t("unassigned")}</span>}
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

/** A circular action: a link (`href`), a button (`onClick`), or a greyed-out
 * placeholder when neither applies (e.g. no valid phone to call). */
function QuickAction({
  href,
  onClick,
  label,
  external,
  className,
  children,
}: {
  href?: string;
  onClick?: () => void;
  label: string;
  external?: boolean;
  className: string;
  children: ReactNode;
}) {
  const base = "flex h-8 w-8 items-center justify-center rounded-full text-white shadow-sm transition";
  if (onClick) {
    return (
      <button type="button" onClick={onClick} title={label} aria-label={label} className={`${base} ${className}`}>
        {children}
      </button>
    );
  }
  if (!href) {
    return (
      <span aria-disabled="true" title={label} className={`${base} cursor-not-allowed bg-slate-200`}>
        {children}
      </span>
    );
  }
  // In-app routes use client-side navigation; tel:/https: stay plain links.
  if (href.startsWith("/")) {
    return (
      <Link href={href} title={label} aria-label={label} className={`${base} ${className}`}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} title={label} aria-label={label} className={`${base} ${className}`} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
      {children}
    </a>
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
