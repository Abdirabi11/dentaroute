import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getCatalogItems } from "@/app/actions/catalog";

// Always the current catalog — never statically prerendered.
export const dynamic = "force-dynamic";

// min-w: narrow screens scroll the table sideways instead of squashing columns.
const ROW_COLS = "grid-cols-[1fr_220px_140px] min-w-[640px]";

function formatPrice(priceMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(priceMinor / 100);
  } catch {
    // `currency` is a plain, unvalidated String column (this task's own
    // schema spec, not an enum) — Intl.NumberFormat throws on a currency
    // code it doesn't recognize, so fall back to a plain decimal instead
    // of crashing the page over a bad value.
    return `${(priceMinor / 100).toFixed(2)} ${currency}`;
  }
}

export default async function TreatmentsPage() {
  const t = await getTranslations("Treatments");
  const items = await getCatalogItems();
  const visualTypeLabel: Record<string, string> = {
    crown: t("visualTypes.crown"),
    veneer: t("visualTypes.veneer"),
    implant: t("visualTypes.implant"),
    rootcanal: t("visualTypes.rootcanal"),
    filling: t("visualTypes.filling"),
    none: t("visualTypes.none"),
  };

  return (
    <main className="mx-auto w-full max-w-[1080px] px-4 py-12 sm:px-6">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[.22em] text-gold-400">{t("kicker")}</span>
          <h1 className="m-0 text-3xl font-extrabold tracking-[-.02em] text-navy-800">{t("title")}</h1>
          <p className="m-0 max-w-[60ch] text-sm text-slate-500 [text-wrap:pretty]">{t("description")}</p>
        </div>
        <Link
          href="/treatments/create"
          className="rounded-full bg-navy-800 px-6 py-3 text-xs font-bold uppercase tracking-[.14em] text-white shadow-sm transition hover:bg-navy-700 hover:text-gold-300"
        >
          {t("createButton")}
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-4xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
          <span className="text-sm font-semibold text-slate-500">{t("emptyTitle")}</span>
          <span className="text-xs text-slate-400">
            <Link href="/treatments/create" className="font-semibold text-navy-800 underline">
              {t("createOne")}
            </Link>{" "}
            {t("toGetStarted")}
          </span>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-4xl bg-white shadow-card">
          <div className={`grid ${ROW_COLS} gap-4 border-b-2 border-navy-800 px-6 py-4 sm:px-8`}>
            <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("columnName")}</span>
            <span className="text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("columnVisualType")}</span>
            <span className="text-right text-[10px] font-bold uppercase tracking-[.18em] text-navy-800">{t("columnPrice")}</span>
          </div>
          <ul>
            {items.map((item, i) => (
              <li
                key={item.id}
                className={`grid ${ROW_COLS} items-center gap-4 px-6 py-4 sm:px-8 ${
                  i % 2 === 1 ? "bg-[#FAFCFE]" : ""
                } ${i < items.length - 1 ? "border-b border-slate-100" : ""}`}
              >
                <span className="truncate text-sm font-bold text-navy-800">{item.name}</span>
                <span
                  className={`inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.1em] ${
                    item.visualType === "none"
                      ? "border-slate-200 bg-slate-50 text-slate-500"
                      : "border-[#2BB3C8]/30 bg-[#2BB3C8]/10 text-[#1B7F8F]"
                  }`}
                >
                  {visualTypeLabel[item.visualType] ?? item.visualType}
                </span>
                <span className="text-right text-sm font-extrabold text-navy-800 tabular-nums">
                  {formatPrice(item.priceMinor, item.currency)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </main>
  );
}
