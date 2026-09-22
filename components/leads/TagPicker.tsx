"use client";

import { useState, useTransition, type ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { addLeadTag, removeLeadTag, type LeadDetailDto } from "@/app/actions/leads";

const FIELD_LABEL = "text-[10px] font-bold uppercase tracking-[.12em] text-slate-400";
const FIELD_INPUT =
  "mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:opacity-60";

interface TagOption {
  id: string;
  label: string;
  color: string;
}

interface TagPickerProps {
  lead: LeadDetailDto;
  activeTags: TagOption[];
}

/** Chip + "x" — a lead's currently assigned tag, colored via its own
 * definition (same `backgroundColor` swatch convention `DefinitionTable`'s
 * `renderCellValue` already uses for a "color" column). */
function TagChip({
  label,
  color,
  onRemove,
  disabled,
}: {
  label: string;
  color: string;
  onRemove: () => void;
  disabled: boolean;
}) {
  const t = useTranslations("Leads.tagPicker");
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold"
      style={{ borderColor: `${color}66`, backgroundColor: `${color}1A`, color }}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      {label}
      <button
        type="button"
        onClick={onRemove}
        disabled={disabled}
        aria-label={t("removeTag", { label })}
        className="ml-0.5 text-current opacity-60 transition hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30"
      >
        ×
      </button>
    </span>
  );
}

/**
 * Sits alongside `LeadInlineEditBar` on the Lead Detail page — same "own
 * card, own `useTransition`, flash an inline error" shape, just for a
 * many-to-many relation instead of a single-select field. The dropdown
 * only ever offers tags not already applied (`availableTags` below); once
 * every active tag is applied, it's simply empty rather than showing
 * already-picked options a second time.
 */
export function TagPicker({ lead, activeTags }: TagPickerProps) {
  const t = useTranslations("Leads.tagPicker");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const appliedTagIds = new Set(lead.tags.map((tag) => tag.tagId));
  const availableTags = activeTags.filter((tag) => !appliedTagIds.has(tag.id));

  const handleAdd = (e: ChangeEvent<HTMLSelectElement>) => {
    const tagId = e.target.value;
    if (!tagId) return;
    e.target.value = "";
    setError(null);
    startTransition(async () => {
      const result = await addLeadTag({ id: lead.id, tagId });
      if ("error" in result) setError(result.error);
    });
  };

  const handleRemove = (tagId: string) => {
    setError(null);
    startTransition(async () => {
      const result = await removeLeadTag({ id: lead.id, tagId });
      if ("error" in result) setError(result.error);
    });
  };

  return (
    <div className="mb-6 flex flex-wrap items-end gap-5 rounded-3xl bg-white p-4 shadow-card">
      <div className="flex flex-col">
        <span className={FIELD_LABEL}>{t("tags")}</span>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {lead.tags.length === 0 ? <span className="text-sm text-slate-400">{t("noTags")}</span> : null}
          {lead.tags.map((tag) => (
            <TagChip key={tag.tagId} label={tag.label} color={tag.color} onRemove={() => handleRemove(tag.tagId)} disabled={isPending} />
          ))}
        </div>
      </div>

      <div className="flex flex-col">
        <label htmlFor="addTag" className={FIELD_LABEL}>
          {t("addTag")}
        </label>
        <select id="addTag" defaultValue="" onChange={handleAdd} disabled={isPending || availableTags.length === 0} className={FIELD_INPUT}>
          <option value="">{availableTags.length === 0 ? t("noTagsLeft") : t("selectTag")}</option>
          {availableTags.map((tag) => (
            <option key={tag.id} value={tag.id}>
              {tag.label}
            </option>
          ))}
        </select>
      </div>

      {error ? <span className="text-xs font-medium text-red-600">{error}</span> : null}
    </div>
  );
}
