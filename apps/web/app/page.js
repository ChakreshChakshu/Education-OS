"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import PublicNavbar from "@/components/public/public-navbar";
import InteractiveProductShowcase from "@/components/public/interactive-product-showcase";
import InteractiveSpotlightBento from "@/components/interactive-spotlight-bento";
import AppleCardsCarouselDemo from "@/components/apple-cards-carousel-demo";
import CoreArchitectureMarquee from "@/components/core-architecture-marquee";
import ComparisonSection from "@/components/comparison-section";
import RapidOnboardingTimeline from "@/components/rapid-onboarding-timeline";
import SiteFooter from "@/components/site-footer";
import { Button } from "@/components/ui/button";
import SpecularButton from "@/components/ui/specular-button";
import { ParallaxComponent } from "@/components/ui/parallax-scrolling";
import {
  ArrowRight,
  BookOpen,
  Buildings,
  VideoCamera,
  Broadcast,
  Exam,
  UsersThree,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const LAUNCH_STEPS = [
  {
    step: "01",
    title: "Create Your Campus",
    detail:
      "Pick your institute name, get your own public course page, and invite your instructors by email.",
  },
  {
    step: "02",
    title: "Add Lessons & Videos",
    detail:
      "Upload recorded lectures (auto-converted for smooth playback), add reading notes, quizzes, and PDF assignments.",
  },
  {
    step: "03",
    title: "Enroll Students & Go Live",
    detail:
      "Group students into batches, connect Google Calendar (Gmail or Workspace), and run live Google Meet classes.",
  },
];

/**
 * B2B Client (Institutes & Educators) Homepage at `/`.
 */
export default function Home() {
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    if (typeof window !== "undefined") {
      document.documentElement.classList.remove("dark");
    }
  }, []);

  return (
    <div className="min-h-[100dvh] flex flex-col bg-background text-foreground font-sans selection:bg-primary/20">
      <PublicNavbar />

      <main className="flex-1">
        {/* 1. Original Parallax Hero Section */}
        <ParallaxComponent
          badge="Complete Privacy Across Campuses & Colleges"
          title="The Operating System for"
          subtitle="Modern Higher Education"
        >
          <p className="mt-5 text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto leading-relaxed font-normal">
            A unified multi-tenant platform for autonomous campus branches, buffer-free HD lecture streaming, and crash-proof exam submissions.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3.5 w-full sm:w-auto">
            <Link href="/courses" className="w-full sm:w-auto">
              <Button size="lg" className="w-full sm:w-auto text-sm sm:text-base font-bold px-7 h-12 rounded-xl gap-2 shadow-lg shadow-primary/25 hover:shadow-primary/40 transition-all cursor-pointer">
                <BookOpen size={18} weight="bold" />
                <span>Browse Course Catalog</span>
                <ArrowRight size={16} weight="bold" />
              </Button>
            </Link>
            <Link href="/register" className="w-full sm:w-auto">
              <SpecularButton
                size="md"
                radius={12}
                tint="#5b12ed"
                tintOpacity={0.08}
                textColor="currentColor"
                lineColor="#5b12ed"
                baseColor="#8f707d"
                thickness={1.4}
                className="w-full sm:w-auto text-sm sm:text-base font-bold px-7 h-12 border border-border/70 hover:border-primary/50 transition-all cursor-pointer"
              >
                <span>Register Institution</span>
                <ArrowRight size={16} weight="bold" />
              </SpecularButton>
            </Link>
          </div>

          <div className="mt-10 pt-6 border-t border-border/50 max-w-3xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-3 text-left">
            <div className="p-3.5 rounded-2xl bg-card/80 backdrop-blur-md border border-border shadow-2xs hover:border-primary/40 transition-colors">
              <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider block">Privacy</span>
              <span className="text-sm font-bold text-foreground mt-0.5 block">100% Private</span>
              <span className="text-xs text-muted-foreground">Campus data isolated</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-card/80 backdrop-blur-md border border-border shadow-2xs hover:border-primary/40 transition-colors">
              <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider block">Reliability</span>
              <span className="text-sm font-bold text-foreground mt-0.5 block">99.99% Uptime</span>
              <span className="text-xs text-muted-foreground">Zero finals crashes</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-card/80 backdrop-blur-md border border-border shadow-2xs hover:border-primary/40 transition-colors">
              <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider block">Streaming</span>
              <span className="text-sm font-bold text-foreground mt-0.5 block">Buffer-Free</span>
              <span className="text-xs text-muted-foreground">Smooth HD lectures</span>
            </div>
            <div className="p-3.5 rounded-2xl bg-card/80 backdrop-blur-md border border-border shadow-2xs hover:border-primary/40 transition-colors">
              <span className="text-[10px] font-mono text-muted-foreground uppercase font-bold tracking-wider block">Setup</span>
              <span className="text-sm font-bold text-foreground mt-0.5 block">Self-Service</span>
              <span className="text-xs text-muted-foreground">Instant branch launch</span>
            </div>
          </div>
        </ParallaxComponent>

        {/* 2. Interactive Workspace Preview */}
        <section className="border-t border-border py-14 lg:py-18 bg-background">
          <div className="max-w-6xl mx-auto px-6 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold">
                  Try the Dashboard
                </p>
                <h2 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
                  See how your teachers and students work every day.
                </h2>
                <p className="text-sm text-muted-foreground">
                  Click through the tabs below to preview course building, live Google Meet batches, student lists, and analytics.
                </p>
              </div>
              <Link
                href="/features"
                className="text-sm font-semibold text-primary hover:underline inline-flex items-center gap-1.5 shrink-0"
              >
                <span>See all features</span>
                <ArrowRight size={14} weight="bold" />
              </Link>
            </div>
            <InteractiveProductShowcase />
          </div>
        </section>

        {/* 3. Interactive Spotlight Bento */}
        <InteractiveSpotlightBento />

        {/* 4. Apple Cards Carousel (Swipe & Click Deep Dive) */}
        <section className="border-t border-border bg-card/30">
          <AppleCardsCarouselDemo />
        </section>

        {/* 5. Core Capabilities Bento (2 + 3 Simple Overview) */}
        <section className="border-t border-border bg-background py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold">
                Built for Teaching
              </p>
              <h2 className="font-heading text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
                Simple for teachers. Smooth for students.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-6 gap-5">
              <div className="md:col-span-3 rounded-2xl border border-border bg-card p-6 sm:p-7 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Buildings size={20} weight="duotone" />
                </div>
                <h3 className="font-heading text-xl font-bold text-foreground">
                  Your Own Public Course Page
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Share one clean link with prospective students so they can browse your programs, check schedules, and enroll directly.
                </p>
              </div>

              <div className="md:col-span-3 rounded-2xl border border-border bg-card p-6 sm:p-7 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <VideoCamera size={20} weight="duotone" />
                </div>
                <h3 className="font-heading text-xl font-bold text-foreground">
                  Protected Video Lectures
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Upload recordings once and let students stream in 360p, 720p, or 1080p based on their internet speed.
                </p>
              </div>

              <div className="md:col-span-2 rounded-2xl border border-border bg-card p-6 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Broadcast size={20} weight="duotone" />
                </div>
                <h3 className="font-heading text-lg font-bold text-foreground">
                  Live Google Meet Classes
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Works with personal Gmail or Google Workspace. Join links open 10 minutes before class starts.
                </p>
              </div>

              <div className="md:col-span-2 rounded-2xl border border-border bg-card p-6 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <Exam size={20} weight="duotone" />
                </div>
                <h3 className="font-heading text-lg font-bold text-foreground">
                  Auto-Graded Quizzes & PDFs
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  MCQs grade themselves right away, and teachers can score PDF assignments with clear rubrics.
                </p>
              </div>

              <div className="md:col-span-2 rounded-2xl border border-border bg-card p-6 space-y-3">
                <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                  <UsersThree size={20} weight="duotone" />
                </div>
                <h3 className="font-heading text-lg font-bold text-foreground">
                  Invite Your Faculty Team
                </h3>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  Add instructors by email so each teacher manages their own classes and cohorts safely.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 6. 3D Tilted Core Architecture Marquee */}
        <section id="features" className="border-t border-border overflow-hidden">
          <CoreArchitectureMarquee />
        </section>

        {/* 7. Why Consolidate Comparison */}
        <ComparisonSection />

        {/* 8. Interactive 3-Step Launch Sequence */}
        <section className="border-t border-border py-16 lg:py-20 bg-card/30">
          <div className="max-w-6xl mx-auto px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold">
                How to Start
              </p>
              <h2 className="font-heading text-3xl font-bold tracking-tight text-foreground">
                Go live with your first batch in 3 simple steps.
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 space-y-3">
                {LAUNCH_STEPS.map((item, idx) => {
                  const isActive = activeStep === idx;
                  return (
                    <button
                      key={item.step}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setActiveStep(idx)}
                      className={cn(
                        "w-full text-left p-5 rounded-xl border transition-colors cursor-pointer flex items-start gap-4",
                        isActive
                          ? "border-primary bg-primary/8"
                          : "border-border bg-card hover:bg-muted/40"
                      )}
                    >
                      <span
                        className={cn(
                          "font-mono text-xs font-bold px-2.5 py-1 rounded-md shrink-0",
                          isActive
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        )}
                      >
                        {item.step}
                      </span>
                      <span className="font-heading font-bold text-base text-foreground">
                        {item.title}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-7 rounded-2xl border border-border bg-card p-8 space-y-4">
                <span className="text-xs font-mono uppercase tracking-wider text-primary font-semibold">
                  Step {LAUNCH_STEPS[activeStep].step}
                </span>
                <h3 className="font-heading text-2xl font-bold text-foreground">
                  {LAUNCH_STEPS[activeStep].title}
                </h3>
                <p className="text-base text-muted-foreground leading-relaxed">
                  {LAUNCH_STEPS[activeStep].detail}
                </p>
                <div className="pt-2">
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
                  >
                    <span>Start Step 01 now</span>
                    <ArrowRight size={14} weight="bold" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 9. Rapid Onboarding Delivery Timeline */}
        <RapidOnboardingTimeline />

        {/* 10. Bottom CTA */}
        <section className="border-t border-border py-16 lg:py-20 bg-card/40">
          <div className="max-w-4xl mx-auto px-6 text-center space-y-6">
            <h2 className="font-heading text-3xl sm:text-4xl font-bold tracking-tight text-foreground">
              Ready to launch your institute online?
            </h2>
            <p className="text-base text-muted-foreground max-w-xl mx-auto">
              Start free with your first cohort or book a quick walkthrough with our team.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3.5">
              <Link
                href="/register"
                className="px-6 py-3.5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm sm:text-base font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <span>Start Your Institute</span>
                <ArrowRight size={16} weight="bold" />
              </Link>
              <Link
                href="/contact"
                className="px-6 py-3.5 rounded-xl border border-border bg-card hover:bg-muted text-sm sm:text-base font-semibold text-foreground transition-colors"
              >
                Book a Demo
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
