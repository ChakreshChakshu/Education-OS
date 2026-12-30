"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/providers/auth-context";
import { canAccessDashboardPath } from "@/lib/dashboard-access";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { TenantLogo } from "@/components/ui/tenant-logo";
import { DashboardBreadcrumb } from "@/components/dashboard-breadcrumb";
import { MobileAppBanner } from "@/components/dashboard/mobile-app-banner";
import { CommandPalette } from "@/components/dashboard/command-palette";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuGroup
} from "@/components/ui/dropdown-menu";
import { 
  GraduationCap, 
  SquaresFour, 
  BookOpen, 
  Users,
  Buildings,
  SignOut,
  Megaphone,
  Sun,
  Moon,
  Sidebar as SidebarIcon,
  CaretUpDown,
  Plus,
  Gear,
  ArrowUpRight,
  Globe,
  Check,
  MagnifyingGlass,
  LockSimple,
  ChartLineUp,
  VideoCamera,
  FilmStrip,
  ShieldCheck,
  List,
  X
} from "@phosphor-icons/react";
import { NotificationBell } from "@/components/dashboard/notification-bell";

export default function DashboardLayout({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, activeTenant, tenants, switchTenant, loading, notEnrolledInSubdomain, logout,
    dashboardAccess, setPortalMode } = useAuth();
  const { portalMode, canManageCourses, canManageTenant } = dashboardAccess;
  const routeAllowed = canAccessDashboardPath(pathname, dashboardAccess);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMobileNavOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileNavOpen]);

  const effectiveRole = String(
    activeTenant?.role ||
      (Array.isArray(activeTenant?.roles) ? activeTenant.roles[0] : "") ||
      user?.role ||
      "STUDENT"
  ).toUpperCase();
  const isStaffUser =
    effectiveRole === "ADMIN" ||
    effectiveRole === "OWNER" ||
    effectiveRole === "SUPER_ADMIN" ||
    effectiveRole === "INSTRUCTOR" ||
    effectiveRole === "TEACHER" ||
    effectiveRole === "FACULTY";
  const staffViewLabel =
    effectiveRole === "INSTRUCTOR" || effectiveRole === "TEACHER" || effectiveRole === "FACULTY"
      ? "Instructor View"
      : "Admin View";

  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedTheme = localStorage.getItem("theme");
      if (savedTheme === "light") {
        document.documentElement.classList.remove("dark");
        setIsDark(false);
      } else {
        document.documentElement.classList.add("dark");
        setIsDark(true);
      }
    }
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      const redirectUrl = pathname ? `/login?redirect=${encodeURIComponent(pathname)}` : "/login";
      router.replace(redirectUrl);
    } else if (!loading && user?.isPlatformAdmin) {
      router.replace("/admin");
    } else if (!loading && !notEnrolledInSubdomain && !routeAllowed) {
      router.replace("/dashboard/courses");
    }
  }, [loading, user, notEnrolledInSubdomain, routeAllowed, pathname, router]);

  if (loading || !user || user.isPlatformAdmin) {
    return (
      <div className="min-h-[100dvh] bg-background flex flex-col items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
          <p className="text-xs text-muted-foreground font-mono">Verifying authorization...</p>
        </div>
      </div>
    );
  }

  // If user is visiting an institution subdomain where they are not enrolled:
  if (notEnrolledInSubdomain) {
    return (
      <div className="min-h-[100dvh] bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-6">
        <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center space-y-6 shadow-2xl">
          <div className="w-14 h-14 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
            <LockSimple size={28} weight="bold" />
          </div>
          <div className="space-y-2">
            <span className="text-xs font-mono uppercase text-amber-400">403 · Access Restricted</span>
            <h2 className="text-2xl font-bold text-white">Enrollment Required</h2>
            <p className="text-sm text-zinc-400 leading-relaxed">
              You are signed in as <strong>{user.email}</strong>, but your account is not enrolled in <strong>{notEnrolledInSubdomain}</strong>.
            </p>
          </div>
          <div className="pt-2 flex flex-col gap-2.5">
            <Link
              href="/"
              className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold text-xs transition-colors shadow-md shadow-indigo-600/20"
            >
              Browse & Enroll in Courses
            </Link>
            <button
              onClick={logout}
              className="w-full py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold text-xs transition-colors"
            >
              Sign In with Different Account
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!routeAllowed) return null;

  const toggleTheme = () => {
    if (typeof window !== "undefined") {
      const root = document.documentElement;
      if (isDark) {
        root.classList.remove("dark");
        localStorage.setItem("theme", "light");
        setIsDark(false);
      } else {
        root.classList.add("dark");
        localStorage.setItem("theme", "dark");
        setIsDark(true);
      }
    }
  };

  const togglePortalMode = () => setPortalMode(portalMode === "ADMIN" ? "STUDENT" : "ADMIN");

  const navItems = portalMode === "STUDENT" ? [
    { name: "My Learning", href: "/dashboard", icon: GraduationCap },
    { name: "Course Catalog", href: "/dashboard/courses", icon: BookOpen },
    { name: "Settings & Profile", href: "/dashboard/settings", icon: Gear },
    ...(user?.isPlatformAdmin ? [{ name: "Platform Admin", href: "/admin", icon: ShieldCheck }] : [])
  ] : [
    { name: "Overview", href: "/dashboard", icon: SquaresFour },
    ...(canManageTenant ? [{ name: "Analytics", href: "/dashboard/analytics", icon: ChartLineUp }] : []),
    { name: "Course Manager", href: "/dashboard/courses", icon: BookOpen },
    { name: "Live Schedule", href: "/dashboard/live", icon: VideoCamera },
    { name: "Media Library", href: "/dashboard/media", icon: FilmStrip },
    ...(canManageTenant ? [{ name: "Institutions & Branches", href: "/dashboard/tenants", icon: Buildings }] : []),
    { name: "Students & Cohorts", href: "/dashboard/students", icon: Users },
    { name: canManageTenant ? "Settings & Config" : "Settings & Profile", href: "/dashboard/settings", icon: Gear },
    ...(user?.isPlatformAdmin ? [{ name: "Platform Admin", href: "/admin", icon: ShieldCheck }] : [])
  ];

  const handleLogout = () => {
    logout();
    router.push("/login");
  };

  const getBreadcrumbs = (path) => {
    if (!path || path === "/dashboard") {
      return [{ label: "Overview", href: "/dashboard" }];
    }

    const clean = path.replace(/^\/dashboard\/?/, "");
    const parts = clean.split("/").filter(Boolean);

    // If inside classroom: courses/[id]/lesson/[lessonId]
    if (parts[0] === "courses" && parts.includes("lesson")) {
      const courseId = parts[1];
      return [
        { label: "Courses", href: "/dashboard/courses" },
        { label: "Classroom", href: `/dashboard/courses/${courseId}` }
      ];
    }

    // If inside course details: courses/[id]
    if (parts[0] === "courses" && parts.length === 2) {
      return [
        { label: "Courses", href: "/dashboard/courses" },
        { label: "Course Details", href: path }
      ];
    }

    const labels = {
      courses: "Courses",
      announcements: "Announcements",
      tenants: "Institutions & Branches",
      students: "Students & Cohorts",
      settings: "Settings & Config",
      overview: "Overview"
    };

    const crumbs = [];
    let currentPath = "/dashboard";
    for (const part of parts) {
      currentPath += `/${part}`;
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(part);
      const label = labels[part] || (isUuid ? `${part.slice(0, 8)}...` : part.replace(/[-_]/g, " "));
      crumbs.push({ label, href: currentPath });
    }

    return crumbs;
  };

  const breadcrumbs = getBreadcrumbs(pathname);

  return (
    <div className="flex h-[100dvh] bg-background overflow-hidden font-sans text-foreground">
      {/* Mobile backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-border bg-card flex flex-col transition-transform duration-200 lg:static lg:z-30 lg:translate-x-0 lg:transition-all lg:duration-300 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        } ${sidebarOpen ? "lg:w-68" : "lg:w-20"}`}
      >
        {/* Sidebar Header Branding - EducationOS Platform Anchor */}
        <div className={`p-3 border-b border-border flex items-center ${sidebarOpen ? "justify-between" : "justify-center"} gap-2`}>
          {sidebarOpen ? (
            <>
              <Link
                href="/dashboard"
                className="flex items-center gap-2.5 min-w-0 overflow-hidden group"
                title="EducationOS"
              >
                <div className="h-8 w-8 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-extrabold shadow-xs transition-transform group-hover:scale-105 shrink-0">
                  <GraduationCap size={18} weight="bold" />
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-extrabold text-sm tracking-tight text-foreground truncate">
                    Education<span className="text-primary">OS</span>
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground font-semibold shrink-0">
                    v2.4
                  </span>
                </div>
              </Link>

              <button
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-muted-foreground hover:text-foreground rounded-lg transition-colors cursor-pointer hover:bg-accent shrink-0"
              >
                <X size={18} weight="bold" />
              </button>
              <button
                onClick={() => setSidebarOpen(false)}
                className="hidden lg:flex text-muted-foreground hover:text-foreground p-1.5 rounded-lg transition-colors cursor-pointer hover:bg-accent shrink-0"
                title="Collapse sidebar"
              >
                <SidebarIcon size={18} />
              </button>
            </>
          ) : (
            <button
              onClick={() => setSidebarOpen(true)}
              className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center font-extrabold shadow-xs transition-transform hover:scale-105 cursor-pointer shrink-0"
              title="Expand sidebar • EducationOS"
            >
              <GraduationCap size={18} weight="bold" />
            </button>
          )}
        </div>

        {/* Institution Switcher with shadcn DropdownMenu */}
        <div className={`p-3 border-b border-border ${sidebarOpen ? "" : "flex justify-center"}`}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {sidebarOpen ? (
                <button
                  type="button"
                  className="w-full flex items-center justify-between p-2 rounded-xl border border-border bg-background hover:border-primary/40 hover:bg-accent/40 transition-all text-left cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TenantLogo tenant={activeTenant} size="sm" showBadge />
                    <div className="min-w-0 pr-1">
                      <p className="text-xs font-bold truncate group-hover:text-primary transition-colors text-foreground">
                        {activeTenant?.name || "Institution Workspace"}
                      </p>
                      <p className="text-[11px] text-muted-foreground truncate font-mono">
                        {activeTenant?.branch || "Main Campus"}
                      </p>
                    </div>
                  </div>
                  <CaretUpDown size={14} className="text-muted-foreground shrink-0" />
                </button>
              ) : (
                <button
                  type="button"
                  title={activeTenant?.name || "Switch Institution"}
                  className="p-1 rounded-xl hover:ring-2 hover:ring-primary/40 transition-all cursor-pointer"
                >
                  <TenantLogo tenant={activeTenant} size="sm" showBadge />
                </button>
              )}
            </DropdownMenuTrigger>

            <DropdownMenuContent className="w-64" align={sidebarOpen ? "start" : "center"}>
              <DropdownMenuLabel className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Institutional Workspaces
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                {tenants && tenants.length > 0 ? (
                  tenants.map((t) => {
                    const isActive = activeTenant?.id === t.id;
                    return (
                      <DropdownMenuItem
                        key={t.id}
                        onClick={() => switchTenant(t)}
                        className="flex items-center justify-between gap-2.5 py-2 cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <TenantLogo tenant={t} size="xs" />
                          <div className="truncate">
                            <p className="font-bold text-xs truncate text-foreground">{t.name}</p>
                            <span className="text-[10px] text-muted-foreground font-mono">{t.branch || "Campus"}</span>
                          </div>
                        </div>
                        {isActive && <Check size={14} weight="bold" className="text-primary shrink-0" />}
                      </DropdownMenuItem>
                    );
                  })
                ) : (
                  <div className="p-2 text-xs text-muted-foreground">Default Workspace Active</div>
                )}
              </DropdownMenuGroup>
              {canManageTenant && portalMode === "ADMIN" && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/dashboard/tenants" className="flex items-center gap-2 py-2 text-xs font-bold text-primary cursor-pointer">
                      <Plus size={14} weight="bold" />
                      <span>Manage Institutions</span>
                    </Link>
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-sm transition-all ${
                  active
                    ? "bg-primary text-primary-foreground shadow-xs font-bold"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground font-semibold"
                }`}
              >
                <Icon size={20} weight={active ? "bold" : "regular"} />
                {sidebarOpen && <span>{item.name}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Mobile Companion App Card */}
        {sidebarOpen && <MobileAppBanner />}

        {/* Sidebar Footer User Badge with DropdownMenu */}
        <div className="p-3 border-t border-border">
          {sidebarOpen ? (
            <div className="flex items-center justify-between p-2 rounded-xl bg-muted/30 border border-border">
              <div className="flex items-center gap-2.5 overflow-hidden">
                <Avatar className="h-8 w-8 border border-border">
                  <AvatarFallback className="bg-primary/20 text-primary font-bold text-xs">
                    {user?.name ? user.name.charAt(0) : "A"}
                  </AvatarFallback>
                </Avatar>
                <div className="truncate">
                  <p className="text-sm font-bold truncate leading-tight">{user?.name || "Administrator"}</p>
                  <p className="text-xs text-muted-foreground truncate font-mono">{user?.email}</p>
                </div>
              </div>

              <button
                onClick={handleLogout}
                title="Sign Out"
                className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors cursor-pointer"
              >
                <SignOut size={16} weight="bold" />
              </button>
            </div>
          ) : (
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="w-full flex justify-center p-2 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-xl transition-colors cursor-pointer"
            >
              <SignOut size={18} />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Top Navbar */}
        <header className="h-16 border-b border-border bg-card/80 backdrop-blur-md px-3 sm:px-6 flex items-center justify-between gap-2 shrink-0 z-20">
          <div className="flex items-center gap-2 sm:gap-4 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center text-foreground hover:bg-accent rounded-xl transition-colors cursor-pointer shrink-0"
            >
              <List size={22} weight="bold" />
            </button>
            <div className="min-w-0 truncate">
              <DashboardBreadcrumb tenant={activeTenant} pathname={pathname} />
            </div>

            {/* Global Command Palette Trigger Button */}
            <button
              onClick={() => setCommandPaletteOpen(true)}
              className="hidden md:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border/80 bg-background hover:bg-muted/60 text-muted-foreground hover:text-foreground text-xs font-medium transition-all shadow-2xs cursor-pointer group"
              title="Quick Search & Actions (⌘K)"
            >
              <MagnifyingGlass size={14} className="text-muted-foreground group-hover:text-primary transition-colors" />
              <span>Search or jump to...</span>
              <kbd className="inline-flex items-center font-mono text-[10px] bg-muted px-1.5 py-0.5 rounded border border-border font-semibold text-muted-foreground">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {/* Mobile Command Palette Button */}
            <button
              onClick={() => setCommandPaletteOpen(true)}
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center p-2 text-muted-foreground hover:text-foreground rounded-xl border border-border hover:bg-accent transition-colors cursor-pointer bg-card shadow-2xs"
              title="Quick Search & Actions (⌘K)"
            >
              <MagnifyingGlass size={18} />
            </button>
            {/* Direct Link to Tenant's Public Course Website */}
            <Link
              href={`/t/${activeTenant?.slug || 'apex-main'}/courses`}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-xl border border-border bg-card text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors shadow-2xs"
              title="Preview this institution's public course website"
            >
              <Buildings size={14} className="text-primary" weight="bold" />
              <span>Public Portal</span>
              <ArrowUpRight size={13} weight="bold" />
            </Link>
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.href + idx}>
                  <span className="text-muted-foreground/40 font-mono">/</span>
                  {isLast ? (
                    <span className="text-sm font-extrabold capitalize text-foreground tracking-tight">
                      {crumb.label}
                    </span>
                  ) : (
                    <Link
                      href={crumb.href}
                      className="font-medium text-muted-foreground hover:text-foreground capitalize transition-colors"
                    >
                      {crumb.label}
                    </Link>
                  )}
                </React.Fragment>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            {/* Student Portal / Staff Mode Switcher - Only available to instructors & administrators */}
            {isStaffUser && (
              <Button
                variant="outline"
                size="sm"
                onClick={togglePortalMode}
                className="text-xs font-bold gap-1.5 h-8.5 px-3 border-border hover:border-primary/50 transition-colors cursor-pointer"
              >
                {portalMode === "ADMIN" ? (
                  <>
                    <GraduationCap size={16} weight="bold" className="text-primary" />
                    <span className="hidden sm:inline">Student View</span>
                  </>
                ) : (
                  <>
                    <SquaresFour size={16} weight="bold" className="text-primary" />
                    <span className="hidden sm:inline">{staffViewLabel}</span>
                  </>
                )}
              </Button>
            )}

            <Badge variant="outline" className="hidden xl:inline-flex text-[11px] gap-1.5 py-1 px-3 font-mono font-bold border-border">
              <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Neon Cloud Live</span>
            </Badge>

            {/* Dark / Light Theme Toggle Button */}
            <button
              onClick={toggleTheme}
              title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
              className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-2 text-muted-foreground hover:text-foreground rounded-xl border border-border hover:bg-accent transition-colors cursor-pointer flex items-center justify-center bg-card shadow-2xs"
            >
              {isDark ? <Sun size={18} className="text-amber-400" /> : <Moon size={18} className="text-slate-700" />}
            </button>

            <button className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 p-2 text-muted-foreground hover:text-foreground rounded-xl border border-border hover:bg-accent transition-colors cursor-pointer flex items-center justify-center bg-card shadow-2xs">
              <Bell size={18} />
            </button>
            <NotificationBell />
          </div>
        </header>

        {/* Dynamic Page Component */}
        <main className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6 md:p-8 space-y-6 bg-background">
          <React.Fragment key={activeTenant?.id ?? "no-workspace"}>{children}</React.Fragment>
        </main>
      </div>

      {/* Global Command Palette Dialog */}
      <CommandPalette
        key={`${activeTenant?.id ?? "no-workspace"}:${portalMode}`}
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
      />
    </div>
  );
}
