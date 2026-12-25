"use client";

import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }) {
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-6 py-16">
      <div className="max-w-md w-full rounded-2xl border border-border bg-card p-8 text-center space-y-5 shadow-lg">
        <div className="space-y-2">
          <p className="text-xs font-mono uppercase tracking-wider text-destructive">Unexpected Error</p>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Something went wrong</h1>
          <p className="text-sm text-muted-foreground">
            {error?.message || "We could not load this page right now. Please try again."}
          </p>
        </div>
        <div className="flex items-center justify-center gap-3">
          <Button type="button" onClick={() => reset?.()} className="cursor-pointer">
            Try Again
          </Button>
          <Button asChild variant="outline">
            <Link href="/">Go Home</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
