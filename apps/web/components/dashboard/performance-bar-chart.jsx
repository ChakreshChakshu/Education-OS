"use client";

import React, { useState, useMemo } from "react";
import {
  CaretLeft,
  CaretRight,
  DotsThreeVertical,
  GraduationCap,
  CheckCircle,
  Trophy
} from "@phosphor-icons/react";

export function PerformanceBarChart({ stats, courses = [], scoreSummary = null }) {
  const cycles = useMemo(() => {
    const byCourse = scoreSummary?.byCourse || [];
    if (byCourse.length > 0) {
      return byCourse.slice(0, 6).map((c) => ({
        label: c.courseCode || c.courseTitle?.slice(0, 8) || "Course",
        value: c.averagePercentage !== null && c.averagePercentage !== undefined ? `${c.averagePercentage}%` : "—",
        percent: c.averagePercentage !== null && c.averagePercentage !== undefined ? Math.max(8, Math.round(c.averagePercentage)) : 6,
        gradedLabel: `${c.passedCount}/${c.totalItems} passed`
      }));
    }

    if (courses.length > 0) {
      return courses.slice(0, 6).map((c) => ({
        label: c.courseCode || "Course",
        value: "—",
        percent: 6,
        gradedLabel: "No scores yet"
      }));
    }

    return [
      { label: "Course 1", value: "—", percent: 6, gradedLabel: "No scores yet" },
      { label: "Course 2", value: "—", percent: 6, gradedLabel: "No scores yet" }
    ];
  }, [scoreSummary, courses]);

  const [selectedCycleIndex, setSelectedCycleIndex] = useState(0);
  const safeIdx = Math.min(selectedCycleIndex, Math.max(0, cycles.length - 1));

  const overallScoreLabel =
    scoreSummary?.overallAveragePercentage !== null && scoreSummary?.overallAveragePercentage !== undefined
      ? `${scoreSummary.overallAveragePercentage}%`
      : "—";

  const quizzesPassedLabel =
    scoreSummary?.quizzesPassedCount !== undefined
      ? String(scoreSummary.quizzesPassedCount)
      : String(stats?.quizzesPassed ?? 0);

  const gradedFractionLabel =
    scoreSummary && scoreSummary.totalItems > 0
      ? `${scoreSummary.gradedCount}/${scoreSummary.totalItems}`
      : "0/0";

  return (
    <div className="bg-card border border-border/70 rounded-2xl p-6 sm:p-7 shadow-xs">
      {/* Card Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-foreground">
            Assessment Performance
          </h2>
          <p className="text-xs text-muted-foreground font-medium">
            Quiz scores &amp; mastery across enrolled courses (separate from syllabus completion)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-muted/50 rounded-xl p-1 border border-border/60">
            <button
              onClick={() => setSelectedCycleIndex((prev) => Math.max(0, prev - 1))}
              disabled={safeIdx === 0}
              className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-card transition-colors disabled:opacity-30 cursor-pointer"
              title="Previous Course"
            >
              <CaretLeft size={14} weight="bold" />
            </button>
            <button
              onClick={() => setSelectedCycleIndex((prev) => Math.min(cycles.length - 1, prev + 1))}
              disabled={safeIdx >= cycles.length - 1}
              className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-card transition-colors disabled:opacity-30 cursor-pointer"
              title="Next Course"
            >
              <CaretRight size={14} weight="bold" />
            </button>
          </div>

          <button className="p-2 text-muted-foreground hover:text-foreground rounded-xl hover:bg-accent transition-colors cursor-pointer">
            <DotsThreeVertical size={16} weight="bold" />
          </button>
        </div>
      </div>

      {/* Main Grid: Bar Chart + Summary Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
        <div className="lg:col-span-8 flex items-end justify-between gap-3 sm:gap-6 pt-10 pb-2 px-2">
          {cycles.map((cycle, idx) => {
            const isSelected = safeIdx === idx;
            return (
              <div
                key={`${cycle.label}-${idx}`}
                onClick={() => setSelectedCycleIndex(idx)}
                className="flex-1 flex flex-col items-center gap-3 group cursor-pointer"
              >
                <div className="h-7 relative flex items-center justify-center">
                  {isSelected && (
                    <div className="absolute bottom-1 px-2.5 py-1 rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground text-[11px] font-mono font-black shadow-md tracking-tight animate-in fade-in zoom-in-95 duration-200 flex items-center justify-center whitespace-nowrap">
                      <span>{cycle.value}</span>
                      <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-slate-900 dark:bg-primary rotate-45" />
                    </div>
                  )}
                </div>

                <div className="w-full max-w-[34px] sm:max-w-[42px] h-44 sm:h-52 rounded-full bg-muted/60 dark:bg-muted/30 p-1 flex flex-col justify-end relative overflow-hidden transition-all group-hover:bg-muted/80">
                  <div
                    className={`w-full rounded-full transition-all duration-700 ease-out ${
                      cycle.value === "—"
                        ? "bg-muted-foreground/25"
                        : isSelected
                          ? "bg-gradient-to-t from-rose-500 to-rose-400 dark:from-primary dark:to-primary/80 shadow-sm"
                          : "bg-rose-400/80 dark:bg-primary/50 group-hover:bg-rose-500"
                    }`}
                    style={{ height: `${cycle.percent}%` }}
                  />
                </div>

                <div className="text-center">
                  <span
                    className={`text-xs font-mono tracking-tight transition-colors block ${
                      isSelected ? "font-extrabold text-foreground" : "font-medium text-muted-foreground"
                    }`}
                  >
                    {cycle.label}
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground hidden sm:block">
                    {cycle.gradedLabel}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right: Summary Metric Column */}
        <div className="lg:col-span-4 bg-muted/30 dark:bg-card/60 border border-border/60 rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between pb-1 border-b border-border/40">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Score Summary
            </span>
            <span className="text-[10px] font-mono text-muted-foreground">
              {stats?.avgProgress ?? 0}% Syllabus Done
            </span>
          </div>

          <div className="flex items-center gap-3 p-2 rounded-xl bg-card border border-border/40 shadow-2xs">
            <div className="h-9 w-9 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
              <GraduationCap size={18} weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="text-base font-extrabold text-foreground font-mono leading-tight">{overallScoreLabel}</p>
              <p className="text-[11px] text-muted-foreground font-medium">Average Quiz Score</p>
            </div>
          </div>

          <div className="flex items-center gap-3 p-2 rounded-xl bg-card border border-border/40 shadow-2xs">
            <div className="h-9 w-9 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center shrink-0">
              <Trophy size={18} weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="text-base font-extrabold text-foreground font-mono leading-tight">{quizzesPassedLabel}</p>
              <p className="text-[11px] text-muted-foreground font-medium">Quizzes Passed</p>
            </div>
          </div>

          <div className="flex items-center gap-3 p-2 rounded-xl bg-card border border-border/40 shadow-2xs">
            <div className="h-9 w-9 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center shrink-0">
              <CheckCircle size={18} weight="bold" />
            </div>
            <div className="min-w-0">
              <p className="text-base font-extrabold text-foreground font-mono leading-tight">{gradedFractionLabel}</p>
              <p className="text-[11px] text-muted-foreground font-medium">Graded Assessments</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
