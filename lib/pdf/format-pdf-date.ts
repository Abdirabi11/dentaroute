import type { PdfLocale } from "./resolve-locale";

const INTL_LOCALE: Record<PdfLocale, string> = {
  en: "en-GB",
  tr: "tr-TR",
  ar: "ar",
};

/**
 * A long-form date ("12 September 2026" / "12 Eylül 2026" / "12 سبتمبر
 * 2026") for the PDF's `generatedAt`/`validUntil` lines. Both extra
 * options are load-bearing, not decorative, for "ar":
 *
 * - `numberingSystem: "latn"` — confirmed some `ar-*` region tags (e.g.
 *   "ar-SA") default to Eastern Arabic-Indic digits (١٢٣٤) rather than
 *   Western ones; bare "ar" already defaults to Western in this runtime,
 *   but pinning it explicitly means this can never silently flip if the
 *   locale tag above ever changes. Tooth numbers, prices and FDI notation
 *   all stay Western regardless of PDF language — dates must match.
 * - `calendar: "gregory"` — some `ar-*` tags default to the Islamic
 *   calendar; this document is Gregorian in every language, always.
 */
export function formatPdfDate(date: Date, locale: PdfLocale): string {
  return date.toLocaleDateString(INTL_LOCALE[locale], {
    day: "numeric",
    month: "long",
    year: "numeric",
    calendar: "gregory",
    numberingSystem: "latn",
  });
}
