"use client";

import { useLocale } from "next-intl";
import { usePathname, useRouter } from "@/lib/i18n-navigation";
import { useTransition } from "react";

export function LanguageSwitcher() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();

  const switchLanguage = (newLocale: "en" | "tr") => {
    if (newLocale === locale) return;
    startTransition(() => {
      router.replace(pathname, { locale: newLocale });
    });
  };

  return (
    <div className="flex items-center rounded-md border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">
      <button
        onClick={() => switchLanguage("en")}
        disabled={isPending}
        className={`px-3 py-1 text-sm font-medium rounded-sm transition-colors ${
          locale === "en"
            ? "bg-white text-navy-800 shadow-sm dark:bg-slate-800 dark:text-white"
            : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        }`}
      >
        EN
      </button>
      <button
        onClick={() => switchLanguage("tr")}
        disabled={isPending}
        className={`px-3 py-1 text-sm font-medium rounded-sm transition-colors ${
          locale === "tr"
            ? "bg-white text-navy-800 shadow-sm dark:bg-slate-800 dark:text-white"
            : "text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
        }`}
      >
        TR
      </button>
    </div>
  );
}
