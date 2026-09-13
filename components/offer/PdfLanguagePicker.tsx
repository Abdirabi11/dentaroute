"use client";

import { useTranslations } from "next-intl";
import { useOfferStore } from "@/lib/store/offer-store";
import { PDF_LOCALES, type PdfLocale } from "@/lib/pdf/resolve-locale";

// Endonyms (each language's own name for itself), same convention as
// components/ui/LanguageSwitcher.tsx's "English"/"Türkçe" aria-labels —
// never translated, since the whole point is to name the language
// regardless of which one the UI itself currently happens to be in.
const LANGUAGE_CODE: Record<PdfLocale, string> = { en: "EN", tr: "TR", ar: "AR" };
const LANGUAGE_NAME: Record<PdfLocale, string> = { en: "English", tr: "Türkçe", ar: "العربية" };

/**
 * Chooses the language the exported/saved PDF renders in — for the
 * *patient* reading it, not the agent's own interface (that's
 * components/ui/LanguageSwitcher.tsx, a separate control). Deliberately
 * styled distinctly from that switcher (a labeled row here, not a bare
 * circular toggle) and labeled "Offer language" rather than just
 * "Language" so the two are never confused for one another. Seeded to the
 * agent's own UI locale once, when a new offer is created
 * (app/[locale]/(protected)/create/page.tsx) or loaded from a saved plan
 * (components/offer/ResumeOfferLoader.tsx via lib/store/offer-store.ts's
 * `loadTreatmentPlan`) — this component only ever reads/writes the
 * already-seeded store value, it never seeds anything itself.
 */
export function PdfLanguagePicker() {
  const t = useTranslations("OfferBuilder");
  const pdfLocale = useOfferStore((s) => s.pdfLocale);
  const setPdfLocale = useOfferStore((s) => s.setPdfLocale);

  return (
    <div className="flex flex-col items-end gap-1.5">
      <span className="text-[10px] font-semibold uppercase tracking-[.16em] text-white/50">
        {t("pdfLanguageLabel")}
      </span>
      <div
        role="radiogroup"
        aria-label={t("pdfLanguageLabel")}
        className="flex items-center gap-0.5 rounded-full border border-white/15 bg-white/[.08] p-1"
      >
        {PDF_LOCALES.map((locale) => (
          <button
            key={locale}
            type="button"
            role="radio"
            aria-checked={pdfLocale === locale}
            aria-label={LANGUAGE_NAME[locale]}
            title={LANGUAGE_NAME[locale]}
            onClick={() => setPdfLocale(locale)}
            className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold transition-all ${
              pdfLocale === locale ? "bg-gold-400 text-navy-900" : "text-white/60 hover:text-white"
            }`}
          >
            {LANGUAGE_CODE[locale]}
          </button>
        ))}
      </div>
    </div>
  );
}
