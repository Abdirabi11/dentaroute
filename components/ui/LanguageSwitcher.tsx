"use client";

import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/lib/i18n-navigation";
import { useTransition } from "react";

export function LanguageSwitcher() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const t = useTranslations("Common");

  const switchLanguage = (newLocale: "en" | "tr") => {
    if (newLocale === locale) return;
    startTransition(() => {
      router.replace(pathname, { locale: newLocale });
    });
  };

  return (
    <div role="radiogroup" aria-label={t("languageLabel")} className="flex items-center gap-0.5 rounded-full bg-slate-200/50 p-1 dark:bg-slate-800">
      <button
        type="button"
        role="radio"
        aria-checked={locale === "en"}
        aria-label="English"
        title="English"
        onClick={() => switchLanguage("en")}
        disabled={isPending}
        className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold transition-all ${
          locale === "en"
            ? "bg-white text-navy-800 shadow-sm dark:bg-slate-700 dark:text-white"
            : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        }`}
      >
        EN
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={locale === "tr"}
        aria-label="Türkçe"
        title="Türkçe"
        onClick={() => switchLanguage("tr")}
        disabled={isPending}
        className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold transition-all ${
          locale === "tr"
            ? "bg-white text-navy-800 shadow-sm dark:bg-slate-700 dark:text-white"
            : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        }`}
      >
        TR
      </button>
    </div>
  );
}
