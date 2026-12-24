"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  Tooltip,
} from "recharts";
import {
  VideoCamera,
  BookOpenText,
  Exam,
  FilePdf,
  Broadcast,
  Users,
  ChartLineUp,
  CheckCircle,
  Clock,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const EASE_OUT = [0.22, 1, 0.36, 1];

const TABS = [
  { id: "builder", label: "Course Builder", icon: BookOpenText },
  { id: "live", label: "Live Meet", icon: Broadcast },
  { id: "roster", label: "Cohort Roster", icon: Users },
  { id: "analytics", label: "Analytics", icon: ChartLineUp },
];

const LESSON_TYPES = [
  {
    id: "video",
    label: "Video (HLS)",
    icon: VideoCamera,
    title: "01 · Event-Driven Microservices",
    meta: "360p / 720p / 1080p adaptive stream · Tenant signed",
  },
  {
    id: "reading",
    label: "Reading",
    icon: BookOpenText,
    title: "02 · System Design Reference Notes",
    meta: "Markdown + code snippets · Instant completion",
  },
  {
    id: "quiz",
    label: "Quiz",
    icon: Exam,
    title: "03 · Architecture Checkpoint (15m)",
    meta: "Server-graded MCQs · Hidden answer keys",
  },
  {
    id: "pdf",
    label: "PDF Task",
    icon: FilePdf,
    title: "04 · Capstone Architecture Brief",
    meta: "PDF upload + Instructor Rubric Workbench",
  },
];

const BATCHES = [
  {
    id: "winter",
    name: "Winter-2026 Cohort",
    time: "Today · 18:00 IST",
    state: "open",
    action: "Join Google Meet",
    note: "Join window active (opens 10m before start)",
  },
  {
    id: "weekend",
    name: "Weekend Pro Batch",
    time: "Saturday · 10:00 IST",
    state: "scheduled",
    action: "Opens 10m Before Start",
    note: "Calendar invites synced to 42 enrolled learners",
  },
];

const ROSTER_STUDENTS = [
  { name: "Ankush Sharma", email: "ankush@example.edu", batch: "Winter-2026", progress: "84%" },
  { name: "Priya Nair", email: "priya@example.edu", batch: "Winter-2026", progress: "92%" },
  { name: "Rohan Verma", email: "rohan@example.edu", batch: "Weekend Pro", progress: "68%" },
];

const ANALYTICS_DATA = [
  { week: "W1", active: 42 },
  { week: "W2", active: 68 },
  { week: "W3", active: 95 },
  { week: "W4", active: 134 },
  { week: "W5", active: 178 },
  { week: "W6", active: 214 },
];

/**
 * Interactive 4-tab product preview for the B2B homepage hero.
 */
export default function InteractiveProductShowcase() {
  const [activeTab, setActiveTab] = useState("builder");
  const [lessonType, setLessonType] = useState("video");
  const [selectedBatch, setSelectedBatch] = useState("winter");
  const [rosterFilter, setRosterFilter] = useState("All");

  const activeLesson = LESSON_TYPES.find((l) => l.id === lessonType) || LESSON_TYPES[0];
  const activeBatch = BATCHES.find((b) => b.id === selectedBatch) || BATCHES[0];
  const filteredRoster =
    rosterFilter === "All"
      ? ROSTER_STUDENTS
      : ROSTER_STUDENTS.filter((s) => s.batch === rosterFilter);

  return (
    <div className="rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
      {/* Window Header + Tab Switcher */}
      <div className="border-b border-border bg-background/70 px-4 pt-3.5 pb-2.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-border" />
            <span className="h-2.5 w-2.5 rounded-full bg-border" />
            <span className="h-2.5 w-2.5 rounded-full bg-border" />
          </div>
          <span className="text-[11px] font-mono text-muted-foreground">
            educationos.app/dashboard
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Interactive Product Preview"
          className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "relative px-2.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer",
                  isSelected
                    ? "text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                )}
              >
                {isSelected && (
                  <motion.span
                    layoutId="hero-tab"
                    transition={{ duration: 0.22, ease: EASE_OUT }}
                    className="absolute inset-0 rounded-lg bg-primary -z-0"
                  />
                )}
                <Icon size={14} weight="duotone" className="relative z-10 shrink-0" />
                <span className="relative z-10 truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="p-5 min-h-[290px] flex flex-col justify-between bg-card">
        <AnimatePresence mode="wait">
          {activeTab === "builder" && (
            <motion.div
              key="builder"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="space-y-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                  Curriculum Builder · Select Lesson Type
                </span>
                <span className="text-xs font-semibold text-primary">Module 01</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {LESSON_TYPES.map((lt) => {
                  const Icon = lt.icon;
                  const active = lt.id === lessonType;
                  return (
                    <button
                      key={lt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setLessonType(lt.id)}
                      className={cn(
                        "p-2.5 rounded-xl border text-left transition-colors cursor-pointer space-y-1",
                        active
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Icon size={16} weight="duotone" />
                      <p className="text-xs font-semibold">{lt.label}</p>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl border border-border bg-background p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-heading font-bold text-sm text-foreground">
                    {activeLesson.title}
                  </p>
                  <CheckCircle size={16} weight="fill" className="text-primary shrink-0" />
                </div>
                <p className="text-xs text-muted-foreground font-mono">{activeLesson.meta}</p>
              </div>
            </motion.div>
          )}

          {activeTab === "live" && (
            <motion.div
              key="live"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="space-y-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                  Google Meet Batch Schedule
                </span>
                <div className="flex items-center gap-1.5">
                  {BATCHES.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      aria-pressed={selectedBatch === b.id}
                      onClick={() => setSelectedBatch(b.id)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors",
                        selectedBatch === b.id
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {b.id === "winter" ? "Winter" : "Weekend"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-border bg-background p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-heading font-bold text-sm text-foreground">
                      {activeBatch.name}
                    </p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                      <Clock size={13} />
                      <span>{activeBatch.time}</span>
                    </p>
                  </div>
                  <span
                    className={cn(
                      "px-2 py-0.5 rounded-md text-[11px] font-semibold",
                      activeBatch.state === "open"
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {activeBatch.state === "open" ? "Live Ready" : "Scheduled"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">{activeBatch.note}</p>
                <div className="pt-2 border-t border-border flex items-center justify-between">
                  <span className="text-[11px] font-mono text-muted-foreground">
                    Calendar Sync: Gmail & Workspace
                  </span>
                  <span
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-semibold",
                      activeBatch.state === "open"
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {activeBatch.action}
                  </span>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === "roster" && (
            <motion.div
              key="roster"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                  Enrolled Cohort Roster
                </span>
                <select
                  aria-label="Filter roster by batch"
                  value={rosterFilter}
                  onChange={(e) => setRosterFilter(e.target.value)}
                  className="px-2.5 py-1 rounded-lg border border-border bg-background text-xs font-semibold text-foreground"
                >
                  <option value="All">All Batches</option>
                  <option value="Winter-2026">Winter-2026</option>
                  <option value="Weekend Pro">Weekend Pro</option>
                </select>
              </div>

              <div className="divide-y divide-border rounded-xl border border-border bg-background overflow-hidden">
                {filteredRoster.map((student) => (
                  <div
                    key={student.email}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-foreground">{student.name}</p>
                      <p className="text-muted-foreground font-mono text-[11px]">
                        {student.batch}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-mono font-semibold">
                      {student.progress}
                    </span>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {activeTab === "analytics" && (
            <motion.div
              key="analytics"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2, ease: EASE_OUT }}
              className="space-y-3"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                  Weekly Active Learners
                </span>
                <span className="text-xs font-mono font-semibold text-primary">
                  214 Enrolled
                </span>
              </div>
              <div className="h-[190px] w-full rounded-xl border border-border bg-background p-3">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={ANALYTICS_DATA}>
                    <XAxis
                      dataKey="week"
                      tick={{ fontSize: 11 }}
                      stroke="currentColor"
                      className="text-muted-foreground"
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: "10px",
                        fontSize: "12px",
                        border: "1px solid var(--border)",
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="active"
                      stroke="var(--primary)"
                      fill="var(--primary)"
                      fillOpacity={0.14}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="pt-3 mt-3 border-t border-border/70 flex items-center justify-between text-[11px] text-muted-foreground font-mono">
          <span>Interactive Preview · Tenant Isolated</span>
          <span>Click tabs above to explore</span>
        </div>
      </div>
    </div>
  );
}
