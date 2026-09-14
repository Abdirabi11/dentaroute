"use client";

import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useTranslations } from "next-intl";
import type { StatusCount } from "@/app/actions/analytics";

// Colour only — the label itself now comes from the "PlanStatus" message
// namespace (shared with every other place in the app that shows a plan's
// status, e.g. the History page), not redefined here.
const STATUS_COLOR: Record<string, string> = {
  DRAFT: "#94A3B8",
  SENT: "#2BB3C8",
  ACCEPTED: "#C8A96A",
  DECLINED: "#EF4444",
  EXPIRED: "#CBD5E1",
};

/** recharts needs a real DOM to measure into (`ResponsiveContainer`), so
 * this is the one client boundary in an otherwise server-rendered page —
 * the dashboard Server Component fetches the data and passes it in as a
 * plain prop, this just draws it. */
export function StatusBarChart({ data }: { data: StatusCount[] }) {
  const tStatus = useTranslations("PlanStatus");
  const tDashboard = useTranslations("Dashboard");

  const chartData = data.map((d) => ({
    status: tStatus(d.status),
    count: d.count,
    color: STATUS_COLOR[d.status] ?? "#94A3B8",
  }));

  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart data={chartData} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
        <XAxis
          dataKey="status"
          tick={{ fontSize: 12, fill: "#64748B", fontWeight: 600 }}
          axisLine={{ stroke: "#E4EAF2" }}
          tickLine={false}
        />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#94A3B8" }} axisLine={false} tickLine={false} width={32} />
        <Tooltip
          cursor={{ fill: "rgba(11,31,58,0.04)" }}
          contentStyle={{ borderRadius: 12, border: "1px solid #E4EAF2", fontSize: 12, boxShadow: "0 12px 24px -12px rgba(11,31,58,.25)" }}
          labelStyle={{ fontWeight: 700, color: "#0B1F3A" }}
        />
        <Bar dataKey="count" name={tDashboard("charts.plansSeriesName")} radius={[8, 8, 0, 0]} maxBarSize={56}>
          {chartData.map((entry) => (
            <Cell key={entry.status} fill={entry.color} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
