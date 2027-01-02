"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/auth-context";
import {
  listNotifications,
  getUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  NOTIFICATIONS_CHANGED_EVENT
} from "@/lib/announcements-store";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuSeparator
} from "@/components/ui/dropdown-menu";
import { Bell, Checks, Megaphone, BookOpen, GearSix, ArrowRight } from "@phosphor-icons/react";
import { formatRelativeTime, isSafeDashboardHref, PRIORITY_META } from "@/components/announcements/announcement-meta";

const POLL_INTERVAL_MS = 45_000;

function CategoryIcon({ category }) {
  if (category === "COURSE") return <BookOpen size={15} weight="bold" className="text-primary" />;
  if (category === "SYSTEM") return <GearSix size={15} weight="bold" className="text-warning" />;
  return <Megaphone size={15} weight="bold" className="text-primary" />;
}

export function NotificationBell() {
  const router = useRouter();
  const { activeTenant, dashboardAccess } = useAuth();
  const canOpenCourseAdmin = dashboardAccess?.portalMode === "ADMIN" && dashboardAccess?.canManageCourses;
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [listState, setListState] = useState({ tenantId: null, items: [] });
  const [loading, setLoading] = useState(false);
  const [isFallback, setIsFallback] = useState(false);
  const items = listState.tenantId === (activeTenant?.id || "default") ? listState.items : [];

  const fetchUnread = useCallback(async () => {
    const res = await getUnreadCount({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name
    });
    if (res.success) {
      setUnreadCount(res.count || 0);
      setIsFallback(res.source === "fallback");
    }
  }, [activeTenant?.id, activeTenant?.name]);

  const fetchList = useCallback(async () => {
    const tenantKey = activeTenant?.id || "default";
    setLoading(true);
    const res = await listNotifications({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name,
      filters: { limit: 15 }
    });
    if (res.success) {
      setListState({ tenantId: tenantKey, items: res.data || [] });
      setIsFallback(res.source === "fallback");
    }
    setLoading(false);
  }, [activeTenant?.id, activeTenant?.name]);

  useEffect(() => {
    let active = true;
    getUnreadCount({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name
    }).then((res) => {
      if (!active) return;
      if (res.success) {
        setUnreadCount(res.count || 0);
        setIsFallback(res.source === "fallback");
      }
    });
    return () => {
      active = false;
    };
  }, [activeTenant?.id, activeTenant?.name]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchUnread();
      }
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchUnread();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchUnread]);

  useEffect(() => {
    const onChanged = () => {
      fetchUnread();
      if (open) fetchList();
    };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onChanged);
  }, [fetchUnread, fetchList, open]);

  const handleOpenChange = (nextOpen) => {
    setOpen(nextOpen);
    if (nextOpen) {
      fetchList();
    }
  };

  const handleItemClick = async (notification) => {
    if (!notification.readAt) {
      const now = new Date().toISOString();
      setListState((prev) => ({
        ...prev,
        items: prev.items.map((n) => (n.id === notification.id ? { ...n, readAt: now } : n))
      }));
      setUnreadCount((prev) => Math.max(0, prev - 1));
      await markNotificationAsRead({
        tenantId: activeTenant?.id,
        tenantName: activeTenant?.name,
        id: notification.id
      });
    }

    const rawHref = notification.dataJson?.href;
    if (isSafeDashboardHref(rawHref)) {
      const targetHref =
        !canOpenCourseAdmin && /^\/dashboard\/courses\/[^/?]+(?:\?|$)/.test(rawHref)
          ? "/dashboard/announcements"
          : rawHref;
      setOpen(false);
      router.push(targetHref);
    }
  };

  const handleMarkAllRead = async () => {
    const now = new Date().toISOString();
    setListState((prev) => ({
      ...prev,
      items: prev.items.map((n) => (n.readAt ? n : { ...n, readAt: now }))
    }));
    setUnreadCount(0);
    await markAllNotificationsAsRead({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name
    });
  };

  const badgeLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Notifications${unreadCount > 0 ? `, ${badgeLabel} unread` : ""}`}
          className="relative min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-2 text-muted-foreground hover:text-foreground rounded-xl border border-border hover:bg-accent transition-colors cursor-pointer flex items-center justify-center bg-card shadow-2xs"
        >
          <Bell size={18} weight={unreadCount > 0 ? "fill" : "regular"} />
          {unreadCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-mono font-extrabold flex items-center justify-center border-2 border-card shadow-xs">
              {badgeLabel}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-[calc(100vw-2rem)] sm:w-96 p-0 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold text-foreground">Notifications</span>
            {unreadCount > 0 && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-mono font-bold text-primary">
                {badgeLabel} new
              </span>
            )}
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline cursor-pointer"
            >
              <Checks size={14} weight="bold" />
              Mark all read
            </button>
          )}
        </div>

        <div className="max-h-96 overflow-y-auto divide-y divide-border/70">
          {loading && items.length === 0 ? (
            <div className="p-6 text-center text-xs font-medium text-muted-foreground">
              Loading notifications...
            </div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <div className="mx-auto h-10 w-10 rounded-xl bg-muted flex items-center justify-center text-muted-foreground">
                <Bell size={20} />
              </div>
              <p className="text-xs font-bold text-foreground">You&apos;re all caught up</p>
              <p className="text-[11px] text-muted-foreground">
                New campus and course alerts will show up here.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const isUnread = !item.readAt;
              const priority = PRIORITY_META[item.dataJson?.priority] || PRIORITY_META.NORMAL;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleItemClick(item)}
                  className={`w-full flex items-start gap-3 px-4 py-3 text-left transition-colors cursor-pointer hover:bg-accent/40 ${
                    isUnread ? "bg-primary/5" : "bg-card"
                  }`}
                >
                  <div className="mt-0.5 h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <CategoryIcon category={item.category} />
                  </div>

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className={`text-xs leading-snug line-clamp-1 ${isUnread ? "font-extrabold text-foreground" : "font-semibold text-foreground/85"}`}>
                        {item.title}
                      </p>
                      {isUnread && (
                        <span
                          className={`mt-1 h-2 w-2 rounded-full shrink-0 ${priority.dotClass}`}
                          aria-label="Unread"
                        />
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                      {item.body}
                    </p>
                    <p className="text-[11px] font-mono text-muted-foreground">
                      {formatRelativeTime(item.createdAt)}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <DropdownMenuSeparator className="my-0" />
        <div className="flex items-center justify-between px-4 py-2.5 bg-muted/30">
          {isFallback ? (
            <span className="text-[11px] font-mono text-muted-foreground">Local preview</span>
          ) : (
            <span />
          )}
          <Link
            href="/dashboard/announcements"
            onClick={() => setOpen(false)}
            className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline"
          >
            View announcements <ArrowRight size={13} weight="bold" />
          </Link>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
