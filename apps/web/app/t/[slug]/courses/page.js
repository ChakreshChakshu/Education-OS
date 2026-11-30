"use client";

import React, { useState, useEffect, useMemo, use } from "react";
import Link from "next/link";
import { useAuth, applyTenantTheme } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { resolveCourseThumbnail, handleCourseImageError } from "@/lib/course-media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { TenantLogo } from "@/components/ui/tenant-logo";
import {
  GraduationCap,
  Buildings,
  Clock,
  Sparkle,
  Users,
  CheckCircle,
  ArrowRight,
  ArrowLeft,
  MagnifyingGlass,
  X,
  BookOpen,
  ChalkboardTeacher,
  Globe,
  Sliders,
  Laptop,
  Eye,
  ShieldCheck,
  Plus,
  ArrowsClockwise,
  WarningCircle,
  MapPin,
  EnvelopeSimple,
  ShareNetwork,
  Check,
  CreditCard,
  LockSimple,
  User,
  Star
} from "@phosphor-icons/react";

const LEVEL_CONFIG = {
  ALL_LEVELS: { label: "All Levels", color: "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/30" },
  BEGINNER: { label: "Beginner", color: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30" },
  INTERMEDIATE: { label: "Intermediate", color: "bg-sky-500/10 text-sky-700 dark:text-sky-400 border-sky-500/30" },
  ADVANCED: { label: "Advanced", color: "bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/30" }
};

export default function TenantCourseWebsitePage({ params }) {
  const resolvedParams = use(params);
  const tenantSlug = resolvedParams.slug;

  const { user } = useAuth();

  const [tenant, setTenant] = useState(null);
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isNotFound, setIsNotFound] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Search & Filters
  const [search, setSearch] = useState("");
  const [selectedLevel, setSelectedLevel] = useState("ALL");
  const [sortBy, setSortBy] = useState("featured");
  const [enrolledMap, setEnrolledMap] = useState({});


  useEffect(() => {
    if (typeof window !== "undefined") {
      document.documentElement.classList.remove("dark");
    }
  }, []);

  // Initial Load: Check if institution is actually registered & load courses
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

        // Apply this tenant's custom brand color palette dynamically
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
    const studentUserId = user?.id || user?.userId;
    setEnrolledMap({});
    if (!studentUserId || !tenant?.id) return;
    let current = true;
    ApiClient.getEnrollments({ studentUserId, tenantId: tenant.id, status: "ACTIVE" }).then((response) => {
      if (!current || !response.success) return;
      setEnrolledMap(Object.fromEntries(response.data.map((entry) => [entry.courseId, { isEnrolled: true }])));
    });
    return () => { current = false; };
  }, [tenant?.id, user]);

  // Filter & Sort Courses
  const filteredCourses = useMemo(() => {
    return courses
      .filter((course) => {
        const matchesSearch =
          !search ||
          course.title?.toLowerCase().includes(search.toLowerCase()) ||
          course.code?.toLowerCase().includes(search.toLowerCase()) ||
          course.teacher?.name?.toLowerCase().includes(search.toLowerCase());

        const matchesLevel = selectedLevel === "ALL" || course.level === selectedLevel;

        return matchesSearch && matchesLevel;
      })
      .sort((a, b) => {
        if (sortBy === "credits-desc") return (b.credits || 0) - (a.credits || 0);
        if (sortBy === "popular") return (b.enrolledCount || 0) - (a.enrolledCount || 0);
        if (sortBy === "newest") return (b.year || 2026) - (a.year || 2026);
        return 0; // featured default
      });
  }, [courses, search, selectedLevel, sortBy]);

  const handleShare = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary animate-pulse">
          <Buildings size={28} weight="duotone" />
        </div>
        <div className="text-center space-y-1">
          <p className="text-sm font-bold text-foreground">Resolving Campus Workspace...</p>
          <p className="text-xs font-mono text-muted-foreground">/t/{tenantSlug}/courses</p>
        </div>
      </div>
    );
  }

  // ----------------------------------------------------
  // 2. UNREGISTERED INSTITUTION (404 NOT FOUND) STATE
  // ----------------------------------------------------
  if (isNotFound || !tenant) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col justify-between selection:bg-primary/20">
        {/* Top Header */}
        <header className="border-b border-border bg-card/80 backdrop-blur-md sticky top-0 z-30">
          <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
            <Link href="/courses" className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-extrabold shadow-xs">
                <GraduationCap size={20} weight="bold" />
              </div>
              <span className="font-extrabold text-base tracking-tight text-foreground">
                Education<span className="text-primary">OS</span>
              </span>
            </Link>

            <div className="flex items-center gap-3">
              <Link href="/courses">
                <Button variant="ghost" size="sm" className="font-bold text-xs gap-1.5 cursor-pointer">
                  <Globe size={14} />
                  <span>Browse All Institutions</span>
                </Button>
              </Link>
              <Link href="/register">
                <Button size="sm" className="font-bold text-xs gap-1.5 shadow-xs cursor-pointer">
                  <Plus size={14} weight="bold" />
                  <span>Register Institution</span>
                </Button>
              </Link>
            </div>
          </div>
        </header>

        {/* 404 Hero Section */}
        <main className="flex-1 max-w-2xl mx-auto px-6 py-20 flex flex-col items-center justify-center text-center space-y-6">
          <div className="h-20 w-20 rounded-3xl bg-destructive/10 text-destructive flex items-center justify-center border border-destructive/20 shadow-lg animate-in fade-in">
            <Buildings size={40} weight="duotone" />
          </div>

          <div className="space-y-2">
            <Badge variant="outline" className="text-xs font-bold text-destructive border-destructive/30">
              404 • Unregistered Institution
            </Badge>
            <h1 className="text-3xl sm:text-4xl font-black text-foreground tracking-tight">
              Institution Not Registered
            </h1>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-lg mx-auto">
              There is no registered academic campus or institution associated with the domain{" "}
              <code className="px-2 py-0.5 rounded bg-muted font-mono font-bold text-foreground text-xs">
                /t/{tenantSlug}
              </code>.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-card border border-border text-left w-full space-y-2 text-xs text-muted-foreground shadow-xs">
            <div className="flex items-center gap-2 font-bold text-foreground">
              <WarningCircle size={16} className="text-amber-500" />
              <span>Looking for this institution's courses?</span>
            </div>
            <p className="leading-relaxed">
              If you represent this institution, you can claim this workspace and publish your academic course catalog in minutes. Otherwise, you can browse verified partner institutions on the Education-OS global catalog.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2 w-full justify-center">
            <Link href={`/register?slug=${encodeURIComponent(tenantSlug)}`} className="w-full sm:w-auto">
              <Button size="lg" className="w-full sm:w-auto font-bold text-xs sm:text-sm gap-2 h-11 px-6 shadow-md cursor-pointer">
                <Plus size={16} weight="bold" />
                <span>Register "{tenantSlug}" Institution</span>
              </Button>
            </Link>

            <Link href="/courses" className="w-full sm:w-auto">
              <Button variant="outline" size="lg" className="w-full sm:w-auto font-bold text-xs sm:text-sm gap-2 h-11 px-6 cursor-pointer">
                <Globe size={16} />
                <span>Explore Verified Institutions</span>
              </Button>
            </Link>
          </div>
        </main>

        {/* Footer */}
        <footer className="border-t border-border bg-card/40 py-6 px-6 text-center text-xs text-muted-foreground">
          <p>© 2026 Education-OS • Multi-Tenant Universal Academic Architecture</p>
        </footer>
      </div>
    );
  }

  // ----------------------------------------------------
  // 3. REGISTERED INSTITUTION COURSE WEBSITE
  // ----------------------------------------------------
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

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col justify-between selection:bg-primary/20">
      
      {/* PUBLIC TOP NAVBAR (Clean & neutral - no logged-in user profile) */}
      <header className="border-b border-border bg-card/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          
          {/* Institutional Identity */}
          <div className="flex items-center gap-3">
            <TenantLogo tenant={tenant} size="md" showBadge />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-extrabold text-sm sm:text-base tracking-tight text-foreground line-clamp-1">
                  {tenantName}
                </h2>
                <Badge variant="outline" className="hidden sm:inline-flex text-[10px] font-bold text-primary border-primary/30">
                  Verified Campus
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground font-mono flex items-center gap-1.5">
                <span>{tenantBranch}</span>
                <span>•</span>
                <span className="text-emerald-500 font-bold">Official Campus Portal</span>
              </p>
            </div>
          </div>

          {/* Public Navigation Controls */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleShare}
              className="p-2 sm:px-3 sm:py-1.5 text-xs font-bold rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Copy shareable course website link"
            >
              {copiedLink ? (
                <>
                  <Check size={14} className="text-emerald-500" weight="bold" />
                  <span className="hidden sm:inline text-emerald-500">Link Copied!</span>
                </>
              ) : (
                <>
                  <ShareNetwork size={14} weight="bold" />
                  <span className="hidden sm:inline">Share Portal</span>
                </>
              )}
            </button>

            <Link href="/courses">
              <Button variant="ghost" size="sm" className="hidden md:inline-flex text-xs font-semibold gap-1 text-muted-foreground hover:text-foreground cursor-pointer">
                <Globe size={14} />
                <span>Global Catalog</span>
              </Button>
            </Link>

            <Link href="/login">
              <Button variant="outline" size="sm" className="text-xs font-bold cursor-pointer">
                Sign In
              </Button>
            </Link>

            <Link href="/register">
              <Button size="sm" className="hidden sm:inline-flex text-xs font-bold gap-1 cursor-pointer shadow-xs">
                <Plus size={13} weight="bold" />
                <span>Register Institute</span>
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* TENANT BRANDED HERO SECTION */}
      <section className="relative overflow-hidden pt-12 pb-16 border-b border-border bg-gradient-to-b from-primary/10 via-card/50 to-background">
        <div
          className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[320px] blur-[140px] rounded-full pointer-events-none -z-10 opacity-30"
          style={{ backgroundColor: brandColor }}
        />

        <div className="max-w-6xl mx-auto px-4 sm:px-6 text-center space-y-5">
          {/* Institutional Badge */}
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-primary/10 border border-primary/25 text-primary text-xs font-bold shadow-xs">
            <ShieldCheck size={16} weight="bold" />
            <span>Accredited Academic Course Portal • {tenantName}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-foreground max-w-4xl mx-auto leading-tight">
            Academic Curriculums & <br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary via-indigo-400 to-sky-400">
              Degree Courses at {tenantName}
            </span>
          </h1>

          <p className="text-sm sm:text-base text-muted-foreground max-w-2xl mx-auto leading-relaxed">
            {tenant.description ||
              `Official course offerings, syllabus modules, and verified transcript credits published directly by ${tenantName}. Enroll with student credentials to start learning instantly in the LMS.`}
          </p>

          {/* Institutional Metrics Strip */}
          <div className="pt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-3xl mx-auto text-left">
            <div className="p-3.5 rounded-2xl bg-card border border-border shadow-xs">
              <span className="text-xs font-bold text-muted-foreground block">Campus Branch</span>
              <span className="text-sm sm:text-base font-extrabold text-foreground truncate block">{tenantBranch}</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-card border border-border shadow-xs">
              <span className="text-xs font-bold text-muted-foreground block">Available Programs</span>
              <span className="text-sm sm:text-base font-extrabold text-primary">{courses.length} Programs</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-card border border-border shadow-xs">
              <span className="text-xs font-bold text-muted-foreground block">Accreditation</span>
              <span className="text-sm sm:text-base font-extrabold text-foreground">Official Credits</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-card border border-border shadow-xs">
              <span className="text-xs font-bold text-muted-foreground block">LMS Access</span>
              <span className="text-sm sm:text-base font-extrabold text-emerald-500">Instant Enrollment</span>
            </div>
          </div>
        </div>
      </section>

      {/* CATALOG & COURSE LISTING */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-20 flex-1">
        
        {/* CONTROLS BAR: SEARCH, LEVEL & SORT */}
        <div className="p-4 sm:p-5 rounded-3xl bg-card border border-border shadow-sm mb-10 flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1">
            <MagnifyingGlass size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search courses by title, code, or professor at ${tenantName}...`}
              className="pl-10 pr-9 h-11 bg-background rounded-xl border-border text-xs sm:text-sm"
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value)}
              className="h-11 px-3.5 rounded-xl bg-background border border-border text-xs font-bold text-foreground cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              <option value="ALL">All Levels</option>
              <option value="BEGINNER">Beginner</option>
              <option value="INTERMEDIATE">Intermediate</option>
              <option value="ADVANCED">Advanced</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="h-11 px-3.5 rounded-xl bg-background border border-border text-xs font-bold text-foreground cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              <option value="featured">Featured Offerings</option>
              <option value="credits-desc">Credits (Highest)</option>
              <option value="popular">Most Enrolled</option>
              <option value="newest">Recently Added</option>
            </select>
          </div>
        </div>

        {/* EMPTY STATE: WHEN NO COURSES ARE PUBLISHED YET */}
        {filteredCourses.length === 0 ? (
          <div className="text-center py-20 px-6 bg-card rounded-3xl border border-border space-y-5 max-w-2xl mx-auto shadow-sm">
            <div
              className="h-16 w-16 mx-auto rounded-2xl flex items-center justify-center text-white font-bold shadow-md"
              style={{ backgroundColor: brandColor }}
            >
              <BookOpen size={32} weight="duotone" />
            </div>

            <div className="space-y-1.5">
              <Badge variant="outline" className="text-xs font-bold text-primary border-primary/30">
                Workspace Provisioned
              </Badge>
              <h3 className="text-2xl font-black text-foreground">
                No Courses Published Yet
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground max-w-md mx-auto leading-relaxed">
                Welcome to <strong>{tenantName}</strong>’s official academic portal. The department faculty is currently finalizing the course syllabi and modular lesson streams.
              </p>
            </div>

            <div className="pt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link href="/dashboard/courses">
                <Button className="font-bold text-xs gap-1.5 cursor-pointer shadow-md">
                  <Plus size={14} weight="bold" />
                  <span>Publish Courses in LMS</span>
                </Button>
              </Link>
              <Link href="/courses">
                <Button variant="outline" className="text-xs font-bold cursor-pointer">
                  <span>Browse All Institutions</span>
                </Button>
              </Link>
            </div>
          </div>
        ) : (
          /* COURSE CARDS GRID */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCourses.map((course) => {
              const levelInfo = LEVEL_CONFIG[course.level] || LEVEL_CONFIG.ALL_LEVELS;
              const isEnrolled = !!enrolledMap[course.id]?.isEnrolled;

              return (
                <Card
                  key={course.id}
                  className="overflow-hidden flex flex-col justify-between rounded-3xl border-border hover:border-primary/50 hover:shadow-xl transition-all duration-300 group bg-card hover:-translate-y-1"
                >
                  <div>
                    {/* CARD THUMBNAIL (Links to Detail Page) */}
                    <Link
                      href={`/courses/${course.id}`}
                      className="block relative h-48 w-full overflow-hidden bg-muted/60 border-b border-border cursor-pointer group/thumb"
                    >
                      <img
                        src={resolveCourseThumbnail(course)}
                        alt={course.title}
                        onError={(e) => handleCourseImageError(e, course)}
                        className="w-full h-full object-cover group-hover/thumb:scale-105 transition-transform duration-500"
                      />

                      {/* Badges: Level & Credits */}
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border backdrop-blur-md ${levelInfo.color}`}>
                          {levelInfo.label}
                        </span>
                      </div>

                      <div className="absolute top-3 right-3 flex items-center gap-1.5">
                        <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-background/80 backdrop-blur-md text-foreground border border-border shadow-xs flex items-center gap-1">
                          <Sparkle size={12} weight="fill" className="text-amber-400" />
                          <span>{course.credits || 3} Credits</span>
                        </span>
                      </div>
                    </Link>

                    {/* CARD CONTENT */}
                    <div className="p-5 sm:p-6 space-y-4">
                      
                      {/* 1. Offering Institution */}
                      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-3">
                        <div className="flex items-center gap-2 min-w-0">
                          <TenantLogo tenant={course.institution || tenant} size="xs" />
                          <span className="text-xs font-bold text-foreground truncate">
                            {course.institution?.name || tenantName}
                          </span>
                        </div>

                        <Badge variant="outline" className="text-[10px] font-mono uppercase tracking-wider shrink-0 bg-muted/50 border-border">
                          {tenantSlug}
                        </Badge>
                      </div>

                      {/* Title & Short Description */}
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-mono font-bold text-primary tracking-wider uppercase">
                          {course.code}
                        </span>
                        <h3 className="font-extrabold text-base text-foreground line-clamp-1 group-hover:text-primary transition-colors">
                          <Link href={`/courses/${course.id}`} className="hover:underline">
                            {course.title}
                          </Link>
                        </h3>
                        <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                          {course.shortDescription || course.description || "Official institutional course program."}
                        </p>
                      </div>

                      {/* 2. Duration, Credit, Teacher Info Box */}
                      <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70 space-y-2 text-xs">
                        <div className="flex items-center justify-between text-muted-foreground">
                          <span className="flex items-center gap-1.5">
                            <Clock size={14} className="text-primary" />
                            <span>Duration: <strong className="text-foreground">{course.duration || "6 Weeks"}</strong></span>
                          </span>
                          <span className="flex items-center gap-1">
                            <Sparkle size={14} className="text-amber-400" />
                            <span>Credits: <strong className="text-foreground">{course.credits || 3}</strong></span>
                          </span>
                        </div>

                        <div className="pt-1.5 border-t border-border/60 flex items-center gap-2">
                          <div className="h-6 w-6 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                            <ChalkboardTeacher size={14} weight="bold" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-[11px] font-bold text-foreground truncate block">
                              {course.teacher?.name || "Dr. Sarah Vance"}
                            </span>
                            <span className="text-[10px] text-muted-foreground truncate block">
                              {course.teacher?.title || "Department Faculty Lead"}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* CARD ACTIONS */}
                  <div className="p-5 pt-0 border-t border-border/40 mt-3 flex items-center justify-between gap-3">
                    <Link
                      href={`/courses/${course.id}`}
                      className="text-xs font-bold text-muted-foreground hover:text-foreground flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      <Eye size={14} />
                      <span>View Details</span>
                    </Link>

                    {isEnrolled ? (
                      <Link href={`/dashboard/courses/${course.id}/learn`}>
                        <Button size="sm" className="font-bold text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer shadow-xs">
                          <span>Open LMS</span>
                          <ArrowRight size={13} weight="bold" />
                        </Button>
                      </Link>
                    ) : (
                      <Button asChild size="sm" className="font-bold text-xs gap-1.5">
                        <Link href={`/courses/${course.id}`}>Course enrollment <ArrowRight size={13} /></Link>
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </main>

      {/* FOOTER */}
      <footer className="border-t border-border bg-background py-8 px-6 mt-16">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-xs text-muted-foreground">
          <div className="flex items-center gap-2.5">
            <TenantLogo tenant={tenant} size="sm" />
            <span className="font-bold text-foreground">{tenantName}</span>
            <span>• Powered by Education-OS Multi-Tenant Architecture</span>
          </div>

          <div className="flex items-center gap-5 font-medium">
            <Link href="/courses" className="hover:text-foreground transition-colors">Global Catalog</Link>
            <Link href="/login" className="hover:text-foreground transition-colors">Campus LMS</Link>
            <Link href="/register" className="hover:text-foreground transition-colors">Register Institute</Link>
          </div>

          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>Isolated Campus Schema (99.99% Uptime)</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
