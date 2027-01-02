"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator
} from "@/components/ui/dropdown-menu";
import {
  PushPin,
  Buildings,
  BookOpen,
  UsersThree,
  DotsThreeVertical,
  PencilSimple,
  PaperPlaneTilt,
  Trash,
  EnvelopeSimple,
  Clock,
  CaretDown,
  CaretUp
} from "@phosphor-icons/react";
import { PRIORITY_META, SCOPE_META, formatRelativeTime } from "./announcement-meta";

function ScopeIcon({ scope, size = 13 }) {
  if (scope === "COURSE") return <BookOpen size={size} weight="bold" />;
  if (scope === "BATCH") return <UsersThree size={size} weight="bold" />;
  return <Buildings size={size} weight="bold" />;
}

export function AnnouncementCard({
  announcement,
  canManage = false,
  showCourseLink = true,
  onEdit,
  onTogglePin,
  onPublish,
  onDelete
}) {
  const [expanded, setExpanded] = useState(false);

  const priority = PRIORITY_META[announcement.priority] || PRIORITY_META.NORMAL;
  const scope = SCOPE_META[announcement.scope] || SCOPE_META.TENANT;
  const isDraft = announcement.status === "DRAFT";
  const body = announcement.body || "";
  const isLong = body.length > 260;
  const displayBody = isLong && !expanded ? `${body.slice(0, 260).trimEnd()}…` : body;

  const targetLabel =
    announcement.scope === "COURSE"
      ? announcement.courseCode || announcement.courseTitle || "Course"
      : announcement.scope === "BATCH"
        ? announcement.batchName || announcement.courseCode || "Batch"
        : scope.label;

  return (
    <Card
      className={`relative overflow-hidden transition-all hover:border-primary/40 shadow-xs ${
        announcement.isPinned ? "border-primary/40 bg-card" : "border-border bg-card"
      } ${isDraft ? "border-dashed" : ""}`}
    >
      <div className={`absolute inset-y-0 left-0 w-1 ${priority.accentBar}`} aria-hidden="true" />

      <CardContent className="p-4 sm:p-5 pl-5 sm:pl-6 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {announcement.isPinned && (
                <Badge variant="default" className="gap-1 py-0.5 text-xs font-bold">
                  <PushPin size={12} weight="fill" />
                  Pinned
                </Badge>
              )}

              {isDraft && (
                <Badge variant="outline" className="py-0.5 text-xs font-mono font-bold border-dashed border-primary/50 text-primary bg-primary/5">
                  DRAFT
                </Badge>
              )}

              <Badge variant={priority.badgeVariant} className="py-0.5 text-xs font-bold">
                {priority.label}
              </Badge>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                <ScopeIcon scope={announcement.scope} />
                {showCourseLink && announcement.courseId && announcement.scope !== "TENANT" ? (
                  <Link
                    href={`/dashboard/courses/${announcement.courseId}?tab=announcements`}
                    className="hover:text-primary transition-colors font-mono"
                  >
                    {targetLabel}
                  </Link>
                ) : (
                  <span className={announcement.scope !== "TENANT" ? "font-mono" : ""}>{targetLabel}</span>
                )}
              </span>

              {announcement.sendEmail && (
                <span
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground"
                  title="Email notification enabled"
                >
                  <EnvelopeSimple size={14} weight="bold" />
                  Email
                </span>
              )}
            </div>

            <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-foreground leading-snug">
              {announcement.title}
            </h3>
          </div>

          {canManage && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 w-9 p-0 shrink-0 text-muted-foreground hover:text-foreground cursor-pointer"
                  aria-label={`Actions for ${announcement.title}`}
                >
                  <DotsThreeVertical size={18} weight="bold" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {isDraft && (
                  <DropdownMenuItem
                    onClick={() => onPublish?.(announcement)}
                    className="gap-2 font-semibold text-primary focus:text-primary"
                  >
                    <PaperPlaneTilt size={15} weight="bold" />
                    Publish now
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onClick={() => onTogglePin?.(announcement)}
                  className="gap-2 font-medium"
                >
                  <PushPin size={15} weight={announcement.isPinned ? "fill" : "regular"} />
                  {announcement.isPinned ? "Unpin" : "Pin to top"}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => onEdit?.(announcement)}
                  className="gap-2 font-medium"
                >
                  <PencilSimple size={15} weight="bold" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => onDelete?.(announcement)}
                  className="gap-2 font-medium text-destructive focus:text-destructive focus:bg-destructive/10"
                >
                  <Trash size={15} weight="bold" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>

        <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
          {displayBody}
        </p>

        {isLong && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline cursor-pointer"
          >
            {expanded ? (
              <>
                Show less <CaretUp size={13} weight="bold" />
              </>
            ) : (
              <>
                Read more <CaretDown size={13} weight="bold" />
              </>
            )}
          </button>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border/60 text-xs text-muted-foreground">
          <div className="flex items-center gap-2 font-medium">
            <span className="font-bold text-foreground">{announcement.authorName || "Staff"}</span>
            {announcement.authorRole && (
              <span className="font-mono uppercase text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-bold">
                {announcement.authorRole}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 font-medium">
            <Clock size={13} />
            <span>
              {isDraft ? "Saved" : "Published"}{" "}
              {formatRelativeTime(announcement.publishedAt || announcement.updatedAt || announcement.createdAt)}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
