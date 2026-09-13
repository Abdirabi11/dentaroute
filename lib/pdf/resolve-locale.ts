/**
 * The PDF's language — chosen per offer by the agent (see
 * components/offer/PdfLanguagePicker.tsx), for the *patient* reading the
 * document. Deliberately its own list, not derived from `routing.locales`
 * (lib/i18n.ts, the app's own UI language — currently `["en", "tr"]`):
 * agents only work in English or Turkish, but a patient may need Arabic.
 * Adding "ar" here does not make it selectable as a UI language, and vice
 * versa — the two are allowed to diverge on purpose. Kept dependency-free
 * (no import from lib/i18n.ts, which pulls in next-intl/server) so this is
 * safe to import from client code, e.g. lib/store/offer-store.ts.
 */
export const PDF_LOCALES = ["en", "tr", "ar"] as const;

export type PdfLocale = (typeof PDF_LOCALES)[number];

export const DEFAULT_PDF_LOCALE: PdfLocale = "en";

/**
 * Validates an arbitrary, possibly-untrusted candidate (a request-body
 * field, a URL search param, a cookie value, a DB enum value lowercased)
 * against the PDF's supported locales. Never throws — an unknown/missing
 * candidate resolves to the default locale rather than crashing PDF
 * generation or letting an arbitrary string reach `createTranslator`.
 */
export function resolvePdfLocale(candidate: string | null | undefined): PdfLocale {
  if (candidate && (PDF_LOCALES as readonly string[]).includes(candidate)) {
    return candidate as PdfLocale;
  }
  return DEFAULT_PDF_LOCALE;
}
