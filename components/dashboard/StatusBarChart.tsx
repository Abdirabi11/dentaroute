"use client";

import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { StatusCount } from "@/app/actions/analytics";

const STATUS_META: Record<string, { label: string; color: string }> = {
  DRAFT: { label: "Draft", color: "#94A3B8" },
  SENT: { label: "Sent", color: "#2BB3C8" },
  ACCEPTED: { label: "Accepted", color: "#C8A96A" },
  DECLINED: { label: "Declined", color: "#EF4444" },
  EXPIRED: { label: "Expired", color: "#CBD5E1" },
};

/** recharts needs a real DOM to measure into (`ResponsiveContainer`), so
 * this is the one client boundary in an otherwise server-rendered page —
 * the dashboard Server Component fetches the data and passes it in as a
 * plain prop, this just draws it. */
export function StatusBarChart({ data }: { data: StatusCount[] }) {
  const chartData = data.map((d) => ({
    status: STATUS_META[d.status]?.label ?? d.status,
    count: d.count,
    color: STATUS_META[d.status]?.color ?? "#94A3B8",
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
        <Bar dataKey="count" name="Plans" radius={[8, 8, 0, 0]} maxBarSize={56}>
          {chartData.map((entry) => (
            <Cell key={entry.status} fill={entry.color} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
