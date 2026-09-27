"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Check, ChevronDown, Pencil, Search, X } from "lucide-react";

/* -------------------------------------------------------------------------
 * Inline-edit building blocks shared by the leads list and the lead detail
 * page: a pencil-triggered popover panel, the Status / Source / Agent /
 * Services pickers that go inside it, the circular quick-action button,
 * and the small display helpers both surfaces format leads with.
 * ---------------------------------------------------------------------- */

export interface PickerOption {
  id: string;
  label: string;
}

export interface PickerServiceOption {
  id: string;
  nameEn: string;
  nameTr: string | null;
}

export function countryName(value: string | null, locale: string): string | null {
  if (!value) return null;
  if (!/^[A-Za-z]{2}$/.test(value)) return value;
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(value.toUpperCase()) ?? value;
  } catch {
    return value;
  }
}

/** A treatment-interest form answer ("full_mouth_implants") as readable text. */
export function humanize(value: string): string {
  const text = value.replace(/_/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function digitsOnly(phone: string): string {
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
export function EditPopover({ label, title, children, disabled }: { label: string; title: string; children: (close: () => void) => ReactNode; disabled?: boolean }) {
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
export function StatusPicker({ stages, currentId, disabled, onSelect }: { stages: (PickerOption & { color: string })[]; currentId: string; disabled: boolean; onSelect: (id: string) => void }) {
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
export function SourcePicker({ sources, currentId, disabled, onSelect }: { sources: PickerOption[]; currentId: string; disabled: boolean; onSelect: (id: string) => void }) {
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

export function SearchInput({ value, onChange, placeholder, autoFocus }: { value: string; onChange: (value: string) => void; placeholder: string; autoFocus?: boolean }) {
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

export function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}

/** Searchable grid of agent cards, each with an initial avatar. */
export function AgentPicker({ agents, currentId, disabled, onSelect }: { agents: PickerOption[]; currentId: string | null; disabled: boolean; onSelect: (id: string) => void }) {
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
export function ServicesPicker({
  services,
  linkedIds,
  serviceName,
  disabled,
  onToggle,
}: {
  services: PickerServiceOption[];
  linkedIds: Set<string>;
  serviceName: (service: PickerServiceOption) => string;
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

/** A circular action: a link (`href`), a button (`onClick`), or a greyed-out
 * placeholder when neither applies (e.g. no valid phone to call). */
export function QuickAction({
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
