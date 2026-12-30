"use client";

import React, { useState } from "react";
import Link from "next/link";
import PublicNavbar from "@/components/public/public-navbar";
import SiteFooter from "@/components/site-footer";
import {
  EnvelopeSimple,
  Buildings,
  CheckCircle,
  ArrowRight,
  WarningCircle,
} from "@phosphor-icons/react";

export default function ContactPage() {
  const [form, setForm] = useState({
    instituteName: "",
    workEmail: "",
    role: "Founder / Director",
    learnerCount: "50-500",
    message: "",
  });
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e) => {
    e.preventDefault();
    setError("");
    if (!form.instituteName.trim() || !form.workEmail.trim()) {
      setError("Please enter your institute name and work email.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.workEmail.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    setSubmitted(true);
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-background text-foreground font-sans">
      <PublicNavbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-14 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Column */}
          <div className="lg:col-span-5 space-y-6">
            <p className="text-xs font-mono uppercase tracking-widest text-primary font-semibold">
              Contact & Institutional Onboarding
            </p>
            <h1 className="font-heading text-4xl font-bold tracking-tight text-foreground leading-[1.1]">
              Book a walkthrough or launch your campus directly.
            </h1>
            <p className="text-base text-muted-foreground leading-relaxed">
              Need multi-branch setup, custom domain mapping, or migration help from scattered tools?
              Send us your cohort details and our onboarding team will respond within one business
              day.
            </p>

            <div className="rounded-2xl border border-border bg-card p-6 space-y-4">
              <div className="flex items-start gap-3">
                <Buildings size={20} weight="duotone" className="text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-foreground">Self-Serve Launch</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Want to start right now without waiting for a call? Provision your institute
                    portal immediately.
                  </p>
                  <Link
                    href="/register"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary mt-2 hover:underline"
                  >
                    <span>Register Institution</span>
                    <ArrowRight size={13} weight="bold" />
                  </Link>
                </div>
              </div>

              <div className="pt-4 border-t border-border flex items-start gap-3">
                <EnvelopeSimple size={20} weight="duotone" className="text-primary shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-foreground">Direct Email</p>
                  <p className="text-xs font-mono text-muted-foreground mt-0.5">
                    contact@educationos.edu
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Form */}
          <div className="lg:col-span-7 rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-xs">
            {submitted ? (
              <div className="py-10 text-center space-y-4">
                <div className="h-12 w-12 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center mx-auto">
                  <CheckCircle size={26} weight="fill" />
                </div>
                <h2 className="font-heading text-2xl font-bold text-foreground">
                  Inquiry Received
                </h2>
                <p className="text-sm text-muted-foreground max-w-md mx-auto">
                  Thank you, <strong className="text-foreground">{form.instituteName}</strong>. We
                  logged your onboarding request for{" "}
                  <strong className="text-foreground">{form.workEmail}</strong>.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSubmitted(false);
                      setForm({
                        instituteName: "",
                        workEmail: "",
                        role: "Founder / Director",
                        learnerCount: "50-500",
                        message: "",
                      });
                    }}
                    className="px-4 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
                  >
                    Send Another Inquiry
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5" noValidate>
                <h2 className="font-heading text-xl font-bold text-foreground">
                  Request a Demo or Custom Plan
                </h2>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-destructive/30 bg-destructive/10 text-destructive px-4 py-3 text-xs sm:text-sm flex items-center gap-2"
                  >
                    <WarningCircle size={17} weight="bold" className="shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="instituteName" className="text-xs font-semibold text-foreground">
                      Institute / Organization Name *
                    </label>
                    <input
                      id="instituteName"
                      type="text"
                      required
                      value={form.instituteName}
                      onChange={(e) => setForm({ ...form, instituteName: e.target.value })}
                      placeholder="e.g. Apex Coding Academy"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="workEmail" className="text-xs font-semibold text-foreground">
                      Work Email *
                    </label>
                    <input
                      id="workEmail"
                      type="email"
                      required
                      value={form.workEmail}
                      onChange={(e) => setForm({ ...form, workEmail: e.target.value })}
                      placeholder="director@academy.edu"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="role" className="text-xs font-semibold text-foreground">
                      Your Role
                    </label>
                    <select
                      id="role"
                      value={form.role}
                      onChange={(e) => setForm({ ...form, role: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                    >
                      <option>Founder / Director</option>
                      <option>Academic Dean / Coordinator</option>
                      <option>Lead Instructor</option>
                      <option>IT / Operations</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="learnerCount" className="text-xs font-semibold text-foreground">
                      Active Learners
                    </label>
                    <select
                      id="learnerCount"
                      value={form.learnerCount}
                      onChange={(e) => setForm({ ...form, learnerCount: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                    >
                      <option value="Under 50">Under 50</option>
                      <option value="50-500">50 – 500</option>
                      <option value="500-2000">500 – 2,000</option>
                      <option value="2000+">2,000+ (Multi-Branch)</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="message" className="text-xs font-semibold text-foreground">
                    What would you like to migrate or launch?
                  </label>
                  <textarea
                    id="message"
                    rows={4}
                    value={form.message}
                    onChange={(e) => setForm({ ...form, message: e.target.value })}
                    placeholder="Tell us about your courses, live class cadence, or multi-branch needs..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-border bg-background text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-none"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>Submit Request</span>
                  <ArrowRight size={15} weight="bold" />
                </button>
              </form>
            )}
          </div>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
