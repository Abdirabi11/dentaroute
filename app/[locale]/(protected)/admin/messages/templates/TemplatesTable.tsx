"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { createTemplate, updateTemplate, deleteTemplate, type MessageTemplateDto } from "@/app/actions/templates";

/* -------------------------------------------------------------------------
 * Task 4.2, Step 3 — the admin template manager. Deliberately its own,
 * simpler component rather than reusing `DefinitionTable`
 * (components/definitions/DefinitionTable.tsx): `MessageTemplate` has no
 * sortOrder/isActive lifecycle, and deletion here is a real `DELETE`, not
 * an archive — a different enough row shape and action set that forcing it
 * through `DefinitionTable`'s generic engine would cost more than it saves.
 * Same `useForm` + `useTransition` + inline server error convention every
 * other form in this app uses (e.g. `ChatInput.tsx`).
 * ---------------------------------------------------------------------- */

const FIELD_INPUT =
  "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50";
const FIELD_ERROR = "mt-1 text-xs font-medium text-red-600";
const BUTTON_PRIMARY =
  "rounded-full bg-navy-800 px-4 py-2 text-[11px] font-bold uppercase tracking-[.12em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300 disabled:cursor-not-allowed disabled:opacity-50";
const BUTTON_GHOST =
  "rounded-full border border-navy-800/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-40";

const templateFormSchema = z.object({
  name: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(4096),
  locale: z.enum(["en", "tr"]),
});

type TemplateFormValues = z.infer<typeof templateFormSchema>;

function LocaleSelect({
  register,
  disabled,
  labels,
}: {
  register: ReturnType<typeof useForm<TemplateFormValues>>["register"];
  disabled: boolean;
  labels: { en: string; tr: string };
}) {
  return (
    <select {...register("locale")} disabled={disabled} className={FIELD_INPUT}>
      <option value="en">{labels.en}</option>
      <option value="tr">{labels.tr}</option>
    </select>
  );
}

function TemplateForm({
  defaultValues,
  onSubmit,
  onCancel,
  submitLabel,
  pendingLabel,
}: {
  defaultValues: TemplateFormValues;
  onSubmit: (values: TemplateFormValues) => Promise<{ error?: string } | void>;
  onCancel?: () => void;
  submitLabel: string;
  pendingLabel: string;
}) {
  const t = useTranslations("TemplatesAdmin");
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TemplateFormValues>({ resolver: zodResolver(templateFormSchema), defaultValues });
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const submit = handleSubmit((values) => {
    setServerError(null);
    startTransition(async () => {
      const result = await onSubmit(values);
      if (result && "error" in result && result.error) {
        setServerError(result.error);
        return;
      }
      reset({ name: "", body: "", locale: "en" });
    });
  });

  return (
    <form onSubmit={submit} className="grid grid-cols-1 items-start gap-3 sm:grid-cols-[1.2fr_1fr_2fr_auto]">
      <div>
        <input
          type="text"
          {...register("name")}
          disabled={isPending}
          placeholder={t("form.namePlaceholder")}
          className={FIELD_INPUT}
        />
        {errors.name ? <p className={FIELD_ERROR}>{errors.name.message}</p> : null}
      </div>
      <div>
        <LocaleSelect register={register} disabled={isPending} labels={{ en: t("form.localeEn"), tr: t("form.localeTr") }} />
      </div>
      <div>
        <textarea
          {...register("body")}
          disabled={isPending}
          rows={2}
          placeholder={t("form.bodyPlaceholder")}
          className={`${FIELD_INPUT} resize-none`}
        />
        {errors.body ? <p className={FIELD_ERROR}>{errors.body.message}</p> : null}
      </div>
      <div className="flex items-start justify-end gap-2">
        <button type="submit" disabled={isPending} className={BUTTON_PRIMARY}>
          {isPending ? pendingLabel : submitLabel}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} disabled={isPending} className={BUTTON_GHOST}>
            {t("form.cancelButton")}
          </button>
        ) : null}
      </div>
      {serverError ? <p className="col-span-full text-xs font-medium text-red-600">{serverError}</p> : null}
    </form>
  );
}

export function TemplatesTable({ templates }: { templates: MessageTemplateDto[] }) {
  const t = useTranslations("TemplatesAdmin");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleDelete = (template: MessageTemplateDto) => {
    const confirmed = window.confirm(t("table.confirmDelete", { name: template.name }));
    if (!confirmed) return;

    setActionError(null);
    setDeletingId(template.id);
    void deleteTemplate({ id: template.id }).then((result) => {
      setDeletingId(null);
      if ("error" in result) setActionError(result.error);
    });
  };

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <span className="text-sm text-slate-500">{t("table.rowCount", { count: templates.length })}</span>
      </div>

      {actionError ? <p className="mb-3 text-xs font-medium text-red-600">{actionError}</p> : null}

      <div className="overflow-hidden rounded-4xl bg-white shadow-card">
        <div className="hidden gap-3 border-b-2 border-navy-800 px-6 py-4 sm:grid sm:grid-cols-[1.2fr_1fr_2fr_auto] sm:px-8">
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnName")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnLocale")}</span>
          <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnBody")}</span>
          <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("table.columnActions")}</span>
        </div>

        <ul>
          <li className="border-b-2 border-dashed border-gold-400/50 bg-[#FBF8F0] px-6 py-4 sm:px-8">
            <TemplateForm
              defaultValues={{ name: "", body: "", locale: "en" }}
              onSubmit={async (values) => {
                const result = await createTemplate(values);
                return "error" in result ? { error: result.error } : undefined;
              }}
              submitLabel={t("table.addButton")}
              pendingLabel={t("table.addingButton")}
            />
          </li>

          {templates.length === 0 ? (
            <li className="px-6 py-8 text-center text-sm text-slate-400 sm:px-8">{t("table.emptyState")}</li>
          ) : (
            templates.map((template, i) =>
              editingId === template.id ? (
                <li key={template.id} className="border-b border-gold-400/50 bg-[#FBF8F0] px-6 py-4 sm:px-8">
                  <TemplateForm
                    defaultValues={{ name: template.name, body: template.body, locale: template.locale as "en" | "tr" }}
                    onSubmit={async (values) => {
                      const result = await updateTemplate({ id: template.id, ...values });
                      if ("error" in result) return { error: result.error };
                      setEditingId(null);
                    }}
                    onCancel={() => setEditingId(null)}
                    submitLabel={t("table.saveButton")}
                    pendingLabel={t("table.savingButton")}
                  />
                </li>
              ) : (
                <li
                  key={template.id}
                  className={`grid grid-cols-1 items-center gap-2 px-6 py-3.5 sm:grid-cols-[1.2fr_1fr_2fr_auto] sm:gap-3 sm:px-8 ${
                    i % 2 === 1 ? "bg-[#FAFCFE]" : ""
                  } ${i < templates.length - 1 ? "border-b border-slate-100" : ""}`}
                >
                  <span className="truncate text-sm font-bold text-navy-800">{template.name}</span>
                  <span className="text-sm text-slate-500">{template.locale === "tr" ? t("form.localeTr") : t("form.localeEn")}</span>
                  <span className="truncate text-sm text-slate-500">{template.body}</span>
                  <span className="flex items-center justify-end gap-1.5">
                    <button type="button" onClick={() => setEditingId(template.id)} className={BUTTON_GHOST}>
                      {t("table.editAction")}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(template)}
                      disabled={deletingId === template.id}
                      className={`${BUTTON_GHOST} text-red-500 hover:border-red-300 hover:bg-red-50`}
                    >
                      {t("table.deleteAction")}
                    </button>
                  </span>
                </li>
              ),
            )
          )}
        </ul>
      </div>
    </div>
  );
}
