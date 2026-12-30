"use client";

import React from "react";
import PublicNavbar from "@/components/public/public-navbar";
import PricingInteractive from "@/components/public/pricing-interactive";
import SiteFooter from "@/components/site-footer";

export default function PricingPage() {
  return (
    <div className="min-h-[100dvh] flex flex-col bg-background text-foreground font-sans">
      <PublicNavbar />

      <main className="flex-1">
        <section className="max-w-7xl mx-auto px-6 pt-14 pb-10 border-b border-border/70">
          <div className="max-w-3xl space-y-4">
            <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold">
              Transparent Pricing
            </p>
            <h1 className="font-heading text-4xl sm:text-5xl font-bold tracking-tight text-foreground leading-[1.08]">
              Start free with your first batch. Scale when your campus grows.
            </h1>
            <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
              No per-instructor surprise fees or revenue cuts on your student enrollments. Use the
              slider to find the right tier for your cohort size.
            </p>
          </div>
        </section>

        <section className="max-w-7xl mx-auto px-6 py-12 pb-20">
          <PricingInteractive />
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
