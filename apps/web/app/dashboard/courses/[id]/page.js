"use client";

import React, { useState, useEffect, use, useSyncExternalStore } from "react";
import Link from "next/link";
import { useAuth } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { MediaUploader } from "@/components/ui/media-uploader";
import { LiveClasses } from "@/components/dashboard/live-classes";
import { resolveCourseThumbnail, handleCourseImageError } from "@/lib/course-media";
import { McqQuizBuilderModal } from "@/components/assessments/mcq-quiz-builder-modal";
import { AssignmentBuilderModal } from "@/components/assessments/assignment-builder-modal";
import { InstructorGradingWorkbench } from "@/components/assessments/instructor-grading-workbench";
import { CourseGradebook } from "@/components/assessments/course-gradebook";
import { McqQuizPlayer } from "@/components/assessments/mcq-quiz-player";
import { AssignmentSubmissionPlayer } from "@/components/assessments/assignment-submission-player";
import { AnnouncementsSection } from "@/components/announcements/announcements-section";
import { 
  ArrowLeft, 
  Plus, 
  Video, 
  FileText, 
  CheckSquare, 
  Clock, 
  GraduationCap, 
  X, 
  Trash,
  Pencil,
  BookBookmark,
  Hourglass,
  PlayCircle,
  Megaphone,
  ArrowUp,
  ArrowDown,
  Eye,
  Check,
  Sparkle,
  FilePdf,
  SlidersHorizontal,
  CalendarCheck,
  WarningCircle
} from "@phosphor-icons/react";

export default function CourseDetailPage({ params: paramsPromise }) {
  const params = use(paramsPromise);
  const courseId = params.id;
  const { activeTenant, user } = useAuth();

  const [course, setCourse] = useState(null);
  const [settingsPending, setSettingsPending] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [modules, setModules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("curriculum");
  const [gradingSubTab, setGradingSubTab] = useState("gradebook"); // "gradebook" | "assignments"
  const [gradingWorkbenchModuleId, setGradingWorkbenchModuleId] = useState(null);
  const urlTab = useSyncExternalStore(
    () => () => {},
    () => {
      const t = new URLSearchParams(window.location.search).get("tab");
      return t === "announcements" || t === "details" || t === "curriculum" ? t : "curriculum";
    },
    () => "curriculum"
  );
  const [selectedTab, setSelectedTab] = useState(null);
  const activeTab = selectedTab || urlTab;
  const setActiveTab = setSelectedTab;

  // Video / Reading Standard Modal State
  const [modalType, setModalType] = useState(null); // null | "VIDEO" | "DOCUMENT"
  const [editingModuleId, setEditingModuleId] = useState(null);
  const [isDeleting, setIsDeleting] = useState(null);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [hlsUrl, setHlsUrl] = useState("");

  // Assessment Modals State
  const [isQuizBuilderOpen, setIsQuizBuilderOpen] = useState(false);
  const [isAssignmentBuilderOpen, setIsAssignmentBuilderOpen] = useState(false);
  const [activeEditingAssessment, setActiveEditingAssessment] = useState(null);

  const [courseProgress, setCourseProgress] = useState({ completedLessonIds: [], progressPercent: 0, completedCount: 0 });
  const [courseScores, setCourseScores] = useState({ items: [], summary: null });
  const [previewLesson, setPreviewLesson] = useState(null);

  useEffect(() => {
    async function loadCourseData() {
      setLoading(true);
      // Load Course
      const courseRes = await ApiClient.getCourseById(courseId);
      if (courseRes.success && courseRes.data) {
        setCourse({
          ...courseRes.data,
          duration: courseRes.data.duration || (courseRes.data.credits ? `${courseRes.data.credits * 2} Weeks` : "4 Weeks")
        });
      } else {
        setCourse(null);
      }

      // Load Modules
      const modulesRes = await ApiClient.getCourseModules(courseId);
      if (modulesRes.success && Array.isArray(modulesRes.data)) {
        setModules(modulesRes.data);
      }

      // Load Progress & Scores separately
      try {
        const [progRes, scoresRes] = await Promise.all([
          ApiClient.getCourseProgress(courseId),
          ApiClient.getCourseMyScores(courseId)
        ]);
        if (progRes.success && progRes.data) {
          setCourseProgress(progRes.data);
        }
        if (scoresRes.success && scoresRes.data) {
          setCourseScores(scoresRes.data);
        }
      } catch (e) {
        console.warn("Could not fetch course progress:", e.message);
      }

      setLoading(false);
    }

    loadCourseData();
  }, [courseId]);

  const [moduleError, setModuleError] = useState("");
  const [savingModule, setSavingModule] = useState(false);
  const [movingModule, setMovingModule] = useState(false);

  async function saveModule(payload) {
    if (savingModule) return false;
    setSavingModule(true);
    setModuleError("");
    try {
      const request = {
        ...payload,
        order: modules.find((module) => module.id === editingModuleId)?.order ?? modules.length + 1
      };
      const result = editingModuleId
        ? await ApiClient.updateCourseModule(courseId, editingModuleId, request)
        : await ApiClient.createCourseModule(courseId, request);
      if (!result.success || !result.data) {
        setModuleError(result.error || "Could not save the lesson.");
        return false;
      }
      setModules((previous) => editingModuleId
        ? previous.map((module) => module.id === editingModuleId ? { ...module, ...result.data } : module)
        : [...previous, result.data]);
      return true;
    } finally {
      setSavingModule(false);
    }
  }

  const handleSaveStandardModule = async (event) => {
    event.preventDefault();
    if (!title.trim()) return;
    if (await saveModule({ title, contentType: modalType, contentUrl: url, hlsUrl: hlsUrl || null })) closeModal();
  };

  const handleSaveQuiz = async (quiz) => {
    if (!(await saveModule({ title: quiz.title, contentType: "QUIZ", contentUrl: "", quiz }))) return;
    setIsQuizBuilderOpen(false);
    setEditingModuleId(null);
    setActiveEditingAssessment(null);
  };

  const handleSaveAssignment = async (quiz) => {
    if (!(await saveModule({ title: quiz.title, contentType: "ASSIGNMENT", contentUrl: quiz.templatePdfUrl || "", quiz }))) return;
    setIsAssignmentBuilderOpen(false);
    setEditingModuleId(null);
    setActiveEditingAssessment(null);
  };

  const handleOpenEditModule = (mod) => {
    setModuleError("");
    setEditingModuleId(mod.id);

    if (mod.contentType === "QUIZ") {
      const mergedQuiz = mod.gradeItem
        ? {
            ...(mod.quiz || {}),
            passingType: mod.gradeItem.passingType || mod.quiz?.passingType || "percentage",
            passingValue: mod.gradeItem.passingValue ?? mod.quiz?.passingValue ?? mod.quiz?.passingScore ?? 70,
            scoringPolicy: mod.gradeItem.scoringPolicy || mod.quiz?.scoringPolicy || "highest",
            completionRule: mod.gradeItem.completionRule || mod.quiz?.completionRule || "pass",
            isActive: mod.gradeItem.isActive !== undefined ? mod.gradeItem.isActive : (mod.quiz?.isActive ?? true)
          }
        : mod.quiz;
      setActiveEditingAssessment(mergedQuiz);
      setIsQuizBuilderOpen(true);
      return;
    }

    if (mod.contentType === "ASSIGNMENT") {
      setActiveEditingAssessment(mod.quiz);
      setIsAssignmentBuilderOpen(true);
      return;
    }

    // Video / Document standard modal
    setModalType(mod.contentType || "VIDEO");
    setTitle(mod.title || "");
    setUrl(mod.contentUrl || "");
    setHlsUrl(mod.hlsUrl || "");
  };

  const handleDeleteModule = async (moduleId) => {
    setIsDeleting(moduleId);
    try {
      const res = await ApiClient.deleteCourseModule(courseId, moduleId);
      if (res.success) {
        setModules((items) => items.filter((module) => module.id !== moduleId));
      } else {
        setModuleError(res.error || "Could not delete the lesson.");
      }
    } catch (err) {
      setModuleError(err.message || "Could not delete the lesson.");
    } finally {
      setIsDeleting(null);
    }
  };

  const handleMoveModule = async (index, direction) => {
    const target = direction === "up" ? index - 1 : index + 1;
    if (movingModule || target < 0 || target >= modules.length) return;
    setMovingModule(true);
    setModuleError("");
    try {
      const updated = [...modules];
      [updated[index], updated[target]] = [updated[target], updated[index]];
      const result = await ApiClient.reorderCourseModules(courseId, updated.map((module) => module.id));
      if (result.success) setModules(updated.map((module, position) => ({ ...module, order: position + 1 })));
      else setModuleError(result.error || "Could not save the lesson order.");
    } finally {
      setMovingModule(false);
    }
  };

  const closeModal = () => {
    setModuleError("");
    setModalType(null);
    setEditingModuleId(null);
    setTitle("");
    setUrl("");
    setHlsUrl("");
  };

  async function saveSettings(event) {
    event.preventDefault();
    const actions = new FormData(event.currentTarget);
    const publish = event.nativeEvent.submitter?.value === "publish";
    setSettingsPending(true);
    setSettingsMessage("");
    setSettingsError("");
    try {
      const result = await ApiClient.saveCourseSettings(courseId, {
        title: actions.get("title"),
        description: actions.get("description"),
        visibility: actions.get("visibility"),
        priceCents: Number(actions.get("priceCents"))
      });
      if (!result.success) {
        setSettingsError(result.error || "Could not save course settings.");
        return;
      }
      setCourse((current) => ({ ...current, ...result.data }));
      if (publish) {
        const published = await ApiClient.saveCourseSettings(courseId, {}, { publish: true });
        if (!published.success) {
          setSettingsError(published.error || "Settings saved. Could not publish the course.");
          return;
        }
        setCourse((current) => ({ ...current, ...published.data }));
      }
      setSettingsMessage(publish ? "Course published." : "Course settings saved.");
    } finally {
      setSettingsPending(false);
    }
  }

  if (!loading && !course) {
    return <p role="alert" className="p-6 text-sm">Could not load the course.</p>;
  }

  if (loading) {
    return (
      <div className="space-y-8 animate-in fade-in duration-300">
        <Skeleton className="h-5 w-32 rounded-md" />
        <Card className="p-6 md:p-8 rounded-2xl border border-border shadow-xs bg-card space-y-6">
          <div className="flex flex-col lg:flex-row justify-between items-start gap-6">
            <div className="flex flex-col sm:flex-row items-start gap-5 flex-1 min-w-0 w-full">
              <Skeleton className="w-32 h-24 sm:w-40 sm:h-28 rounded-xl shrink-0" />
              <div className="space-y-3 flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-16 rounded" />
                  <Skeleton className="h-5 w-20 rounded" />
                  <Skeleton className="h-5 w-16 rounded" />
                </div>
                <Skeleton className="h-8 w-3/4 max-w-lg rounded-lg" />
                <Skeleton className="h-4 w-full max-w-md rounded" />
              </div>
            </div>
            <div className="flex flex-col items-end gap-3 shrink-0 w-full lg:w-auto">
              <Skeleton className="h-16 w-56 rounded-xl" />
              <Skeleton className="h-10 w-36 rounded-xl" />
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Top Navigation & Course Header */}
      <div className="space-y-4">
        <Link href="/dashboard/courses" className="inline-flex items-center gap-2 text-sm font-bold text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={18} weight="bold" /> Back to Catalog
        </Link>

        <div className="bg-card p-6 md:p-8 rounded-2xl border border-border shadow-xs space-y-6">
          {/* Main Course Header Row */}
          <div className="flex flex-col lg:flex-row justify-between items-start gap-6">
            <div className="flex flex-col sm:flex-row items-start gap-5 flex-1 min-w-0 w-full">
              <img 
                src={resolveCourseThumbnail(course)} 
                alt={course?.title || "Course thumbnail"}
                onError={(e) => handleCourseImageError(e, course)}
                className="w-32 h-24 sm:w-40 sm:h-28 rounded-xl object-cover border border-border shrink-0 shadow-xs" 
              />
              <div className="space-y-2.5 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge variant="outline" className="font-mono text-xs font-bold px-3 py-0.5">{course?.code || "CS-101"}</Badge>
                  {course?.level && (
                    <Badge variant="secondary" className="text-xs font-semibold px-2.5 py-0.5">
                      {course.level}
                    </Badge>
                  )}
                  <Badge variant="success" className="text-xs font-bold px-3 py-0.5">{course?.status || "ACTIVE"}</Badge>
                  <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                    <Hourglass size={15} /> {course?.duration || "4 Weeks"}
                  </span>
                  {course?.credits && (
                    <span className="text-xs font-semibold text-muted-foreground">
                      • {course.credits} Credits
                    </span>
                  )}
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">{course?.title}</h1>
                <p className="text-sm text-muted-foreground max-w-3xl font-medium leading-relaxed">{course?.description}</p>
              </div>
            </div>

            {/* Right: Progress Card, Assessment Score Card & Student Classroom Link */}
            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3.5 shrink-0 w-full lg:w-auto">
              {modules.length > 0 && (
                <div className="flex flex-col gap-1.5 p-3.5 rounded-xl bg-muted/40 border border-border w-full sm:w-60">
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span className="text-muted-foreground">My Progress</span>
                    <span className="text-primary font-mono font-extrabold">{courseProgress.progressPercent || 0}%</span>
                  </div>
                  <div className="w-full bg-secondary h-2.5 rounded-full overflow-hidden">
                    <div
                      className="bg-primary h-full rounded-full transition-all duration-500 ease-out"
                      style={{ width: `${courseProgress.progressPercent || 0}%` }}
                    />
                  </div>
                  <span className="text-[11px] text-muted-foreground font-medium">
                    {courseProgress.completedCount || (courseProgress.completedLessonIds?.length || 0)} of {modules.length} completed
                  </span>
                  {courseScores?.summary && courseScores.summary.totalItems > 0 && (
                    <div className="pt-2 mt-1 border-t border-border/60 flex items-center justify-between text-xs font-bold">
                      <span className="text-muted-foreground">Quiz Score</span>
                      <span className="font-mono font-extrabold text-emerald-500">
                        {courseScores.summary.averagePercentage !== null
                          ? `${courseScores.summary.averagePercentage}% (${courseScores.summary.passedCount}/${courseScores.summary.totalItems} passed)`
                          : `0/${courseScores.summary.totalItems} graded`}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <Link href={`/dashboard/courses/${courseId}/lesson/${modules[0]?.id || "default"}`} className="w-full sm:w-auto">
                <Button size="lg" variant="default" className="w-full sm:w-auto gap-2 font-bold bg-primary text-primary-foreground shadow-xs cursor-pointer">
                  <PlayCircle size={20} weight="bold" /> Student Classroom
                </Button>
              </Link>
            </div>
          </div>

          {/* Action Toolbar Header Row for Creating Content */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-border">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Curriculum Content Builder:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => setModalType("VIDEO")} variant="secondary" size="sm" className="gap-1.5 font-bold h-9 cursor-pointer">
                <Video size={16} weight="bold" /> Add Video
              </Button>
              <Button onClick={() => setModalType("DOCUMENT")} variant="secondary" size="sm" className="gap-1.5 font-bold h-9 cursor-pointer">
                <FileText size={16} weight="bold" /> Add Reading
              </Button>
              <Button 
                onClick={() => {
                  setEditingModuleId(null);
                  setActiveEditingAssessment(null);
                  setIsQuizBuilderOpen(true);
                }} 
                variant="outline" 
                size="sm" 
                className="gap-1.5 font-bold h-9 border-primary/40 text-primary hover:bg-primary/10 cursor-pointer"
              >
                <CheckSquare size={16} weight="bold" /> Add Quiz
              </Button>
              <Button 
                onClick={() => {
                  setEditingModuleId(null);
                  setActiveEditingAssessment(null);
                  setIsAssignmentBuilderOpen(true);
                }} 
                variant="outline" 
                size="sm" 
                className="gap-1.5 font-bold h-9 border-indigo-400/40 text-indigo-400 hover:bg-indigo-500/10 cursor-pointer"
              >
                <FilePdf size={16} weight="bold" /> Add Assignment
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex overflow-x-auto whitespace-nowrap border-b border-border text-sm sm:text-base font-bold gap-4 sm:gap-6">
        <button
          onClick={() => setActiveTab("curriculum")}
          className={`pb-3 shrink-0 transition-colors cursor-pointer border-b-2 ${
            activeTab === "curriculum"
              ? "border-primary text-primary font-bold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Curriculum Modules ({modules.length})
        </button>
        <button
          onClick={() => {
            setActiveTab("grading");
            setGradingWorkbenchModuleId(null);
          }}
          className={`pb-3 shrink-0 transition-colors cursor-pointer border-b-2 flex items-center gap-2 ${
            activeTab === "grading"
              ? "border-primary text-primary font-bold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <SlidersHorizontal size={18} weight="bold" />
          <span>Grading Workbench</span>
        </button>
        <button
          onClick={() => setActiveTab("live")}
          className={`pb-3 shrink-0 border-b-2 ${activeTab === "live" ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"}`}
        >
          Live Classes
        </button>
        <button
          onClick={() => setActiveTab("announcements")}
          className={`pb-3 transition-colors cursor-pointer border-b-2 inline-flex items-center gap-2 ${
            activeTab === "announcements"
              ? "border-primary text-primary font-bold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          <Megaphone size={17} weight="bold" />
          Announcements
        </button>
        <button
          onClick={() => setActiveTab("details")}
          className={`pb-3 transition-colors cursor-pointer border-b-2 ${
            activeTab === "details"
              ? "border-primary text-primary font-bold"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Course Settings
        </button>
      </div>

      {activeTab === "live" && activeTenant?.id && (
        <LiveClasses key={`${activeTenant.id}/${courseId}`} courseId={courseId} tenantId={activeTenant.id} />
      )}

      {/* TAB 1: CURRICULUM MODULES */}
      {activeTab === "curriculum" && (
        <div className="space-y-4">
          {modules.length === 0 ? (
            <Card className="p-12 text-center flex flex-col items-center justify-center space-y-4 border-dashed border-2 border-border/80 rounded-2xl">
              <div className="h-16 w-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
                <BookBookmark size={36} weight="bold" />
              </div>
              <div className="space-y-1 max-w-md">
                <h3 className="text-xl font-bold">Curriculum Empty</h3>
                <p className="text-sm text-muted-foreground font-medium">
                  Add video lectures, PDF reading assignments, MCQ quizzes, and homework problem sets to build this curriculum.
                </p>
              </div>
              <div className="flex gap-2.5 pt-2 flex-wrap justify-center">
                <Button onClick={() => setModalType("VIDEO")} size="sm" className="gap-1.5 font-bold">
                  <Video size={16} /> Add Video
                </Button>
                <Button onClick={() => setModalType("DOCUMENT")} variant="secondary" size="sm" className="gap-1.5 font-bold">
                  <FileText size={16} /> Add Reading
                </Button>
                <Button onClick={() => setIsQuizBuilderOpen(true)} variant="outline" size="sm" className="gap-1.5 font-bold text-primary">
                  <CheckSquare size={16} /> Add Quiz
                </Button>
                <Button onClick={() => setIsAssignmentBuilderOpen(true)} variant="outline" size="sm" className="gap-1.5 font-bold text-indigo-400">
                  <FilePdf size={16} /> Add Assignment
                </Button>
              </div>
            </Card>
          ) : (
            <div className="space-y-4">
              {/* Curriculum Outline Toolbar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-border bg-card/60 shadow-2xs">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-foreground">Curriculum Outline</span>
                  <Badge variant="outline" className="text-[10px] font-mono">{modules.length} Lessons & Assessments</Badge>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button onClick={() => setModalType("VIDEO")} size="sm" variant="outline" className="gap-1.5 text-xs font-bold h-8 cursor-pointer">
                    <Plus size={13} weight="bold" /> Add Video
                  </Button>
                  <Button onClick={() => setModalType("DOCUMENT")} size="sm" variant="outline" className="gap-1.5 text-xs font-bold h-8 cursor-pointer">
                    <Plus size={13} weight="bold" /> Add Reading
                  </Button>
                  <Button 
                    onClick={() => {
                      setEditingModuleId(null);
                      setActiveEditingAssessment(null);
                      setIsQuizBuilderOpen(true);
                    }} 
                    size="sm" 
                    variant="outline" 
                    className="gap-1.5 text-xs font-bold h-8 cursor-pointer text-primary border-primary/30"
                  >
                    <Plus size={13} weight="bold" /> Add Quiz
                  </Button>
                  <Button 
                    onClick={() => {
                      setEditingModuleId(null);
                      setActiveEditingAssessment(null);
                      setIsAssignmentBuilderOpen(true);
                    }} 
                    size="sm" 
                    variant="outline" 
                    className="gap-1.5 text-xs font-bold h-8 cursor-pointer text-indigo-400 border-indigo-400/30"
                  >
                    <Plus size={13} weight="bold" /> Add Assignment
                  </Button>
                </div>
              </div>

              {/* Module Tree Items */}
              <div className="space-y-3">
                {modules.map((mod, idx) => {
                  const isQuiz = mod.contentType === "QUIZ";
                  const isAssignment = mod.contentType === "ASSIGNMENT";
                  const quizQuestionsCount = mod.quiz?.questions?.length || (mod.quiz?.question ? 1 : 0);
                  const rubricCount = mod.quiz?.rubricCriteria?.length || (isAssignment ? 3 : 0);

                  return (
                    <Card key={mod.id} className="hover:border-primary/50 transition-colors p-2 shadow-2xs rounded-xl">
                      <CardContent className="p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-start sm:items-center gap-3 min-w-0">
                          {/* Order Controls */}
                          <div className="flex flex-col gap-0.5 shrink-0 pt-0.5 sm:pt-0">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-5 w-5 p-0 text-muted-foreground hover:text-foreground disabled:opacity-30 cursor-pointer"
                              disabled={movingModule || idx === 0}
                              onClick={() => handleMoveModule(idx, "up")}
                              title="Move up"
                            >
                              <ArrowUp size={12} weight="bold" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-5 w-5 p-0 text-muted-foreground hover:text-foreground disabled:opacity-30 cursor-pointer"
                              disabled={movingModule || idx === modules.length - 1}
                              onClick={() => handleMoveModule(idx, "down")}
                              title="Move down"
                            >
                              <ArrowDown size={12} weight="bold" />
                            </Button>
                          </div>

                          {/* Number Badge */}
                          <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0 font-extrabold text-sm">
                            #{idx + 1}
                          </div>

                          {/* Module Info */}
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <Badge
                                variant={isAssignment ? "outline" : "secondary"}
                                className={`text-[10px] font-mono font-bold uppercase gap-1 py-0 ${
                                  isAssignment ? "border-indigo-400/40 text-indigo-400 bg-indigo-500/10" : ""
                                }`}
                              >
                                {mod.contentType === "VIDEO" && <Video size={13} />}
                                {mod.contentType === "DOCUMENT" && <FileText size={13} />}
                                {mod.contentType === "QUIZ" && <CheckSquare size={13} />}
                                {mod.contentType === "ASSIGNMENT" && <FilePdf size={13} />}
                                {mod.contentType}
                              </Badge>
                              <span className="text-sm font-bold text-foreground truncate">{mod.title}</span>
                            </div>

                            {/* Assessment Details Snippet */}
                            {isQuiz && (
                              <div className="text-xs text-muted-foreground font-mono flex items-center gap-2 flex-wrap">
                                <span>{quizQuestionsCount} Question{quizQuestionsCount !== 1 ? "s" : ""}</span>
                                <span>· {mod.gradeItem?.maxMarks ?? mod.quiz?.totalPoints ?? 10} Marks</span>
                                <span>
                                  · Pass:{" "}
                                  {(mod.gradeItem?.passingType || mod.quiz?.passingType) === "marks"
                                    ? `${mod.gradeItem?.passingValue ?? mod.quiz?.passingValue} marks`
                                    : `${mod.gradeItem?.passingValue ?? mod.quiz?.passingValue ?? mod.quiz?.passingScore ?? 70}%`}
                                </span>
                                {mod.quiz?.timeLimitMinutes > 0 && (
                                  <span>· {mod.quiz.timeLimitMinutes} Mins Timer</span>
                                )}
                                {mod.gradeItem && !mod.gradeItem.isActive && (
                                  <Badge variant="outline" className="text-[10px] font-mono">
                                    Archived in Gradebook
                                  </Badge>
                                )}
                              </div>
                            )}

                            {isAssignment && (
                              <div className="text-xs text-muted-foreground font-mono flex items-center gap-2">
                                <span>{rubricCount} Rubric Criteria</span>
                                <span>· Total: {mod.quiz?.totalPoints || 35} Pts</span>
                                <span>· Passing: {mod.quiz?.passingScore || 70}%</span>
                              </div>
                            )}

                            {mod.contentUrl && mod.contentUrl !== "#" && !isQuiz && !isAssignment && (
                              <p className="text-xs font-mono text-muted-foreground truncate max-w-sm sm:max-w-md">
                                Source: {mod.contentUrl}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Action Buttons */}
                        <div className="flex items-center gap-2 shrink-0 self-end md:self-center flex-wrap">
                          {/* Direct "Grade Submissions" shortcut for assignments */}
                          {isAssignment && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setGradingWorkbenchModuleId(mod.id);
                                setGradingSubTab("assignments");
                                setActiveTab("grading");
                              }}
                              className="gap-1.5 font-bold h-8.5 text-xs rounded-lg border-indigo-400/40 text-indigo-400 hover:bg-indigo-500/10 cursor-pointer"
                            >
                              <SlidersHorizontal size={14} weight="bold" />
                              <span>Grade Submissions</span>
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="secondary"
                            className="gap-1.5 font-bold h-8.5 text-xs rounded-lg cursor-pointer"
                            onClick={() => setPreviewLesson(mod)}
                          >
                            <Eye size={14} weight="bold" />
                            <span>Preview</span>
                          </Button>

                          <Link href={`/dashboard/courses/${courseId}/lesson/${mod.id}`}>
                            <Button size="sm" variant="outline" className="gap-1.5 font-bold h-8.5 text-xs rounded-lg border-primary/30 hover:border-primary/60 hover:bg-primary/10 text-primary cursor-pointer">
                              <PlayCircle size={15} weight="bold" />
                              <span className="hidden sm:inline">Classroom</span>
                            </Button>
                          </Link>

                          <Button 
                            variant="ghost" 
                            size="sm" 
                            className="h-8.5 w-8.5 p-0 hover:bg-muted rounded-lg cursor-pointer"
                            onClick={() => handleOpenEditModule(mod)}
                            title="Edit module"
                          >
                            <Pencil size={16} />
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            className="h-8.5 w-8.5 p-0 text-destructive hover:bg-destructive/10 rounded-lg cursor-pointer"
                            disabled={isDeleting === mod.id}
                            onClick={() => handleDeleteModule(mod.id)}
                            title="Delete module"
                          >
                            <Trash size={16} />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {moduleError && !modalType && !isQuizBuilderOpen && !isAssignmentBuilderOpen && <p role="alert" className="text-sm text-destructive">{moduleError}</p>}

      {/* TAB 2: INSTRUCTOR GRADING WORKBENCH */}
      {activeTab === "grading" && (
        <div className="space-y-5">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-border bg-muted/40 text-xs font-bold">
            <button
              type="button"
              onClick={() => setGradingSubTab("gradebook")}
              className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer ${
                gradingSubTab === "gradebook"
                  ? "bg-card text-foreground shadow-2xs border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Course Gradebook (Quizzes &amp; Scores)
            </button>
            <button
              type="button"
              onClick={() => setGradingSubTab("assignments")}
              className={`px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                gradingSubTab === "assignments"
                  ? "bg-card text-foreground shadow-2xs border border-border/80"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span>Assignment Queue</span>
              {pendingSubmissionsCount > 0 && (
                <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">
                  {pendingSubmissionsCount}
                </Badge>
              )}
            </button>
          </div>

          {gradingSubTab === "gradebook" ? (
            <CourseGradebook courseId={courseId} />
          ) : (
            <InstructorGradingWorkbench
              courseId={courseId}
              selectedModuleId={gradingWorkbenchModuleId}
              modules={modules}
              onClose={() => setActiveTab("curriculum")}
            />
          )}
        </div>
      )}

      {/* TAB 3: ANNOUNCEMENTS */}
      {activeTab === "announcements" && (
        <AnnouncementsSection
          courseId={courseId}
          courseTitle={course?.title}
          courseCode={course?.code}
          embedded
        />
      )}

      {/* TAB 3: COURSE SETTINGS */}
      {activeTab === "details" && (
        <Card className="p-6">
          <CardHeader className="px-0 pt-0">
            <CardTitle className="text-xl font-bold">Course Meta & Settings</CardTitle>
            <CardDescription className="text-sm">Institutional curriculum attributes</CardDescription>
          </CardHeader>
          <CardContent className="px-0 space-y-4 pt-2">
            <form onSubmit={saveSettings} className="space-y-4" key={course.id}>
              <label className="block text-sm font-medium">Course title
                <Input name="title" defaultValue={course.title} maxLength={255} required />
              </label>
              <label className="block text-sm font-medium">Description
                <Input name="description" defaultValue={course.description || ""} />
              </label>
              <label className="block text-sm font-medium">Visibility
                <select name="visibility" defaultValue={course.visibility} className="block h-10 rounded-md border bg-background px-3">
                  <option value="PRIVATE">Private</option>
                  <option value="UNLISTED">Unlisted</option>
                  <option value="PUBLIC">Public</option>
                </select>
              </label>
              <label className="block text-sm font-medium">Price (USD cents)
                <Input name="priceCents" type="number" min={0} max={2147483647} step={1} defaultValue={course.priceCents} required />
              </label>
              <p className="text-sm text-muted-foreground">Use 0 to allow free enrollment in a published public course.</p>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={settingsPending}>Save settings</Button>
                {course.status === "DRAFT" && (
                  <Button type="submit" value="publish" variant="outline" disabled={settingsPending}>Save and publish</Button>
                )}
              </div>
              {settingsMessage && <p role="status" className="text-sm">{settingsMessage}</p>}
              {settingsError && <p role="alert" className="text-sm text-destructive">{settingsError}</p>}
            </form>
          </CardContent>
        </Card>
      )}

      {/* VIDEO / READING STANDARD MODAL */}
      {modalType && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <Card className="w-full max-w-lg bg-popover border-border shadow-2xl rounded-2xl">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-4">
              <div>
                <CardTitle className="text-xl font-bold">
                  {editingModuleId ? "Edit" : "Add"} {modalType === "VIDEO" && "Video Lesson Module"}
                  {editingModuleId ? "Edit" : "Add"} {modalType === "DOCUMENT" && "PDF / Reading Module"}
                </CardTitle>
                <CardDescription className="text-sm">Course aggregate curriculum builder</CardDescription>
              </div>
              <button onClick={closeModal} className="text-muted-foreground hover:text-foreground p-1 rounded-lg">
                <X size={22} />
              </button>
            </CardHeader>

            <form onSubmit={handleSaveStandardModule}>
              {moduleError && <p role="alert" className="px-6 pt-4 text-sm text-destructive">{moduleError}</p>}
              <CardContent className="space-y-4 pt-5">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-muted-foreground uppercase">Module Title</label>
                  <Input 
                    required 
                    placeholder={
                      modalType === "VIDEO" ? "e.g. Lecture 1: Architecture Core" :
                      "e.g. Chapter 2 Reading Notes (PDF)"
                    }
                    className="h-11 text-base font-bold"
                    value={title} 
                    onChange={(e) => setTitle(e.target.value)} 
                  />
                </div>

                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground uppercase">
                      {modalType === "VIDEO" ? "Upload Video File (.mp4)" : "Upload PDF Document (.pdf)"}
                    </label>
                    <MediaUploader 
                      accept={modalType === "VIDEO" ? "video/*" : "application/pdf"}
                      onUploadSuccess={(fileUrl, fileName, mediaData) => {
                        setUrl(fileUrl);
                        if (mediaData?.hlsUrl) {
                          setHlsUrl(mediaData.hlsUrl);
                        }
                      }} 
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-muted-foreground uppercase">Or Direct File / Stream URL</label>
                    <Input 
                      placeholder={modalType === "VIDEO" ? "https://storage.provider/lecture1.mp4" : "https://storage.provider/handout.pdf"}
                      className="h-11 text-base font-mono"
                      value={url} 
                      onChange={(e) => setUrl(e.target.value)} 
                    />
                  </div>
                </div>
              </CardContent>

              <div className="flex justify-end gap-3 p-5 border-t border-border bg-muted/20 rounded-b-2xl">
                <Button type="button" variant="outline" size="lg" className="font-semibold" onClick={closeModal}>Cancel</Button>
                <Button type="submit" size="lg" className="font-bold">{editingModuleId ? "Save Changes" : "Save Module"}</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* MCQ QUIZ BUILDER MODAL (TYPE A) */}
      <McqQuizBuilderModal
        isOpen={isQuizBuilderOpen}
        onClose={() => {
          setIsQuizBuilderOpen(false);
          setEditingModuleId(null);
          setActiveEditingAssessment(null);
        }}
        initialQuiz={activeEditingAssessment}
        onSave={handleSaveQuiz}
        saving={savingModule}
        error={moduleError}
      />

      {/* PDF ASSIGNMENT BUILDER MODAL (TYPE B) */}
      <AssignmentBuilderModal
        isOpen={isAssignmentBuilderOpen}
        onClose={() => {
          setIsAssignmentBuilderOpen(false);
          setEditingModuleId(null);
          setActiveEditingAssessment(null);
        }}
        initialAssignment={activeEditingAssessment}
        onSave={handleSaveAssignment}
        saving={savingModule}
        error={moduleError}
      />

      {/* FAST LESSON / ASSESSMENT PREVIEW MODAL */}
      {previewLesson && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <Card className="w-full max-w-3xl bg-card border-border shadow-2xl rounded-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] flex flex-col">
            <CardHeader className="flex flex-row items-center justify-between border-b border-border p-5 bg-muted/20 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <Badge variant="secondary" className="text-xs font-mono font-bold uppercase gap-1 shrink-0">
                  {previewLesson.contentType === "VIDEO" && <Video size={14} />}
                  {previewLesson.contentType === "DOCUMENT" && <FileText size={14} />}
                  {previewLesson.contentType === "QUIZ" && <CheckSquare size={14} />}
                  {previewLesson.contentType === "ASSIGNMENT" && <FilePdf size={14} />}
                  {previewLesson.contentType}
                </Badge>
                <CardTitle className="text-base sm:text-lg font-bold truncate">
                  {previewLesson.title}
                </CardTitle>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 rounded-lg text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
                onClick={() => setPreviewLesson(null)}
              >
                <X size={18} />
              </Button>
            </CardHeader>

            <CardContent className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* VIDEO PREVIEW */}
              {previewLesson.contentType === "VIDEO" && (
                <div className="space-y-3">
                  <div className="rounded-xl overflow-hidden bg-black border border-border shadow-xs">
                    {previewLesson.contentUrl && previewLesson.contentUrl !== "#" ? (
                      <video
                        src={previewLesson.contentUrl}
                        controls
                        className="w-full max-h-72 object-contain bg-black"
                      />
                    ) : (
                      <div className="p-12 text-center text-muted-foreground space-y-2">
                        <Video size={40} className="mx-auto text-primary/60" />
                        <p className="text-xs font-medium">No direct video source stream configured.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* DOCUMENT PREVIEW */}
              {previewLesson.contentType === "DOCUMENT" && (
                <div className="p-8 text-center space-y-4 border border-border/80 rounded-xl bg-muted/20">
                  <div className="h-16 w-16 rounded-2xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center mx-auto">
                    <FileText size={32} weight="bold" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-base font-bold text-foreground">{previewLesson.title}</h4>
                    <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                      PDF Reading assignment and lecture handout notes.
                    </p>
                  </div>
                  {previewLesson.contentUrl && previewLesson.contentUrl !== "#" && (
                    <a
                      href={previewLesson.contentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                    >
                      Open Document in New Tab ↗
                    </a>
                  )}
                </div>
              )}

              {/* MCQ QUIZ PREVIEW */}
              {previewLesson.contentType === "QUIZ" && (
                <McqQuizPlayer
                  key={previewLesson.id}
                  quizConfig={previewLesson.quiz}
                  preview
                />
              )}

              {/* PDF ASSIGNMENT PREVIEW */}
              {previewLesson.contentType === "ASSIGNMENT" && (
                <AssignmentSubmissionPlayer
                  assignmentConfig={previewLesson.quiz || previewLesson}
                  preview
                  moduleId={previewLesson.id}
                  studentUser={user}
                />
              )}
            </CardContent>

            <div className="flex items-center justify-between p-4 px-5 border-t border-border bg-muted/20 shrink-0">
              <span className="text-xs text-muted-foreground font-medium hidden sm:inline">
                Fast Interactive Preview Workbench
              </span>
              <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                <Link href={`/dashboard/courses/${courseId}/lesson/${previewLesson.id}`}>
                  <Button size="sm" className="gap-1.5 text-xs font-bold rounded-xl cursor-pointer">
                    <PlayCircle size={16} weight="bold" />
                    <span>Open in Classroom</span>
                  </Button>
                </Link>
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs font-bold rounded-xl cursor-pointer"
                  onClick={() => setPreviewLesson(null)}
                >
                  Close
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
