"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from "recharts";
import { useAuth } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ChartLineUp,
  BookOpen,
  Users,
  CheckCircle,
  ClipboardText,
  VideoCamera,
  ArrowRight,
  ArrowsClockwise,
  ChartBar
} from "@phosphor-icons/react";

const STATUS_COLORS = {
  Active: "#5b12ed",
  Completed: "#10b981",
  Dropped: "#f59e0b",
  Suspended: "#ef4444"
};

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-border bg-popover px-3 py-2 text-xs shadow-md text-popover-foreground">
      {label && <p className="font-mono font-bold mb-1">{label}</p>}
      {payload.map((entry) => (
        <div key={entry.name} className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color || entry.payload?.color }} />
            {entry.name}
          </span>
          <span className="font-mono font-bold text-foreground">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function InstituteAnalyticsPage() {
  const { activeTenant, dashboardAccess } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [chartStyle, setChartStyle] = useState("area"); // "area" | "bar"

  const canView = dashboardAccess.canManageTenant && dashboardAccess.portalMode === "ADMIN";

  const loadAnalytics = async () => {
    if (!canView || !activeTenant?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const res = await ApiClient.getInstituteAnalytics({ tenantId: activeTenant.id });
    if (res?.success && res.data) {
      setData(res.data);
    } else {
      setError(res?.error || "Could not load analytics.");
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAnalytics();
  }, [canView, activeTenant?.id]);

  const s = data?.summary || {};
  const breakdown = useMemo(() => data?.courseBreakdown || [], [data]);
  const trend = useMemo(() => data?.enrollmentTrend || [], [data]);
  const total14d = useMemo(() => trend.reduce((sum, d) => sum + (d.count || 0), 0), [trend]);

  const statusData = useMemo(() => {
    const items = [
      { name: "Active", value: s.activeEnrollments || 0, color: STATUS_COLORS.Active },
      { name: "Completed", value: s.completedEnrollments || 0, color: STATUS_COLORS.Completed },
      { name: "Dropped", value: s.droppedEnrollments || 0, color: STATUS_COLORS.Dropped },
      { name: "Suspended", value: s.suspendedEnrollments || 0, color: STATUS_COLORS.Suspended }
    ];
    return items;
  }, [s]);

  const totalEnrollments = useMemo(
    () => statusData.reduce((acc, item) => acc + item.value, 0),
    [statusData]
  );

  const courseChartData = useMemo(
    () =>
      breakdown.slice(0, 8).map((c) => ({
        name: c.code || c.title.slice(0, 12),
        Learners: (c.activeCount || 0) + (c.completedCount || 0),
        "Completion %": c.avgProgress || 0
      })),
    [breakdown]
  );

  if (!canView) {
    return (
      <Card className="max-w-xl mx-auto mt-8">
        <CardHeader>
          <CardTitle>Institute Analytics</CardTitle>
          <CardDescription>Switch to Admin view with tenant management permissions to view analytics.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground flex items-center gap-2.5">
            <ChartLineUp size={26} className="text-primary" weight="duotone" />
            <span>Institute Analytics</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            Enrollment velocity, completion health, quiz pass rates, and live schedule metrics for {activeTenant?.name}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadAnalytics} disabled={loading} className="gap-1.5 cursor-pointer">
          <ArrowsClockwise size={15} className={loading ? "animate-spin" : ""} />
          <span>Refresh</span>
        </Button>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs font-semibold">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Skeleton className="lg:col-span-8 h-80 rounded-2xl" />
            <Skeleton className="lg:col-span-4 h-80 rounded-2xl" />
          </div>
        </div>
      ) : (
        <>
          {/* KPI ROW */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Published Courses</span>
                  <BookOpen size={16} className="text-primary" />
                </div>
                <p className="font-heading text-2xl font-extrabold text-foreground tabular-nums">
                  {s.publishedCourses ?? 0}{" "}
                  <span className="text-xs font-normal text-muted-foreground">/ {s.totalCourses ?? 0}</span>
                </p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Active Learners</span>
                  <Users size={16} className="text-primary" />
                </div>
                <p className="font-heading text-2xl font-extrabold text-foreground tabular-nums">{s.activeEnrollments ?? 0}</p>
                <p className="text-[11px] text-muted-foreground">{s.completedEnrollments ?? 0} completed</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Avg Completion</span>
                  <CheckCircle size={16} className="text-emerald-600" />
                </div>
                <p className="font-heading text-2xl font-extrabold text-foreground tabular-nums">{s.avgProgress ?? 0}%</p>
                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, s.avgProgress ?? 0)}%` }} />
                </div>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Quiz Pass Rate</span>
                  <ClipboardText size={16} className="text-amber-600" />
                </div>
                <p className="font-heading text-2xl font-extrabold text-foreground tabular-nums">{s.quizPassRate ?? 0}%</p>
                <p className="text-[11px] text-muted-foreground">{s.quizSubmissions ?? 0} submissions</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Pending Grading</span>
                  <VideoCamera size={16} className="text-primary" />
                </div>
                <p className="font-heading text-2xl font-extrabold text-foreground tabular-nums">{s.pendingGrading ?? 0}</p>
                <p className="text-[11px] text-muted-foreground">{s.upcomingLiveClasses ?? 0} upcoming live</p>
              </CardContent>
            </Card>
          </div>

          {/* CHARTS ROW 1: 14-DAY VELOCITY + STATUS DONUT */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-8 rounded-2xl">
              <CardHeader className="flex flex-row items-center justify-between gap-3 pb-2">
                <div>
                  <CardTitle className="text-base font-bold">14-Day Enrollment Velocity</CardTitle>
                  <CardDescription className="text-xs">
                    {total14d} new enrollment(s) across the last 14 days
                  </CardDescription>
                </div>
                <div className="flex items-center gap-1 rounded-xl border border-border bg-muted/40 p-1">
                  <button
                    type="button"
                    onClick={() => setChartStyle("area")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1 ${
                      chartStyle === "area" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <ChartLineUp size={13} />
                    <span>Area</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartStyle("bar")}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1 ${
                      chartStyle === "bar" ? "bg-card text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <ChartBar size={13} />
                    <span>Bar</span>
                  </button>
                </div>
              </CardHeader>
              <CardContent className="pt-2">
                {trend.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-20 text-center">No enrollment history available yet.</p>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      {chartStyle === "area" ? (
                        <AreaChart data={trend} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                          <defs>
                            <linearGradient id="enrollAreaFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#5b12ed" stopOpacity={0.32} />
                              <stop offset="95%" stopColor="#5b12ed" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                          <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                          <Tooltip content={<ChartTooltip />} />
                          <Area
                            type="monotone"
                            dataKey="count"
                            name="Enrollments"
                            stroke="#5b12ed"
                            strokeWidth={2.5}
                            fill="url(#enrollAreaFill)"
                          />
                        </AreaChart>
                      ) : (
                        <BarChart data={trend} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                          <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                          <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                          <Tooltip content={<ChartTooltip />} />
                          <Bar dataKey="count" name="Enrollments" fill="#5b12ed" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      )}
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-4 rounded-2xl flex flex-col justify-between">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-bold">Learner Status Split</CardTitle>
                <CardDescription className="text-xs">Distribution across {totalEnrollments} total enrollment(s)</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col items-center gap-3 pt-0">
                <div className="relative h-44 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={totalEnrollments > 0 ? statusData.filter((d) => d.value > 0) : [{ name: "None", value: 1, color: "#e5e7eb" }]}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={70}
                        paddingAngle={totalEnrollments > 0 ? 3 : 0}
                      >
                        {(totalEnrollments > 0 ? statusData.filter((d) => d.value > 0) : [{ name: "None", value: 1, color: "#e5e7eb" }]).map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      {totalEnrollments > 0 && <Tooltip content={<ChartTooltip />} />}
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="font-heading text-2xl font-extrabold text-foreground tabular-nums">{totalEnrollments}</span>
                    <span className="text-[11px] font-semibold text-muted-foreground">Total</span>
                  </div>
                </div>

                <div className="w-full space-y-1.5">
                  {statusData.map((seg) => {
                    const pct = totalEnrollments > 0 ? Math.round((seg.value / totalEnrollments) * 100) : 0;
                    return (
                      <div key={seg.name} className="flex items-center justify-between text-xs px-2 py-1 rounded-lg">
                        <span className="flex items-center gap-2 font-medium text-foreground">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: seg.color }} />
                          {seg.name}
                        </span>
                        <span className="font-mono font-bold text-muted-foreground">
                          {seg.value} ({pct}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* COURSE COMPARISON BAR CHART */}
          {courseChartData.length > 0 && (
            <Card className="rounded-2xl">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-bold">Course Enrollment vs. Completion %</CardTitle>
                <CardDescription className="text-xs">Side-by-side comparison across top courses</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={courseChartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="Learners" fill="#5b12ed" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="Completion %" fill="#10b981" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          )}

          {/* COURSE PERFORMANCE TABLE */}
          <Card className="rounded-2xl overflow-hidden">
            <CardHeader>
              <CardTitle className="text-base font-bold">Course Performance Breakdown</CardTitle>
              <CardDescription className="text-xs">
                Active enrollments, average syllabus completion, and pending assignment reviews.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {breakdown.length === 0 ? (
                <p className="p-6 text-sm text-muted-foreground text-center">No courses created yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/40 border-y border-border text-xs text-muted-foreground">
                      <tr>
                        <th className="text-left py-3 px-4 font-bold">Course</th>
                        <th className="text-left py-3 px-4 font-bold">Status</th>
                        <th className="text-right py-3 px-4 font-bold">Active</th>
                        <th className="text-right py-3 px-4 font-bold">Completed</th>
                        <th className="text-right py-3 px-4 font-bold">Avg Completion</th>
                        <th className="text-right py-3 px-4 font-bold">Pending Grading</th>
                        <th className="text-right py-3 px-4 font-bold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {breakdown.map((c) => (
                        <tr key={c.id} className="hover:bg-muted/20">
                          <td className="py-3 px-4">
                            <p className="font-bold text-foreground">{c.title}</p>
                            <p className="text-[11px] font-mono text-muted-foreground">{c.code}</p>
                          </td>
                          <td className="py-3 px-4">
                            <Badge variant={c.status === "PUBLISHED" ? "default" : "secondary"} className="text-[10px]">
                              {c.status}
                            </Badge>
                          </td>
                          <td className="py-3 px-4 text-right font-mono">{c.activeCount}</td>
                          <td className="py-3 px-4 text-right font-mono">{c.completedCount}</td>
                          <td className="py-3 px-4 text-right font-mono">{c.avgProgress}%</td>
                          <td className="py-3 px-4 text-right font-mono">
                            {c.pendingGrading > 0 ? (
                              <Badge variant="destructive" className="text-[10px]">{c.pendingGrading}</Badge>
                            ) : "0"}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <Button asChild size="sm" variant="ghost" className="text-xs gap-1">
                              <Link href={`/dashboard/courses/${c.id}`}>
                                <span>Manage</span>
                                <ArrowRight size={13} />
                              </Link>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
