"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslations } from "next-intl";
import type { ClinicMetricsDto } from "@/app/actions/reports";

const STAGE_KIND_COLOR: Record<string, string> = {
  NEW: "#94A3B8",
  ACTIVE: "#C8A96A",
  WON: "#10B981",
  LOST: "#EF4444",
  DISCARDED: "#64748B",
};

/** Bar chart (per Task 19 Step 3.3's "Funnel or Bar chart" — a horizontal
 * bar reads as a funnel shape closely enough without recharts' own
 * dedicated Funnel chart type, which needs an extra sub-package). Each
 * bar is colored by its stage's *kind* (NEW/ACTIVE/WON/LOST/DISCARDED),
 * not a flat single color, so the same visual language a clinic already
 * associates with a stage (`DefinitionTable`'s own color column,
 * `LeadListTable`'s stage dot) carries over here. */
export function StageFunnelChart({ data }: { data: ClinicMetricsDto["stageBreakdown"] }) {
  const t = useTranslations("Reports");
  return (
    <div className="rounded-3xl bg-white p-6 shadow-card">
      <h2 className="m-0 mb-4 text-xs font-bold uppercase tracking-[.2em] text-navy-800">{t("charts.funnelTitle")}</h2>
      {data.length === 0 ? (
        <p className="text-sm text-slate-400">{t("charts.noLeadsInPeriod")}</p>
      ) : (
        <ResponsiveContainer width="100%" height={Math.max(220, data.length * 44)}>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 24, bottom: 0, left: 0 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
            <YAxis type="category" dataKey="stageName" width={110} tick={{ fontSize: 12 }} />
            <Tooltip formatter={(value) => [value, t("charts.leadsTooltip")]} />
            <Bar dataKey="count" radius={[0, 6, 6, 0]} barSize={22}>
              {data.map((row) => (
                <Cell key={row.stageId} fill={STAGE_KIND_COLOR[row.stageKind] ?? "#12325C"} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
