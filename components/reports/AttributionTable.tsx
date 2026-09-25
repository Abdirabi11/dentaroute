import { getTranslations } from "next-intl/server";
import type { Currency } from "@prisma/client";
import { formatMinor } from "@/lib/pricing";
import type { CampaignAttributionRow } from "@/lib/services/attribution";

const TH = "px-5 py-4 text-[10px] font-bold uppercase tracking-[.18em] text-slate-400";
const TH_NUM = `${TH} text-right`;
const TD = "px-5 py-3.5 text-navy-800 dark:text-foreground";
const TD_NUM = `${TD} text-right tabular-nums`;
const MUTED = "text-slate-400 dark:text-muted-foreground";

interface Totals {
  spendMinor: number;
  leads: number;
  revenueMinor: number;
}

/** CPL and ROAS are always derived from summed totals — never averaged
 * across rows — so the totals row is exactly as correct as each campaign
 * row. `null` (rendered "—") when the denominator is zero. */
function costPerLead(row: Totals): number | null {
  return row.leads > 0 ? Math.round(row.spendMinor / row.leads) : null;
}

function roas(row: Totals): number | null {
  return row.spendMinor > 0 ? row.revenueMinor / row.spendMinor : null;
}

/**
 * Task 4.6 — campaign ROI table. A Server Component: no interactivity
 * beyond the date picker above it, which drives the URL.
 */
export async function AttributionTable({ rows, currency }: { rows: CampaignAttributionRow[]; currency: Currency }) {
  const t = await getTranslations("Reports.attribution");

  if (rows.length === 0) {
    return (
      <div className="rounded-3xl bg-white p-8 text-center text-sm text-slate-400 shadow-card dark:bg-card dark:text-muted-foreground">
        {t("emptyState")}
      </div>
    );
  }

  const totals = rows.reduce<Totals>(
    (acc, row) => ({
      spendMinor: acc.spendMinor + row.spendMinor,
      leads: acc.leads + row.leads,
      revenueMinor: acc.revenueMinor + row.revenueMinor,
    }),
    { spendMinor: 0, leads: 0, revenueMinor: 0 },
  );

  const money = (minor: number | null) => (minor === null ? "—" : formatMinor(minor, currency));
  const ratio = (value: number | null) => (value === null ? "—" : `${value.toFixed(2)}×`);

  return (
    <div className="overflow-x-auto rounded-3xl bg-white shadow-card dark:bg-card">
      <table className="w-full min-w-[860px] border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-100 dark:border-border">
            <th className={TH}>{t("columnCampaign")}</th>
            <th className={TH}>{t("columnMarket")}</th>
            <th className={TH}>{t("columnLanguage")}</th>
            <th className={TH_NUM}>{t("columnSpend")}</th>
            <th className={TH_NUM}>{t("columnLeads")}</th>
            <th className={TH_NUM}>{t("columnCpl")}</th>
            <th className={TH_NUM}>{t("columnRevenue")}</th>
            <th className={TH_NUM}>{t("columnRoas")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={`${row.channel}|${row.campaignId ?? ""}|${row.campaignName ?? ""}|${row.market ?? ""}|${row.language ?? ""}`}
              className="border-b border-slate-50 last:border-0 dark:border-border"
            >
              <td className={TD}>
                <div className="font-bold">{row.campaignName ?? row.campaignId ?? t("unattributedCampaign")}</div>
                <div className={`text-xs uppercase tracking-[.08em] ${MUTED}`}>{row.channel}</div>
              </td>
              <td className={row.market ? TD : `${TD} ${MUTED}`}>{row.market ?? "—"}</td>
              <td className={row.language ? TD : `${TD} ${MUTED}`}>{row.language ?? "—"}</td>
              <td className={TD_NUM}>{money(row.spendMinor)}</td>
              <td className={TD_NUM}>{row.leads}</td>
              <td className={TD_NUM}>{money(costPerLead(row))}</td>
              <td className={TD_NUM}>{money(row.revenueMinor)}</td>
              <td className={`${TD_NUM} font-bold`}>{ratio(roas(row))}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-slate-100 font-bold dark:border-border">
            <td className={TD} colSpan={3}>
              {t("totalRow")}
            </td>
            <td className={TD_NUM}>{money(totals.spendMinor)}</td>
            <td className={TD_NUM}>{totals.leads}</td>
            <td className={TD_NUM}>{money(costPerLead(totals))}</td>
            <td className={TD_NUM}>{money(totals.revenueMinor)}</td>
            <td className={TD_NUM}>{ratio(roas(totals))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
