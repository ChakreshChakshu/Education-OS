"use client";

import React, { useState, useEffect, useCallback, useMemo, useSyncExternalStore } from "react";
import { useAuth } from "@/providers/auth-context";
import {
  listAnnouncements,
  createAnnouncement,
  updateAnnouncement,
  publishAnnouncement,
  deleteAnnouncement,
  resolveAnnouncementRole,
  ANNOUNCEMENTS_CHANGED_EVENT
} from "@/lib/announcements-store";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import {
  Megaphone,
  Plus,
  CheckCircle,
  WarningCircle,
  ArrowsClockwise,
  MagnifyingGlass,
  Trash
} from "@phosphor-icons/react";
import { Input } from "@/components/ui/input";
import { AnnouncementCard } from "./announcement-card";
import { AnnouncementComposerModal } from "./announcement-composer-modal";

function subscribePortalMode(callback) {
  window.addEventListener("eos_portal_mode_change", callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener("eos_portal_mode_change", callback);
    window.removeEventListener("storage", callback);
  };
}

function getPortalModeSnapshot() {
  return window.localStorage.getItem("eos_portal_mode") || "ADMIN";
}

function getPortalModeServerSnapshot() {
  return "ADMIN";
}

export function AnnouncementsSection({
  courseId = null,
  courseTitle = null,
  courseCode = null,
  embedded = false
}) {
  const { user, activeTenant } = useAuth();
  const portalMode = useSyncExternalStore(
    subscribePortalMode,
    getPortalModeSnapshot,
    getPortalModeServerSnapshot
  );

  const access = useMemo(
    () => resolveAnnouncementRole({ user, activeTenant, portalMode }),
    [user, activeTenant, portalMode]
  );

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dataSource, setDataSource] = useState("api");
  const [activeFilter, setActiveFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [composerOpen, setComposerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const showFeedback = useCallback((message, isError = false) => {
    setFeedback({ message, isError });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.message === message ? null : curr));
    }, 3500);
  }, []);

  const loadItems = useCallback(() => {
    setRefreshTick((tick) => tick + 1);
  }, []);

  useEffect(() => {
    let active = true;
    listAnnouncements({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name,
      canViewDrafts: access.canPost,
      filters: courseId ? { courseId } : {}
    }).then((res) => {
      if (!active) return;
      if (res.success) {
        setItems(res.data || []);
        setDataSource(res.source || "api");
      } else {
        showFeedback(res.error || "Unable to load announcements.", true);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [activeTenant?.id, activeTenant?.name, access.canPost, courseId, refreshTick, showFeedback]);

  useEffect(() => {
    const onChanged = () => loadItems();
    window.addEventListener(ANNOUNCEMENTS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(ANNOUNCEMENTS_CHANGED_EVENT, onChanged);
  }, [loadItems]);

  const currentUserId = user?.userId || user?.id || user?.sub;

  const canManageItem = (item) => {
    if (!access.canPost) return false;
    if (access.canManageAll) return true;
    return item.scope !== "TENANT" && (!item.authorUserId || item.authorUserId === currentUserId);
  };

  const filterTabs = useMemo(() => {
    if (courseId) {
      const base = [
        { key: "ALL", label: "All" },
        { key: "COURSE", label: "Course" },
        { key: "BATCH", label: "Batch" }
      ];
      if (access.canPost) base.push({ key: "DRAFT", label: "Drafts" });
      return base;
    }

    const base = [
      { key: "ALL", label: "All" },
      { key: "TENANT", label: "Campus-Wide" },
      { key: "COURSES", label: "Courses & Batches" }
    ];
    if (access.canPost) base.push({ key: "DRAFT", label: "Drafts" });
    return base;
  }, [courseId, access.canPost]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (activeFilter === "DRAFT") {
        if (item.status !== "DRAFT") return false;
      } else {
        if (item.status === "DRAFT" && !access.canPost) return false;
        if (activeFilter === "TENANT" && item.scope !== "TENANT") return false;
        if (activeFilter === "COURSE" && item.scope !== "COURSE") return false;
        if (activeFilter === "BATCH" && item.scope !== "BATCH") return false;
        if (activeFilter === "COURSES" && item.scope === "TENANT") return false;
      }

      if (!q) return true;
      return (
        item.title?.toLowerCase().includes(q) ||
        item.body?.toLowerCase().includes(q) ||
        item.authorName?.toLowerCase().includes(q) ||
        item.courseCode?.toLowerCase().includes(q)
      );
    });
  }, [items, activeFilter, search, access.canPost]);

  const counts = useMemo(() => ({
    total: items.filter((i) => i.status === "PUBLISHED").length,
    pinned: items.filter((i) => i.status === "PUBLISHED" && i.isPinned).length,
    drafts: items.filter((i) => i.status === "DRAFT").length
  }), [items]);

  const handleSubmit = async (payload, existing) => {
    if (existing) {
      const updateRes = await updateAnnouncement({
        tenantId: activeTenant?.id,
        tenantName: activeTenant?.name,
        id: existing.id,
        payload: {
          title: payload.title,
          body: payload.body,
          priority: payload.priority,
          isPinned: payload.isPinned,
          sendEmail: payload.sendEmail
        }
      });
      if (!updateRes.success) return updateRes;

      if (existing.status === "DRAFT" && payload.status === "PUBLISHED") {
        const pubRes = await publishAnnouncement({
          tenantId: activeTenant?.id,
          tenantName: activeTenant?.name,
          id: existing.id
        });
        if (!pubRes.success) return pubRes;
        showFeedback("Announcement published and queued for notifications.");
      } else {
        showFeedback("Announcement updated.");
      }
      setEditingItem(null);
      await loadItems();
      return { success: true };
    }

    const res = await createAnnouncement({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name,
      user,
      role: access.role,
      payload
    });
    if (!res.success) return res;

    showFeedback(
      payload.status === "DRAFT"
        ? "Saved as draft."
        : "Announcement published and added to the notification feed."
    );
    await loadItems();
    return { success: true };
  };

  const handleTogglePin = async (item) => {
    const res = await updateAnnouncement({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name,
      id: item.id,
      payload: { isPinned: !item.isPinned }
    });
    if (!res.success) {
      showFeedback(res.error || "Failed to update pin state.", true);
      return;
    }
    showFeedback(item.isPinned ? "Announcement unpinned." : "Announcement pinned to top.");
    await loadItems();
  };

  const handlePublish = async (item) => {
    const res = await publishAnnouncement({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name,
      id: item.id
    });
    if (!res.success) {
      showFeedback(res.error || "Failed to publish announcement.", true);
      return;
    }
    showFeedback("Announcement published.");
    await loadItems();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const res = await deleteAnnouncement({
      tenantId: activeTenant?.id,
      tenantName: activeTenant?.name,
      id: deleteTarget.id
    });
    setDeleting(false);
    if (!res.success) {
      showFeedback(res.error || "Failed to delete announcement.", true);
      return;
    }
    setDeleteTarget(null);
    showFeedback("Announcement deleted.");
    await loadItems();
  };

  return (
    <div className="space-y-5">
      {access.isPreviewingStudent && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-xs font-semibold text-foreground">
          <span>
            You are previewing announcements in <strong>Student View</strong> (read-only). Switch back to{" "}
            {access.actualRole === "INSTRUCTOR" ? "Instructor View" : "Admin View"} to post or manage announcements.
          </span>
          <button
            type="button"
            onClick={() => {
              window.localStorage.setItem("eos_portal_mode", "ADMIN");
              window.dispatchEvent(new CustomEvent("eos_portal_mode_change", { detail: "ADMIN" }));
            }}
            className="text-xs font-bold text-primary hover:underline cursor-pointer shrink-0"
          >
            Switch back
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold ${
            feedback.isError
              ? "border-destructive/40 bg-destructive/10 text-destructive"
              : "border-success/40 bg-success/10 text-foreground"
          }`}
        >
          {feedback.isError ? (
            <WarningCircle size={18} weight="bold" className="shrink-0" />
          ) : (
            <CheckCircle size={18} weight="bold" className="shrink-0 text-success" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {filterTabs.map((tab) => {
            const active = activeFilter === tab.key;
            const showCount = tab.key === "DRAFT" && counts.drafts > 0;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveFilter(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/40"
                }`}
              >
                <span>{tab.label}</span>
                {showCount && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none ${
                      active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted text-foreground"
                    }`}
                  >
                    {counts.drafts}
                  </span>
                )}
              </button>
            );
          })}

          {dataSource === "fallback" && (
            <Badge
              variant="outline"
              className="text-xs font-mono font-bold border-warning/50 bg-warning/10 text-foreground"
              title="Backend announcement endpoints are not connected yet; changes are saved locally in your browser."
            >
              Preview mode · local data
            </Badge>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative">
            <MagnifyingGlass
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search announcements..."
              className="pl-9 h-9.5 w-full sm:w-60 bg-card"
            />
          </div>

          {access.canPost && (
            <Button
              onClick={() => {
                setEditingItem(null);
                setComposerOpen(true);
              }}
              className="gap-2 font-bold h-9.5 shrink-0 cursor-pointer"
            >
              <Plus size={16} weight="bold" />
              {embedded ? "Post Update" : "New Announcement"}
            </Button>
          )}
        </div>
      </div>

      {/* Feed */}
      {loading ? (
        <Card className="p-10 text-center">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <ArrowsClockwise size={18} className="animate-spin text-primary" />
            Loading announcements...
          </div>
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card className="p-10 text-center border-dashed border-2 border-border/80 rounded-2xl">
          <CardContent className="p-0 flex flex-col items-center space-y-3 max-w-md mx-auto">
            <div className="h-14 w-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <Megaphone size={28} weight="bold" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-foreground">
                {search ? "No matching announcements" : "No announcements yet"}
              </h3>
              <p className="text-sm text-muted-foreground">
                {search
                  ? "Try clearing your search or switching audience filters."
                  : access.canPost
                    ? "Post a campus, course, or batch update to keep learners informed."
                    : "Important campus and course updates from your instructors will appear here."}
              </p>
            </div>
            {access.canPost && !search && (
              <Button
                onClick={() => {
                  setEditingItem(null);
                  setComposerOpen(true);
                }}
                size="sm"
                className="gap-2 font-bold mt-2 cursor-pointer"
              >
                <Plus size={15} weight="bold" />
                Create First Announcement
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3.5">
          {filteredItems.map((item) => (
            <AnnouncementCard
              key={item.id}
              announcement={item}
              canManage={canManageItem(item)}
              showCourseLink={!embedded}
              onEdit={(ann) => {
                setEditingItem(ann);
                setComposerOpen(true);
              }}
              onTogglePin={handleTogglePin}
              onPublish={handlePublish}
              onDelete={(ann) => setDeleteTarget(ann)}
            />
          ))}
        </div>
      )}

      {/* Composer Modal */}
      {access.canPost && (
        <AnnouncementComposerModal
          open={composerOpen}
          onOpenChange={(open) => {
            setComposerOpen(open);
            if (!open) setEditingItem(null);
          }}
          allowedScopes={access.allowedScopes}
          fixedCourseId={courseId}
          fixedCourseTitle={courseTitle}
          fixedCourseCode={courseCode}
          editingAnnouncement={editingItem}
          onSubmit={handleSubmit}
        />
      )}

      {/* Delete Confirmation Modal */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete announcement?</DialogTitle>
            <DialogDescription>
              This will remove &ldquo;{deleteTarget?.title}&rdquo; from the feed for all recipients.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="gap-2 font-bold"
            >
              {deleting ? <ArrowsClockwise size={15} className="animate-spin" /> : <Trash size={15} weight="bold" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
