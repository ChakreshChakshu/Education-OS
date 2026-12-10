"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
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
  ArrowsClockwise
} from "@phosphor-icons/react";

export default function InstituteAnalyticsPage() {
  const { activeTenant, dashboardAccess } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  const s = data?.summary || {};
  const breakdown = data?.courseBreakdown || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
            <ChartLineUp size={24} className="text-primary" weight="duotone" />
            <span>Institute Analytics</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            Real-time enrollment, completion, assessment, and live schedule metrics for {activeTenant?.name}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadAnalytics} disabled={loading} className="gap-1.5 cursor-pointer">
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
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Published Courses</span>
                  <BookOpen size={16} className="text-primary" />
                </div>
                <p className="text-2xl font-extrabold text-foreground">{s.publishedCourses ?? 0} <span className="text-xs font-normal text-muted-foreground">/ {s.totalCourses ?? 0}</span></p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Active Enrollments</span>
                  <Users size={16} className="text-primary" />
                </div>
                <p className="text-2xl font-extrabold text-foreground">{s.activeEnrollments ?? 0}</p>
                <p className="text-[11px] text-muted-foreground">{s.completedEnrollments ?? 0} completed</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Avg Completion</span>
                  <CheckCircle size={16} className="text-emerald-600" />
                </div>
                <p className="text-2xl font-extrabold text-foreground">{s.avgProgress ?? 0}%</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Quiz Pass Rate</span>
                  <ClipboardText size={16} className="text-amber-600" />
                </div>
                <p className="text-2xl font-extrabold text-foreground">{s.quizPassRate ?? 0}%</p>
                <p className="text-[11px] text-muted-foreground">{s.quizSubmissions ?? 0} submissions</p>
              </CardContent>
            </Card>
            <Card className="rounded-2xl">
              <CardContent className="p-5 space-y-1">
                <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
                  <span>Pending Grading</span>
                  <VideoCamera size={16} className="text-primary" />
                </div>
                <p className="text-2xl font-extrabold text-foreground">{s.pendingGrading ?? 0}</p>
                <p className="text-[11px] text-muted-foreground">{s.upcomingLiveClasses ?? 0} upcoming live</p>
              </CardContent>
            </Card>
          </div>

          <Card className="rounded-2xl overflow-hidden">
            <CardHeader>
              <CardTitle className="text-base font-bold">Course Performance Breakdown</CardTitle>
              <CardDescription className="text-xs">Active enrollments, average progress, and pending assignment reviews per course.</CardDescription>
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
                        <th className="text-right py-3 px-4 font-bold">Avg Progress</th>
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
