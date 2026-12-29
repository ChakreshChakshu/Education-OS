"use client";

import React, { useState, useEffect, use } from "react";
import Link from "next/link";
import { useAuth } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { FreeCourseEnrollment } from "@/components/free-course-enrollment";
import { formatCoursePrice } from "@/lib/course-price";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  GraduationCap,
  Buildings,
  Clock,
  Sparkle,
  Users,
  CheckCircle,
  ArrowRight,
  ArrowLeft,
  BookOpen,
  ChalkboardTeacher,
  Globe,
  LockSimple,
  EnvelopeSimple,
  User,
  WarningCircle,
  ArrowsClockwise,
  PlayCircle,
  FileText,
  CreditCard,
  ShieldCheck,
  Star,
  Check,
  Laptop,
  Certificate,
  Lightning,
  Video,
  CaretRight
} from "@phosphor-icons/react";

const LEVEL_CONFIG = {
  ALL_LEVELS: { label: "All Levels", color: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/30" },
  BEGINNER: { label: "Beginner", color: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30" },
  INTERMEDIATE: { label: "Intermediate", color: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30" },
  ADVANCED: { label: "Advanced", color: "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/30" }
};

export default function CourseDetailPage({ params }) {
  // Unwrap Next.js 15+ async params safely with React.use()
  const resolvedParams = use(params);
  const courseId = resolvedParams.id;

  const { user, tenants, loading: authLoading } = useAuth();

  const [course, setCourse] = useState(null);
  const [loadingCourse, setLoadingCourse] = useState(true);
  const [isEnrolled, setIsEnrolled] = useState(false);

  // Enforce light theme on course detail page
  useEffect(() => {
    if (typeof window !== "undefined") {
      document.documentElement.classList.remove("dark");
    }
  }, []);

  // Fetch course details
  useEffect(() => {
    async function loadCourse() {
      setLoadingCourse(true);
      try {
        const res = await ApiClient.getPublicCourseById(courseId);
        setCourse(res.success ? res.data : null);
      } catch {
        setCourse(null);
      } finally {
        setLoadingCourse(false);
      }
    }
    loadCourse();
  }, [courseId]);

  // Check enrollment status for current user
  useEffect(() => {
    let active = true;
    async function checkEnrollment() {
      if (authLoading) return;
      const studentId = user?.id || user?.userId;
      if (!studentId || !course?.tenantId || !tenants.some((t) => t.id === course.tenantId)) {
        if (active) setIsEnrolled(false);
        return;
      }
      try {
        const res = await ApiClient.getEnrollments({ studentUserId: studentId, tenantId: course.tenantId, status: "ACTIVE" });
        if (!active) return;
        if (res.success && Array.isArray(res.data)) {
          const match = res.data.some((e) => e.courseId === courseId || e.courseId === course?.id);
          if (match) {
            setIsEnrolled(true);
            return;
          }
        }
        setIsEnrolled(false);
      } catch (err) {
        console.warn("Check enrollment error:", err.message);
      }
    }
    if (course) {
      checkEnrollment();
    }
    return () => { active = false; };
  }, [user, tenants, authLoading, course, courseId]);

  if (loadingCourse) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-background text-foreground space-y-4">
        <ArrowsClockwise size={32} className="animate-spin text-primary" />
        <span className="text-sm font-bold text-muted-foreground">
          Loading course specifications from Education-OS...
        </span>
      </div>
    );
  }

  if (!course) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[100dvh] bg-background text-foreground p-6 text-center space-y-4">
        <WarningCircle size={40} className="text-destructive" />
        <h2 className="text-2xl font-black">Course Not Found</h2>
        <p className="text-sm text-muted-foreground max-w-md">
          The requested course could not be located in the catalog.
        </p>
        <Link href="/courses">
          <Button className="font-bold">Return to Course Catalog</Button>
        </Link>
      </div>
    );
  }

  const levelInfo = LEVEL_CONFIG[course.level] || LEVEL_CONFIG.ALL_LEVELS;

  return (
    <div className="flex flex-col min-h-[100dvh] bg-background text-foreground font-sans selection:bg-primary/20">
      {/* Sticky Primary Header */}
      <header className="sticky top-0 z-40 w-full border-b border-border bg-background/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5 group">
              <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-extrabold shadow-xs transition-transform group-hover:scale-105">
                <GraduationCap size={20} weight="bold" />
              </div>
              <div className="flex flex-col">
                <span className="font-extrabold text-base tracking-tight text-foreground leading-tight">
                  Education<span className="text-primary">OS</span>
                </span>
                <span className="text-[10px] text-muted-foreground font-semibold tracking-wider uppercase">
                  Global Academic Network
                </span>
              </div>
            </Link>

            <nav className="hidden md:flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <Link href="/courses" className="hover:text-foreground transition-colors flex items-center gap-1">
                <ArrowLeft size={13} weight="bold" />
                <span>All Courses</span>
              </Link>
              <span>/</span>
              <span className="text-foreground font-mono font-bold">{course.code}</span>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <div className="flex items-center gap-3">
                <div className="hidden sm:flex flex-col text-right">
                  <span className="text-xs font-bold text-foreground">{user.name}</span>
                  <span className="text-[10px] text-muted-foreground">{user.email}</span>
                </div>
                <Link href="/dashboard/courses">
                  <Button size="sm" className="font-bold text-xs gap-1.5 cursor-pointer shadow-xs">
                    <Laptop size={15} weight="bold" />
                    <span>Open LMS</span>
                    <ArrowRight size={13} weight="bold" />
                  </Button>
                </Link>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link href="/login">
                  <Button variant="ghost" size="sm" className="text-xs font-bold cursor-pointer">
                    Sign In
                  </Button>
                </Link>
                <Link href="/courses">
                  <Button variant="outline" size="sm" className="text-xs font-bold gap-1 cursor-pointer">
                    <BookOpen size={14} />
                    <span>Browse Catalog</span>
                  </Button>
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* HERO BANNER SECTION */}
      <section className="relative overflow-hidden pt-10 pb-12 border-b border-border bg-gradient-to-b from-primary/5 via-card/50 to-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-4 max-w-3xl">
              {/* Offering Institution & Course Code Badges */}
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href={`/courses?institution=${course.institution?.id || course.tenantId}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-bold hover:bg-primary/20 transition-colors shadow-2xs"
                >
                  <Buildings size={14} weight="bold" />
                  <span>{course.institution?.name || "Partner University"}</span>
                  <CaretRight size={12} weight="bold" />
                </Link>

                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-full bg-secondary border border-border text-foreground">
                  {course.code}
                </span>

                <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${levelInfo.color}`}>
                  {levelInfo.label}
                </span>

                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-500 border border-emerald-500/30 flex items-center gap-1">
                  <ShieldCheck size={14} weight="bold" />
                  <span>Accredited Academic Credit</span>
                </span>
              </div>

              {/* Course Title */}
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight text-foreground leading-tight">
                {course.title}
              </h1>

              {/* Short Description */}
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                {course.shortDescription || course.description}
              </p>

              {/* Course Card Specifications Strip (Duration, Credit, Teacher) */}
              <div className="pt-2 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {/* 1. Offering Institution */}
                <div className="p-3 rounded-2xl bg-card border border-border shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block flex items-center gap-1">
                    <Buildings size={13} className="text-primary" /> Institution
                  </span>
                  <span className="text-xs sm:text-sm font-extrabold text-foreground truncate block mt-0.5" title={course.institution?.name}>
                    {course.institution?.name || "Academic University"}
                  </span>
                </div>

                {/* 2. Duration */}
                <div className="p-3 rounded-2xl bg-card border border-border shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block flex items-center gap-1">
                    <Clock size={13} className="text-primary" /> Duration
                  </span>
                  <span className="text-xs sm:text-sm font-extrabold text-foreground block mt-0.5">
                    {course.duration || "6 Weeks"}
                  </span>
                </div>

                {/* 3. Credits */}
                <div className="p-3 rounded-2xl bg-card border border-border shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block flex items-center gap-1">
                    <Sparkle size={13} className="text-amber-400" /> Academic Credits
                  </span>
                  <span className="text-xs sm:text-sm font-extrabold text-foreground block mt-0.5">
                    {course.credits || 3} Credits
                  </span>
                </div>

                {/* 4. Teacher / Instructor */}
                <div className="p-3 rounded-2xl bg-card border border-border shadow-2xs">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block flex items-center gap-1">
                    <ChalkboardTeacher size={13} className="text-primary" /> Faculty Lead
                  </span>
                  <span className="text-xs sm:text-sm font-extrabold text-foreground truncate block mt-0.5" title={course.teacher?.name}>
                    {course.teacher?.name || "Lead Professor"}
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Status / Hero Badge */}
            <div className="shrink-0 hidden lg:block">
              <div className="p-5 rounded-2xl bg-card/80 backdrop-blur-sm border border-border shadow-lg space-y-3 w-72 text-center">
                <div className="h-14 w-14 rounded-2xl bg-primary/10 text-primary mx-auto flex items-center justify-center font-bold">
                  <BookOpen size={28} weight="duotone" />
                </div>
                <div>
                  <span className="text-xs font-mono font-bold text-muted-foreground">{course.code}</span>
                  <h4 className="text-sm font-black text-foreground truncate">{course.title}</h4>
                </div>
                <div className="text-xs text-muted-foreground pt-2 border-t border-border flex items-center justify-between">
                  <span>Enrolled Cohort</span>
                  <span className="font-bold text-foreground font-mono">{course.enrolledCount || 1240}+ Students</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* MAIN TWO-COLUMN BODY */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-12 flex-1">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          
          {/* LEFT COLUMN: SYLLABUS, DETAILS & FACULTY (7 cols) */}
          <div className="lg:col-span-7 space-y-10">
            {/* 1. Offering Institution Banner */}
            <div className="p-6 rounded-2xl bg-card border border-border shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center font-extrabold shadow-2xs">
                    <Buildings size={24} weight="bold" />
                  </div>
                  <div>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground font-bold block">
                      Accredited Offering Institution
                    </span>
                    <h3 className="text-lg font-black text-foreground">
                      {course.institution?.name}
                    </h3>
                  </div>
                </div>

                <Badge variant="outline" className="text-xs font-mono font-bold text-primary border-primary/30">
                  {course.institution?.slug || "campus"}
                </Badge>
              </div>

              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Published under official campus charter. Students enrolling through Education-OS receive direct institutional transcript credits, live lecture access, and digital credential badges upon course completion.
              </p>
            </div>

            {/* 2. Comprehensive Program Overview */}
            <div className="space-y-4">
              <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight flex items-center gap-2">
                <FileText size={22} className="text-primary" />
                <span>Program Curriculum Overview</span>
              </h2>

              <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed">
                {course.description || course.shortDescription}
              </p>

              {/* Syllabus Highlights / Learning Outcomes */}
              {course.syllabusHighlights && course.syllabusHighlights.length > 0 && (
                <div className="p-5 rounded-2xl bg-secondary/40 border border-border space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Core Learning Competencies & Checkpoints
                  </h4>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {course.syllabusHighlights.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-xs font-medium text-foreground">
                        <CheckCircle size={16} weight="fill" className="text-emerald-500 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* 3. Interactive Curriculum / Modules Breakdown */}
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl sm:text-2xl font-black text-foreground tracking-tight flex items-center gap-2">
                    <BookOpen size={22} className="text-primary" />
                    <span>Syllabus & Lesson Modules</span>
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {course.modules?.length || 5} instructional modules included with full learning assets
                  </p>
                </div>
                <Badge variant="outline" className="text-xs font-bold font-mono">
                  {course.duration || "6 Weeks"} Program
                </Badge>
              </div>

              <div className="space-y-3">
                {course.modules && course.modules.length > 0 ? (
                  course.modules.map((mod, index) => {
                    const isVideo = mod.contentType === "VIDEO";
                    const isQuiz = mod.contentType === "QUIZ";
                    const isLab = mod.contentType === "LAB";

                    return (
                      <div
                        key={mod.id || index}
                        className="p-4 rounded-2xl bg-card border border-border shadow-2xs hover:border-primary/40 transition-all flex items-center justify-between gap-3 group"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="h-9 w-9 rounded-xl bg-secondary text-foreground flex items-center justify-center font-bold text-xs shrink-0 group-hover:bg-primary group-hover:text-primary-foreground transition-colors">
                            {index + 1}
                          </div>

                          <div className="min-w-0">
                            <span className="text-xs sm:text-sm font-extrabold text-foreground block truncate">
                              {mod.title}
                            </span>
                            <span className="text-[11px] text-muted-foreground flex items-center gap-2 mt-0.5">
                              <span className="uppercase font-mono font-bold tracking-wider text-[10px]">
                                {mod.contentType || "LECTURE"}
                              </span>
                              {mod.duration && <span>• {mod.duration}</span>}
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-2">
                          {isVideo && (
                            <span className="h-7 w-7 rounded-lg bg-red-500/10 text-red-500 flex items-center justify-center" title="HD Adaptive Video">
                              <Video size={16} weight="bold" />
                            </span>
                          )}
                          {isQuiz && (
                            <span className="h-7 w-7 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center" title="Examination Checkpoint">
                              <Sparkle size={16} weight="bold" />
                            </span>
                          )}
                          {isLab && (
                            <span className="h-7 w-7 rounded-lg bg-sky-500/10 text-sky-500 flex items-center justify-center" title="Hands-on Lab">
                              <Laptop size={16} weight="bold" />
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="p-6 rounded-2xl bg-card border border-border text-center text-xs text-muted-foreground">
                    Modular syllabus will be revealed upon classroom launch.
                  </div>
                )}
              </div>
            </div>

            {/* 4. Instructor / Faculty Lead Profile */}
            <div className="p-6 rounded-2xl bg-card border border-border shadow-xs space-y-4">
              <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground font-bold block">
                Lead Course Faculty & Instructor
              </span>

              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <div className="h-16 w-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center font-black text-xl shrink-0 shadow-xs border border-primary/20">
                  <ChalkboardTeacher size={32} weight="bold" />
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base sm:text-lg font-black text-foreground">
                      {course.teacher?.name || "Dr. Sarah Vance"}
                    </h3>
                    <Badge variant="outline" className="text-[10px] font-bold text-emerald-500 border-emerald-500/30">
                      Verified Faculty
                    </Badge>
                  </div>
                  <p className="text-xs font-semibold text-primary">
                    {course.teacher?.title || "Lead Instructor & Academic Faculty"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {course.teacher?.credentials || "Ph.D. in Computer Systems • Academic Researcher"}
                  </p>
                </div>
              </div>

              {course.teacher?.bio && (
                <p className="text-xs text-muted-foreground pt-2 border-t border-border leading-relaxed">
                  {course.teacher.bio}
                </p>
              )}
            </div>

            {/* 5. Institutional Guarantees */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-secondary/30 border border-border space-y-1.5 shadow-2xs">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Certificate size={16} className="text-primary" weight="bold" />
                  Official Academic Transcript
                </span>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Grades and credits synchronize directly to your institutional Education-OS transcript record.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-secondary/30 border border-border space-y-1.5 shadow-2xs">
                <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <PlayCircle size={16} className="text-primary" weight="bold" />
                  Buffer-Free 1080p Streaming
                </span>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Enjoy adaptive sub-second latency lectures delivered via Cloudflare R2 and FFmpeg transcoding.
                </p>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: STICKY PURCHASE & ONBOARDING CARD (5 cols) */}
          <div className="lg:col-span-5 sticky top-24 space-y-6">
            <Card className="rounded-2xl border-border bg-card shadow-xl overflow-hidden">
              
              {/* Card Banner Preview */}
              <div className="relative h-44 bg-gradient-to-br from-primary/20 via-background to-secondary/50 border-b border-border flex items-center justify-center p-6 text-center overflow-hidden">
                <div className="absolute right-3 -bottom-4 font-black text-7xl text-foreground/5 select-none pointer-events-none font-mono">
                  {course.code}
                </div>
                <div className="space-y-1 relative z-10">
                  <span className="text-xs font-mono font-bold text-primary tracking-widest uppercase">
                    {course.code}
                  </span>
                  <h3 className="text-lg font-black text-foreground line-clamp-2">
                    {course.title}
                  </h3>
                  <span className="text-xs text-muted-foreground font-semibold block">
                    {course.institution?.name}
                  </span>
                </div>
              </div>

              <CardContent className="p-6 sm:p-7 space-y-6">
                
                <p className="text-3xl font-black">{formatCoursePrice(course.price)}</p>
                <FreeCourseEnrollment key={course.id} course={course} enrolled={isEnrolled} />
              </CardContent>
            </Card>
          </div>

        </div>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-border bg-background py-8 px-6 mt-16">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-xs text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <div className="h-7 w-7 rounded-lg bg-primary text-primary-foreground flex items-center justify-center font-bold">
              <GraduationCap size={16} weight="bold" />
            </div>
            <span className="font-bold text-foreground">EducationOS</span>
            <span>• Universal Course Marketplace & Multi-Tenant LMS</span>
          </div>

          <div className="flex items-center gap-5 font-medium">
            <Link href="/courses" className="hover:text-foreground transition-colors">Course Catalog</Link>
            <Link href="/dashboard" className="hover:text-foreground transition-colors">Campus Demo</Link>
            <Link href="/login" className="hover:text-foreground transition-colors">Sign In</Link>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Operational (99.99% Cloud Uptime)</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
