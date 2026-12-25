"use client";

import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function DashboardError({ error, reset }) {
  return (
    <div className="p-6 max-w-xl mx-auto">
      <div className="rounded-2xl border border-destructive/30 bg-card p-6 space-y-4 shadow-sm">
        <div className="space-y-1">
          <p className="text-xs font-mono uppercase tracking-wider text-destructive">Workspace Error</p>
          <h2 className="text-lg font-bold text-foreground">Could not render this dashboard section</h2>
          <p className="text-sm text-muted-foreground">
            {error?.message || "An unexpected error occurred while loading workspace data."}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button type="button" size="sm" onClick={() => reset?.()} className="cursor-pointer">
            Retry
          </Button>
          <Button asChild size="sm" variant="outline">
            <Link href="/dashboard">Back to Overview</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
