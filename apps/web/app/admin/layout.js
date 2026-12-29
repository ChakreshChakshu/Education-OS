"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/providers/auth-context";
import { Button } from "@/components/ui/button";
import {
  ShieldCheck,
  Buildings,
  Users,
  Queue,
  SquaresFour,
  SignOut,
  List,
  X
} from "@phosphor-icons/react";

const ADMIN_NAV = [
  { name: "Overview", href: "/admin", icon: SquaresFour },
  { name: "Tenants", href: "/admin/tenants", icon: Buildings },
  { name: "Users", href: "/admin/users", icon: Users },
  { name: "Queues & Jobs", href: "/admin/jobs", icon: Queue }
];

export default function PlatformAdminLayout({ children }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const isLoginPage = pathname === "/admin/login";
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  useEffect(() => {
    if (isLoginPage || loading) return;
    if (!user || !isPlatformAdmin) {
      router.replace("/admin/login");
    }
  }, [isLoginPage, loading, user, isPlatformAdmin, router]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMobileNavOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileNavOpen]);

  if (isLoginPage) {
    return <>{children}</>;
  }

  if (loading || !user || !isPlatformAdmin) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-background text-sm text-muted-foreground">
        Verifying platform operator access...
      </div>
    );
  }

  const handleSignOut = () => {
    logout();
    router.replace("/admin/login");
  };

  return (
    <div className="min-h-[100dvh] flex flex-col md:flex-row bg-background text-foreground">
      {/* Mobile top bar */}
      <header className="md:hidden sticky top-0 z-30 h-14 border-b border-border bg-card/90 backdrop-blur-md px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open admin navigation"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-foreground hover:bg-muted/60 cursor-pointer shrink-0"
          >
            <List size={22} weight="bold" />
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-7 w-7 rounded-lg bg-primary text-primary-foreground flex items-center justify-center shrink-0">
              <ShieldCheck size={16} weight="bold" />
            </div>
            <span className="font-heading font-extrabold text-sm truncate">Platform Admin</span>
          </div>
        </div>
      </header>

      {/* Mobile backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 md:hidden"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar (desktop fixed rail, mobile slide-over drawer) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-border bg-card flex flex-col justify-between p-4 shrink-0 transition-transform duration-200 md:static md:w-64 md:max-w-none md:translate-x-0 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2 px-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0">
                <ShieldCheck size={20} weight="bold" />
              </div>
              <div className="min-w-0">
                <p className="font-heading font-extrabold text-sm truncate">EducationOS</p>
                <p className="text-[11px] font-mono text-primary font-bold">PLATFORM ADMIN</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close admin navigation"
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 cursor-pointer shrink-0"
            >
              <X size={18} weight="bold" />
            </button>
          </div>

          <nav className="space-y-1">
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className={`flex items-center gap-2.5 px-3 min-h-[44px] py-2.5 rounded-xl text-xs font-bold transition-colors ${
                    active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
                  }`}
                >
                  <Icon size={16} weight="bold" />
                  <span>{item.name}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 border-t border-border/70 pt-3">
          <p className="text-[11px] font-mono text-muted-foreground truncate px-1">{user.email}</p>
          <Button type="button" variant="outline" size="sm" onClick={handleSignOut} className="w-full justify-start gap-2 text-xs min-h-[40px] md:min-h-0 cursor-pointer">
            <SignOut size={14} />
            <span>Sign Out</span>
          </Button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 overflow-y-auto max-w-7xl w-full">{children}</main>
    </div>
  );
}
