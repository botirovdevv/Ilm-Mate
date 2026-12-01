"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const tooltipStyle = { background: "var(--elev)", border: "1px solid var(--line)", borderRadius: 8, fontSize: 12, color: "var(--fg)" };
const tick = { fill: "var(--fg-faint)", fontSize: 11 };

function ChartCard({ title, value, children }: { title: string; value: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg bg-elev p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <p className="text-[15px] font-bold text-fg">{title}</p>
        <p className="tabular text-[15px] font-bold text-fg">{value}</p>
      </div>
      <div className="h-40">{children}</div>
    </section>
  );
}

export function TrendLine({ title, data, dataKey, unit, color = "var(--brand)", value }: { title: string; data: Record<string, string | number>[]; dataKey: string; unit: string; color?: string; value: string }) {
  return (
    <ChartCard title={title} value={value}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 6, left: -22, bottom: 0 }}>
          <CartesianGrid stroke="var(--line)" vertical={false} />
          <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} interval="preserveStartEnd" />
          <YAxis tick={tick} axisLine={false} tickLine={false} domain={["dataMin - 5", "dataMax + 5"]} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v}${unit}`, title]} />
          <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} dot={{ r: 2.5, fill: color, strokeWidth: 0 }} activeDot={{ r: 4 }} />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function DayBars({ title, data, value }: { title: string; data: { label: string; duels: number }[]; value: string }) {
  return (
    <ChartCard title={title} value={value}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 6, left: -22, bottom: 0 }}>
          <CartesianGrid stroke="var(--line)" vertical={false} />
          <XAxis dataKey="label" tick={tick} axisLine={false} tickLine={false} />
          <YAxis tick={tick} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--subtle)" }} formatter={(v) => [v, "Duellar"]} />
          <Bar dataKey="duels" fill="var(--brand)" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

/** Bare area sparkline for the top stat card (chess.com rating card). */
export function MiniTrend({ data, dataKey, unit, color = "var(--brand)", className }: { data: Record<string, string | number>[]; dataKey: string; unit: string; color?: string; className?: string }) {
  return (
    <div className={className ?? "h-28"}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`mt-${dataKey}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="label" hide />
          <YAxis hide domain={["dataMin - 5", "dataMax + 5"]} />
          <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v}${unit}`, ""]} />
          <Area type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2.5} fill={`url(#mt-${dataKey})`} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
