"use client";

import React, { useState, useEffect } from "react";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/providers/auth-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Buildings,
  BookOpen,
  UsersThree,
  PushPin,
  EnvelopeSimple,
  PaperPlaneTilt,
  FloppyDisk,
  ArrowsClockwise,
  Info
} from "@phosphor-icons/react";
import { PRIORITY_META } from "./announcement-meta";

const SCOPE_OPTIONS = [
  { key: "TENANT", label: "Campus-Wide", description: "Everyone in tenant", icon: Buildings },
  { key: "COURSE", label: "Course", description: "Enrolled students", icon: BookOpen },
  { key: "BATCH", label: "Batch", description: "Specific cohort", icon: UsersThree }
];

function ComposerForm({
  onOpenChange,
  allowedScopes,
  effectiveScopes,
  defaultScope,
  fixedCourseId,
  fixedCourseTitle,
  fixedCourseCode,
  editingAnnouncement,
  onSubmit
}) {
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id;
  const isEditing = Boolean(editingAnnouncement);

  const [title, setTitle] = useState(editingAnnouncement?.title || "");
  const [body, setBody] = useState(editingAnnouncement?.body || "");
  const [priority, setPriority] = useState(editingAnnouncement?.priority || "NORMAL");
  const [scope, setScope] = useState(editingAnnouncement?.scope || (fixedCourseId ? "COURSE" : defaultScope));
  const [courseId, setCourseId] = useState(editingAnnouncement?.courseId || fixedCourseId || "");
  const [batchId, setBatchId] = useState(editingAnnouncement?.batchId || "");
  const [isPinned, setIsPinned] = useState(Boolean(editingAnnouncement?.isPinned));
  const [sendEmail, setSendEmail] = useState(Boolean(editingAnnouncement?.sendEmail));

  const [courses, setCourses] = useState([]);
  const [batchesState, setBatchesState] = useState({ courseId: null, items: [] });
  const [submitting, setSubmitting] = useState(null); // null | "DRAFT" | "PUBLISHED"
  const [error, setError] = useState("");

  useEffect(() => {
    if (fixedCourseId) return;
    let active = true;
    ApiClient.getCourses({ tenantId }).then((res) => {
      if (!active) return;
      if (res.success && Array.isArray(res.data)) {
        setCourses(res.data);
      }
    });
    return () => {
      active = false;
    };
  }, [fixedCourseId, tenantId]);

  useEffect(() => {
    if (scope !== "BATCH" || !courseId) return;
    let active = true;
    ApiClient.getBatches(courseId, { tenantId }).then((res) => {
      if (!active) return;
      setBatchesState({
        courseId,
        items: res.success && Array.isArray(res.data) ? res.data : []
      });
    });
    return () => {
      active = false;
    };
  }, [scope, courseId, tenantId]);

  const batches = scope === "BATCH" && batchesState.courseId === courseId ? batchesState.items : [];
  const loadingBatches = scope === "BATCH" && Boolean(courseId) && batchesState.courseId !== courseId;

  const handleSave = async (targetStatus) => {
    setError("");
    if (!title.trim()) {
      setError("Please enter an announcement title.");
      return;
    }
    if (!body.trim()) {
      setError("Please write the announcement message.");
      return;
    }
    if ((scope === "COURSE" || scope === "BATCH") && !courseId) {
      setError("Please select a target course.");
      return;
    }
    if (scope === "BATCH" && !batchId) {
      setError("Please select a target batch cohort.");
      return;
    }

    const selectedCourse = courses.find((c) => c.id === courseId);
    const selectedBatch = batches.find((b) => b.id === batchId);

    const payload = {
      title: title.trim(),
      body: body.trim(),
      priority,
      scope,
      courseId: scope === "TENANT" ? null : courseId || null,
      courseTitle:
        scope === "TENANT"
          ? null
          : fixedCourseTitle || selectedCourse?.title || editingAnnouncement?.courseTitle || null,
      courseCode:
        scope === "TENANT"
          ? null
          : fixedCourseCode || selectedCourse?.code || editingAnnouncement?.courseCode || null,
      batchId: scope === "BATCH" ? batchId || null : null,
      batchName:
        scope === "BATCH"
          ? selectedBatch?.name || editingAnnouncement?.batchName || null
          : null,
      isPinned,
      sendEmail,
      status: targetStatus
    };

    setSubmitting(targetStatus);
    try {
      const result = await onSubmit?.(payload, editingAnnouncement);
      if (result && result.success === false) {
        setError(result.error || "Could not save announcement.");
        return;
      }
      onOpenChange(false);
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{isEditing ? "Edit Announcement" : "New Announcement"}</DialogTitle>
        <DialogDescription>
          {fixedCourseId
            ? `Post an update for ${fixedCourseTitle || "this course"} or a specific batch cohort.`
            : "Broadcast updates to your campus, a course, or a batch cohort."}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 pt-1">
        {error && (
          <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-semibold text-destructive">
            {error}
          </div>
        )}

        {/* Audience Scope */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Audience Scope
          </label>
          <div className={`grid gap-2 ${effectiveScopes.length >= 3 ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-1 sm:grid-cols-2"}`}>
            {SCOPE_OPTIONS.filter((opt) => effectiveScopes.includes(opt.key)).map((opt) => {
              const Icon = opt.icon;
              const active = scope === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  disabled={isEditing}
                  onClick={() => {
                    setScope(opt.key);
                    if (opt.key === "TENANT") {
                      setCourseId("");
                      setBatchId("");
                    } else if (opt.key === "COURSE") {
                      setBatchId("");
                    }
                  }}
                  className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                    active
                      ? "border-primary bg-primary/10 text-foreground"
                      : "border-border bg-background hover:border-primary/40 text-muted-foreground"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Icon size={15} weight="bold" className={active ? "text-primary" : ""} />
                    <span className={active ? "text-primary" : "text-foreground"}>{opt.label}</span>
                  </div>
                  <span className="text-[11px] text-muted-foreground">{opt.description}</span>
                </button>
              );
            })}
          </div>

          {!fixedCourseId && !allowedScopes.includes("TENANT") && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground pt-0.5">
              <Info size={14} className="shrink-0" />
              Instructors can post to courses and batches. Campus-wide notices require an Admin.
            </p>
          )}
        </div>

        {/* Target Course / Batch Pickers */}
        {(scope === "COURSE" || scope === "BATCH") && !fixedCourseId && (
          <div className="space-y-1.5">
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Target Course
            </label>
            <select
              value={courseId}
              disabled={isEditing}
              onChange={(e) => {
                setCourseId(e.target.value);
                setBatchId("");
              }}
              className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              <option value="">Select a course...</option>
              {courses.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.code ? `[${course.code}] ` : ""}{course.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {scope === "BATCH" && (
          <div className="space-y-1.5">
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Target Batch Cohort
            </label>
            <select
              value={batchId}
              disabled={isEditing || !courseId || loadingBatches}
              onChange={(e) => setBatchId(e.target.value)}
              className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              <option value="">
                {loadingBatches
                  ? "Loading batches..."
                  : !courseId
                    ? "Select a course first"
                    : batches.length === 0
                      ? "No batches found for this course"
                      : "Select a batch..."}
              </option>
              {batches.map((batch) => (
                <option key={batch.id} value={batch.id}>
                  {batch.name}{batch.term ? ` (${batch.term})` : ""}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Title */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Title
          </label>
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={255}
            placeholder="e.g. Assignment 2 deadline extended to Friday"
            className="font-semibold"
          />
        </div>

        {/* Body */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Message
          </label>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={5}
            placeholder="Write clear instructions, dates, or next steps for your learners..."
            className="flex w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 resize-y"
          />
        </div>

        {/* Priority */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Priority
          </label>
          <div className="flex flex-wrap gap-2">
            {Object.entries(PRIORITY_META).map(([key, meta]) => {
              const active = priority === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPriority(key)}
                  className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? `${meta.pillClass} ring-2 ring-ring/40`
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                  {meta.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Delivery Options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => setIsPinned((prev) => !prev)}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
              isPinned ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-muted/40"
            }`}
          >
            <span className="flex items-center gap-2 text-xs font-bold text-foreground">
              <PushPin size={15} weight={isPinned ? "fill" : "regular"} className={isPinned ? "text-primary" : "text-muted-foreground"} />
              Pin to top
            </span>
            <span className={`text-xs font-mono font-bold ${isPinned ? "text-primary" : "text-muted-foreground"}`}>
              {isPinned ? "ON" : "OFF"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSendEmail((prev) => !prev)}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors cursor-pointer ${
              sendEmail ? "border-primary bg-primary/10" : "border-border bg-background hover:bg-muted/40"
            }`}
          >
            <span className="flex items-center gap-2 text-xs font-bold text-foreground">
              <EnvelopeSimple size={15} weight="bold" className={sendEmail ? "text-primary" : "text-muted-foreground"} />
              Also send email
            </span>
            <span className={`text-xs font-mono font-bold ${sendEmail ? "text-primary" : "text-muted-foreground"}`}>
              {sendEmail ? "ON" : "OFF"}
            </span>
          </button>
        </div>
      </div>

      <DialogFooter className="gap-2 pt-3 border-t border-border">
        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpenChange(false)}
          disabled={Boolean(submitting)}
        >
          Cancel
        </Button>
        {(!isEditing || editingAnnouncement?.status === "DRAFT") && (
          <Button
            type="button"
            variant="outline"
            onClick={() => handleSave("DRAFT")}
            disabled={Boolean(submitting)}
            className="gap-2 font-bold"
          >
            {submitting === "DRAFT" ? (
              <ArrowsClockwise size={15} className="animate-spin" />
            ) : (
              <FloppyDisk size={15} weight="bold" />
            )}
            Save Draft
          </Button>
        )}
        <Button
          type="button"
          onClick={() => handleSave("PUBLISHED")}
          disabled={Boolean(submitting)}
          className="gap-2 font-bold"
        >
          {submitting === "PUBLISHED" ? (
            <ArrowsClockwise size={15} className="animate-spin" />
          ) : (
            <PaperPlaneTilt size={15} weight="bold" />
          )}
          {isEditing && editingAnnouncement?.status === "PUBLISHED" ? "Save Changes" : "Publish Now"}
        </Button>
      </DialogFooter>
    </>
  );
}

export function AnnouncementComposerModal({
  open,
  onOpenChange,
  allowedScopes = ["TENANT", "COURSE", "BATCH"],
  fixedCourseId = null,
  fixedCourseTitle = null,
  fixedCourseCode = null,
  editingAnnouncement = null,
  onSubmit
}) {
  const effectiveScopes = fixedCourseId
    ? allowedScopes.filter((s) => s === "COURSE" || s === "BATCH")
    : allowedScopes;

  const defaultScope = effectiveScopes.includes("TENANT")
    ? "TENANT"
    : effectiveScopes[0] || "COURSE";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        {open && (
          <ComposerForm
            key={`${editingAnnouncement?.id || "new"}:${fixedCourseId || "all"}`}
            onOpenChange={onOpenChange}
            allowedScopes={allowedScopes}
            effectiveScopes={effectiveScopes}
            defaultScope={defaultScope}
            fixedCourseId={fixedCourseId}
            fixedCourseTitle={fixedCourseTitle}
            fixedCourseCode={fixedCourseCode}
            editingAnnouncement={editingAnnouncement}
            onSubmit={onSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
