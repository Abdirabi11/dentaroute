"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MonthlyPipelinePoint } from "@/app/actions/analytics";

function formatMonthLabel(month: string): string {
  const [year, m] = month.split("-").map(Number);
  return new Date(year, m - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}

/** Same client-boundary rationale as `StatusBarChart` — recharts needs a
 * real DOM to measure into, so this is the one client piece of an otherwise
 * server-rendered dashboard page. */
export function PipelineTrendChart({ data }: { data: MonthlyPipelinePoint[] }) {
  const chartData = data.map((d) => ({
    label: formatMonthLabel(d.month),
    valueMajor: Math.round(d.totalMinor) / 100,
  }));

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
          width={48}
          tickFormatter={(value: number) => `£${value.toLocaleString("en-GB")}`}
        />
        <Tooltip
          formatter={(value) => [`£${Number(value ?? 0).toLocaleString("en-GB")}`, "Pipeline value"]}
          contentStyle={{ borderRadius: 12, border: "1px solid #E4EAF2", fontSize: 12, boxShadow: "0 12px 24px -12px rgba(11,31,58,.25)" }}
          labelStyle={{ fontWeight: 700, color: "#0B1F3A" }}
        />
        <Line type="monotone" dataKey="valueMajor" stroke="#C8A96A" strokeWidth={3} dot={{ r: 4, fill: "#0B1F3A" }} activeDot={{ r: 6 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}
