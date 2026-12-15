"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { VideoCamera, ArrowsClockwise, ArrowSquareOut, CalendarBlank } from "@phosphor-icons/react";

export default function InstituteLiveSchedulePage() {
  const { activeTenant, dashboardAccess } = useAuth();
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [now] = useState(() => Date.now());

  const canManage = dashboardAccess.canManageCourses && dashboardAccess.portalMode !== "STUDENT";

  const loadSchedule = async () => {
    if (!canManage || !activeTenant?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    const res = await ApiClient.getAllLiveClasses({ tenantId: activeTenant.id });
    if (res?.success && Array.isArray(res.data)) {
      setSessions(res.data);
    } else {
      setError(res?.error || "Could not load live schedule.");
    }
    setLoading(false);
  };

  useEffect(() => {
    loadSchedule();
  }, [canManage, activeTenant?.id]);

  if (!canManage) {
    return (
      <Card className="max-w-xl mx-auto mt-8">
        <CardHeader>
          <CardTitle>Live Schedule</CardTitle>
          <CardDescription>Instructor or Admin access is required to view the institute live schedule.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const timeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
            <VideoCamera size={24} className="text-primary" weight="duotone" />
            <span>Live Classes Schedule</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            All ongoing and upcoming live sessions across {activeTenant?.name}.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadSchedule} disabled={loading} className="gap-1.5 cursor-pointer">
          <ArrowsClockwise size={15} className={loading ? "animate-spin" : ""} />
          <span>Refresh</span>
        </Button>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs font-semibold">
          {error}
        </div>
      )}

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base font-bold">Upcoming & Ongoing Sessions ({sessions.length})</CardTitle>
          <CardDescription className="text-xs">Schedule or edit classes inside each course&apos;s Live Classes tab.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </div>
          ) : sessions.length === 0 ? (
            <div className="py-10 text-center space-y-2 text-muted-foreground">
              <CalendarBlank size={28} className="mx-auto" />
              <p className="text-sm">No ongoing or upcoming live classes scheduled.</p>
            </div>
          ) : (
            <div className="divide-y divide-border/70 border border-border/70 rounded-xl overflow-hidden">
              {sessions.map((s) => {
                const isLive = now >= Date.parse(s.startsAt) && now < Date.parse(s.endsAt);
                return (
                  <div key={s.id} className="p-4 flex flex-wrap items-center justify-between gap-3 bg-card hover:bg-muted/20">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="font-bold text-sm text-foreground">{s.title}</p>
                        {isLive && <Badge className="bg-emerald-600 text-white text-[10px]">LIVE NOW</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">{s.courseTitle}</span> ({s.courseCode}) · {s.batchName}
                      </p>
                      <p className="text-xs font-mono text-muted-foreground">
                        {timeFormat.formatRange(new Date(s.startsAt), new Date(s.endsAt))}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button asChild size="sm" variant="outline" className="text-xs">
                        <Link href={`/dashboard/courses/${s.courseId}/live`}>Manage</Link>
                      </Button>
                      {s.meetUrl && (
                        <Button asChild size="sm" className="text-xs gap-1">
                          <a href={s.meetUrl} target="_blank" rel="noopener noreferrer">
                            <span>Join Meet</span>
                            <ArrowSquareOut size={13} />
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
