"use client";

import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  VideoCamera,
  Broadcast,
  Exam,
  UsersThree,
  CheckCircle,
  LockKey,
  Play,
  SlidersHorizontal,
  ShieldCheck,
  Clock,
  FilePdf,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const EASE_OUT = [0.22, 1, 0.36, 1];

const CATEGORIES = [
  { id: "all", label: "All Capabilities" },
  { id: "curriculum", label: "Curriculum & Video" },
  { id: "live", label: "Live Classes" },
  { id: "assessments", label: "Assessments" },
  { id: "team", label: "Team & Analytics" },
];

const RBAC_MATRIX = {
  ADMIN: [
    { area: "Courses & Curriculum", access: "Full Create / Edit / Publish" },
    { area: "Students & Cohorts", access: "Enroll, Batch Transfer, Drop" },
    { area: "Google Meet & Live", access: "Configure Institute Calendar & Host" },
    { area: "Team & Settings", access: "Invite Instructors, Branding, Billing" },
  ],
  INSTRUCTOR: [
    { area: "Courses & Curriculum", access: "Create & Edit Assigned Modules" },
    { area: "Students & Cohorts", access: "View Roster & Grade Submissions" },
    { area: "Google Meet & Live", access: "Schedule & Start Batch Classes" },
    { area: "Team & Settings", access: "Read-only Profile & Calendar Link" },
  ],
  STUDENT: [
    { area: "Courses & Curriculum", access: "Stream Enrolled Lessons & PDFs" },
    { area: "Students & Cohorts", access: "Personal Progress & Certificates" },
    { area: "Google Meet & Live", access: "Join 10m Before Scheduled Start" },
    { area: "Team & Settings", access: "Profile & Notification Preferences" },
  ],
};

/**
 * Interactive workflow explorer for /features with live mini-simulators for each product pillar.
 */
export default function FeatureWorkflowExplorer() {
  const [activeCategory, setActiveCategory] = useState("all");
  const [hlsQuality, setHlsQuality] = useState("1080p");
  const [quizAutoGrade, setQuizAutoGrade] = useState(true);
  const [quizTimed, setQuizTimed] = useState(true);
  const [liveWindowOpen, setLiveWindowOpen] = useState(true);
  const [activeRole, setActiveRole] = useState("ADMIN");

  const showSection = (id) => activeCategory === "all" || activeCategory === id;

  return (
    <div className="space-y-12">
      {/* Sticky Filter Pills */}
      <div className="sticky top-16 z-30 py-3 bg-background/90 backdrop-blur-md border-b border-border/70">
        <div
          role="tablist"
          aria-label="Feature Categories"
          className="flex items-center gap-2 overflow-x-auto pb-1"
        >
          {CATEGORIES.map((cat) => {
            const isSelected = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveCategory(cat.id)}
                className={cn(
                  "relative px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer",
                  isSelected
                    ? "text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground bg-card border border-border"
                )}
              >
                {isSelected && (
                  <motion.span
                    layoutId="feature-cat-pill"
                    transition={{ duration: 0.25, ease: EASE_OUT }}
                    className="absolute inset-0 rounded-xl bg-primary -z-10 shadow-xs"
                  />
                )}
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Feature Pillars Grid */}
      <div className="space-y-10">
        {/* 1. Curriculum & Private HLS Video */}
        {showSection("curriculum") && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs"
          >
            <div className="lg:col-span-6 space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-primary/10 text-primary text-xs font-semibold">
                <VideoCamera size={15} weight="duotone" />
                <span>Curriculum & Adaptive HLS Video</span>
              </div>
              <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Upload raw lectures. Stream adaptive HLS everywhere.
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                Organize courses into modules with Video, Reading, Quiz, and PDF Assignment lessons.
                Uploaded videos automatically transcode into adaptive 360p, 720p, and 1080p HLS streams
                with signed tenant access.
              </p>
              <ul className="space-y-2 text-sm text-foreground">
                <li className="flex items-center gap-2">
                  <CheckCircle size={16} weight="fill" className="text-primary shrink-0" />
                  <span>Automatic multi-bitrate HLS transcoding pipeline</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle size={16} weight="fill" className="text-primary shrink-0" />
                  <span>Tenant-scoped media library with real-time processing status</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle size={16} weight="fill" className="text-primary shrink-0" />
                  <span>Downloadable PDFs, readings, and structured module sequencing</span>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-6 rounded-xl border border-border bg-background p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                  Interactive Stream Simulator
                </span>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary bg-primary/10 px-2.5 py-1 rounded-md">
                  <LockKey size={13} weight="bold" />
                  <span>Private HLS</span>
                </span>
              </div>
              <div className="aspect-video rounded-xl bg-foreground/95 text-background p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between text-xs font-mono text-background/70">
                  <span>lesson-04-system-design.m3u8</span>
                  <span>{hlsQuality}</span>
                </div>
                <div className="flex items-center justify-center">
                  <div className="h-12 w-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md">
                    <Play size={20} weight="fill" />
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs text-background/75">
                  <span>Adaptive Bitrate Active</span>
                  <span>
                    {hlsQuality === "1080p"
                      ? "4.8 Mbps · Crisp"
                      : hlsQuality === "720p"
                        ? "2.4 Mbps · Balanced"
                        : "0.9 Mbps · Low Bandwidth"}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-xs font-medium text-muted-foreground">
                  Test Student Quality Switch:
                </span>
                <div className="flex items-center gap-1.5">
                  {["360p", "720p", "1080p"].map((q) => (
                    <button
                      key={q}
                      type="button"
                      aria-pressed={hlsQuality === q}
                      onClick={() => setHlsQuality(q)}
                      className={cn(
                        "px-3 py-1 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer",
                        hlsQuality === q
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </motion.section>
        )}

        {/* 2. Live Google Meet + Calendar Sync */}
        {showSection("live") && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs"
          >
            <div className="lg:col-span-6 lg:order-2 space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-primary/10 text-primary text-xs font-semibold">
                <Broadcast size={15} weight="duotone" />
                <span>Live Classes & Google Calendar Sync</span>
              </div>
              <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Schedule once. Every student sees the join link at the right minute.
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                Connect either Google Workspace or personal Gmail accounts. Scheduling a batch
                session generates a Google Meet link, syncs calendar invites, and gates student
                entry until 10 minutes before class starts.
              </p>
              <ul className="space-y-2 text-sm text-foreground">
                <li className="flex items-center gap-2">
                  <CheckCircle size={16} weight="fill" className="text-primary shrink-0" />
                  <span>Works with personal Gmail and Google Workspace</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle size={16} weight="fill" className="text-primary shrink-0" />
                  <span>Enrollment & cohort-scoped live session visibility</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle size={16} weight="fill" className="text-primary shrink-0" />
                  <span>10-minute pre-class join window prevents early room drift</span>
                </li>
              </ul>
            </div>

            <div className="lg:col-span-6 lg:order-1 rounded-xl border border-border bg-background p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                  Live Join-Window Simulator
                </span>
                <button
                  type="button"
                  onClick={() => setLiveWindowOpen((v) => !v)}
                  className="text-xs font-semibold px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-muted transition-colors cursor-pointer"
                >
                  {liveWindowOpen ? "Simulate >10m Before" : "Simulate T-10m Live"}
                </button>
              </div>
              <div className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-heading font-bold text-base text-foreground">
                      Full-Stack Architecture · Cohort Winter-2026
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1.5">
                      <Clock size={14} />
                      <span>Today · 18:00 – 19:30 IST · Google Meet</span>
                    </p>
                  </div>
                  <span
                    className={cn(
                      "px-2.5 py-1 rounded-md text-xs font-semibold",
                      liveWindowOpen
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {liveWindowOpen ? "Join Window Open" : "Scheduled"}
                  </span>
                </div>
                <div className="pt-2 border-t border-border flex items-center justify-between">
                  <span className="text-xs font-mono text-muted-foreground">
                    meet.google.com/eos-live-batch
                  </span>
                  <span
                    className={cn(
                      "px-3.5 py-1.5 rounded-lg text-xs font-semibold",
                      liveWindowOpen
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                    )}
                  >
                    {liveWindowOpen ? "Join Google Meet" : "Opens 10m Before Start"}
                  </span>
                </div>
              </div>
            </div>
          </motion.section>
        )}

        {/* 3. Assessments & Rubric Grading */}
        {showSection("assessments") && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs"
          >
            <div className="lg:col-span-6 space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-primary/10 text-primary text-xs font-semibold">
                <Exam size={15} weight="duotone" />
                <span>Server-Graded Quizzes & Rubric Grading</span>
              </div>
              <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Instant MCQ scoring plus structured rubric feedback for projects.
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                Combine timed auto-graded quizzes with PDF assignment submissions reviewed inside
                your Grading Workbench. Answer keys never leak to client bundles.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  aria-pressed={quizAutoGrade}
                  onClick={() => setQuizAutoGrade((v) => !v)}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5",
                    quizAutoGrade
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "bg-background border-border text-muted-foreground"
                  )}
                >
                  <SlidersHorizontal size={14} />
                  <span>Auto-Grade MCQs: {quizAutoGrade ? "ON" : "OFF"}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={quizTimed}
                  onClick={() => setQuizTimed((v) => !v)}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5",
                    quizTimed
                      ? "bg-primary/10 border-primary/30 text-primary"
                      : "bg-background border-border text-muted-foreground"
                  )}
                >
                  <Clock size={14} />
                  <span>Strict Timer: {quizTimed ? "20m" : "Untimed"}</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-xl border border-border bg-background p-5 space-y-3">
              <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
                <span>ASSESSMENT WORKBENCH PREVIEW</span>
                <span>{quizTimed ? "00:19:45 LEFT" : "NO LIMIT"}</span>
              </div>
              <div className="rounded-xl border border-border bg-card p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-foreground">
                    Module 2 Checkpoint Quiz
                  </span>
                  <span className="text-xs font-mono text-primary">
                    {quizAutoGrade ? "Instant Score" : "Manual Review"}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Server validates answer hashes and updates student completion progress immediately.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-card p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                    <FilePdf size={18} weight="duotone" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      Capstone Architecture.pdf
                    </p>
                    <p className="text-xs text-muted-foreground">Rubric score: 92 / 100</p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                  Graded
                </span>
              </div>
            </div>
          </motion.section>
        )}

        {/* 4. Multi-Instructor RBAC & Analytics */}
        {showSection("team") && (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: EASE_OUT }}
            className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs"
          >
            <div className="lg:col-span-5 space-y-4">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-primary/10 text-primary text-xs font-semibold">
                <UsersThree size={15} weight="duotone" />
                <span>Multi-Instructor RBAC & Analytics</span>
              </div>
              <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                Scale your faculty with strict tenant isolation.
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                Invite instructors via email activation, isolate data per campus branch, and monitor
                enrollment velocity and completion rates from your institute dashboard.
              </p>
              <div className="flex items-center gap-2 pt-1">
                {["ADMIN", "INSTRUCTOR", "STUDENT"].map((role) => (
                  <button
                    key={role}
                    type="button"
                    aria-pressed={activeRole === role}
                    onClick={() => setActiveRole(role)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer",
                      activeRole === role
                        ? "bg-primary text-primary-foreground"
                        : "bg-background border border-border text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {role}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl border border-border bg-background p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                  Role Permission Preview · {activeRole}
                </span>
                <ShieldCheck size={18} weight="duotone" className="text-primary" />
              </div>
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeRole}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: EASE_OUT }}
                  className="divide-y divide-border rounded-xl border border-border bg-card overflow-hidden"
                >
                  {RBAC_MATRIX[activeRole].map((row) => (
                    <div
                      key={row.area}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs sm:text-sm"
                    >
                      <span className="font-semibold text-foreground">{row.area}</span>
                      <span className="text-muted-foreground font-mono text-xs">{row.access}</span>
                    </div>
                  ))}
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.section>
        )}
      </div>
    </div>
  );
}
