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
import { ApiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowsClockwise, Buildings, Users, BookOpen, HardDrive, Warning, ArrowRight } from "@phosphor-icons/react";

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

const QUEUE_COLORS = {
  COMPLETED: "#10b981",
  PROCESSED: "#10b981",
  PENDING: "#5b12ed",
  PROCESSING: "#0ea5e9",
  FAILED: "#ef4444"
};

function AdminChartTooltip({ active, payload, label }) {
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

export default function PlatformOverviewPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    const res = await ApiClient.getPlatformOverview();
    if (res?.success) setData(res.data);
    else setError(res?.error || "Could not load platform overview.");
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const growthTrend = useMemo(() => data?.growthTrend || [], [data]);
  const topTenants = useMemo(() => data?.topTenants || [], [data]);
  const queuePie = useMemo(
    () =>
      (data?.queueBreakdown || []).map((q) => ({
        name: q.status,
        value: q.count,
        color: QUEUE_COLORS[q.status] || "#64748b"
      })),
    [data]
  );
  const totalQueueItems = useMemo(() => queuePie.reduce((sum, q) => sum + q.value, 0), [queuePie]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold tracking-tight">Platform Overview</h1>
          <p className="text-sm text-muted-foreground">Operator metrics, growth charts, and queue health across all EducationOS tenants.</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-1.5 cursor-pointer">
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
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
            {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Skeleton className="lg:col-span-8 h-72 rounded-2xl" />
            <Skeleton className="lg:col-span-4 h-72 rounded-2xl" />
          </div>
        </div>
      ) : data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4">
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Tenants</span>
                  <Buildings size={16} className="text-primary" />
                </div>
                <p className="font-heading text-2xl font-extrabold tabular-nums">{data.tenants.total}</p>
                <p className="text-[11px] text-muted-foreground">{data.tenants.active} active · {data.tenants.suspended} suspended</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Users</span>
                  <Users size={16} className="text-primary" />
                </div>
                <p className="font-heading text-2xl font-extrabold tabular-nums">{data.users.total}</p>
                <p className="text-[11px] text-muted-foreground">{data.users.active} active · {data.users.pending} pending</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Courses</span>
                  <BookOpen size={16} className="text-primary" />
                </div>
                <p className="font-heading text-2xl font-extrabold tabular-nums">{data.courses.published}</p>
                <p className="text-[11px] text-muted-foreground">of {data.courses.total} total</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Media Storage</span>
                  <HardDrive size={16} className="text-primary" />
                </div>
                <p className="font-heading text-2xl font-extrabold tabular-nums">{formatBytes(data.media.totalBytes)}</p>
                <p className="text-[11px] text-muted-foreground">{data.media.totalAssets} assets</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Failed Queue Items</span>
                  <Warning size={16} className="text-destructive" />
                </div>
                <p className="font-heading text-2xl font-extrabold tabular-nums">{data.queues.failedOutbox + data.queues.failedJobs}</p>
                <p className="text-[11px] text-muted-foreground">{data.queues.failedOutbox} outbox · {data.queues.failedJobs} jobs</p>
              </CardContent>
            </Card>
          </div>

          {/* CHARTS ROW: 14-DAY GROWTH + QUEUE HEALTH DONUT */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-8 rounded-2xl">
              <CardHeader className="pb-2">
                <CardTitle className="text-base font-bold">14-Day Platform Growth</CardTitle>
                <CardDescription className="text-xs">New user accounts &amp; tenant workspaces created daily</CardDescription>
              </CardHeader>
              <CardContent>
                {growthTrend.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-16 text-center">No growth history recorded yet.</p>
                ) : (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={growthTrend} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                        <defs>
                          <linearGradient id="adminUsersFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#5b12ed" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#5b12ed" stopOpacity={0.02} />
                          </linearGradient>
                          <linearGradient id="adminTenantsFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                        <Tooltip content={<AdminChartTooltip />} />
                        <Area type="monotone" dataKey="users" name="New Users" stroke="#5b12ed" strokeWidth={2.5} fill="url(#adminUsersFill)" />
                        <Area type="monotone" dataKey="tenants" name="New Tenants" stroke="#10b981" strokeWidth={2} fill="url(#adminTenantsFill)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-4 rounded-2xl flex flex-col justify-between">
              <CardHeader className="pb-2 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold">Queue &amp; Outbox Health</CardTitle>
                  <CardDescription className="text-xs">{totalQueueItems} total events &amp; jobs</CardDescription>
                </div>
                <Link href="/admin/jobs" className="text-xs font-bold text-primary hover:underline flex items-center gap-1">
                  Inspect <ArrowRight size={12} />
                </Link>
              </CardHeader>
              <CardContent className="flex flex-col items-center gap-3 pt-0">
                <div className="relative h-40 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={totalQueueItems > 0 ? queuePie : [{ name: "Empty", value: 1, color: "#e5e7eb" }]}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={44}
                        outerRadius={66}
                        paddingAngle={totalQueueItems > 0 ? 3 : 0}
                      >
                        {(totalQueueItems > 0 ? queuePie : [{ name: "Empty", value: 1, color: "#e5e7eb" }]).map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      {totalQueueItems > 0 && <Tooltip content={<AdminChartTooltip />} />}
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="font-heading text-xl font-extrabold tabular-nums">{totalQueueItems}</span>
                    <span className="text-[10px] font-semibold text-muted-foreground">Total</span>
                  </div>
                </div>
                <div className="w-full space-y-1">
                  {queuePie.map((q) => (
                    <div key={q.name} className="flex items-center justify-between text-xs px-2 py-0.5">
                      <span className="flex items-center gap-2 font-medium">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: q.color }} />
                        {q.name}
                      </span>
                      <span className="font-mono font-bold text-muted-foreground">{q.value}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* TOP TENANTS BAR CHART */}
          {topTenants.length > 0 && (
            <Card className="rounded-2xl">
              <CardHeader className="pb-2 flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold">Top Tenants by Active Students &amp; Courses</CardTitle>
                  <CardDescription className="text-xs">Cross-institute adoption snapshot</CardDescription>
                </div>
                <Link href="/admin/tenants" className="text-xs font-bold text-primary hover:underline flex items-center gap-1">
                  All Tenants <ArrowRight size={12} />
                </Link>
              </CardHeader>
              <CardContent>
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={topTenants} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                      <Tooltip content={<AdminChartTooltip />} />
                      <Bar dataKey="Students" fill="#5b12ed" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="Courses" fill="#10b981" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </CardContent>
            </Card>
          )}

          <Card className="rounded-2xl">
            <CardHeader>
              <CardTitle className="text-base font-bold">Integration Readiness</CardTitle>
              <CardDescription className="text-xs">Server-side environment checks.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Badge variant={data.integrations.r2Configured ? "default" : "secondary"}>
                Cloudflare R2 Private: {data.integrations.r2Configured ? "Configured" : "Local Fallback"}
              </Badge>
              <Badge variant={data.integrations.resendConfigured ? "default" : "secondary"}>
                Resend Email: {data.integrations.resendConfigured ? "Configured" : "Mock / Off"}
              </Badge>
              <Badge variant={data.integrations.googleCalendarConfigured ? "default" : "secondary"}>
                Google Calendar OAuth: {data.integrations.googleCalendarConfigured ? "Configured" : "Off"}
              </Badge>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
