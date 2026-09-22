"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { PDF_LOCALES, type PdfLocale } from "@/lib/pdf/resolve-locale";

// Endonyms, same convention as components/offer/PdfLanguagePicker.tsx —
// never translated, since the whole point is to name the language
// regardless of which one the agent's own UI is currently in.
const LANGUAGE_NAME: Record<PdfLocale, string> = { en: "English", tr: "Türkçe", ar: "العربية" };

function CaretIcon() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

interface DownloadSplitButtonProps {
  id: string;
  defaultLocale: PdfLocale;
}

/**
 * Split button for the History table's Actions column: the main pill
 * downloads the plan's saved `pdfLocale` in one click (the common case);
 * the caret opens a dropdown to download the same offer in a different
 * patient-facing language instead. A plain link can't do both, hence a
 * client component — the dropdown's open/close state and outside-click
 * handling need interactivity.
 */
export function DownloadSplitButton({ id, defaultLocale }: DownloadSplitButtonProps) {
  const t = useTranslations("History");
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    function handlePointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setIsOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div ref={containerRef} className="relative inline-flex">
      <div className="inline-flex items-stretch overflow-hidden rounded-full bg-navy-800 transition hover:bg-navy-700">
        <a
          href={`/api/offer/pdf/${id}?locale=${defaultLocale}`}
          className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-white transition hover:text-gold-300"
        >
          {t("downloadPdf")}
        </a>
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={t("downloadAnotherLanguage")}
          title={t("downloadAnotherLanguage")}
          className="flex items-center border-l border-white/15 px-2 text-white/70 transition hover:text-gold-300"
        >
          <CaretIcon />
        </button>
      </div>

      {isOpen ? (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+6px)] z-50 w-40 overflow-hidden rounded-2xl border border-slate-100 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {PDF_LOCALES.map((locale) => (
            <a
              key={locale}
              role="menuitem"
              href={`/api/offer/pdf/${id}?locale=${locale}`}
              onClick={() => setIsOpen(false)}
              className="flex items-center justify-between px-4 py-2 text-[12px] font-semibold text-navy-800 transition hover:bg-navy-50 dark:text-white dark:hover:bg-white/10"
            >
              {LANGUAGE_NAME[locale]}
              {locale === defaultLocale ? (
                <span className="text-[9px] font-bold uppercase tracking-[.1em] text-slate-400 dark:text-white/40">{t("savedBadge")}</span>
              ) : null}
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
