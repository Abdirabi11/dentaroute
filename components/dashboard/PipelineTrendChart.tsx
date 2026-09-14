"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useFormatter, useTranslations } from "next-intl";
import type { MonthlyPipelinePoint } from "@/app/actions/analytics";

function parseMonth(month: string): Date {
  const [year, m] = month.split("-").map(Number);
  return new Date(year, m - 1, 1);
}

/** Same client-boundary rationale as `StatusBarChart` — recharts needs a
 * real DOM to measure into, so this is the one client piece of an otherwise
 * server-rendered dashboard page.
 *
 * The clinic's pipeline currency is fixed to GBP (see `DISPLAY_CURRENCY` in
 * the dashboard page) regardless of UI locale — only the *formatting*
 * (symbol placement, grouping/decimal separators, month names) follows the
 * active locale, via `useFormatter` rather than the previous hardcoded
 * `en-GB`.
 */
export function PipelineTrendChart({ data }: { data: MonthlyPipelinePoint[] }) {
  const format = useFormatter();
  const t = useTranslations("Dashboard");

  const chartData = data.map((d) => ({
    label: format.dateTime(parseMonth(d.month), { month: "short", year: "2-digit" }),
    valueMajor: Math.round(d.totalMinor) / 100,
  }));

  const formatAxisCurrency = (value: number) =>
    format.number(value, { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={chartData} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
        <CartesianGrid stroke="#EEF2F7" vertical={false} />
        <XAxis
          dataKey="label"
          tick={{ fontSize: 12, fill: "#64748B", fontWeight: 600 }}
          axisLine={{ stroke: "#E4EAF2" }}
          tickLine={false}
        />
        <YAxis
          tick={{ fontSize: 11, fill: "#94A3B8" }}
          axisLine={false}
          tickLine={false}
          width={56}
          tickFormatter={formatAxisCurrency}
        />
        <Tooltip
          formatter={(value) => [
            format.number(Number(value ?? 0), { style: "currency", currency: "GBP" }),
            t("charts.pipelineValueTooltip"),
          ]}
          contentStyle={{ borderRadius: 12, border: "1px solid #E4EAF2", fontSize: 12, boxShadow: "0 12px 24px -12px rgba(11,31,58,.25)" }}
          labelStyle={{ fontWeight: 700, color: "#0B1F3A" }}
        />
        <Line type="monotone" dataKey="valueMajor" stroke="#C8A96A" strokeWidth={3} dot={{ r: 4, fill: "#0B1F3A" }} activeDot={{ r: 6 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
