"use client";

import React, { useEffect } from "react";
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
  SignOut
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

  const isLoginPage = pathname === "/admin/login";
  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  useEffect(() => {
    if (isLoginPage || loading) return;
    if (!user || !isPlatformAdmin) {
      router.replace("/admin/login");
    }
  }, [isLoginPage, loading, user, isPlatformAdmin, router]);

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
    <div className="min-h-[100dvh] flex bg-background text-foreground">
      <aside className="w-64 border-r border-border bg-card flex flex-col justify-between p-4 shrink-0">
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <div className="h-9 w-9 rounded-xl bg-primary text-primary-foreground flex items-center justify-center">
              <ShieldCheck size={20} weight="bold" />
            </div>
            <div>
              <p className="font-heading font-extrabold text-sm">EducationOS</p>
              <p className="text-[11px] font-mono text-primary font-bold">PLATFORM ADMIN</p>
            </div>
          </div>

          <nav className="space-y-1">
            {ADMIN_NAV.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold transition-colors ${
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
          <Button type="button" variant="outline" size="sm" onClick={handleSignOut} className="w-full justify-start gap-2 text-xs cursor-pointer">
            <SignOut size={14} />
            <span>Sign Out</span>
          </Button>
        </div>
      </aside>

      <main className="flex-1 p-6 sm:p-8 overflow-y-auto max-w-7xl">{children}</main>
    </div>
  );
}
