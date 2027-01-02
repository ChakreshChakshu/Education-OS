"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useAuth } from "@/providers/auth-context";
import {
  listAnnouncements,
  ANNOUNCEMENTS_CHANGED_EVENT
} from "@/lib/announcements-store";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Megaphone, PushPin, ArrowRight } from "@phosphor-icons/react";
import { PRIORITY_META, SCOPE_META, formatRelativeTime } from "./announcement-meta";

export function LatestAnnouncementsWidget() {
  const { activeTenant, dashboardAccess } = useAuth();
  const canOpenCourseAdmin = dashboardAccess?.portalMode === "ADMIN" && dashboardAccess?.canManageCourses;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    let active = true;
    listAnnouncements({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name,
      canViewDrafts: false,
      filters: { status: "PUBLISHED", limit: 3 }
    }).then((res) => {
      if (!active) return;
      if (res.success) {
        setItems((res.data || []).slice(0, 3));
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [activeTenant?.id, activeTenant?.name, refreshTick]);

  useEffect(() => {
    const onChanged = () => setRefreshTick((tick) => tick + 1);
    window.addEventListener(ANNOUNCEMENTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(ANNOUNCEMENTS_CHANGED_EVENT, onChanged);
  }, []);

  return (
    <Card className="shadow-xs rounded-2xl border border-border/70">
      <CardHeader className="p-4 sm:p-5 pb-3 flex flex-row items-start justify-between gap-4 space-y-0">
        <div className="space-y-1">
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <Megaphone size={18} weight="bold" className="text-primary" />
            <span>Latest Announcements</span>
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground">
            Pinned notices and recent campus or course updates
          </CardDescription>
        </div>

        <Link
          href="/dashboard/announcements"
          className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline shrink-0 pt-0.5"
        >
          View all <ArrowRight size={13} weight="bold" />
        </Link>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 pt-1">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[0, 1].map((idx) => (
              <div key={idx} className="h-20 rounded-xl bg-muted/50 animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground font-medium">
            No announcements published yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {items.map((item) => {
              const priority = PRIORITY_META[item.priority] || PRIORITY_META.NORMAL;
              const scope = SCOPE_META[item.scope] || SCOPE_META.TENANT;
              const href =
                canOpenCourseAdmin && item.courseId && item.scope !== "TENANT"
                  ? `/dashboard/courses/${item.courseId}?tab=announcements`
                  : "/dashboard/announcements";

              return (
                <Link
                  key={item.id}
                  href={href}
                  className="group relative flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-background/60 p-3.5 pl-4 overflow-hidden transition-all hover:border-primary/50 hover:bg-accent/30"
                >
                  <div className={`absolute inset-y-0 left-0 w-1 ${priority.accentBar}`} aria-hidden="true" />

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.isPinned && (
                        <PushPin size={13} weight="fill" className="text-primary shrink-0" />
                      )}
                      <Badge variant={priority.badgeVariant} className="py-0 px-2 text-[11px] font-bold">
                        {priority.label}
                      </Badge>
                      <span className="text-[11px] font-mono font-semibold text-muted-foreground">
                        {item.courseCode || scope.shortLabel}
                      </span>
                    </div>

                    <p className="text-sm font-bold text-foreground line-clamp-2 group-hover:text-primary transition-colors">
                      {item.title}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted-foreground font-medium">
                    <span className="truncate pr-2">{item.authorName || "Staff"}</span>
                    <span className="shrink-0">{formatRelativeTime(item.publishedAt || item.createdAt)}</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
