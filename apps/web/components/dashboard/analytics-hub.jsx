"use client";

import React, { useState, useMemo } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from "recharts";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { ChartLineUp } from "@phosphor-icons/react";

function HubTooltip({ active, payload, label, suffix = "" }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs shadow-md text-popover-foreground">
      <p className="font-mono font-bold mb-0.5">{label}</p>
      <p className="font-semibold text-primary">
        {payload[0].value}{suffix}
      </p>
    </div>
  );
}

export function AnalyticsHub({
  enrollments = [],
  enrollmentTrend = [],
  primaryColor = "#5b12ed"
}) {
  const [metricKey, setMetricKey] = useState("enrollments"); // "enrollments" | "velocity"
  const [timeRange, setTimeRange] = useState("14D"); // "7D" | "14D"

  // Compute 3 clean mastery milestones from real enrollments
  const milestones = useMemo(() => {
    const total = enrollments.length || 1;
    const completed = enrollments.filter((e) => (e.progressPercentage || 0) === 100);
    const inProgress = enrollments.filter((e) => (e.progressPercentage || 0) >= 25 && (e.progressPercentage || 0) < 100);
    const starting = enrollments.filter((e) => (e.progressPercentage || 0) < 25);

    return [
      {
        id: "completed",
        label: "Mastered (100%)",
        count: completed.length,
        pct: Math.round((completed.length / total) * 100),
        barColor: "bg-emerald-500",
        dotColor: "bg-emerald-500"
      },
      {
        id: "inProgress",
        label: "In Progress (25-99%)",
        count: inProgress.length,
        pct: Math.round((inProgress.length / total) * 100),
        barColor: "bg-primary",
        dotColor: "bg-primary"
      },
      {
        id: "starting",
        label: "Kickoff (0-24%)",
        count: starting.length,
        pct: Math.round((starting.length / total) * 100),
        barColor: "bg-amber-500",
        dotColor: "bg-amber-500"
      }
    ];
  }, [enrollments]);

  const chartData = useMemo(() => {
    if (metricKey === "enrollments") {
      const slice = timeRange === "7D" ? enrollmentTrend.slice(-7) : enrollmentTrend;
      return slice.map((d) => ({ name: d.label, value: d.count || 0 }));
    }

    // Course completion breakdown by course from real enrollments
    const byCourse = new Map();
    for (const e of enrollments) {
      const key = e.courseCode || e.courseTitle || "Course";
      const entry = byCourse.get(key) || { sum: 0, count: 0 };
      entry.sum += e.progressPercentage || 0;
      entry.count += 1;
      byCourse.set(key, entry);
    }
    return Array.from(byCourse.entries())
      .slice(0, 8)
      .map(([name, info]) => ({
        name,
        value: Math.round(info.sum / info.count)
      }));
  }, [enrollments, enrollmentTrend, timeRange, metricKey]);

  const headlineValue = useMemo(() => {
    if (metricKey === "enrollments") {
      return chartData.reduce((sum, d) => sum + d.value, 0);
    }
    if (!enrollments.length) return 0;
    return Math.round(
      enrollments.reduce((sum, e) => sum + (e.progressPercentage || 0), 0) / enrollments.length
    );
  }, [chartData, enrollments, metricKey]);

  return (
    <Card className="border-border bg-card shadow-xs overflow-hidden">
      <CardHeader className="p-4 sm:p-5 pb-3 border-b border-border/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="p-1.5 rounded-lg bg-primary/10 text-primary">
            <ChartLineUp size={18} weight="bold" />
          </span>
          <div>
            <CardTitle className="text-base font-bold text-foreground">
              Learning Activity &amp; Progress
            </CardTitle>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-muted/60 p-1 rounded-xl border border-border text-xs">
            <button
              type="button"
              onClick={() => setMetricKey("enrollments")}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                metricKey === "enrollments"
                  ? "bg-card text-foreground shadow-2xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Enrollments
            </button>
            <button
              type="button"
              onClick={() => setMetricKey("velocity")}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-all cursor-pointer ${
                metricKey === "velocity"
                  ? "bg-card text-foreground shadow-2xs border border-border"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Completion %
            </button>
          </div>

          {metricKey === "enrollments" && (
            <div className="flex items-center bg-muted/60 p-1 rounded-xl border border-border text-xs">
              {["7D", "14D"].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setTimeRange(r)}
                  className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold transition-all cursor-pointer ${
                    timeRange === r
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* LEFT: Recharts Chart (8 cols) */}
          <div className="lg:col-span-8 space-y-2">
            <div className="flex items-baseline justify-between px-1">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-foreground font-mono tabular-nums">
                  {headlineValue}
                  {metricKey === "velocity" ? "%" : ""}
                </span>
                <span className="text-xs text-muted-foreground font-medium">
                  {metricKey === "enrollments" ? `new enrollments (${timeRange})` : "average syllabus completion"}
                </span>
              </div>
            </div>

            <div className="h-44 w-full rounded-xl bg-muted/20 border border-border/70 p-2">
              {chartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                  No activity data recorded yet.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  {metricKey === "enrollments" ? (
                    <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="hubAreaGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={primaryColor} stopOpacity={0.35} />
                          <stop offset="95%" stopColor={primaryColor} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                      <Tooltip content={<HubTooltip suffix=" enrollments" />} />
                      <Area
                        type="monotone"
                        dataKey="value"
                        stroke={primaryColor}
                        strokeWidth={2.5}
                        fill="url(#hubAreaGrad)"
                      />
                    </AreaChart>
                  ) : (
                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                      <Tooltip content={<HubTooltip suffix="%" />} />
                      <Bar dataKey="value" fill={primaryColor} radius={[6, 6, 0, 0]} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* RIGHT: Compact Milestone Progress (4 cols) */}
          <div className="lg:col-span-4 space-y-3.5 border-t lg:border-t-0 lg:border-l border-border pt-4 lg:pt-0 lg:pl-6">
            <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
              Curriculum Mastery
            </span>

            <div className="space-y-3">
              {milestones.map((m) => (
                <div key={m.id} className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-2 w-2 rounded-full ${m.dotColor}`} />
                      <span className="text-foreground">{m.label}</span>
                    </div>
                    <span className="font-mono text-muted-foreground">
                      <strong className="text-foreground">{m.count}</strong> ({m.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                    <div
                      className={`h-full ${m.barColor} rounded-full transition-all duration-500`}
                      style={{ width: `${Math.max(m.pct, 3)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-2 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>Total Active Learners</span>
              <span className="font-mono font-bold text-foreground">{enrollments.length}</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
