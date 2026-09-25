"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

export interface DoctorCalendarFeed {
  doctorId: string;
  fullName: string;
  url: string;
}

/**
 * Task 4.3 — each doctor's signed, read-only iCal link, to paste into a
 * phone calendar's "subscribe" / "add calendar from URL". The URL is the
 * credential, so it's only shown on this ADMIN-only page.
 */
export function DoctorCalendarFeeds({ feeds }: { feeds: DoctorCalendarFeed[] }) {
  const t = useTranslations("Definitions.calendarFeeds");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copy = (feed: DoctorCalendarFeed) => {
    void navigator.clipboard.writeText(feed.url).then(() => {
      setCopiedId(feed.doctorId);
      setTimeout(() => setCopiedId((current) => (current === feed.doctorId ? null : current)), 2000);
    });
  };

  if (feeds.length === 0) return null;

  return (
    <section className="mt-8 rounded-4xl bg-white p-6 shadow-card">
      <h2 className="m-0 text-sm font-bold uppercase tracking-[.14em] text-navy-800">{t("title")}</h2>
      <p className="mt-1 max-w-[70ch] text-sm text-slate-500">{t("description")}</p>
      <ul className="mt-4 flex flex-col divide-y divide-slate-100">
        {feeds.map((feed) => (
          <li key={feed.doctorId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span className="text-sm font-bold text-navy-800">{feed.fullName}</span>
            <span className="flex items-center gap-2">
              <a href={feed.url.replace(/^https?:/, "webcal:")} className="text-xs font-bold uppercase tracking-[.1em] text-gold-500 hover:text-navy-800">
                {t("subscribe")}
              </a>
              <button
                type="button"
                onClick={() => copy(feed)}
                className="rounded-full border border-navy-800/20 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[.1em] text-navy-800 transition hover:bg-navy-50"
              >
                {copiedId === feed.doctorId ? t("copied") : t("copy")}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
