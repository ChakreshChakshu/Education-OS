"use client";

import React, { useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import {
  ChalkboardTeacher,
  Buildings,
  UsersFour,
  CheckCircle,
  ArrowRight,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const EASE_OUT = [0.22, 1, 0.36, 1];

const SOLUTIONS = [
  {
    id: "coaching",
    label: "Coaching & Test-Prep",
    icon: ChalkboardTeacher,
    headline: "Run daily live batches, mock quizzes, and recorded revisions in one place.",
    summary:
      "Replace scattered Zoom links, WhatsApp PDFs, and Google Sheets attendance trackers with a unified institute portal.",
    painPoints: [
      "Students lose meeting links across chat groups",
      "Recorded lectures get pirated on public drive links",
      "Manual test checking delays feedback for days",
    ],
    checklist: [
      "Create batch cohorts (e.g., Target 2027, Weekend Batch)",
      "Sync Google Meet classes with 10-minute pre-class student gate",
      "Publish auto-graded MCQ checkpoints & private HLS replays",
    ],
    ctaLabel: "Launch Coaching Portal",
    ctaHref: "/register?type=coaching",
  },
  {
    id: "university",
    label: "Colleges & Universities",
    icon: Buildings,
    headline: "Multi-branch governance with strict faculty permissions and rubric grading.",
    summary:
      "Manage multiple departments or campuses under one organization while giving faculty structured course and grading tools.",
    painPoints: [
      "No visibility into completion across branches",
      "Faculty lack a unified rubric workbench for PDF assignments",
      "Student rosters drift out of sync across semesters",
    ],
    checklist: [
      "Provision campus branches under one institutional tenant",
      "Invite department faculty via email activation links",
      "Track cohort progress and rubric scores in real-time analytics",
    ],
    ctaLabel: "Launch Campus Setup",
    ctaHref: "/register?type=university",
  },
  {
    id: "academy",
    label: "Cohort-Based Academies",
    icon: UsersFour,
    headline: "A branded public storefront that turns visitors into enrolled cohort learners.",
    summary:
      "Showcase your curriculum at your own /t/your-brand/courses portal and transition students straight into live & self-paced learning.",
    painPoints: [
      "Generic marketplaces take high fees and hide your brand",
      "Disconnected checkout and classroom onboarding",
      "Hard to blend self-paced modules with live workshops",
    ],
    checklist: [
      "Publish your branded public course catalog at /t/[slug]/courses",
      "Mix recorded HLS video modules with live cohort Q&A sessions",
      "Monitor learner engagement and lesson completion automatically",
    ],
    ctaLabel: "Build Your Academy",
    ctaHref: "/register?type=academy",
  },
];

/**
 * Interactive audience switcher for /solutions comparing Coaching, Universities, and Academies.
 */
export default function SolutionAudienceSwitcher() {
  const [selectedId, setSelectedId] = useState("coaching");
  const current = SOLUTIONS.find((s) => s.id === selectedId) || SOLUTIONS[0];

  return (
    <div className="space-y-8">
      <div
        role="tablist"
        aria-label="Institution Types"
        className="grid grid-cols-1 sm:grid-cols-3 gap-3"
      >
        {SOLUTIONS.map((item) => {
          const Icon = item.icon;
          const isSelected = item.id === selectedId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setSelectedId(item.id)}
              className={cn(
                "relative flex items-center gap-3 p-4 rounded-xl border text-left transition-colors cursor-pointer",
                isSelected
                  ? "border-primary bg-primary/8 text-foreground shadow-xs"
                  : "border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted/40"
              )}
            >
              <div
                className={cn(
                  "h-10 w-10 rounded-lg flex items-center justify-center shrink-0",
                  isSelected ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                )}
              >
                <Icon size={20} weight="duotone" />
              </div>
              <span className="font-heading font-bold text-sm sm:text-base">{item.label}</span>
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={current.id}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.28, ease: EASE_OUT }}
          className="rounded-2xl border border-border bg-card p-6 sm:p-10 shadow-xs grid grid-cols-1 lg:grid-cols-12 gap-8"
        >
          <div className="lg:col-span-6 space-y-5">
            <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              {current.headline}
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              {current.summary}
            </p>
            <div className="space-y-2.5 pt-2">
              <p className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
                Bottlenecks Solved
              </p>
              <ul className="space-y-2">
                {current.painPoints.map((point) => (
                  <li
                    key={point}
                    className="text-sm text-foreground bg-background border border-border rounded-lg px-3.5 py-2.5"
                  >
                    {point}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="lg:col-span-6 rounded-xl border border-border bg-background p-6 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <p className="text-xs font-mono uppercase tracking-wider text-primary font-semibold">
                Recommended EducationOS Setup
              </p>
              <ul className="space-y-3">
                {current.checklist.map((step, idx) => (
                  <li key={step} className="flex items-start gap-3 text-sm text-foreground">
                    <CheckCircle size={18} weight="fill" className="text-primary shrink-0 mt-0.5" />
                    <span>
                      <strong className="font-mono text-xs text-muted-foreground mr-1.5">
                        0{idx + 1}.
                      </strong>
                      {step}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-4 border-t border-border flex flex-wrap items-center gap-3">
              <Link
                href={current.ctaHref}
                className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <span>{current.ctaLabel}</span>
                <ArrowRight size={15} weight="bold" />
              </Link>
              <Link
                href="/contact"
                className="px-4 py-2.5 rounded-xl border border-border bg-card hover:bg-muted text-sm font-semibold text-foreground transition-colors"
              >
                Talk to Onboarding Team
              </Link>
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
