"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ApiClient } from "@/lib/api";
import { AssessmentService } from "@/services/assessment-service";
import {
  Clock,
  Flag,
  WarningCircle,
  ArrowLeft,
  ArrowRight,
  ArrowsClockwise,
  CheckSquare,
  Sparkle,
  Trophy,
  Hourglass,
  ShieldCheck,
  ChatText
} from "@phosphor-icons/react";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function McqQuizPlayer({
  quizConfig,
  moduleId,
  batchId = null,
  studentUser,
  onCompleted,
  onAttemptRecorded,
  className = ""
}) {
  const studentId = studentUser?.id || studentUser?.userId || "student_guest";
  const studentName = studentUser?.name || "Student User";
  const isBackendModule = Boolean(moduleId && UUID_RE.test(String(moduleId)));

  const [loadingQuiz, setLoadingQuiz] = useState(isBackendModule);
  const [backendQuiz, setBackendQuiz] = useState(null);
  const [gradeItem, setGradeItem] = useState(null);
  const [effectiveScore, setEffectiveScore] = useState(null);
  const [previousAttempts, setPreviousAttempts] = useState([]);
  const [maxAttemptsAllowed, setMaxAttemptsAllowed] = useState(
    quizConfig?.maxAttempts !== undefined ? Number(quizConfig.maxAttempts) : 3
  );
  const [canRetakeServer, setCanRetakeServer] = useState(true);
  const [submitError, setSubmitError] = useState("");

  // Fallback stripped quiz for local demo modules only
  const localSecuredQuiz = useMemo(() => {
    if (isBackendModule) return null;
    return AssessmentService.getStrippedQuizForStudent(quizConfig);
  }, [isBackendModule, quizConfig]);

  const securedQuiz = isBackendModule ? backendQuiz : localSecuredQuiz;
  const questions = securedQuiz?.questions || [];
  const timeLimitSeconds = (securedQuiz?.timeLimitMinutes || 0) * 60;

  // Active Test State
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState({});
  const [flaggedQuestions, setFlaggedQuestions] = useState(new Set());
  const [timeRemaining, setTimeRemaining] = useState(timeLimitSeconds);
  const [isTestSubmitted, setIsTestSubmitted] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evaluationResult, setEvaluationResult] = useState(null);
  const [showReviewModal, setShowReviewModal] = useState(false);

  const timerRef = useRef(null);

  // Load quiz payload & score_result attempts
  useEffect(() => {
    let active = true;

    async function loadAssessment() {
      setCurrentQuestionIndex(0);
      setSelectedAnswers({});
      setFlaggedQuestions(new Set());
      setSubmitError("");
      setShowReviewModal(false);

      if (isBackendModule) {
        setLoadingQuiz(true);
        const res = await ApiClient.getQuizAssessment(moduleId);
        if (!active) return;

        if (res?.success && res.data) {
          const d = res.data;
          setBackendQuiz(d.quiz);
          setGradeItem(d.gradeItem || null);
          setPreviousAttempts(Array.isArray(d.attempts) ? d.attempts : []);
          setEffectiveScore(d.effectiveScore || null);
          setMaxAttemptsAllowed(d.maxAttempts !== undefined ? Number(d.maxAttempts) : 3);
          setCanRetakeServer(d.canRetake !== undefined ? Boolean(d.canRetake) : true);
          setTimeRemaining(((d.quiz?.timeLimitMinutes || 0) * 60));

          if (d.effectiveScore && d.effectiveScore.status === "graded") {
            setEvaluationResult({
              scoreResult: d.effectiveScore,
              percentage: d.effectiveScore.percentage,
              totalPointsEarned: d.effectiveScore.marksEarned,
              totalPointsAvailable: d.effectiveScore.maxMarks,
              passingType: d.effectiveScore.passingType,
              passingValue: d.effectiveScore.passingValue,
              passed: d.effectiveScore.passed,
              questionSnapshots: []
            });
            setIsTestSubmitted(true);
          } else {
            setEvaluationResult(null);
            setIsTestSubmitted(false);
          }
        } else {
          // Safe fallback if module is not yet synced
          setBackendQuiz(AssessmentService.getStrippedQuizForStudent(quizConfig));
          setIsTestSubmitted(false);
          setEvaluationResult(null);
        }
        setLoadingQuiz(false);
      } else if (moduleId && studentId) {
        const attempts = AssessmentService.getStudentQuizAttempts(moduleId, studentId);
        if (!active) return;
        setPreviousAttempts(attempts);
        setTimeRemaining(timeLimitSeconds);
        if (attempts.length > 0) {
          const lastAttempt = attempts[attempts.length - 1];
          if (lastAttempt?.passed) {
            setEvaluationResult(lastAttempt);
            setIsTestSubmitted(true);
          } else {
            setEvaluationResult(null);
            setIsTestSubmitted(false);
          }
        } else {
          setEvaluationResult(null);
          setIsTestSubmitted(false);
        }
      }
    }

    loadAssessment();
    return () => {
      active = false;
    };
  }, [moduleId, studentId, isBackendModule]);

  // Countdown timer & auto-submission
  useEffect(() => {
    if (loadingQuiz || timeLimitSeconds <= 0 || isTestSubmitted) return;

    timerRef.current = setInterval(() => {
      setTimeRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          performSubmission(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [loadingQuiz, timeLimitSeconds, isTestSubmitted, moduleId]);

  const formatTimer = (totalSec) => {
    if (totalSec <= 0) return "00:00";
    const m = Math.floor(totalSec / 60);
    const s = Math.floor(totalSec % 60);
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const timerPercent =
    timeLimitSeconds > 0
      ? Math.max(0, Math.min(100, Math.round((timeRemaining / timeLimitSeconds) * 100)))
      : 100;

  const currentQuestion = questions[currentQuestionIndex] || questions[0];
  const currentQId = currentQuestion?.id;

  const handleSelectOption = (optId) => {
    if (isTestSubmitted) return;

    if (currentQuestion?.questionType === "MULTIPLE_CHOICE") {
      const currentSelected = selectedAnswers[currentQId] || [];
      const isAlready = currentSelected.includes(optId);
      const next = isAlready
        ? currentSelected.filter((id) => id !== optId)
        : [...currentSelected, optId];
      setSelectedAnswers({ ...selectedAnswers, [currentQId]: next });
    } else {
      setSelectedAnswers({ ...selectedAnswers, [currentQId]: [optId] });
    }
  };

  const toggleFlagQuestion = (qId) => {
    const next = new Set(flaggedQuestions);
    if (next.has(qId)) next.delete(qId);
    else next.add(qId);
    setFlaggedQuestions(next);
  };

  const performSubmission = async () => {
    if (isTestSubmitted || isEvaluating) return;
    setIsEvaluating(true);
    setShowReviewModal(false);
    setSubmitError("");

    try {
      if (isBackendModule) {
        const res = await ApiClient.submitQuizAttempt(moduleId, {
          answers: selectedAnswers,
          batchId
        });

        if (!res?.success || !res.data) {
          setSubmitError(res?.error || "Failed to submit quiz attempt.");
          setIsEvaluating(false);
          return;
        }

        const { scoreResult, effectiveScore: nextEffective, attempts, maxAttempts, canRetake, questionSnapshots } = res.data;
        setPreviousAttempts(Array.isArray(attempts) ? attempts : []);
        setEffectiveScore(nextEffective || scoreResult);
        if (maxAttempts !== undefined) setMaxAttemptsAllowed(Number(maxAttempts));
        if (canRetake !== undefined) setCanRetakeServer(Boolean(canRetake));

        const formattedResult = {
          scoreResult,
          percentage: scoreResult.percentage,
          totalPointsEarned: scoreResult.marksEarned,
          totalPointsAvailable: scoreResult.maxMarks,
          passingType: scoreResult.passingType,
          passingValue: scoreResult.passingValue,
          passed: scoreResult.passed,
          questionSnapshots: questionSnapshots || []
        };
        setEvaluationResult(formattedResult);
        setIsTestSubmitted(true);

        if (onAttemptRecorded) {
          onAttemptRecorded(res.data);
        }

        const rule = gradeItem?.completionRule || securedQuiz?.completionRule || "pass";
        const shouldComplete = rule === "submit" || (rule === "pass" && Boolean(scoreResult.passed));
        if (shouldComplete && onCompleted) {
          onCompleted(formattedResult);
        }
      } else {
        const result = AssessmentService.evaluateQuizAttempt({
          quizConfig,
          studentAnswers: selectedAnswers,
          studentUserId: studentId,
          studentName
        });
        setEvaluationResult(result);
        setIsTestSubmitted(true);
        const updatedAttempts = AssessmentService.getStudentQuizAttempts(moduleId, studentId);
        setPreviousAttempts(updatedAttempts);
        if (result.passed && onCompleted) {
          onCompleted(result);
        }
      }
    } catch (err) {
      console.error("Quiz evaluation error:", err);
      setSubmitError(err.message || "Unexpected error while submitting quiz.");
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleRetake = () => {
    setSelectedAnswers({});
    setFlaggedQuestions(new Set());
    setTimeRemaining(timeLimitSeconds);
    setIsTestSubmitted(false);
    setEvaluationResult(null);
    setSubmitError("");
    setCurrentQuestionIndex(0);
  };

  const answeredCount = Object.keys(selectedAnswers).filter(
    (k) => selectedAnswers[k] && selectedAnswers[k].length > 0
  ).length;

  const originalAttemptsCount = isBackendModule
    ? previousAttempts.filter((a) => !a.supersedesId && a.status !== "excluded").length
    : previousAttempts.length;
  const canRetake = isBackendModule
    ? canRetakeServer
    : maxAttemptsAllowed === 0 || originalAttemptsCount < maxAttemptsAllowed;

  if (loadingQuiz) {
    return (
      <div className="py-12 text-center text-sm text-muted-foreground font-medium">
        Loading secured assessment &amp; score history...
      </div>
    );
  }

  // ============================================================
  // POST-SUBMISSION / EXISTING SCORE RESULT VIEW
  // ============================================================
  if (isTestSubmitted && evaluationResult) {
    const isPass = Boolean(evaluationResult.passed);
    const activeRow = evaluationResult.scoreResult || effectiveScore;
    const passingLabel =
      (evaluationResult.passingType || gradeItem?.passingType) === "marks"
        ? `${evaluationResult.passingValue ?? gradeItem?.passingValue} / ${evaluationResult.totalPointsAvailable} marks`
        : `${evaluationResult.passingValue ?? evaluationResult.passingThreshold ?? gradeItem?.passingValue ?? 70}%`;

    return (
      <div className={`space-y-6 max-w-3xl mx-auto py-2 animate-in fade-in duration-200 ${className}`}>
        {/* Scorecard Hero Banner */}
        <Card
          className={`p-6 md:p-8 rounded-2xl border text-center space-y-4 shadow-sm ${
            isPass
              ? "border-emerald-500/30 bg-emerald-500/5 text-foreground"
              : "border-amber-500/30 bg-amber-500/5 text-foreground"
          }`}
        >
          <div className="flex justify-center">
            <div
              className={`h-20 w-20 rounded-3xl flex items-center justify-center shadow-xs ${
                isPass
                  ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                  : "bg-amber-500/10 text-amber-500 border border-amber-500/20"
              }`}
            >
              {isPass ? <Trophy size={42} weight="bold" /> : <Hourglass size={42} weight="bold" />}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-center gap-2 flex-wrap">
              <Badge variant={isPass ? "success" : "secondary"} className="text-xs font-mono font-bold uppercase px-3 py-1">
                {isPass ? "Assessment Passed" : "Passing Threshold Not Met"}
              </Badge>
              <Badge variant="outline" className="font-mono text-xs">
                Attempt #{activeRow?.attemptNumber || originalAttemptsCount} of{" "}
                {maxAttemptsAllowed === 0 ? "Unlimited" : maxAttemptsAllowed}
              </Badge>
              {activeRow?.sourceType === "override" && (
                <Badge variant="outline" className="font-mono text-xs border-indigo-400/40 text-indigo-400 bg-indigo-500/10">
                  Instructor Override
                </Badge>
              )}
              {gradeItem?.scoringPolicy && (
                <Badge variant="secondary" className="font-mono text-[10px] uppercase">
                  Policy: {gradeItem.scoringPolicy}
                </Badge>
              )}
            </div>
            <h2 className="text-3xl font-extrabold tracking-tight">{evaluationResult.percentage}% Score</h2>
            <p className="text-sm text-muted-foreground font-medium">
              {evaluationResult.totalPointsEarned} out of {evaluationResult.totalPointsAvailable} marks earned
              (Passing required: {passingLabel})
            </p>
            {activeRow?.feedback && (
              <div className="mt-3 max-w-xl mx-auto p-3 rounded-xl border border-border bg-background/70 text-left text-xs space-y-1">
                <p className="font-bold text-primary flex items-center gap-1.5">
                  <ChatText size={14} weight="bold" /> Instructor Feedback
                </p>
                <p className="text-foreground">{activeRow.feedback}</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            {canRetake && (
              <Button
                variant={isPass ? "outline" : "default"}
                size="md"
                onClick={handleRetake}
                className="gap-2 font-bold cursor-pointer"
              >
                <ArrowsClockwise size={16} weight="bold" />
                <span>
                  Retake Assessment (
                  {maxAttemptsAllowed === 0
                    ? "Unlimited"
                    : `${Math.max(0, maxAttemptsAllowed - originalAttemptsCount)} left`}
                  )
                </span>
              </Button>
            )}
          </div>
        </Card>

        {/* Attempt History from score_result */}
        {isBackendModule && previousAttempts.length > 0 && (
          <Card className="p-4 sm:p-5 rounded-2xl border border-border bg-card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <ShieldCheck size={16} className="text-primary" weight="bold" />
                <span>Recorded Score History ({previousAttempts.length})</span>
              </h3>
              {effectiveScore && (
                <span className="text-xs font-mono font-bold text-primary">
                  Active Gradebook Score: {effectiveScore.marksEarned}/{effectiveScore.maxMarks} ({effectiveScore.percentage}%)
                </span>
              )}
            </div>

            <div className="space-y-2">
              {previousAttempts.map((att) => {
                const isExcluded = att.status === "excluded";
                const isSuperseded = !att.isCurrent;
                const isEffective = effectiveScore && effectiveScore.id === att.id;
                return (
                  <div
                    key={att.id}
                    className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                      isExcluded || isSuperseded
                        ? "border-border/50 bg-muted/20 opacity-65"
                        : isEffective
                          ? "border-primary/40 bg-primary/5"
                          : "border-border bg-background"
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-foreground">
                          Attempt #{att.attemptNumber}
                        </span>
                        <Badge
                          variant={att.passed ? "success" : "secondary"}
                          className="text-[10px] font-mono"
                        >
                          {att.marksEarned !== null ? `${att.marksEarned}/${att.maxMarks} (${att.percentage}%)` : att.status}
                        </Badge>
                        {att.sourceType !== "auto" && (
                          <Badge variant="outline" className="text-[10px] font-mono uppercase">
                            {att.sourceType}
                          </Badge>
                        )}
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
                        {isEffective && !isExcluded && (
                          <Badge variant="outline" className="text-[10px] font-mono border-primary/40 text-primary">
                            Counted Score
                          </Badge>
                        )}
                      </div>
                      {att.feedback && (
                        <p className="text-[11px] text-muted-foreground">Feedback: {att.feedback}</p>
                      )}
                    </div>
                    <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                      {att.submittedAt ? new Date(att.submittedAt).toLocaleString() : ""}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {/* Question-by-Question Breakdown with Rationales (shown immediately post-submission) */}
        {Array.isArray(evaluationResult.questionSnapshots) && evaluationResult.questionSnapshots.length > 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-1">
              <h3 className="text-base font-bold text-foreground">Detailed Question Review &amp; Rationales</h3>
              <span className="text-xs text-muted-foreground font-mono">
                {evaluationResult.questionSnapshots.filter((q) => q.isCorrect).length} of{" "}
                {evaluationResult.questionSnapshots.length} Correct
              </span>
            </div>

            {evaluationResult.questionSnapshots.map((snap, idx) => {
              const isCorrect = snap.isCorrect;
              return (
                <Card
                  key={snap.questionId || idx}
                  className={`p-5 rounded-2xl border transition-all space-y-3.5 shadow-2xs ${
                    isCorrect ? "border-emerald-500/30 bg-card" : "border-destructive/30 bg-card"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-6 w-6 rounded-lg text-xs font-extrabold flex items-center justify-center shrink-0 ${
                          isCorrect
                            ? "bg-emerald-500/10 text-emerald-500 border border-emerald-500/20"
                            : "bg-destructive/10 text-destructive border border-destructive/20"
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span className="text-xs font-bold text-muted-foreground uppercase font-mono">
                        Question #{idx + 1} · {snap.pointsAwarded}/{snap.pointsAvailable} pts
                      </span>
                    </div>

                    <Badge variant={isCorrect ? "success" : "destructive"} className="text-[10px] font-bold">
                      {isCorrect ? "Correct" : "Incorrect"}
                    </Badge>
                  </div>

                  <p className="text-sm font-bold text-foreground leading-snug">{snap.questionTitle}</p>

                  <div className="space-y-2 pt-1">
                    {snap.optionsSnapshot.map((opt) => {
                      const wasChosen = snap.studentSelectedIds?.includes(opt.id);
                      const isRightAnswer = opt.isCorrect;

                      let rowStyle = "border-border bg-background/50 text-muted-foreground";
                      if (wasChosen && isRightAnswer) {
                        rowStyle = "border-emerald-500 bg-emerald-500/10 text-emerald-400 font-bold";
                      } else if (wasChosen && !isRightAnswer) {
                        rowStyle = "border-destructive bg-destructive/10 text-destructive font-bold";
                      } else if (!wasChosen && isRightAnswer) {
                        rowStyle = "border-emerald-500/40 bg-emerald-500/5 text-emerald-300 font-semibold";
                      }

                      return (
                        <div
                          key={opt.id}
                          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2.5 transition-all ${rowStyle}`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="h-6 w-6 rounded-lg bg-card border border-border flex items-center justify-center font-bold text-xs shrink-0">
                              {opt.key || opt.id}
                            </span>
                            <span className="truncate">{opt.label}</span>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {wasChosen && (
                              <Badge variant="outline" className="text-[10px] font-mono">
                                Your Choice
                              </Badge>
                            )}
                            {isRightAnswer && (
                              <span className="text-[11px] font-bold text-emerald-400 flex items-center gap-1">
                                ✓ Correct Answer
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {snap.explanation && (
                    <div className="p-3.5 rounded-xl bg-muted/40 border border-border space-y-1 text-xs">
                      <p className="font-bold text-primary flex items-center gap-1">
                        <Sparkle size={13} weight="bold" /> Pedagogical Explanation:
                      </p>
                      <p className="text-muted-foreground leading-relaxed">{snap.explanation}</p>
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // ============================================================
  // ACTIVE TEST-TAKING EXPERIENCE
  // ============================================================
  return (
    <div className={`space-y-5 max-w-3xl mx-auto py-2 ${className}`}>
      {submitError && (
        <div className="p-3.5 rounded-xl border border-destructive/40 bg-destructive/10 text-xs font-bold text-destructive flex items-center gap-2">
          <WarningCircle size={16} weight="bold" />
          <span>{submitError}</span>
        </div>
      )}

      {/* Top Test Header */}
      <Card className="p-4 sm:p-5 rounded-2xl border border-border bg-card shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="text-[10px] font-mono font-bold text-primary border-primary/30">
                Secured Knowledge Assessment
              </Badge>
              <span className="text-xs text-muted-foreground font-mono">
                {answeredCount} of {questions.length} Answered
              </span>
              {gradeItem && (
                <span className="text-xs text-muted-foreground font-mono">
                  · {gradeItem.maxMarks} Marks · Pass:{" "}
                  {gradeItem.passingType === "marks"
                    ? `${gradeItem.passingValue} marks`
                    : `${gradeItem.passingValue}%`}
                </span>
              )}
            </div>
            <h3 className="text-lg font-extrabold text-foreground">{securedQuiz?.title}</h3>
          </div>

          {timeLimitSeconds > 0 && (
            <div className="flex items-center gap-3 bg-muted/40 p-2.5 rounded-xl border border-border shrink-0">
              <Clock
                size={20}
                weight="bold"
                className={
                  timeRemaining < 60
                    ? "text-destructive animate-pulse"
                    : timeRemaining < 300
                      ? "text-amber-500"
                      : "text-primary"
                }
              />
              <div className="text-right">
                <span className="text-[10px] uppercase font-bold text-muted-foreground block leading-tight">
                  Time Remaining
                </span>
                <span className="text-base font-extrabold font-mono tracking-tight text-foreground">
                  {formatTimer(timeRemaining)}
                </span>
              </div>
            </div>
          )}
        </div>

        {timeLimitSeconds > 0 && (
          <div className="w-full bg-secondary h-1.5 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-1000 ease-linear ${
                timeRemaining < 60 ? "bg-destructive" : timeRemaining < 300 ? "bg-amber-500" : "bg-primary"
              }`}
              style={{ width: `${timerPercent}%` }}
            />
          </div>
        )}
      </Card>

      {/* Multi-Question Navigator Grid */}
      <div className="p-3.5 rounded-2xl border border-border bg-card/60 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-bold text-muted-foreground uppercase mr-1">Questions:</span>
          {questions.map((q, idx) => {
            const isCurrent = idx === currentQuestionIndex;
            const isAnswered = selectedAnswers[q.id]?.length > 0;
            const isFlagged = flaggedQuestions.has(q.id);

            let btnStyle = "border-border bg-background text-foreground hover:border-primary/50";
            if (isCurrent) {
              btnStyle = "ring-2 ring-primary border-primary bg-primary/20 text-primary font-extrabold";
            } else if (isFlagged) {
              btnStyle = "border-amber-500/70 bg-amber-500/20 text-amber-400 font-bold";
            } else if (isAnswered) {
              btnStyle = "border-primary/60 bg-primary/10 text-primary font-bold";
            }

            return (
              <button
                key={q.id || idx}
                type="button"
                onClick={() => setCurrentQuestionIndex(idx)}
                className={`h-8 w-8 rounded-xl border text-xs flex items-center justify-center transition-all cursor-pointer relative ${btnStyle}`}
                title={`Question ${idx + 1}${isFlagged ? " (Flagged)" : ""}${isAnswered ? " (Answered)" : ""}`}
              >
                <span>{idx + 1}</span>
                {isFlagged && (
                  <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-500" />
                )}
              </button>
            );
          })}
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => toggleFlagQuestion(currentQId)}
          className={`h-8 text-xs font-bold gap-1.5 cursor-pointer ${
            flaggedQuestions.has(currentQId)
              ? "border-amber-500 text-amber-400 bg-amber-500/10"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Flag size={14} weight={flaggedQuestions.has(currentQId) ? "fill" : "bold"} />
          <span>{flaggedQuestions.has(currentQId) ? "Flagged for Review" : "Flag for Review"}</span>
        </Button>
      </div>

      {/* Current Active Question Card */}
      {currentQuestion && (
        <Card className="p-6 rounded-2xl border border-border bg-card shadow-xs space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="h-7 w-7 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center font-extrabold text-xs">
                #{currentQuestionIndex + 1}
              </span>
              <span className="text-xs font-mono font-bold text-muted-foreground uppercase">
                {currentQuestion.questionType} · {currentQuestion.points} Point
                {currentQuestion.points !== 1 ? "s" : ""}
              </span>
            </div>

            {currentQuestion.questionType === "MULTIPLE_CHOICE" && (
              <Badge variant="secondary" className="text-[10px]">
                Select all that apply
              </Badge>
            )}
          </div>

          <h4 className="text-base sm:text-lg font-bold text-foreground leading-snug">
            {currentQuestion.title}
          </h4>

          <div className="space-y-2.5 pt-1">
            {currentQuestion.options?.map((opt) => {
              const currentSelected = selectedAnswers[currentQId] || [];
              const isSelected = currentSelected.includes(opt.id);

              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectOption(opt.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer flex items-center gap-3.5 ${
                    isSelected
                      ? "border-primary bg-primary/10 text-foreground font-bold shadow-xs"
                      : "border-border bg-background hover:border-foreground/30 text-foreground font-medium"
                  }`}
                >
                  <span
                    className={`h-8 w-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 transition-colors ${
                      isSelected
                        ? "bg-primary text-primary-foreground shadow-xs"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {opt.key || opt.id}
                  </span>
                  <span className="text-sm flex-1 leading-snug">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* Navigation Buttons */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <Button
          type="button"
          variant="outline"
          size="md"
          disabled={currentQuestionIndex === 0}
          onClick={() => setCurrentQuestionIndex((prev) => Math.max(0, prev - 1))}
          className="gap-2 font-bold cursor-pointer"
        >
          <ArrowLeft size={16} weight="bold" /> Previous
        </Button>

        <div className="flex items-center gap-2">
          {currentQuestionIndex < questions.length - 1 ? (
            <Button
              type="button"
              size="md"
              onClick={() => setCurrentQuestionIndex((prev) => Math.min(questions.length - 1, prev + 1))}
              className="gap-2 font-bold cursor-pointer"
            >
              <span>Next Question</span>
              <ArrowRight size={16} weight="bold" />
            </Button>
          ) : (
            <Button
              type="button"
              size="md"
              className="gap-2 font-bold bg-primary text-primary-foreground cursor-pointer shadow-sm"
              onClick={() => setShowReviewModal(true)}
            >
              <CheckSquare size={17} weight="bold" />
              <span>Review &amp; Submit</span>
            </Button>
          )}
        </div>
      </div>

      {/* Pre-Submission Review Dialog */}
      {showReviewModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <Card className="w-full max-w-md bg-card border-border shadow-2xl rounded-2xl p-6 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="space-y-1">
              <Badge variant="outline" className="font-mono text-xs text-primary">
                Final Review
              </Badge>
              <h3 className="text-xl font-bold text-foreground">Submit Assessment?</h3>
              <p className="text-xs text-muted-foreground">
                Your answers will be evaluated server-side and recorded in your course score history.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-muted/30 border border-border space-y-2 text-xs">
              <div className="flex justify-between font-medium">
                <span className="text-muted-foreground">Total Questions:</span>
                <span className="font-bold text-foreground">{questions.length}</span>
              </div>
              <div className="flex justify-between font-medium">
                <span className="text-muted-foreground">Answered:</span>
                <span className="font-bold text-emerald-400">{answeredCount}</span>
              </div>
              <div className="flex justify-between font-medium">
                <span className="text-muted-foreground">Unanswered:</span>
                <span className="font-bold text-amber-400">{questions.length - answeredCount}</span>
              </div>
              <div className="flex justify-between font-medium">
                <span className="text-muted-foreground">Flagged for Review:</span>
                <span className="font-bold text-primary">{flaggedQuestions.size}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                variant="outline"
                size="md"
                onClick={() => setShowReviewModal(false)}
                className="font-semibold cursor-pointer"
              >
                Back to Questions
              </Button>
              <Button
                size="md"
                disabled={isEvaluating}
                onClick={performSubmission}
                className="font-bold bg-primary text-primary-foreground cursor-pointer"
              >
                {isEvaluating ? "Grading..." : "Confirm & Submit"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
