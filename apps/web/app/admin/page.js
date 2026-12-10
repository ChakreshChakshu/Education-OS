"use client";

import React, { useEffect, useState } from "react";
import { ApiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowsClockwise, Buildings, Users, BookOpen, HardDrive, Warning } from "@phosphor-icons/react";

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Platform Overview</h1>
          <p className="text-sm text-muted-foreground">Operator metrics and integration health across all EducationOS tenants.</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-1.5 cursor-pointer">
          <ArrowsClockwise size={15} className={loading ? "animate-spin" : ""} />
          <span>Refresh</span>
        </Button>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs font-semibold">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
        </div>
      ) : data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Tenants</span>
                  <Buildings size={16} className="text-primary" />
                </div>
                <p className="text-2xl font-extrabold">{data.tenants.total}</p>
                <p className="text-[11px] text-muted-foreground">{data.tenants.active} active · {data.tenants.suspended} suspended</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Users</span>
                  <Users size={16} className="text-primary" />
                </div>
                <p className="text-2xl font-extrabold">{data.users.total}</p>
                <p className="text-[11px] text-muted-foreground">{data.users.active} active · {data.users.pending} pending</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Courses</span>
                  <BookOpen size={16} className="text-primary" />
                </div>
                <p className="text-2xl font-extrabold">{data.courses.published}</p>
                <p className="text-[11px] text-muted-foreground">of {data.courses.total} total</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Media Storage</span>
                  <HardDrive size={16} className="text-primary" />
                </div>
                <p className="text-2xl font-extrabold">{formatBytes(data.media.totalBytes)}</p>
                <p className="text-[11px] text-muted-foreground">{data.media.totalAssets} assets</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground font-semibold">
                  <span>Failed Queue Items</span>
                  <Warning size={16} className="text-destructive" />
                </div>
                <p className="text-2xl font-extrabold">{data.queues.failedOutbox + data.queues.failedJobs}</p>
                <p className="text-[11px] text-muted-foreground">{data.queues.failedOutbox} outbox · {data.queues.failedJobs} jobs</p>
              </CardContent>
            </Card>
          </div>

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
