"use client";

import React from "react";
import Link from "next/link";
import PublicNavbar from "@/components/public/public-navbar";
import FeatureWorkflowExplorer from "@/components/public/feature-workflow-explorer";
import SiteFooter from "@/components/site-footer";
import { ArrowRight } from "@phosphor-icons/react";

export default function FeaturesPage() {
  return (
    <div className="min-h-[100dvh] flex flex-col bg-background text-foreground font-sans">
      <PublicNavbar />

      <main className="flex-1">
        {/* Editorial Header */}
        <section className="max-w-7xl mx-auto px-6 pt-14 pb-10 border-b border-border/70">
          <div className="max-w-3xl space-y-4">
            <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold">
              Platform Capabilities
            </p>
            <h1 className="font-heading text-4xl sm:text-5xl font-bold tracking-tight text-foreground leading-[1.08]">
              Every module an institute needs, built as one unified system.
            </h1>
            <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
              Explore how EducationOS handles adaptive HLS video, Google Meet batch classes,
              auto-graded assessments, and multi-instructor permissions without stitching five tools
              together.
            </p>
          </div>
        </section>

        {/* Interactive Explorer */}
        <section className="max-w-7xl mx-auto px-6 py-12">
          <FeatureWorkflowExplorer />
        </section>

        {/* Bottom CTA */}
        <section className="max-w-7xl mx-auto px-6 pb-20">
          <div className="rounded-2xl border border-border bg-card p-8 sm:p-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <h2 className="font-heading text-2xl sm:text-3xl font-bold text-foreground">
                Ready to see your own campus live?
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground">
                Provision your institute workspace in minutes and publish your first course today.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link
                href="/register"
                className="px-5 py-3 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <span>Start Your Institute</span>
                <ArrowRight size={15} weight="bold" />
              </Link>
              <Link
                href="/pricing"
                className="px-5 py-3 rounded-xl border border-border bg-background hover:bg-muted text-sm font-semibold text-foreground transition-colors"
              >
                View Pricing
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
