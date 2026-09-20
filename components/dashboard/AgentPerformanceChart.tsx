"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useFormatter, useTranslations } from "next-intl";
import type { AgentPerformancePoint } from "@/app/actions/analytics";
import { useChartTheme } from "./chart-theme";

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
  const colors = useChartTheme();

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
        <CartesianGrid stroke={colors.grid} vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fontSize: 12, fill: colors.tick, fontWeight: 600 }}
          axisLine={{ stroke: colors.axisLine }}
          tickLine={false}
        />
        <YAxis
          yAxisId="revenue"
          tick={{ fontSize: 11, fill: colors.tickMuted }}
          axisLine={false}
          tickLine={false}
          width={60}
          tickFormatter={(value: number) => format.number(value, { style: "currency", currency: "GBP", maximumFractionDigits: 0 })}
        />
        <YAxis
          yAxisId="offers"
          orientation="right"
          allowDecimals={false}
          tick={{ fontSize: 11, fill: colors.tickMuted }}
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
          contentStyle={{
            backgroundColor: colors.tooltipBg,
            borderRadius: 12,
            border: `1px solid ${colors.tooltipBorder}`,
            fontSize: 12,
            boxShadow: colors.tooltipShadow,
          }}
          labelStyle={{ fontWeight: 700, color: colors.tooltipLabel }}
        />
        <Legend wrapperStyle={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: colors.tick }} />
        <Bar yAxisId="revenue" dataKey="revenueMajor" name={revenueSeriesName} fill="#C8A96A" radius={[6, 6, 0, 0]} maxBarSize={44} />
        <Bar yAxisId="offers" dataKey="totalPlans" name={offersSeriesName} fill={colors.brandFill} radius={[6, 6, 0, 0]} maxBarSize={44} />
      </BarChart>
    </ResponsiveContainer>
  );
}
