"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import {
  createTemplate,
  updateTemplate,
  deleteTemplate,
  saveTemplateVariant,
  deleteTemplateVariant,
  setTemplateVariantStatus,
  type MessageTemplateDto,
  type TemplateVariantDto,
} from "@/app/actions/templates";
import { extractPlaceholders, findPlaceholderMismatch } from "@/lib/template-placeholders";

/* -------------------------------------------------------------------------
 * Template manager (plan-phase4.md §4.1, task 4.1c). One card per template
 * (`key` + category), with one row per locale variant and its provider
 * approval status. Placeholder mismatches are shown live while typing, but
 * the server re-validates on save — the UI check is a convenience, not the
 * gate.
 * ---------------------------------------------------------------------- */

const LOCALES = ["en", "tr", "ar", "de", "fr", "nl"] as const;
const CATEGORIES = ["UTILITY", "MARKETING", "AUTHENTICATION"] as const;
const STATUSES = ["DRAFT", "PENDING", "APPROVED", "REJECTED", "PAUSED"] as const;
type Category = (typeof CATEGORIES)[number];
type TemplateLocale = (typeof LOCALES)[number];
type Status = (typeof STATUSES)[number];

const FIELD_INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50";
const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.14em] text-slate-400";
const BUTTON_PRIMARY =
  "rounded-full bg-navy-800 px-4 py-2 text-[11px] font-bold uppercase tracking-[.12em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50";
const BUTTON_GHOST =
  "rounded-full border border-navy-800/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-40";
const BUTTON_DANGER = `${BUTTON_GHOST} text-red-500 hover:border-red-300 hover:bg-red-50`;

const STATUS_BADGE: Record<Status, string> = {
  DRAFT: "bg-slate-100 text-slate-600",
  PENDING: "bg-amber-100 text-amber-800",
  APPROVED: "bg-emerald-100 text-emerald-800",
  REJECTED: "bg-red-100 text-red-700",
  PAUSED: "bg-slate-200 text-slate-700",
};

function parseVariables(raw: string): string[] {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function NewTemplateForm() {
  const t = useTranslations("TemplatesAdmin");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<Category>("UTILITY");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    startTransition(async () => {
      const result = await createTemplate({ name, category });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setName("");
    });
  };

  return (
    <form onSubmit={submit} className="mb-6 grid grid-cols-1 items-end gap-3 rounded-4xl bg-[#FBF8F0] p-5 shadow-card sm:grid-cols-[2fr_1fr_auto]">
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>{t("form.nameLabel")}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} disabled={isPending} placeholder={t("form.namePlaceholder")} className={FIELD_INPUT} maxLength={120} />
      </label>
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>{t("form.categoryLabel")}</span>
        <select value={category} onChange={(e) => setCategory(e.target.value as Category)} disabled={isPending} className={FIELD_INPUT}>
          {CATEGORIES.map((value) => (
            <option key={value} value={value}>
              {t(`category.${value}`)}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" disabled={isPending || !name.trim()} className={BUTTON_PRIMARY}>
        {isPending ? t("table.addingButton") : t("table.addButton")}
      </button>
      {error ? <p className="col-span-full text-xs font-medium text-red-600">{error}</p> : null}
    </form>
  );
}

function VariantForm({
  templateId,
  existing,
  usedLocales,
  onDone,
}: {
  templateId: string;
  existing?: TemplateVariantDto;
  usedLocales: string[];
  onDone: () => void;
}) {
  const t = useTranslations("TemplatesAdmin");
  const freeLocales = LOCALES.filter((locale) => locale === existing?.locale || !usedLocales.includes(locale));
  const [locale, setLocale] = useState<string>(existing?.locale ?? freeLocales[0] ?? "en");
  const [header, setHeader] = useState(existing?.header ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [variablesRaw, setVariablesRaw] = useState((existing?.variables ?? []).join(", "));
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const variables = parseVariables(variablesRaw);
  const detected = extractPlaceholders([header, body].join("\n"));
  const mismatch = body.trim() ? findPlaceholderMismatch({ body, header }, variables) : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await saveTemplateVariant({
        templateId,
        locale: locale as TemplateLocale,
        header,
        body,
        variables,
      });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="grid grid-cols-1 gap-3 border-t border-gold-400/40 bg-[#FBF8F0] px-6 py-4 sm:grid-cols-[1fr_3fr]">
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>{t("form.localeLabel")}</span>
        <select value={locale} onChange={(e) => setLocale(e.target.value)} disabled={isPending || Boolean(existing)} className={FIELD_INPUT}>
          {freeLocales.map((value) => (
            <option key={value} value={value}>
              {t(`locale.${value}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>{t("form.headerLabel")}</span>
        <input value={header} onChange={(e) => setHeader(e.target.value)} disabled={isPending} placeholder={t("form.headerPlaceholder")} className={FIELD_INPUT} maxLength={1024} />
      </label>
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className={FIELD_LABEL}>{t("form.bodyLabel")}</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} disabled={isPending} rows={3} placeholder={t("form.bodyPlaceholder")} className={`${FIELD_INPUT} resize-y`} maxLength={4096} />
      </label>
      <label className="flex flex-col gap-1 sm:col-span-2">
        <span className={FIELD_LABEL}>{t("form.variablesLabel")}</span>
        <div className="flex gap-2">
          <input value={variablesRaw} onChange={(e) => setVariablesRaw(e.target.value)} disabled={isPending} placeholder="clinicName, appointmentTime" className={`${FIELD_INPUT} font-mono`} />
          <button type="button" onClick={() => setVariablesRaw(detected.join(", "))} disabled={isPending || detected.length === 0} className={`${BUTTON_GHOST} whitespace-nowrap`}>
            {t("form.useDetected")}
          </button>
        </div>
        <span className="text-xs text-slate-400">{t("form.detected", { list: detected.length > 0 ? detected.join(", ") : "—" })}</span>
        {mismatch ? (
          <span className="text-xs font-medium text-amber-700">
            {[
              mismatch.undeclared.length > 0 ? t("form.undeclared", { list: mismatch.undeclared.join(", ") }) : null,
              mismatch.unused.length > 0 ? t("form.unused", { list: mismatch.unused.join(", ") }) : null,
              mismatch.duplicates.length > 0 ? t("form.duplicates", { list: mismatch.duplicates.join(", ") }) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : null}
      </label>
      {existing?.status === "APPROVED" || existing?.status === "PENDING" ? (
        <p className="text-xs text-slate-500 sm:col-span-2">{t("form.reapprovalNote")}</p>
      ) : null}
      {error ? <p className="text-xs font-medium text-red-600 sm:col-span-2">{error}</p> : null}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <button type="button" onClick={onDone} disabled={isPending} className={BUTTON_GHOST}>
          {t("form.cancelButton")}
        </button>
        <button type="submit" disabled={isPending || !body.trim()} className={BUTTON_PRIMARY}>
          {isPending ? t("table.savingButton") : t("table.saveButton")}
        </button>
      </div>
    </form>
  );
}

function TemplateCard({ template }: { template: MessageTemplateDto }) {
  const t = useTranslations("TemplatesAdmin");
  const [editingVariantId, setEditingVariantId] = useState<string | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const run = (action: () => Promise<{ error: string } | { data: unknown }>) => {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if ("error" in result) setError(result.error);
    });
  };

  const handleStatus = (variant: TemplateVariantDto, status: Status) => {
    let rejectionReason: string | undefined;
    if (status === "REJECTED") {
      const reason = window.prompt(t("table.rejectionPrompt"));
      if (reason === null) return;
      rejectionReason = reason;
    }
    run(() => setTemplateVariantStatus({ id: variant.id, status, rejectionReason }));
  };

  return (
    <section className="overflow-hidden rounded-4xl bg-white shadow-card">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-navy-800 px-6 py-4">
        <div className="flex flex-col">
          <span className="text-sm font-bold text-navy-800">
            {template.name} {template.isActive ? null : <span className="ml-1 text-xs font-medium text-slate-400">({t("table.inactive")})</span>}
          </span>
          <span className="font-mono text-xs text-slate-400">
            {template.key} · {t(`category.${template.category}`)}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isPending}
            onClick={() => run(() => updateTemplate({ id: template.id, name: template.name, category: template.category, isActive: !template.isActive }))}
            className={BUTTON_GHOST}
          >
            {template.isActive ? t("table.deactivate") : t("table.activate")}
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              if (window.confirm(t("table.confirmDelete", { name: template.name }))) run(() => deleteTemplate({ id: template.id }));
            }}
            className={BUTTON_DANGER}
          >
            {t("table.deleteAction")}
          </button>
        </div>
      </header>

      {error ? <p className="px-6 pt-3 text-xs font-medium text-red-600">{error}</p> : null}

      <ul>
        {template.variants.length === 0 ? <li className="px-6 py-5 text-sm text-slate-400">{t("table.noVariants")}</li> : null}
        {template.variants.map((variant) =>
          editingVariantId === variant.id ? (
            <li key={variant.id}>
              <VariantForm templateId={template.id} existing={variant} usedLocales={template.variants.map((v) => v.locale)} onDone={() => setEditingVariantId(null)} />
            </li>
          ) : (
            <li key={variant.id} className="grid grid-cols-1 items-start gap-2 border-b border-slate-100 px-6 py-3.5 last:border-0 sm:grid-cols-[1fr_1.2fr_3fr_auto] sm:gap-3">
              <span className="text-sm font-bold text-navy-800">{t(`locale.${variant.locale as TemplateLocale}`)}</span>
              <span className="flex flex-col gap-1">
                <select
                  value={variant.status}
                  disabled={isPending}
                  onChange={(e) => handleStatus(variant, e.target.value as Status)}
                  className={`w-fit rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-[.08em] ${STATUS_BADGE[variant.status]}`}
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {t(`status.${status}`)}
                    </option>
                  ))}
                </select>
                {variant.status === "REJECTED" && variant.rejectionReason ? <span className="text-xs text-red-600">{variant.rejectionReason}</span> : null}
              </span>
              <span className="flex min-w-0 flex-col gap-1 text-sm text-slate-600">
                {variant.header ? <span className="truncate font-semibold">{variant.header}</span> : null}
                <span className="line-clamp-2 whitespace-pre-line">{variant.body}</span>
                {variant.variables.length > 0 ? <span className="font-mono text-xs text-slate-400">{variant.variables.join(", ")}</span> : null}
              </span>
              <span className="flex items-center justify-end gap-1.5">
                <button type="button" disabled={isPending} onClick={() => setEditingVariantId(variant.id)} className={BUTTON_GHOST}>
                  {t("table.editAction")}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() => {
                    if (window.confirm(t("table.confirmDeleteVariant", { locale: t(`locale.${variant.locale as TemplateLocale}`) }))) run(() => deleteTemplateVariant({ id: variant.id }));
                  }}
                  className={BUTTON_DANGER}
                >
                  {t("table.deleteAction")}
                </button>
              </span>
            </li>
          ),
        )}
      </ul>

      {editingVariantId === "new" ? (
        <VariantForm templateId={template.id} usedLocales={template.variants.map((v) => v.locale)} onDone={() => setEditingVariantId(null)} />
      ) : template.variants.length < LOCALES.length ? (
        <div className="border-t border-slate-100 px-6 py-3">
          <button type="button" onClick={() => setEditingVariantId("new")} className={BUTTON_GHOST}>
            {t("table.addVariant")}
          </button>
        </div>
      ) : null}
    </section>
  );
}

export function TemplatesTable({ templates }: { templates: MessageTemplateDto[] }) {
  const t = useTranslations("TemplatesAdmin");

  return (
    <div>
      <NewTemplateForm />
      <div className="mb-4 text-sm text-slate-500">{t("table.rowCount", { count: templates.length })}</div>
      {templates.length === 0 ? (
        <div className="rounded-4xl bg-white px-6 py-8 text-center text-sm text-slate-400 shadow-card">{t("table.emptyState")}</div>
      ) : (
        <div className="flex flex-col gap-5">
          {templates.map((template) => (
            <TemplateCard key={template.id} template={template} />
          ))}
        </div>
      )}
    </div>
  );
}
