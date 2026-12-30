"use client";

import React, { useState, useEffect, useMemo, useRef, use } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import { useAuth, applyTenantTheme } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { resolveCourseThumbnail, handleCourseImageError } from "@/lib/course-media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { TenantLogo } from "@/components/ui/tenant-logo";
import {
  GraduationCap,
  Buildings,
  Clock,
  Users,
  ArrowRight,
  ArrowUpRight,
  MagnifyingGlass,
  X,
  BookOpen,
  ChalkboardTeacher,
  Globe,
  Plus,
  WarningCircle,
  ShareNetwork,
  Check,
  SquaresFour,
  ListBullets,
  SlidersHorizontal,
  PlayCircle,
  Sparkle
} from "@phosphor-icons/react";

const LEVEL_FILTERS = [
  { id: "ALL", label: "All Programs" },
  { id: "BEGINNER", label: "Beginner" },
  { id: "INTERMEDIATE", label: "Intermediate" },
  { id: "ADVANCED", label: "Advanced" }
];

const LEVEL_META = {
  ALL_LEVELS: { label: "All Levels", tone: "bg-zinc-900/75 text-white border-white/15" },
  BEGINNER: { label: "Beginner", tone: "bg-emerald-950/80 text-emerald-200 border-emerald-400/30" },
  INTERMEDIATE: { label: "Intermediate", tone: "bg-sky-950/80 text-sky-200 border-sky-400/30" },
  ADVANCED: { label: "Advanced", tone: "bg-amber-950/80 text-amber-200 border-amber-400/30" }
};

export default function TenantCourseWebsitePage({ params }) {
  const resolvedParams = use(params);
  const tenantSlug = resolvedParams.slug;
  const searchInputRef = useRef(null);

  const { user, tenants, loading: authLoading } = useAuth();

  const [tenant, setTenant] = useState(null);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isNotFound, setIsNotFound] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Interactive Controls
  const [search, setSearch] = useState("");
  const [selectedLevel, setSelectedLevel] = useState("ALL");
  const [sortBy, setSortBy] = useState("featured");
  const [viewMode, setViewMode] = useState("grid");
  const [previewCourse, setPreviewCourse] = useState(null);
  const [enrolledMap, setEnrolledMap] = useState({});

  useEffect(() => {
    if (typeof window !== "undefined") {
      document.documentElement.classList.remove("dark");
    }
  }, []);

  // Keyboard shortcut '/' to focus search, 'Escape' to close preview
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT" && document.activeElement?.tagName !== "TEXTAREA") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        setPreviewCourse(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    async function loadTenantData() {
      setLoading(true);
      setIsNotFound(false);
      try {
        const tenantResponse = await ApiClient.getPublicTenantBySlug(tenantSlug);
        const loadedTenant = tenantResponse.success ? tenantResponse.data : null;
        if (!loadedTenant) {
          setTenant(null);
          setIsNotFound(true);
          setLoading(false);
          return;
        }

        setTenant(loadedTenant);
        setIsNotFound(false);

        const brandColor =
          loadedTenant.settings?.branding?.primaryColor ||
          loadedTenant.settings?.primaryColor ||
          loadedTenant.primaryColor ||
          "#5b12ed";
        applyTenantTheme(brandColor);

        const coursesResponse = await ApiClient.getPublicCourses({ tenantSlug });
        setCourses(coursesResponse.success && Array.isArray(coursesResponse.data) ? coursesResponse.data : []);
      } catch (err) {
        console.error("Failed to load tenant course catalog:", err);
        setIsNotFound(true);
      } finally {
        setLoading(false);
      }
    }

    loadTenantData();
  }, [tenantSlug]);

  useEffect(() => {
    if (authLoading) return;
    const studentUserId = user?.id || user?.userId;
    setEnrolledMap({});
    if (!studentUserId || !tenant?.id || !tenants.some((t) => t.id === tenant.id)) return;
    let current = true;
    ApiClient.getEnrollments({ studentUserId, tenantId: tenant.id, status: "ACTIVE" }).then((response) => {
      if (!current || !response.success) return;
      setEnrolledMap(Object.fromEntries(response.data.map((entry) => [entry.courseId, { isEnrolled: true }])));
    });
    return () => { current = false; };
  }, [tenant?.id, user, tenants, authLoading]);

  const levelCounts = useMemo(() => {
    const counts = { ALL: courses.length, BEGINNER: 0, INTERMEDIATE: 0, ADVANCED: 0 };
    for (const c of courses) {
      if (c.level && Object.hasOwn(counts, c.level)) counts[c.level] += 1;
    }
    return counts;
  }, [courses]);

  const filteredCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return courses
      .filter((course) => {
        const matchesSearch =
          !q ||
          course.title?.toLowerCase().includes(q) ||
          course.code?.toLowerCase().includes(q) ||
          course.shortDescription?.toLowerCase().includes(q) ||
          course.teacher?.name?.toLowerCase().includes(q);
        const matchesLevel = selectedLevel === "ALL" || course.level === selectedLevel;
        return matchesSearch && matchesLevel;
      })
      .sort((a, b) => {
        if (sortBy === "credits-desc") return (b.credits || 0) - (a.credits || 0);
        if (sortBy === "popular") return (b.enrolledCount || 0) - (a.enrolledCount || 0);
        if (sortBy === "newest") return (b.year || 2026) - (a.year || 2026);
        return 0;
      });
  }, [courses, search, selectedLevel, sortBy]);

  const featuredCourse = useMemo(() => {
    if (!courses.length) return null;
    return [...courses].sort((a, b) => (b.enrolledCount || 0) - (a.enrolledCount || 0))[0];
  }, [courses]);

  const handleShare = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-background text-foreground flex flex-col">
        <div className="h-16 border-b border-border/70 px-6 flex items-center justify-between max-w-7xl w-full mx-auto">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-muted animate-pulse" />
            <div className="space-y-1.5">
              <div className="h-3.5 w-36 rounded bg-muted animate-pulse" />
              <div className="h-2.5 w-24 rounded bg-muted/70 animate-pulse" />
            </div>
          </div>
          <div className="h-8 w-24 rounded-lg bg-muted animate-pulse" />
        </div>
        <div className="max-w-7xl w-full mx-auto px-6 py-14 space-y-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <div className="h-5 w-44 rounded-full bg-muted animate-pulse" />
              <div className="h-12 w-3/4 rounded-xl bg-muted animate-pulse" />
              <div className="h-4 w-2/3 rounded bg-muted/70 animate-pulse" />
            </div>
            <div className="lg:col-span-5 h-56 rounded-2xl bg-muted/60 animate-pulse" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-80 rounded-2xl border border-border bg-card animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (isNotFound || !tenant) {
    return (
      <div className="min-h-[100dvh] bg-background text-foreground flex flex-col justify-between selection:bg-primary/20">
        <header className="border-b border-border bg-card/80 backdrop-blur-md sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
            <Link href="/courses" className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-extrabold shadow-xs">
                <GraduationCap size={20} weight="bold" />
              </div>
              <span className="font-heading font-extrabold text-base tracking-tight text-foreground">
                Education<span className="text-primary">OS</span>
              </span>
            </Link>

            <div className="flex items-center gap-3">
              <Link href="/courses">
                <Button variant="ghost" size="sm" className="font-semibold text-xs gap-1.5 cursor-pointer">
                  <Globe size={15} />
                  <span>All Institutions</span>
                </Button>
              </Link>
              <Link href="/register">
                <Button size="sm" className="font-semibold text-xs gap-1.5 cursor-pointer">
                  <Plus size={14} weight="bold" />
                  <span>Register Institution</span>
                </Button>
              </Link>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-xl mx-auto px-6 py-20 flex flex-col items-center justify-center text-center space-y-6">
          <div className="h-16 w-16 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center border border-destructive/20">
            <Buildings size={32} weight="duotone" />
          </div>

          <div className="space-y-2.5">
            <Badge variant="outline" className="text-xs font-mono font-semibold text-destructive border-destructive/30">
              404 • Unregistered Campus
            </Badge>
            <h1 className="font-heading text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight">
              Institution Not Found
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed">
              No registered campus matches{" "}
              <code className="px-2 py-0.5 rounded bg-muted font-mono font-semibold text-foreground text-xs">
                /t/{tenantSlug}
              </code>
              .
            </p>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border text-left w-full space-y-1.5 text-xs text-muted-foreground">
            <div className="flex items-center gap-2 font-semibold text-foreground">
              <WarningCircle size={16} className="text-amber-500 shrink-0" />
              <span>Represent this institution?</span>
            </div>
            <p className="leading-relaxed">
              Claim this campus slug to publish your catalog, or browse verified partner institutions in the global catalog.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-1 w-full justify-center">
            <Link href={`/register?slug=${encodeURIComponent(tenantSlug)}`} className="w-full sm:w-auto">
              <Button size="lg" className="w-full sm:w-auto font-semibold text-xs sm:text-sm gap-2 h-11 px-6 cursor-pointer">
                <Plus size={16} weight="bold" />
                <span>Claim &ldquo;{tenantSlug}&rdquo;</span>
              </Button>
            </Link>
            <Link href="/courses" className="w-full sm:w-auto">
              <Button variant="outline" size="lg" className="w-full sm:w-auto font-semibold text-xs sm:text-sm gap-2 h-11 px-6 cursor-pointer">
                <Globe size={16} />
                <span>Global Catalog</span>
              </Button>
            </Link>
          </div>
        </main>

        <footer className="border-t border-border py-6 px-6 text-center text-xs text-muted-foreground">
          <p>© 2026 EducationOS</p>
        </footer>
      </div>
    );
  }

  const brandColor =
    tenant.settings?.branding?.primaryColor ||
    tenant.settings?.primaryColor ||
    tenant.primaryColor ||
    "#5b12ed";

  const tenantName = tenant.name || `${tenantSlug} Academy`;
  const tenantBranch =
    tenant.settings?.campus?.branchName ||
    tenant.branch ||
    "Main Campus";

  const totalCredits = courses.reduce((sum, c) => sum + (Number(c.credits) || 0), 0);

  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col justify-between selection:bg-primary/20">
      {/* NAVBAR */}
      <header className="border-b border-border/80 bg-background/85 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <TenantLogo tenant={tenant} size="md" showBadge />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-heading font-extrabold text-sm sm:text-base tracking-tight text-foreground truncate">
                  {tenantName}
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-primary/10 text-primary border border-primary/20 shrink-0">
                  {tenantBranch}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground font-mono truncate">
                /t/{tenantSlug}/courses
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleShare}
              className="h-9 px-3 text-xs font-semibold rounded-lg border border-border bg-card text-muted-foreground hover:text-foreground hover:border-foreground/25 transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Copy shareable campus catalog link"
            >
              {copiedLink ? (
                <>
                  <Check size={14} className="text-emerald-600" weight="bold" />
                  <span className="hidden sm:inline text-emerald-600">Copied</span>
                </>
              ) : (
                <>
                  <ShareNetwork size={14} weight="bold" />
                  <span className="hidden sm:inline">Share</span>
                </>
              )}
            </button>

            <Link href="/courses" className="hidden md:block">
              <Button variant="ghost" size="sm" className="h-9 text-xs font-semibold gap-1.5 text-muted-foreground hover:text-foreground cursor-pointer">
                <Globe size={15} />
                <span>All Campuses</span>
              </Button>
            </Link>

            <Link href="/login">
              <Button variant="outline" size="sm" className="h-9 text-xs font-semibold cursor-pointer">
                Sign In
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* EDITORIAL ASYMMETRIC HERO */}
      <section className="border-b border-border/80 bg-card/40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Left: Campus Identity + Real Numbers */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-7 space-y-6"
            >
              <div className="inline-flex items-center gap-2 text-xs font-mono font-semibold text-primary">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: brandColor }} />
                <span>ACADEMIC CATALOG • {tenantBranch.toUpperCase()}</span>
              </div>

              <h1 className="font-heading text-3xl sm:text-5xl font-extrabold tracking-tight text-foreground leading-[1.08]">
                Programs offered by {tenantName}
              </h1>

              <p className="text-sm sm:text-base text-muted-foreground max-w-2xl leading-relaxed">
                {tenant.description ||
                  `Explore structured syllabi, live cohorts, and self-paced modules published by ${tenantName}. Preview any curriculum below before enrolling.`}
              </p>

              {/* Grounded factual stats */}
              <div className="flex flex-wrap items-center gap-x-8 gap-y-3 pt-1 border-t border-border/70">
                <div className="pt-3">
                  <span className="text-xs text-muted-foreground block">Published Courses</span>
                  <span className="font-heading text-xl font-extrabold text-foreground tabular-nums">
                    {courses.length}
                  </span>
                </div>
                <div className="pt-3">
                  <span className="text-xs text-muted-foreground block">Total Credits</span>
                  <span className="font-heading text-xl font-extrabold text-foreground tabular-nums">
                    {totalCredits}
                  </span>
                </div>
                <div className="pt-3">
                  <span className="text-xs text-muted-foreground block">Campus</span>
                  <span className="font-heading text-xl font-extrabold text-foreground">
                    {tenantBranch}
                  </span>
                </div>
              </div>
            </motion.div>

            {/* Right: Featured Program Spotlight */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="lg:col-span-5"
            >
              {featuredCourse ? (
                <div className="group rounded-2xl border border-border bg-card overflow-hidden shadow-xs hover:border-primary/40 transition-colors">
                  <div className="relative h-44 w-full overflow-hidden bg-muted">
                    <img
                      src={resolveCourseThumbnail(featuredCourse)}
                      alt={featuredCourse.title}
                      onError={(e) => handleCourseImageError(e, featuredCourse)}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />
                    <div className="absolute top-3 left-3">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-background/90 text-foreground backdrop-blur-sm">
                        <Sparkle size={12} weight="fill" style={{ color: brandColor }} />
                        <span>Featured Program</span>
                      </span>
                    </div>
                    <div className="absolute bottom-3 left-4 right-4 text-white">
                      <p className="text-[11px] font-mono uppercase tracking-wider text-white/80">
                        {featuredCourse.code}
                      </p>
                      <h2 className="font-heading font-bold text-lg leading-snug line-clamp-1">
                        {featuredCourse.title}
                      </h2>
                    </div>
                  </div>
                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1 font-medium text-foreground">
                        <Clock size={14} className="text-primary" />
                        {featuredCourse.duration || "Self-paced"}
                      </span>
                      <span>•</span>
                      <span>{featuredCourse.credits || 3} Credits</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setPreviewCourse(featuredCourse)}
                        className="h-8 text-xs font-semibold cursor-pointer"
                      >
                        Quick Peek
                      </Button>
                      <Button asChild size="sm" className="h-8 text-xs font-semibold gap-1">
                        <Link href={`/courses/${featuredCourse.id}`}>
                          <span>Open</span>
                          <ArrowUpRight size={13} weight="bold" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-border bg-card/60 p-8 text-center space-y-2">
                  <BookOpen size={28} className="mx-auto text-muted-foreground" weight="duotone" />
                  <p className="text-sm font-semibold text-foreground">{tenantName} Catalog</p>
                  <p className="text-xs text-muted-foreground">Published programs will appear here as soon as faculty release them.</p>
                </div>
              )}
            </motion.div>
          </div>
        </div>
      </section>

      {/* CATALOG */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-8 pb-20 flex-1">
        {/* INTERACTIVE FILTER & SEARCH BAR */}
        <div className="space-y-4 mb-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Segmented Level Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              {LEVEL_FILTERS.map((lvl) => {
                const active = selectedLevel === lvl.id;
                const count = levelCounts[lvl.id] ?? 0;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => setSelectedLevel(lvl.id)}
                    className={`relative px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                      active ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground bg-card border border-border"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="active-level-pill"
                        transition={{ type: "spring", stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-xl bg-primary -z-0"
                      />
                    )}
                    <span className="relative z-10">{lvl.label}</span>
                    <span
                      className={`relative z-10 text-[10px] font-mono px-1.5 py-0.2 rounded-md ${
                        active ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search + Sort + View Mode */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <div className="relative flex-1 sm:w-64 lg:w-72">
                <MagnifyingGlass size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={searchInputRef}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter courses (press /)..."
                  className="pl-9 pr-8 h-9.5 bg-card rounded-xl border-border text-xs"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <SlidersHorizontal size={14} className="text-muted-foreground hidden sm:block" />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  aria-label="Sort courses"
                  className="h-9.5 px-3 rounded-xl bg-card border border-border text-xs font-semibold text-foreground cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/30"
                >
                  <option value="featured">Featured</option>
                  <option value="popular">Most Enrolled</option>
                  <option value="credits-desc">Highest Credits</option>
                  <option value="newest">Newest</option>
                </select>
              </div>

              <div className="flex items-center rounded-xl border border-border bg-card p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("grid")}
                  aria-label="Grid view"
                  className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                    viewMode === "grid" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <SquaresFour size={16} weight="bold" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  aria-label="List view"
                  className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                    viewMode === "list" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <ListBullets size={16} weight="bold" />
                </button>
              </div>
            </div>
          </div>

          {(search || selectedLevel !== "ALL") && (
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Showing <strong className="text-foreground">{filteredCourses.length}</strong> of {courses.length} courses
              </span>
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setSelectedLevel("ALL");
                }}
                className="font-semibold text-primary hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          )}
        </div>

        {/* EMPTY STATE */}
        {filteredCourses.length === 0 ? (
          <div className="text-center py-16 px-6 bg-card rounded-2xl border border-border space-y-4 max-w-xl mx-auto">
            <div
              className="h-12 w-12 mx-auto rounded-xl flex items-center justify-center text-white"
              style={{ backgroundColor: brandColor }}
            >
              <BookOpen size={24} weight="duotone" />
            </div>
            <div className="space-y-1">
              <h3 className="font-heading text-xl font-bold text-foreground">
                {courses.length === 0 ? "No Published Courses Yet" : "No Matching Courses"}
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto">
                {courses.length === 0
                  ? `${tenantName} has not published public courses yet.`
                  : "Try clearing your search or switching level filters."}
              </p>
            </div>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              {courses.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setSelectedLevel("ALL");
                  }}
                  className="text-xs font-semibold cursor-pointer"
                >
                  Clear Filters
                </Button>
              ) : (
                <Link href="/dashboard/courses">
                  <Button size="sm" className="font-semibold text-xs gap-1.5 cursor-pointer">
                    <Plus size={14} weight="bold" />
                    <span>Publish Courses in LMS</span>
                  </Button>
                </Link>
              )}
              <Link href="/courses">
                <Button variant="outline" size="sm" className="text-xs font-semibold cursor-pointer">
                  Browse All Institutions
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          <motion.div
            layout
            className={
              viewMode === "grid"
                ? "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
                : "flex flex-col gap-4"
            }
          >
            <AnimatePresence mode="popLayout">
              {filteredCourses.map((course, index) => {
                const levelInfo = LEVEL_META[course.level] || LEVEL_META.ALL_LEVELS;
                const isEnrolled = !!enrolledMap[course.id]?.isEnrolled;

                return (
                  <motion.article
                    key={course.id}
                    layout
                    initial={{ opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.98 }}
                    transition={{ duration: 0.24, delay: Math.min(index * 0.04, 0.2) }}
                    className={`group rounded-2xl border border-border bg-card overflow-hidden hover:border-primary/45 hover:shadow-md transition-all duration-200 ${
                      viewMode === "list"
                        ? "flex flex-col sm:flex-row items-stretch"
                        : "flex flex-col justify-between"
                    }`}
                  >
                    {/* THUMBNAIL */}
                    <Link
                      href={`/courses/${course.id}`}
                      className={`relative block overflow-hidden bg-muted shrink-0 ${
                        viewMode === "list"
                          ? "h-44 sm:h-auto sm:w-64 border-b sm:border-b-0 sm:border-r border-border"
                          : "h-46 w-full border-b border-border"
                      }`}
                    >
                      <img
                        src={resolveCourseThumbnail(course)}
                        alt={course.title}
                        onError={(e) => handleCourseImageError(e, course)}
                        className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500"
                      />
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border backdrop-blur-md ${levelInfo.tone}`}>
                          {levelInfo.label}
                        </span>
                      </div>
                      {isEnrolled && (
                        <div className="absolute top-3 right-3">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white shadow-xs">
                            Enrolled
                          </span>
                        </div>
                      )}
                    </Link>

                    {/* CONTENT */}
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground">
                          <span className="font-bold text-primary uppercase tracking-wider truncate">
                            {course.code || "COURSE"}
                          </span>
                          <span className="shrink-0">{course.credits || 3} Credits</span>
                        </div>

                        <h3 className="font-heading font-bold text-lg text-foreground leading-snug line-clamp-1 group-hover:text-primary transition-colors">
                          <Link href={`/courses/${course.id}`}>{course.title}</Link>
                        </h3>

                        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {course.shortDescription || course.description || "Structured course modules and assessments."}
                        </p>
                      </div>

                      <div className="space-y-3 pt-3 border-t border-border/70">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span className="flex items-center gap-1.5 truncate">
                            <ChalkboardTeacher size={14} className="text-primary shrink-0" />
                            <span className="truncate font-medium text-foreground">
                              {course.teacher?.name || `${tenantName} Faculty`}
                            </span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            <Clock size={13} />
                            <span>{course.duration || "Self-paced"}</span>
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewCourse(course)}
                            className="text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                          >
                            Quick Peek
                          </button>

                          {isEnrolled ? (
                            <Button asChild size="sm" className="h-8 text-xs font-semibold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
                              <Link href={`/dashboard/courses/${course.id}/learn`}>
                                <PlayCircle size={14} weight="bold" />
                                <span>Open Classroom</span>
                              </Link>
                            </Button>
                          ) : (
                            <Button asChild size="sm" className="h-8 text-xs font-semibold gap-1">
                              <Link href={`/courses/${course.id}`}>
                                <span>View & Enroll</span>
                                <ArrowRight size={13} weight="bold" />
                              </Link>
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </AnimatePresence>
          </motion.div>
        )}
      </main>

      {/* QUICK PEEK MODAL */}
      <AnimatePresence>
        {previewCourse && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setPreviewCourse(null)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.2 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg rounded-2xl border border-border bg-card overflow-hidden shadow-2xl"
            >
              <div className="relative h-48 bg-muted">
                <img
                  src={resolveCourseThumbnail(previewCourse)}
                  alt={previewCourse.title}
                  onError={(e) => handleCourseImageError(e, previewCourse)}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setPreviewCourse(null)}
                  aria-label="Close preview"
                  className="absolute top-3 right-3 h-8 w-8 rounded-full bg-black/60 text-white hover:bg-black/80 flex items-center justify-center cursor-pointer"
                >
                  <X size={16} weight="bold" />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs font-mono text-primary font-bold">
                    <span>{previewCourse.code || "COURSE"}</span>
                    <span className="text-muted-foreground">{previewCourse.credits || 3} Credits</span>
                  </div>
                  <h3 className="font-heading text-2xl font-extrabold text-foreground">
                    {previewCourse.title}
                  </h3>
                </div>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {previewCourse.description || previewCourse.shortDescription || "Structured curriculum with lessons, assessments, and progress tracking."}
                </p>
                <div className="grid grid-cols-3 gap-2.5 pt-2 text-xs">
                  <div className="p-2.5 rounded-xl bg-muted/50 border border-border/60">
                    <span className="text-muted-foreground block">Duration</span>
                    <strong className="text-foreground">{previewCourse.duration || "Self-paced"}</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-muted/50 border border-border/60">
                    <span className="text-muted-foreground block">Level</span>
                    <strong className="text-foreground">{(LEVEL_META[previewCourse.level] || LEVEL_META.ALL_LEVELS).label}</strong>
                  </div>
                  <div className="p-2.5 rounded-xl bg-muted/50 border border-border/60">
                    <span className="text-muted-foreground block">Enrolled</span>
                    <strong className="text-foreground flex items-center gap-1">
                      <Users size={13} className="text-primary" />
                      {previewCourse.enrolledCount ?? 0}
                    </strong>
                  </div>
                </div>
                <div className="pt-2 flex items-center justify-end gap-2.5">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPreviewCourse(null)} className="cursor-pointer">
                    Close
                  </Button>
                  <Button asChild size="sm" className="font-semibold gap-1.5">
                    <Link href={enrolledMap[previewCourse.id]?.isEnrolled ? `/dashboard/courses/${previewCourse.id}/learn` : `/courses/${previewCourse.id}`}>
                      <span>{enrolledMap[previewCourse.id]?.isEnrolled ? "Open Classroom" : "Go to Course Page"}</span>
                      <ArrowRight size={14} weight="bold" />
                    </Link>
                  </Button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FOOTER */}
      <footer className="border-t border-border bg-card/30 py-7 px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <TenantLogo tenant={tenant} size="sm" />
            <span className="font-semibold text-foreground">{tenantName}</span>
            <span>• {tenantBranch}</span>
          </div>
          <div className="flex items-center gap-5 font-medium">
            <Link href="/courses" className="hover:text-foreground transition-colors">Global Catalog</Link>
            <Link href="/login" className="hover:text-foreground transition-colors">Sign In</Link>
            <Link href="/register" className="hover:text-foreground transition-colors">Register Institute</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
