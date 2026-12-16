"use client";

import { safeAssetUrl } from "@/lib/safe-asset-url";

import React, { useState, useEffect, use } from "react";
import Link from "next/link";
import { useAuth } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import HlsVideoPlayer from "@/components/media/HlsVideoPlayer";
import { McqQuizPlayer } from "@/components/assessments/mcq-quiz-player";
import { AssignmentSubmissionPlayer } from "@/components/assessments/assignment-submission-player";
import { LiveClasses } from "@/components/dashboard/live-classes";
import { 
  ArrowLeft, 
  Video, 
  FileText, 
  CheckSquare, 
  CheckCircle, 
  PlayCircle, 
  BookBookmark, 
  Hourglass,
  Trophy,
  GraduationCap,
  FilePdf
} from "@phosphor-icons/react";

export default function StudentLMSPlayerPage({ params: paramsPromise }) {
  const params = use(paramsPromise);
  const courseId = params.id;
  const { activeTenant, user } = useAuth();
  const studentId = user?.id || user?.userId;
  const tenantId = activeTenant?.id;

  const [course, setCourse] = useState(null);
  const [modules, setModules] = useState([]);
  const [activeModuleIndex, setActiveModuleIndex] = useState(0);
  const [completedModuleIds, setCompletedModuleIds] = useState(new Set());
  const [courseScores, setCourseScores] = useState({ items: [], summary: null });
  const [loading, setLoading] = useState(true);

<<<<<<< HEAD
  const refreshScoresAndProgress = async () => {
    try {
      const [progRes, scoresRes] = await Promise.all([
        ApiClient.getCourseProgress(courseId, user?.id || user?.userId),
        ApiClient.getCourseMyScores(courseId)
      ]);
      if (progRes?.success && progRes?.data?.completedLessonIds) {
        setCompletedModuleIds(new Set(progRes.data.completedLessonIds));
      }
      if (scoresRes?.success && scoresRes?.data) {
        setCourseScores(scoresRes.data);
      }
    } catch (e) {}
  };

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      const courseRes = await ApiClient.getCourseById(courseId);
      if (courseRes.success && courseRes.data) {
        setCourse(courseRes.data);
      } else {
        setCourse({
          id: courseId,
          code: "CS-101",
          title: "Enterprise Educational Architecture",
          description: "Learn domain aggregates, clean architecture, and scalable system design.",
          duration: "4 Weeks"
        });
      }
=======
  const [loadError, setLoadError] = useState("");
  const [completionError, setCompletionError] = useState("");
>>>>>>> 935ba70484ba4c100d8a5ae53df61929c87ae774

  useEffect(() => {
    let current = true;
    setLoading(true);
    setLoadError("");
    setModules([]);
    setCompletedModuleIds(new Set());
    setActiveModuleIndex(0);
    if (!studentId || !tenantId) return;
    Promise.all([
      ApiClient.getCourseById(courseId),
      ApiClient.getCourseModules(courseId, { tenantId }),
      ApiClient.getCourseProgress(courseId, studentId, { tenantId })
    ]).then(([courseRes, modulesRes, progressRes]) => {
      if (!current) return;
      if (!courseRes.success || !modulesRes.success) {
        setLoadError(modulesRes.error || courseRes.error || "Could not load this course.");
      } else {
        setCourse(courseRes.data);
        setModules(modulesRes.data);
        setCompletedModuleIds(new Set(progressRes.data?.completedLessonIds || []));
      }
      await refreshScoresAndProgress();
      setLoading(false);
    });
    return () => { current = false; };
  }, [courseId, tenantId, studentId]);

  const activeModule = modules[activeModuleIndex] || null;
  const documentUrl = safeAssetUrl(activeModule?.contentUrl);

  const isAssessment = ["QUIZ", "ASSIGNMENT"].includes(activeModule?.contentType);
  const markComplete = async (moduleId) => {
    if (completedModuleIds.has(moduleId) || isAssessment) return;
    setCompletionError("");
    const result = await ApiClient.completeLesson({ lessonModuleId: moduleId });
    if (result.success) setCompletedModuleIds((previous) => new Set([...previous, moduleId]));
    else setCompletionError(result.error || "Could not save lesson progress.");
  };

  const handleQuizCompleted = ({ lessonModuleId }) => {
    setCompletedModuleIds((previous) => new Set([...previous, lessonModuleId]));
  };



  if (loading) {
    return <div className="p-8 text-center text-muted-foreground font-medium">Loading Student Classroom...</div>;
  }

  if (loadError) return <p role="alert" className="p-6">{loadError}</p>;

  const progressPercent = modules.length > 0 
    ? Math.round((completedModuleIds.size / modules.length) * 100) 
    : 0;

  return (
    <div className="space-y-6">
      {completionError && <p role="alert" className="text-sm text-destructive">{completionError}</p>}
      {/* Top Header Navigation */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card p-6 rounded-2xl border border-border">
        <div className="space-y-1">
          <Link href={`/dashboard/courses/${courseId}`} className="inline-flex items-center gap-2 text-xs font-bold text-muted-foreground hover:text-foreground mb-1">
            <ArrowLeft size={16} weight="bold" /> Back to Course Builder
          </Link>
          <div className="flex items-center gap-3">
            <Badge variant="outline" className="font-mono text-xs font-bold px-2.5 py-0.5">{course?.code}</Badge>
            <h1 className="text-2xl font-extrabold tracking-tight text-foreground">{course?.title}</h1>
          </div>
        </div>

        {/* Progress & Score Badges (kept separate) */}
        <div className="flex items-center gap-4 shrink-0">
          {courseScores?.summary && courseScores.summary.totalItems > 0 && (
            <div className="text-right pr-3 border-r border-border">
              <p className="text-xs font-bold text-muted-foreground uppercase">Assessment Score</p>
              <p className="text-lg font-extrabold text-emerald-500 font-mono">
                {courseScores.summary.averagePercentage !== null
                  ? `${courseScores.summary.averagePercentage}% (${courseScores.summary.gradedCount}/${courseScores.summary.totalItems})`
                  : `0/${courseScores.summary.totalItems} Graded`}
              </p>
            </div>
          )}
          <div className="text-right">
            <p className="text-xs font-bold text-muted-foreground uppercase">Course Completion</p>
            <p className="text-lg font-extrabold text-primary">{progressPercent}% ({completedModuleIds.size}/{modules.length})</p>
          </div>
          <div className="h-12 w-12 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold">
            <Trophy size={26} weight="bold" />
          </div>
        </div>
      </div>

      {/* Main Student Classroom Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* LEFT COLUMN: ACTIVE CONTENT PLAYER */}
        <div className="lg:col-span-2 space-y-4">
          <Card className="overflow-hidden border-border bg-card p-0 rounded-2xl">
            <CardHeader className="border-b border-border p-5 bg-card flex flex-row items-center justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Badge
                    variant={activeModule?.contentType === "ASSIGNMENT" ? "outline" : "secondary"}
                    className={`text-xs font-mono font-bold uppercase gap-1 ${
                      activeModule?.contentType === "ASSIGNMENT" ? "border-indigo-400/40 text-indigo-400 bg-indigo-500/10" : ""
                    }`}
                  >
                    {activeModule?.contentType === "VIDEO" && <Video size={14} />}
                    {activeModule?.contentType === "DOCUMENT" && <FileText size={14} />}
                    {activeModule?.contentType === "QUIZ" && <CheckSquare size={14} />}
                    {activeModule?.contentType === "ASSIGNMENT" && <FilePdf size={14} />}
                    {activeModule?.contentType}
                  </Badge>
                  <span className="text-xs text-muted-foreground font-mono font-semibold">Lesson #{activeModuleIndex + 1}</span>
                </div>
                <CardTitle className="text-xl font-bold">{activeModule?.title || "Select a Lesson"}</CardTitle>
              </div>

              {activeModule && (
                <Button
                  disabled={isAssessment || completedModuleIds.has(activeModule.id)}
                  onClick={() => markComplete(activeModule.id)}
                  variant={completedModuleIds.has(activeModule.id) ? "success" : "outline"}
                  size="sm"
                  className="gap-2 font-bold shrink-0 cursor-pointer"
                >
                  <CheckCircle size={18} weight="bold" />
                  {completedModuleIds.has(activeModule.id) ? "Completed" : isAssessment ? "Pass to complete" : "Mark Complete"}
                </Button>
              )}
            </CardHeader>

            <CardContent className="p-6">
              {/* VIDEO PLAYER */}
              {activeModule?.contentType === "VIDEO" && (
                <div className="space-y-4">
                  <HlsVideoPlayer
                    src={safeAssetUrl(activeModule.hlsUrl || activeModule.contentUrl)}
                    title={activeModule.title}
                    chapters={[
                      { time: 0, title: "Introduction" },
                      { time: 60, title: "Architecture Core" },
                      { time: 180, title: "Implementation Summary" }
                    ]}
                    onEnded={() => markComplete(activeModule.id)}
                  />

                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-xl border border-border bg-card">
                    <div>
                      <p className="text-sm font-bold text-foreground">Lecture Workspace</p>
                      <p className="text-xs text-muted-foreground">Open in full minimalist classroom view with interactive chapter checkpoints and autosaved notes.</p>
                    </div>
                    <Link href={`/dashboard/courses/${courseId}/lesson/${activeModule.id}`}>
                      <Button size="sm" className="font-bold gap-2 shrink-0 cursor-pointer">
                        <span>Open Classroom View</span>
                      </Button>
                    </Link>
                  </div>
                </div>
              )}

              {/* DOCUMENT READ ASSIGNMENT */}
              {activeModule?.contentType === "DOCUMENT" && (
                <div className="space-y-4">
                  <div className="p-8 rounded-xl border border-border bg-background text-center space-y-4">
                    <div className="h-16 w-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto">
                      <FileText size={40} weight="bold" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xl font-bold">{activeModule.title}</h3>
                      <p className="text-xs font-mono text-muted-foreground">{activeModule.contentUrl}</p>
                    </div>
                    {documentUrl && <a href={documentUrl} target="_blank" rel="noopener noreferrer">
                      <Button size="lg" className="gap-2 font-bold cursor-pointer">
                        Download / Read PDF Document
                      </Button>
                    </a>}
                  </div>
                </div>
              )}

              {/* TYPE A: MCQ-STYLE QUIZ PLAYER */}
              {activeModule?.contentType === "QUIZ" && (
                <McqQuizPlayer
                  key={activeModule.id}
                  quizConfig={activeModule.quiz}
                  moduleId={activeModule.id}
<<<<<<< HEAD
                  batchId={course?.batchId}
                  studentUser={user}
                  onAttemptRecorded={refreshScoresAndProgress}
                  onCompleted={handleAssessmentCompleted}
=======
                  onCompleted={handleQuizCompleted}
>>>>>>> 935ba70484ba4c100d8a5ae53df61929c87ae774
                />
              )}

              {/* TYPE B: PDF SUBMISSION-STYLE ASSESSMENT PLAYER */}
              {activeModule?.contentType === "ASSIGNMENT" && (
                <AssignmentSubmissionPlayer
                  assignmentConfig={activeModule.quiz || activeModule}
                  key={activeModule.id}
                  moduleId={activeModule.id}
                  studentUser={user}
                  onCompleted={handleQuizCompleted}
                />
              )}
            </CardContent>
          </Card>

          <LiveClasses key={`${tenantId}/${courseId}`} courseId={courseId} tenantId={tenantId} />
        </div>

        {/* RIGHT COLUMN: MODULE NAVIGATION SIDEBAR */}
        <div className="space-y-4">
          <Card className="border-border bg-card p-0 rounded-2xl">
            <CardHeader className="border-b border-border p-5">
              <CardTitle className="text-lg font-bold">Curriculum Syllabus</CardTitle>
              <CardDescription className="text-xs font-medium">Click any lesson or assessment to open</CardDescription>
            </CardHeader>

            <CardContent className="p-3 space-y-2">
              {modules.map((mod, idx) => {
                const isActive = idx === activeModuleIndex;
                const isDone = completedModuleIds.has(mod.id);
                return (
                  <button
                    key={mod.id}
                    onClick={() => setActiveModuleIndex(idx)}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      isActive
                        ? "border-primary bg-primary/10 text-foreground font-bold"
                        : "border-border/60 bg-background hover:bg-card text-foreground font-medium"
                    }`}
                  >
                    <div className="flex items-center gap-3 truncate">
                      <div className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold ${
                        isDone ? "bg-success text-success-foreground" : "bg-card border border-border text-muted-foreground"
                      }`}>
                        {isDone ? <CheckCircle size={18} weight="bold" /> : `#${idx + 1}`}
                      </div>
                      <div className="truncate">
                        <p className="text-sm truncate">{mod.title}</p>
                        <span className="text-[10px] font-mono text-muted-foreground uppercase">
                          {mod.contentType}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {isDone ? (
                        <span className="text-xs text-success font-bold">Done</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Start</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          <LiveClasses key={`${tenantId}/${courseId}`} courseId={courseId} tenantId={tenantId} />
        </div>
      </div>
    </div>
  );
}
