"use client";

import { useTranslations } from "next-intl";

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

interface ColorPickerInputProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
}

/**
 * Lightweight hex color input — a native `<input type="color">` swatch kept
 * in sync with a plain text field, so a value can be picked visually or
 * typed/pasted directly (e.g. from a brand guide). No color-picker library:
 * matches this task's own "keep it lightweight" instruction for reordering,
 * applied here too.
 */
export function ColorPickerInput({ value, onChange, id, disabled }: ColorPickerInputProps) {
  const t = useTranslations("Definitions");
  const swatchValue = HEX_COLOR_PATTERN.test(value) ? value : "#94A3B8";

  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-label={t("table.colorPickerAriaLabel")}
        value={swatchValue}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-9 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-1 disabled:cursor-not-allowed disabled:opacity-50"
      />
      <input
        id={id}
        type="text"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder="#3B82F6"
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-800 shadow-sm transition focus:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-400/25 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
      />
    </div>
  );
}
