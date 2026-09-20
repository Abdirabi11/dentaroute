"use client";

import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { useTranslations } from "next-intl";
import type { ClinicMetricsDto } from "@/app/actions/reports";

const PALETTE = ["#12325C", "#C8A96A", "#10B981", "#3B82F6", "#EF4444", "#8B5CF6", "#F59E0B", "#64748B"];

export function SourcePieChart({ data }: { data: ClinicMetricsDto["sourceBreakdown"] }) {
  const t = useTranslations("Reports");
  return (
    <div className="rounded-3xl bg-white p-6 shadow-card">
      <h2 className="m-0 mb-4 text-xs font-bold uppercase tracking-[.2em] text-navy-800">{t("charts.sourceTitle")}</h2>
      {data.length === 0 ? (
        <p className="text-sm text-slate-400">{t("charts.noLeadsInPeriod")}</p>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <PieChart>
            <Pie data={data} dataKey="count" nameKey="sourceName" innerRadius={55} outerRadius={95} paddingAngle={2}>
              {data.map((row, i) => (
                <Cell key={row.sourceId} fill={PALETTE[i % PALETTE.length]} />
              ))}
            </Pie>
            <Tooltip formatter={(value) => [value, t("charts.leadsTooltip")]} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
          </PieChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
