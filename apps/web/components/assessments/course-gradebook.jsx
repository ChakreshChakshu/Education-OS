"use client";

import React, { useState, useEffect, useMemo } from "react";
import { ApiClient } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  MagnifyingGlass,
  ArrowsClockwise,
  CheckCircle,
  WarningCircle,
  Clock,
  PencilSimple,
  Prohibit,
  ArrowCounterClockwise,
  X,
  Trophy,
  SlidersHorizontal
} from "@phosphor-icons/react";

export function CourseGradebook({ courseId }) {
  const [loading, setLoading] = useState(true);
  const [gradebook, setGradebook] = useState({ gradeItems: [], students: [], itemSummaries: {} });
  const [search, setSearch] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  // Cell Inspector / Override / Manual Score Drawer State
  const [selectedCell, setSelectedCell] = useState(null); // { student, gradeItem, cellData }
  const [overrideTargetId, setOverrideTargetId] = useState(null);
  const [marksInput, setMarksInput] = useState("");
  const [feedbackInput, setFeedbackInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");

  const loadGradebook = async () => {
    if (!courseId) return;
    setLoading(true);
    const res = await ApiClient.getCourseGradebook(courseId);
    if (res?.success && res.data) {
      setGradebook(res.data);
      // Keep selectedCell synced after refresh
      if (selectedCell) {
        const refreshedStudent = res.data.students.find(
          (s) => s.studentUserId === selectedCell.student.studentUserId
        );
        const refreshedItem = res.data.gradeItems.find(
          (gi) => gi.id === selectedCell.gradeItem.id
        );
        if (refreshedStudent && refreshedItem) {
          setSelectedCell({
            student: refreshedStudent,
            gradeItem: refreshedItem,
            cellData: refreshedStudent.items?.[refreshedItem.id] || { effectiveScore: null, attempts: [] }
          });
        }
      }
    }
    setLoading(false);
  };

  useEffect(() => {
    loadGradebook();
  }, [courseId]);

  const visibleGradeItems = useMemo(() => {
    return (gradebook.gradeItems || []).filter((gi) => showInactive || gi.isActive);
  }, [gradebook.gradeItems, showInactive]);

  const filteredStudents = useMemo(() => {
    if (!search.trim()) return gradebook.students || [];
    const q = search.toLowerCase();
    return (gradebook.students || []).filter(
      (s) =>
        s.studentName?.toLowerCase().includes(q) ||
        s.studentEmail?.toLowerCase().includes(q) ||
        s.batchName?.toLowerCase().includes(q)
    );
  }, [gradebook.students, search]);

  const openCellDrawer = (student, gradeItem) => {
    const cellData = student.items?.[gradeItem.id] || { effectiveScore: null, attempts: [] };
    const currentAttempts = (cellData.attempts || []).filter((a) => a.isCurrent);
    const defaultTarget = cellData.effectiveScore?.id
      ? currentAttempts.find((a) => a.id === cellData.effectiveScore.id) || currentAttempts[0]
      : currentAttempts[0] || null;

    setSelectedCell({ student, gradeItem, cellData });
    setOverrideTargetId(defaultTarget?.id || null);
    setMarksInput(
      defaultTarget && defaultTarget.marksEarned !== null
        ? String(defaultTarget.marksEarned)
        : ""
    );
    setFeedbackInput(defaultTarget?.feedback || "");
    setActionError("");
    setActionNotice("");
  };

  const handleSaveScore = async (e) => {
    e.preventDefault();
    if (!selectedCell) return;
    setActionError("");
    setActionNotice("");

    const maxMarks = overrideTargetId
      ? (selectedCell.cellData.attempts || []).find((a) => a.id === overrideTargetId)?.maxMarks ||
        selectedCell.gradeItem.maxMarks
      : selectedCell.gradeItem.maxMarks;

    const numeric = Number(marksInput);
    if (marksInput === "" || Number.isNaN(numeric) || numeric < 0 || numeric > maxMarks) {
      setActionError(`Please enter marks between 0 and ${maxMarks}.`);
      return;
    }

    setSaving(true);
    try {
      let res;
      if (overrideTargetId) {
        res = await ApiClient.overrideScoreResult(overrideTargetId, {
          marksEarned: numeric,
          feedback: feedbackInput.trim() || null
        });
      } else {
        res = await ApiClient.recordManualScore(selectedCell.gradeItem.id, {
          studentUserId: selectedCell.student.studentUserId,
          marksEarned: numeric,
          feedback: feedbackInput.trim() || null
        });
      }

      if (!res?.success) {
        setActionError(res?.error || "Failed to save score.");
      } else {
        setActionNotice(overrideTargetId ? "Override recorded cleanly." : "Manual score recorded.");
        await loadGradebook();
      }
    } catch (err) {
      setActionError(err.message || "Unexpected error.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleExclude = async (row) => {
    setActionError("");
    setActionNotice("");
    setSaving(true);
    try {
      const nextStatus = row.status === "excluded" ? "graded" : "excluded";
      const res = await ApiClient.updateScoreResultStatus(row.id, { status: nextStatus });
      if (!res?.success) {
        setActionError(res?.error || "Failed to update attempt status.");
      } else {
        setActionNotice(nextStatus === "excluded" ? "Attempt excluded from totals." : "Attempt restored.");
        await loadGradebook();
      }
    } finally {
      setSaving(false);
    }
  };

  const classAverage = useMemo(() => {
    const avgs = (gradebook.students || [])
      .map((s) => s.summary?.averagePercentage)
      .filter((v) => v !== null && v !== undefined);
    if (avgs.length === 0) return null;
    return Math.round((avgs.reduce((a, b) => a + Number(b), 0) / avgs.length) * 100) / 100;
  }, [gradebook.students]);

  return (
    <div className="space-y-5">
      {/* Top Gradebook Header & Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-5 rounded-2xl border border-border bg-card shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="font-mono text-xs font-bold text-primary border-primary/30 bg-primary/10">
              Course Gradebook
            </Badge>
            <Badge variant="secondary" className="font-mono text-xs">
              {visibleGradeItems.length} Active Grade Item{visibleGradeItems.length !== 1 ? "s" : ""}
            </Badge>
            {classAverage !== null && (
              <Badge variant="outline" className="font-mono text-xs text-emerald-500 border-emerald-500/30 bg-emerald-500/5">
                Class Avg: {classAverage}%
              </Badge>
            )}
          </div>
          <h2 className="text-xl font-extrabold tracking-tight text-foreground">
            Student Scores, Attempts &amp; Instructor Overrides
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <MagnifyingGlass size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search student..."
              className="pl-8 h-9 w-48 text-xs"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <Button
            type="button"
            variant={showInactive ? "secondary" : "outline"}
            size="sm"
            onClick={() => setShowInactive((v) => !v)}
            className="h-9 text-xs font-bold cursor-pointer"
          >
            {showInactive ? "Hiding Archived: Off" : "Show Archived"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadGradebook}
            className="h-9 text-xs font-bold gap-1.5 cursor-pointer"
          >
            <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Matrix Table */}
      {loading ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">Loading course gradebook...</Card>
      ) : visibleGradeItems.length === 0 ? (
        <Card className="p-10 text-center border-dashed space-y-2">
          <Trophy size={32} className="mx-auto text-primary/60" />
          <p className="text-sm font-bold text-foreground">No Grade Items Configured Yet</p>
          <p className="text-xs text-muted-foreground">
            Add a Quiz in the Curriculum tab to automatically create gradable items and collect scores.
          </p>
        </Card>
      ) : filteredStudents.length === 0 ? (
        <Card className="p-10 text-center border-dashed space-y-2">
          <p className="text-sm font-bold text-foreground">No Enrolled Students Found</p>
          <p className="text-xs text-muted-foreground">Enroll students in this course to track their quiz scores.</p>
        </Card>
      ) : (
        <Card className="overflow-hidden border border-border bg-card rounded-2xl shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/40 border-b border-border">
                <tr>
                  <th className="py-3.5 px-4 font-bold uppercase tracking-wider text-muted-foreground sticky left-0 bg-muted/40 min-w-[200px]">
                    Student
                  </th>
                  <th className="py-3.5 px-3 font-bold uppercase tracking-wider text-muted-foreground whitespace-nowrap">
                    Score Avg
                  </th>
                  {visibleGradeItems.map((gi) => {
                    const itemStat = gradebook.itemSummaries?.[gi.id];
                    return (
                      <th key={gi.id} className="py-3 px-3 min-w-[155px] align-top">
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-foreground truncate max-w-[130px]" title={gi.title}>
                              {gi.title}
                            </span>
                            {!gi.isActive && (
                              <Badge variant="outline" className="text-[9px] font-mono">
                                Archived
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[10px] font-mono text-muted-foreground">
                            <span>{gi.maxMarks} pts</span>
                            <span>· Pass {gi.passingType === "marks" ? `${gi.passingValue}m` : `${gi.passingValue}%`}</span>
                            {itemStat?.averagePercentage !== null && itemStat?.averagePercentage !== undefined && (
                              <span className="text-primary font-bold">· Avg {itemStat.averagePercentage}%</span>
                            )}
                          </div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredStudents.map((stu) => (
                  <tr key={stu.studentUserId} className="hover:bg-muted/20 transition-colors">
                    <td className="py-3 px-4 sticky left-0 bg-card">
                      <p className="font-bold text-foreground truncate max-w-[190px]">{stu.studentName}</p>
                      <p className="text-[11px] font-mono text-muted-foreground truncate max-w-[190px]">
                        {stu.studentEmail}
                      </p>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      {stu.summary?.averagePercentage !== null && stu.summary?.averagePercentage !== undefined ? (
                        <div>
                          <span className="font-mono font-extrabold text-sm text-foreground">
                            {stu.summary.averagePercentage}%
                          </span>
                          <span className="block text-[10px] text-muted-foreground font-mono">
                            {stu.summary.passedCount}/{stu.summary.totalActiveItems} passed
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground font-mono">—</span>
                      )}
                    </td>
                    {visibleGradeItems.map((gi) => {
                      const cell = stu.items?.[gi.id];
                      const eff = cell?.effectiveScore;
                      const attemptsCount = (cell?.attempts || []).length;

                      return (
                        <td key={gi.id} className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => openCellDrawer(stu, gi)}
                            className={`w-full text-left p-2 rounded-xl border transition-all cursor-pointer ${
                              !eff
                                ? "border-dashed border-border/70 hover:border-primary/50 text-muted-foreground"
                                : eff.status === "pending_review"
                                  ? "border-amber-500/30 bg-amber-500/5 hover:border-amber-500"
                                  : eff.passed
                                    ? "border-emerald-500/30 bg-emerald-500/5 hover:border-emerald-500"
                                    : "border-rose-500/30 bg-rose-500/5 hover:border-rose-500"
                            }`}
                          >
                            {!eff ? (
                              <div className="flex items-center justify-between text-[11px] font-mono">
                                <span>No attempt</span>
                                <span className="text-primary font-bold">+ Score</span>
                              </div>
                            ) : eff.marksEarned === null ? (
                              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-500">
                                <Clock size={13} weight="bold" />
                                <span>{eff.status.replace("_", " ")}</span>
                              </div>
                            ) : (
                              <div className="space-y-0.5">
                                <div className="flex items-center justify-between gap-1">
                                  <span
                                    className={`font-mono font-extrabold ${
                                      eff.passed ? "text-emerald-500" : "text-rose-500"
                                    }`}
                                  >
                                    {eff.marksEarned}/{eff.maxMarks} ({eff.percentage}%)
                                  </span>
                                  {eff.sourceType === "override" && (
                                    <Badge variant="outline" className="text-[9px] px-1 py-0 border-indigo-400/40 text-indigo-400">
                                      OVR
                                    </Badge>
                                  )}
                                  {eff.sourceType === "manual" && (
                                    <Badge variant="outline" className="text-[9px] px-1 py-0">
                                      MAN
                                    </Badge>
                                  )}
                                </div>
                                <span className="block text-[10px] font-mono text-muted-foreground">
                                  {attemptsCount} record{attemptsCount !== 1 ? "s" : ""} · Inspect
                                </span>
                              </div>
                            )}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Cell Detail & Override Modal */}
      {selectedCell && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <Card className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-card border-border shadow-2xl rounded-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-4 p-5 border-b border-border bg-muted/20">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="font-mono text-[10px] text-primary border-primary/30">
                    <SlidersHorizontal size={12} className="mr-1" /> Score Audit &amp; Override
                  </Badge>
                  <Badge variant="secondary" className="font-mono text-[10px] uppercase">
                    Policy: {selectedCell.gradeItem.scoringPolicy}
                  </Badge>
                </div>
                <h3 className="text-lg font-extrabold text-foreground truncate">
                  {selectedCell.student.studentName} — {selectedCell.gradeItem.title}
                </h3>
                <p className="text-xs font-mono text-muted-foreground">
                  Max: {selectedCell.gradeItem.maxMarks} marks · Pass:{" "}
                  {selectedCell.gradeItem.passingType === "marks"
                    ? `${selectedCell.gradeItem.passingValue} marks`
                    : `${selectedCell.gradeItem.passingValue}%`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCell(null)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Attempts Timeline */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Attempt &amp; Override History ({(selectedCell.cellData.attempts || []).length})
                  </h4>
                  <Button
                    type="button"
                    size="sm"
                    variant={!overrideTargetId ? "secondary" : "ghost"}
                    className="h-7 text-[11px] font-bold cursor-pointer"
                    onClick={() => {
                      setOverrideTargetId(null);
                      setMarksInput("");
                      setFeedbackInput("");
                    }}
                  >
                    + New Manual Score
                  </Button>
                </div>

                {(selectedCell.cellData.attempts || []).length === 0 ? (
                  <p className="text-xs text-muted-foreground p-3 rounded-xl border border-dashed">
                    No attempts yet. Record a manual score below.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {selectedCell.cellData.attempts.map((row) => {
                      const isExcluded = row.status === "excluded";
                      const isSuperseded = !row.isCurrent;
                      const isSelectedForOverride = overrideTargetId === row.id;

                      return (
                        <div
                          key={row.id}
                          className={`p-3 rounded-xl border text-xs space-y-1.5 ${
                            isSelectedForOverride
                              ? "border-primary bg-primary/5"
                              : isExcluded || isSuperseded
                                ? "border-border/50 bg-muted/20 opacity-65"
                                : "border-border bg-background"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-bold">Attempt #{row.attemptNumber}</span>
                              <Badge variant={row.passed ? "success" : "secondary"} className="text-[10px] font-mono">
                                {row.marksEarned !== null
                                  ? `${row.marksEarned}/${row.maxMarks} (${row.percentage}%)`
                                  : row.status}
                              </Badge>
                              <Badge variant="outline" className="text-[10px] font-mono uppercase">
                                {row.sourceType}
                              </Badge>
                              {isExcluded && (
                                <Badge variant="destructive" className="text-[10px] font-mono uppercase">
                                  Excluded
                                </Badge>
                              )}
                              {isSuperseded && (
                                <Badge variant="outline" className="text-[10px] font-mono">
                                  Superseded
                                </Badge>
                              )}
                            </div>

                            {row.isCurrent && (
                              <div className="flex items-center gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-[11px] font-bold gap-1 cursor-pointer"
                                  onClick={() => {
                                    setOverrideTargetId(row.id);
                                    setMarksInput(row.marksEarned !== null ? String(row.marksEarned) : "");
                                    setFeedbackInput(row.feedback || "");
                                  }}
                                >
                                  <PencilSimple size={12} />
                                  <span>Override</span>
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={saving}
                                  className="h-7 px-2 text-[11px] font-bold gap-1 cursor-pointer text-amber-500"
                                  onClick={() => handleToggleExclude(row)}
                                >
                                  {isExcluded ? (
                                    <>
                                      <ArrowCounterClockwise size={12} /> Restore
                                    </>
                                  ) : (
                                    <>
                                      <Prohibit size={12} /> Exclude
                                    </>
                                  )}
                                </Button>
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground font-mono">
                            {row.submittedAt && <span>Submitted: {new Date(row.submittedAt).toLocaleString()}</span>}
                            {row.contentVersion && <span>Quiz v:{row.contentVersion}</span>}
                            {row.gradedByName && <span>By: {row.gradedByName}</span>}
                          </div>
                          {row.feedback && (
                            <p className="text-[11px] text-foreground bg-muted/40 p-2 rounded-lg">
                              {row.feedback}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Override / Manual Entry Form */}
              <form onSubmit={handleSaveScore} className="p-4 rounded-2xl border border-border bg-muted/20 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">
                  {overrideTargetId ? "Create Immutable Score Override" : "Record Manual Score"}
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-muted-foreground uppercase">
                      Marks Earned (0 – {selectedCell.gradeItem.maxMarks})
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      max={selectedCell.gradeItem.maxMarks}
                      value={marksInput}
                      onChange={(e) => setMarksInput(e.target.value)}
                      placeholder="e.g. 25"
                      className="h-9 font-mono font-bold text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-muted-foreground uppercase">
                      Feedback / Reason
                    </label>
                    <Input
                      value={feedbackInput}
                      onChange={(e) => setFeedbackInput(e.target.value)}
                      placeholder="e.g. Partial credit awarded on Q2"
                      className="h-9 text-xs"
                    />
                  </div>
                </div>

                {actionError && (
                  <p className="text-xs font-bold text-destructive flex items-center gap-1.5">
                    <WarningCircle size={14} /> {actionError}
                  </p>
                )}
                {actionNotice && (
                  <p className="text-xs font-bold text-emerald-500 flex items-center gap-1.5">
                    <CheckCircle size={14} /> {actionNotice}
                  </p>
                )}

                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => setSelectedCell(null)}>
                    Close
                  </Button>
                  <Button type="submit" size="sm" disabled={saving} className="font-bold cursor-pointer">
                    {saving ? "Saving..." : overrideTargetId ? "Save Override" : "Save Manual Score"}
                  </Button>
                </div>
              </form>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
