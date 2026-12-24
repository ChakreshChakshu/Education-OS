"use client";

import React from "react";
import PublicNavbar from "@/components/public/public-navbar";
import SolutionAudienceSwitcher from "@/components/public/solution-audience-switcher";
import SiteFooter from "@/components/site-footer";

export default function SolutionsPage() {
  return (
    <div className="min-h-[100dvh] flex flex-col bg-background text-foreground font-sans">
      <PublicNavbar />

      <main className="flex-1">
        <section className="max-w-7xl mx-auto px-6 pt-14 pb-10 border-b border-border/70">
          <div className="max-w-3xl space-y-4">
            <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold">
              Solutions by Institution
            </p>
            <h1 className="font-heading text-4xl sm:text-5xl font-bold tracking-tight text-foreground leading-[1.08]">
              Configured for how your faculty teaches and your learners study.
            </h1>
            <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
              Select your institution model below to inspect the exact workflow, bottlenecks
              eliminated, and launch checklist.
            </p>
          </div>
        </section>

        <section className="max-w-7xl mx-auto px-6 py-12 pb-20">
          <SolutionAudienceSwitcher />
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
