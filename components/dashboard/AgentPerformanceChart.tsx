"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AgentPerformancePoint } from "@/app/actions/analytics";

/**
 * Revenue and offer count sit on very different scales (thousands of pounds
 * vs. a handful of offers), so each Bar gets its own `yAxisId` — plotting
 * both on one shared axis would make the offer-count bars invisible next to
 * revenue. Same client-boundary rationale as the other dashboard charts:
 * recharts needs a real DOM to measure into.
 */
export function AgentPerformanceChart({ data }: { data: AgentPerformancePoint[] }) {
  const chartData = data.map((d) => ({
    name: d.name,
    revenueMajor: Math.round(d.totalRevenueMinor) / 100,
    totalPlans: d.totalPlans,
  }));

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
          width={52}
          tickFormatter={(value: number) => `£${value.toLocaleString("en-GB")}`}
        />
        <YAxis
          yAxisId="offers"
          orientation="right"
          allowDecimals={false}
          tick={{ fontSize: 11, fill: "#94A3B8" }}
          axisLine={false}
          tickLine={false}
          width={32}
        />
        <Tooltip
          contentStyle={{ borderRadius: 12, border: "1px solid #E4EAF2", fontSize: 12, boxShadow: "0 12px 24px -12px rgba(11,31,58,.25)" }}
          labelStyle={{ fontWeight: 700, color: "#0B1F3A" }}
        />
        <Legend wrapperStyle={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }} />
        <Bar yAxisId="revenue" dataKey="revenueMajor" name="Total Revenue (£)" fill="#C8A96A" radius={[6, 6, 0, 0]} maxBarSize={44} />
        <Bar yAxisId="offers" dataKey="totalPlans" name="Total Offers Created" fill="#0B1F3A" radius={[6, 6, 0, 0]} maxBarSize={44} />
      </BarChart>
    </ResponsiveContainer>
  );
}
