"use client";

import React from "react";
import { useAuth } from "@/providers/auth-context";
import { Badge } from "@/components/ui/badge";
import { AnnouncementsSection } from "@/components/announcements/announcements-section";
import { Megaphone } from "@phosphor-icons/react";

export default function AnnouncementsPage() {
  const { activeTenant } = useAuth();

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="bg-card p-5 sm:p-6 md:p-8 rounded-2xl border border-border shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Badge variant="outline" className="gap-1.5 text-xs font-mono font-bold border-primary/40 text-primary bg-primary/5">
                <Megaphone size={13} weight="bold" />
                Communications
              </Badge>
              {activeTenant?.name && (
                <Badge variant="secondary" className="text-xs font-semibold">
                  {activeTenant.name}
                </Badge>
              )}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground pt-1">
              Announcements
            </h1>
            <p className="text-sm text-muted-foreground font-medium max-w-2xl">
              Campus-wide updates, course notices, and batch cohort announcements in one place.
            </p>
          </div>
        </div>
      </div>

      <AnnouncementsSection />
    </div>
  );
}
