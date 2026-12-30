"use client";

import React, { useState, useEffect, useMemo, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion } from "motion/react";
import { useAuth } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { resolveCourseThumbnail, handleCourseImageError } from "@/lib/course-media";
import { TenantLogo } from "@/components/ui/tenant-logo";
import PublicNavbar from "@/components/public/public-navbar";
import SiteFooter from "@/components/site-footer";
import {
  Buildings,
  Clock,
  Sparkle,
  CheckCircle,
  ArrowRight,
  MagnifyingGlass,
  X,
  BookOpen,
  ChalkboardTeacher,
  Laptop,
  ArrowsClockwise,
  Eye,
  Broadcast,
  Certificate,
  Check,
  CalendarBlank,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const EASE_OUT = [0.22, 1, 0.36, 1];

const LEVEL_CONFIG = {
  ALL_LEVELS: { label: "All Levels" },
  BEGINNER: { label: "Beginner" },
  INTERMEDIATE: { label: "Intermediate" },
  ADVANCED: { label: "Advanced" },
};

const DOMAIN_CATEGORIES = [
  { id: "ALL", label: "All Programs" },
  {
    id: "cs",
    label: "Computer Science",
    keywords: ["cs-", "database", "operating system", "software", "data structure"],
  },
  {
    id: "web",
    label: "FullStack & Web",
    keywords: ["fsd", "mern", "web", "react", "fullstack"],
  },
  {
    id: "systems",
    label: "Cloud & Systems",
    keywords: ["cloud", "distributed", "systems", "architecture"],
  },
  {
    id: "engineering",
    label: "Engineering",
    keywords: ["apollo", "orbital", "mechanics", "propulsion"],
  },
];

function CoursesCatalogContent() {
  const searchParams = useSearchParams();
  const { user, tenants, loading: authLoading } = useAuth();

  const [courses, setCourses] = useState([]);
  const [institutions, setInstitutions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [enrolledMap, setEnrolledMap] = useState({});

  const [search, setSearch] = useState("");
  const [selectedInstitution, setSelectedInstitution] = useState("ALL");
  const [selectedDomain, setSelectedDomain] = useState("ALL");
  const [selectedLevel, setSelectedLevel] = useState("ALL");
  const [enrolledOnly, setEnrolledOnly] = useState(false);

  const [selectedCourseForDetail, setSelectedCourseForDetail] = useState(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      document.documentElement.classList.remove("dark");
    }
  }, []);

  useEffect(() => {
    async function loadCatalog() {
      setLoading(true);
      try {
        const res = await ApiClient.getPublicCourses();
        setCourses(res.success && Array.isArray(res.data) ? res.data : []);
        setInstitutions(res.success && Array.isArray(res.institutions) ? res.institutions : []);
      } catch (err) {
        console.error("Failed to fetch courses catalog:", err);
        setCourses([]);
        setInstitutions([]);
      } finally {
        setLoading(false);
      }
    }
    loadCatalog();
  }, []);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    async function checkUserEnrollments() {
      const studentId = user?.id || user?.userId;
      if (!studentId || !tenants.length) {
        if (active) setEnrolledMap({});
        return;
      }
      const map = {};
      try {
        const responses = await Promise.all(
          tenants.map((t) => ApiClient.getEnrollments({ studentUserId: studentId, tenantId: t.id, status: "ACTIVE" }))
        );
        for (const res of responses) {
          if (res?.success && Array.isArray(res.data)) {
            res.data.forEach((enr) => {
              map[enr.courseId] = {
                isEnrolled: true,
                progressPercent: enr.progressPercentage || 0,
                enrollmentId: enr.id,
              };
            });
          }
        }
      } catch (e) {
        console.error("Failed to load user enrollments:", e);
      }
      if (active) setEnrolledMap(map);
    }
    checkUserEnrollments();
    return () => { active = false; };
  }, [user, tenants, authLoading]);

  useEffect(() => {
    const instParam = searchParams.get("institution");
    const domainParam = searchParams.get("domain");
    if (instParam) setSelectedInstitution(instParam);
    if (domainParam) setSelectedDomain(domainParam);
  }, [searchParams]);

  const filteredCourses = useMemo(() => {
    return courses.filter((c) => {
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchesTitle = c.title?.toLowerCase().includes(q);
        const matchesCode = c.code?.toLowerCase().includes(q);
        const matchesDesc = (c.shortDescription || c.description || "").toLowerCase().includes(q);
        const matchesInst = c.institution?.name?.toLowerCase().includes(q);
        const matchesTeacher = c.teacher?.name?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesCode && !matchesDesc && !matchesInst && !matchesTeacher) {
          return false;
        }
      }

      if (selectedInstitution !== "ALL") {
        if (c.tenantId !== selectedInstitution && c.institution?.slug !== selectedInstitution) {
          return false;
        }
      }

      if (selectedLevel !== "ALL" && c.level !== selectedLevel) {
        return false;
      }

      if (enrolledOnly && !enrolledMap[c.id]?.isEnrolled) {
        return false;
      }

      if (selectedDomain !== "ALL") {
        const cat = DOMAIN_CATEGORIES.find((d) => d.id === selectedDomain);
        if (cat?.keywords) {
          const courseText = `${c.title} ${c.code} ${c.shortDescription || ""}`.toLowerCase();
          if (!cat.keywords.some((k) => courseText.includes(k))) return false;
        }
      }

      return true;
    });
  }, [
    courses,
    search,
    selectedInstitution,
    selectedDomain,
    selectedLevel,
    enrolledOnly,
    enrolledMap,
  ]);

  const hasActiveFilters =
    Boolean(search.trim()) ||
    selectedInstitution !== "ALL" ||
    selectedDomain !== "ALL" ||
    selectedLevel !== "ALL" ||
    enrolledOnly;

  const flagshipCourse = courses[0] || null;
  const activeInstObj =
    selectedInstitution !== "ALL"
      ? institutions.find(
          (i) => i.id === selectedInstitution || i.slug === selectedInstitution
        )
      : null;

  const resetAllFilters = () => {
    setSearch("");
    setSelectedInstitution("ALL");
    setSelectedDomain("ALL");
    setSelectedLevel("ALL");
    setEnrolledOnly(false);
  };

  return (
    <div className="flex flex-col min-h-[100dvh] bg-background text-foreground font-sans selection:bg-primary/20">
      <PublicNavbar />

      <main className="flex-1 pb-20">
        {/* 1. BOLD DARK COHORT ACADEMY HERO */}
        <section className="bg-zinc-950 text-zinc-50 border-b border-zinc-800">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            {/* Left Copy & Outcomes */}
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-xs font-mono uppercase tracking-wider text-zinc-300">
                <Broadcast size={14} weight="fill" className="text-emerald-400" />
                <span>Live Cohorts &amp; Self-Paced Programs</span>
              </div>

              <h1 className="font-heading text-4xl sm:text-5xl lg:text-[3.25rem] font-bold tracking-tight text-white leading-[1.06]">
                Master industry skills with live mentors &amp; real projects.
              </h1>

              <p className="text-base sm:text-lg text-zinc-400 max-w-2xl leading-relaxed">
                Structured batches from verified academies and universities. Learn through live
                Google Meet classes, private HD video lessons, and graded capstones.
              </p>

              <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs sm:text-sm text-zinc-200">
                <li className="flex items-center gap-2">
                  <CheckCircle size={17} weight="fill" className="text-emerald-400 shrink-0" />
                  <span>Live Mentor Classes</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle size={17} weight="fill" className="text-emerald-400 shrink-0" />
                  <span>Private HD Replays</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle size={17} weight="fill" className="text-emerald-400 shrink-0" />
                  <span>Graded Assessments</span>
                </li>
              </ul>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                <a
                  href="#catalog"
                  className="px-6 py-3.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm sm:text-base font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  <span>Explore Programs</span>
                  <ArrowRight size={16} weight="bold" />
                </a>
                {user ? (
                  <Link
                    href="/dashboard/courses"
                    className="px-5 py-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-sm sm:text-base font-semibold text-white inline-flex items-center gap-2 transition-colors"
                  >
                    <Laptop size={16} weight="bold" />
                    <span>My Learning ({user.name})</span>
                  </Link>
                ) : (
                  <Link
                    href="/login"
                    className="px-5 py-3.5 rounded-xl border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-sm sm:text-base font-semibold text-zinc-200 transition-colors"
                  >
                    Student Sign In
                  </Link>
                )}
              </div>
            </div>

            {/* Right: Flagship Batch Spotlight Card */}
            <div className="lg:col-span-5">
              {flagshipCourse ? (
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900 overflow-hidden shadow-xl">
                  <div className="relative h-48 bg-zinc-800">
                    <img
                      src={resolveCourseThumbnail(flagshipCourse)}
                      alt={flagshipCourse.title}
                      onError={(e) => handleCourseImageError(e, flagshipCourse)}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/20 to-transparent" />
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-mono font-bold uppercase">
                      Admissions Open
                    </span>
                    <span className="absolute bottom-3 left-3 text-xs font-mono text-zinc-200">
                      {flagshipCourse.institution?.name || "Partner Institute"} · {flagshipCourse.code}
                    </span>
                  </div>
                  <div className="p-6 space-y-4">
                    <h2 className="font-heading text-xl font-bold text-white leading-snug line-clamp-2">
                      {flagshipCourse.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock size={14} className="text-zinc-300" />
                        {flagshipCourse.duration || "4 Weeks"}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <ChalkboardTeacher size={14} className="text-zinc-300" />
                        {flagshipCourse.teacher?.name || "Lead Mentor"}
                      </span>
                    </div>
                    <div className="pt-2 flex items-center gap-2.5">
                      <Link
                        href={
                          enrolledMap[flagshipCourse.id]?.isEnrolled
                            ? `/dashboard/courses/${flagshipCourse.id}/learn`
                            : `/courses/${flagshipCourse.id}?enroll=true`
                        }
                        className="flex-1 py-2.5 px-4 rounded-xl bg-white text-zinc-950 hover:bg-zinc-200 text-xs sm:text-sm font-bold text-center transition-colors"
                      >
                        {enrolledMap[flagshipCourse.id]?.isEnrolled
                          ? "Continue Learning"
                          : "Enroll in Batch"}
                      </Link>
                      <button
                        type="button"
                        onClick={() => setSelectedCourseForDetail(flagshipCourse)}
                        className="py-2.5 px-4 rounded-xl border border-zinc-700 bg-zinc-950 hover:bg-zinc-800 text-xs sm:text-sm font-semibold text-zinc-200 cursor-pointer transition-colors"
                      >
                        Syllabus
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-8 space-y-4">
                  <p className="text-xs font-mono uppercase tracking-wider text-zinc-400">
                    Cohort Learning Network
                  </p>
                  <p className="font-heading text-2xl font-bold text-white">
                    {institutions.length || 5}+ Partner Institutes · {courses.length || 11} Active Programs
                  </p>
                  <p className="text-sm text-zinc-400">
                    Browse upcoming batches and self-paced tracks below.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* 2. CLEAN SINGLE-STRIP FILTER BAR */}
        <section id="catalog" className="max-w-7xl mx-auto px-4 sm:px-6 pt-10">
          <div className="space-y-4 mb-8">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              {/* Domain Tabs */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {DOMAIN_CATEGORIES.map((cat) => {
                  const isActive = selectedDomain === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedDomain(cat.id)}
                      className={cn(
                        "relative px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold shrink-0 transition-colors cursor-pointer",
                        isActive
                          ? "text-primary-foreground"
                          : "bg-card border border-border text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="course-domain-pill"
                          transition={{ duration: 0.22, ease: EASE_OUT }}
                          className="absolute inset-0 rounded-xl bg-primary -z-0"
                        />
                      )}
                      <span className="relative z-10">{cat.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Compact Search + Dropdowns */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative w-full sm:w-64">
                  <MagnifyingGlass
                    size={16}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="catalog-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search courses or mentors..."
                    className="pl-9 pr-8 h-10 bg-card rounded-xl border-border text-xs sm:text-sm"
                  />
                  {search && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearch("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <select
                  aria-label="Filter by institute"
                  value={selectedInstitution}
                  onChange={(e) => setSelectedInstitution(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-card border border-border text-xs font-semibold text-foreground cursor-pointer"
                >
                  <option value="ALL">All Institutes</option>
                  {institutions.map((inst) => (
                    <option key={inst.id} value={inst.id}>
                      {inst.name}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by level"
                  value={selectedLevel}
                  onChange={(e) => setSelectedLevel(e.target.value)}
                  className="h-10 px-3 rounded-xl bg-card border border-border text-xs font-semibold text-foreground cursor-pointer"
                >
                  <option value="ALL">All Levels</option>
                  <option value="BEGINNER">Beginner</option>
                  <option value="INTERMEDIATE">Intermediate</option>
                  <option value="ADVANCED">Advanced</option>
                </select>

                {user && (
                  <button
                    type="button"
                    aria-pressed={enrolledOnly}
                    onClick={() => setEnrolledOnly((v) => !v)}
                    className={cn(
                      "h-10 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer",
                      enrolledOnly
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-card border-border text-foreground hover:bg-muted"
                    )}
                  >
                    My Enrolled
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground border-b border-border pb-3">
              <span>
                Showing <strong className="text-foreground">{filteredCourses.length}</strong> of{" "}
                {courses.length} programs
              </span>
              <div className="flex items-center gap-4">
                {activeInstObj?.slug && (
                  <Link
                    href={`/t/${activeInstObj.slug}/courses`}
                    className="text-primary font-semibold hover:underline inline-flex items-center gap-1"
                  >
                    <span>Open {activeInstObj.name} Storefront</span>
                    <ArrowRight size={12} weight="bold" />
                  </Link>
                )}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-primary hover:underline font-semibold cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 3. HIGH-CONVERTING COHORT COURSE CARDS */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 py-6">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div
                  key={i}
                  className="h-[430px] rounded-2xl bg-card border border-border animate-pulse p-5 space-y-4"
                >
                  <div className="h-44 bg-muted rounded-xl w-full" />
                  <div className="h-4 bg-muted rounded w-3/4" />
                  <div className="h-3 bg-muted rounded w-1/2" />
                  <div className="h-10 bg-muted rounded w-full mt-4" />
                </div>
              ))}
            </div>
          ) : filteredCourses.length === 0 ? (
            <div className="text-center py-20 bg-card rounded-2xl border border-border space-y-4 max-w-2xl mx-auto">
              <div className="h-14 w-14 mx-auto rounded-2xl bg-muted flex items-center justify-center text-muted-foreground">
                <BookOpen size={28} />
              </div>
              <h3 className="font-heading text-xl font-bold text-foreground">No Programs Found</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                No programs match your active filters. Reset to browse all available cohorts.
              </p>
              <Button variant="outline" size="sm" className="font-bold cursor-pointer" onClick={resetAllFilters}>
                Reset Filters
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredCourses.map((course) => {
                const levelInfo = LEVEL_CONFIG[course.level] || LEVEL_CONFIG.ALL_LEVELS;
                const isEnrolled = !!enrolledMap[course.id]?.isEnrolled;

                return (
                  <div
                    key={course.id}
                    className="rounded-2xl border border-border bg-card overflow-hidden flex flex-col justify-between hover:border-primary/50 transition-colors shadow-xs"
                  >
                    <div>
                      <Link
                        href={`/courses/${course.id}`}
                        className="block relative h-48 w-full overflow-hidden bg-muted border-b border-border"
                      >
                        <img
                          src={resolveCourseThumbnail(course)}
                          alt={course.title}
                          onError={(e) => handleCourseImageError(e, course)}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-3 left-3 flex items-center gap-1.5">
                          <span className="px-2.5 py-1 rounded-md bg-zinc-950/85 text-white text-[11px] font-mono font-semibold backdrop-blur-xs">
                            {levelInfo.label}
                          </span>
                        </div>
                        <div className="absolute bottom-3 right-3">
                          <span className="px-2.5 py-1 rounded-md bg-background/90 text-foreground text-[11px] font-mono font-semibold border border-border">
                            {course.duration || "4 Weeks"}
                          </span>
                        </div>
                        {isEnrolled && (
                          <div className="absolute bottom-3 left-3">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-emerald-600 text-white">
                              <CheckCircle size={12} weight="fill" />
                              <span>Enrolled</span>
                            </span>
                          </div>
                        )}
                      </Link>

                      <div className="p-5 space-y-4">
                        {/* Institute + Code */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <TenantLogo
                              tenant={
                                course.institution || {
                                  name: course.institution?.name,
                                  slug: course.institution?.slug,
                                }
                              }
                              size="xs"
                            />
                            <span className="text-xs font-bold text-foreground truncate">
                              {course.institution?.name || "Partner Institute"}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono font-bold text-primary bg-primary/10 px-2 py-0.5 rounded shrink-0">
                            {course.code}
                          </span>
                        </div>

                        {/* Title */}
                        <Link href={`/courses/${course.id}`} className="block group">
                          <h3 className="font-heading text-lg font-bold text-foreground group-hover:text-primary transition-colors leading-snug line-clamp-2">
                            {course.title}
                          </h3>
                        </Link>

                        {/* Outcomes / Program Highlights */}
                        <ul className="space-y-1.5 text-xs text-muted-foreground">
                          <li className="flex items-center gap-2">
                            <Check size={14} weight="bold" className="text-primary shrink-0" />
                            <span>Live Google Meet + HD recorded lessons</span>
                          </li>
                          <li className="flex items-center gap-2">
                            <Check size={14} weight="bold" className="text-primary shrink-0" />
                            <span>Quizzes, PDF assignments &amp; feedback</span>
                          </li>
                          <li className="flex items-center gap-2">
                            <Check size={14} weight="bold" className="text-primary shrink-0" />
                            <span>
                              Mentor: <strong className="text-foreground">{course.teacher?.name || "Faculty Lead"}</strong> ·{" "}
                              {course.credits || 3} Credits
                            </span>
                          </li>
                        </ul>
                      </div>
                    </div>

                    {/* Strong Conversion Footer */}
                    <div className="px-5 pb-5 pt-3 border-t border-border/60 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                          <CalendarBlank size={14} className="text-primary" />
                          <span>Open Cohort</span>
                        </span>
                        <span className="font-mono font-bold text-emerald-700">
                          Instant Access
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isEnrolled ? (
                          <Link href={`/dashboard/courses/${course.id}/learn`} className="flex-1">
                            <Button className="w-full font-bold text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer">
                              <span>Continue Learning</span>
                              <ArrowRight size={13} weight="bold" />
                            </Button>
                          </Link>
                        ) : (
                          <Link href={`/courses/${course.id}?enroll=true`} className="flex-1">
                            <Button className="w-full font-bold text-xs gap-1.5 cursor-pointer">
                              <span>Enroll in Batch</span>
                              <ArrowRight size={13} weight="bold" />
                            </Button>
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedCourseForDetail(course)}
                          className="px-3 py-2 rounded-lg border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground inline-flex items-center gap-1 cursor-pointer transition-colors"
                          title="Quick Peek Syllabus"
                        >
                          <Eye size={14} />
                          <span>Syllabus</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 4. HOW EVERY COHORT WORKS */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 mt-16">
          <div className="rounded-2xl border border-border bg-card p-6 sm:p-10 space-y-6">
            <div className="max-w-2xl space-y-1.5">
              <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold">
                Student Experience
              </p>
              <h2 className="font-heading text-2xl sm:text-3xl font-bold text-foreground">
                How every EducationOS program runs
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="p-5 rounded-xl bg-background border border-border space-y-2">
                <span className="font-mono text-xs font-bold text-primary">01 · LIVE CLASSES</span>
                <h3 className="font-heading font-bold text-base text-foreground">
                  Interactive Mentor Sessions
                </h3>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Join scheduled Google Meet classes directly from your dashboard 10 minutes before start.
                </p>
              </div>
              <div className="p-5 rounded-xl bg-background border border-border space-y-2">
                <span className="font-mono text-xs font-bold text-primary">02 · REPLAYS &amp; QUIZZES</span>
                <h3 className="font-heading font-bold text-base text-foreground">
                  HD Recordings &amp; Checkpoints
                </h3>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Rewatch lessons in 360p–1080p anytime and test your understanding with auto-graded quizzes.
                </p>
              </div>
              <div className="p-5 rounded-xl bg-background border border-border space-y-2">
                <span className="font-mono text-xs font-bold text-primary">03 · PROJECTS</span>
                <h3 className="font-heading font-bold text-base text-foreground">
                  Rubric Feedback &amp; Completion
                </h3>
                <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                  Submit PDF assignments, get detailed instructor rubric scores, and track course completion.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 5. PARTNER ACADEMIES DIRECTORY */}
        {institutions.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 mt-12 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-heading text-xl font-bold text-foreground">
                Partner Institutes &amp; Academies
              </h2>
              <span className="text-xs text-muted-foreground">
                Open an institute&apos;s dedicated campus portal
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {institutions.map((inst) => (
                <Link
                  key={inst.id}
                  href={inst.slug ? `/t/${inst.slug}/courses` : `/courses?institution=${inst.id}`}
                  className="p-4 rounded-xl border border-border bg-card hover:border-primary/40 flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TenantLogo tenant={inst} size="xs" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">{inst.name}</p>
                      <p className="text-[11px] font-mono text-muted-foreground">
                        {inst.courseCount || 1} programs
                      </p>
                    </div>
                  </div>
                  <ArrowRight size={14} weight="bold" className="text-primary shrink-0" />
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>

      <SiteFooter />

      {/* QUICK PEEK SYLLABUS MODAL */}
      {selectedCourseForDetail && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-md"
        >
          <div className="relative w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden p-6 sm:p-8 space-y-6 max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              aria-label="Close modal"
              onClick={() => setSelectedCourseForDetail(null)}
              className="absolute top-5 right-5 h-8 w-8 rounded-full bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
            >
              <X size={16} />
            </button>

            <div className="space-y-2 pr-8">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold text-primary px-2 py-0.5 rounded bg-primary/10">
                  {selectedCourseForDetail.code}
                </span>
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-muted text-muted-foreground">
                  {selectedCourseForDetail.duration || "4 Weeks"}
                </span>
              </div>
              <h2 className="font-heading text-2xl font-bold text-foreground tracking-tight">
                {selectedCourseForDetail.title}
              </h2>
              <p className="text-xs text-muted-foreground">
                Offered by <strong>{selectedCourseForDetail.institution?.name || "Institute"}</strong>
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 p-3.5 rounded-2xl bg-secondary/40 border border-border">
              <div>
                <span className="text-[10px] font-bold text-muted-foreground uppercase">
                  Duration
                </span>
                <span className="text-xs sm:text-sm font-bold text-foreground block">
                  {selectedCourseForDetail.duration || "4 Weeks"}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-muted-foreground uppercase">
                  Credits
                </span>
                <span className="text-xs sm:text-sm font-bold text-foreground block">
                  {selectedCourseForDetail.credits || 3} Credits
                </span>
              </div>
              <div>
                <span className="text-[10px] font-bold text-muted-foreground uppercase">
                  Mentor
                </span>
                <span className="text-xs sm:text-sm font-bold text-foreground block truncate">
                  {selectedCourseForDetail.teacher?.name || "Faculty Lead"}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Program Overview
              </h4>
              <p className="text-xs sm:text-sm text-foreground/90 leading-relaxed">
                {selectedCourseForDetail.description ||
                  selectedCourseForDetail.shortDescription ||
                  "Comprehensive academic syllabus and guided lectures covering core competencies, practical projects, and exam checkpoints."}
              </p>
            </div>

            <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Certificate size={16} weight="bold" className="text-emerald-600" />
                <span>Instant cohort access upon enrollment</span>
              </div>

              <div className="flex items-center gap-2.5">
                <Link
                  href={`/courses/${selectedCourseForDetail.id}`}
                  className="px-4 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-colors"
                >
                  Full Syllabus
                </Link>
                <Link href={`/courses/${selectedCourseForDetail.id}?enroll=true`}>
                  <Button className="font-bold text-xs gap-1.5 cursor-pointer">
                    <span>Enroll in Batch</span>
                    <ArrowRight size={14} />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CoursesCatalogPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[100dvh] bg-background">
          <div className="flex items-center gap-3 text-muted-foreground font-bold">
            <ArrowsClockwise size={20} className="animate-spin text-primary" />
            <span>Loading Programs...</span>
          </div>
        </div>
      }
    >
      <CoursesCatalogContent />
    </Suspense>
  );
}
