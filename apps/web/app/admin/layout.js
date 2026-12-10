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
  ArrowLeft
} from "@phosphor-icons/react";

const ADMIN_NAV = [
  { name: "Overview", href: "/admin", icon: SquaresFour },
  { name: "Tenants", href: "/admin/tenants", icon: Buildings },
  { name: "Users", href: "/admin/users", icon: Users },
  { name: "Queues & Jobs", href: "/admin/jobs", icon: Queue }
];

export default function PlatformAdminLayout({ children }) {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const isPlatformAdmin = Boolean(user?.isPlatformAdmin);

  useEffect(() => {
    if (!loading && !user) {
      router.replace(`/login?redirect=${encodeURIComponent(pathname || "/admin")}`);
    } else if (!loading && user && !isPlatformAdmin) {
      router.replace("/dashboard");
    }
  }, [loading, user, isPlatformAdmin, pathname, router]);

  if (loading || !user || !isPlatformAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-sm text-muted-foreground">
        Verifying platform operator access...
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-background text-foreground">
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

        <Button asChild variant="outline" size="sm" className="w-full justify-start gap-2 text-xs">
          <Link href="/dashboard">
            <ArrowLeft size={14} />
            <span>Back to Dashboard</span>
          </Link>
        </Button>
      </aside>

      <main className="flex-1 p-6 sm:p-8 overflow-y-auto max-w-7xl">{children}</main>
    </div>
  );
}
