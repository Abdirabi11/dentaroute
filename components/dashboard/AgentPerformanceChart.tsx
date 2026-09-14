"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useFormatter, useTranslations } from "next-intl";
import type { AgentPerformancePoint } from "@/app/actions/analytics";

/**
 * Revenue and offer count sit on very different scales (thousands of pounds
 * vs. a handful of offers), so each Bar gets its own `yAxisId` — plotting
 * both on one shared axis would make the offer-count bars invisible next to
 * revenue. Same client-boundary rationale as the other dashboard charts:
 * recharts needs a real DOM to measure into.
 *
 * Revenue stays fixed to GBP regardless of UI locale (see the dashboard
 * page's `DISPLAY_CURRENCY`) — `useFormatter` only localizes how that GBP
 * amount (and the plain offer counts) are *formatted*, not the currency
 * itself.
 */
export function AgentPerformanceChart({ data }: { data: AgentPerformancePoint[] }) {
  const format = useFormatter();
  const t = useTranslations("Dashboard");

  const chartData = data.map((d) => ({
    name: d.name,
    revenueMajor: Math.round(d.totalRevenueMinor) / 100,
    totalPlans: d.totalPlans,
  }));

  const revenueSeriesName = t("charts.revenueSeriesName");
  const offersSeriesName = t("charts.offersSeriesName");

  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
        <CartesianGrid stroke="#EEF2F7" vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fontSize: 12, fill: "#64748B", fontWeight: 600 }}
          axisLine={{ stroke: "#E4EAF2" }}
          tickLine={false}
        />
        <YAxis
          yAxisId="revenue"
          tick={{ fontSize: 11, fill: "#94A3B8" }}
          axisLine={false}
          tickLine={false}
          width={60}
          tickFormatter={(value: number) => format.number(value, { style: "currency", currency: "GBP", maximumFractionDigits: 0 })}
        />
        <YAxis
          yAxisId="offers"
          orientation="right"
          allowDecimals={false}
          tick={{ fontSize: 11, fill: "#94A3B8" }}
          axisLine={false}
          tickLine={false}
          width={32}
          tickFormatter={(value: number) => format.number(value)}
        />
        <Tooltip
          formatter={(value, name, props) =>
            props.dataKey === "revenueMajor"
              ? [format.number(Number(value ?? 0), { style: "currency", currency: "GBP" }), name]
              : [format.number(Number(value ?? 0)), name]
          }
          contentStyle={{ borderRadius: 12, border: "1px solid #E4EAF2", fontSize: 12, boxShadow: "0 12px 24px -12px rgba(11,31,58,.25)" }}
          labelStyle={{ fontWeight: 700, color: "#0B1F3A" }}
        />
        <Legend wrapperStyle={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }} />
        <Bar yAxisId="revenue" dataKey="revenueMajor" name={revenueSeriesName} fill="#C8A96A" radius={[6, 6, 0, 0]} maxBarSize={44} />
        <Bar yAxisId="offers" dataKey="totalPlans" name={offersSeriesName} fill="#0B1F3A" radius={[6, 6, 0, 0]} maxBarSize={44} />
      </BarChart>
    </ResponsiveContainer>
  );
}
