"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, CaretDown, ArrowRight } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

const PLANS = [
  {
    id: "starter",
    name: "Starter",
    tagline: "For solo educators & early-stage batches testing digital delivery.",
    monthlyPrice: 0,
    annualPrice: 0,
    maxLearners: 50,
    cta: "Start Free Campus",
    href: "/register?plan=starter",
    features: [
      "Up to 50 active learners",
      "Up to 3 published courses",
      "Branded /t/[slug]/courses portal",
      "Auto-graded MCQ quizzes & PDF assignments",
      "Google Meet + Calendar sync",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    tagline: "For growing coaching institutes and cohort academies.",
    monthlyPrice: 79,
    annualPrice: 63,
    maxLearners: 1000,
    popular: true,
    cta: "Launch Growth Plan",
    href: "/register?plan=growth",
    features: [
      "Up to 1,000 active learners",
      "Unlimited courses & cohort batches",
      "Private adaptive HLS video (360p/720p/1080p)",
      "Multi-instructor RBAC team invites",
      "Real-time cohort & completion analytics",
    ],
  },
  {
    id: "institution",
    name: "Institution",
    tagline: "For multi-branch colleges, universities & large training orgs.",
    monthlyPrice: null,
    annualPrice: null,
    maxLearners: 5000,
    cta: "Contact Sales",
    href: "/contact?plan=institution",
    features: [
      "Unlimited learners & multi-branch campuses",
      "Dedicated media transcode & storage quotas",
      "Custom domain & institutional onboarding",
      "Rubric grading & department-level isolation",
      "Priority SLA & dedicated architecture review",
    ],
  },
];

const FAQS = [
  {
    q: "Do instructors need Google Workspace to host live classes?",
    a: "No. EducationOS supports both Google Workspace accounts and standard personal Gmail accounts for Google Calendar and Meet scheduling.",
  },
  {
    q: "Can students browse courses before creating an account?",
    a: "Yes. Every institute gets a public storefront at /t/your-slug/courses plus listing on the /courses discovery hub.",
  },
  {
    q: "How does video protection work?",
    a: "Uploaded lecture videos are transcoded into adaptive HLS streams (360p, 720p, 1080p) and served only to authenticated, enrolled users within your tenant.",
  },
  {
    q: "Can we upgrade from Starter as our student count grows?",
    a: "Yes. Your courses, batches, and student records stay intact as you scale from 50 learners to multi-branch campuses.",
  },
];

/**
 * Interactive pricing calculator, billing toggle, and FAQ accordion for /pricing.
 */
export default function PricingInteractive() {
  const [annual, setAnnual] = useState(true);
  const [learnerEstimate, setLearnerEstimate] = useState(250);
  const [openFaq, setOpenFaq] = useState(0);

  const recommendedPlanId =
    learnerEstimate <= 50 ? "starter" : learnerEstimate <= 1000 ? "growth" : "institution";

  return (
    <div className="space-y-14">
      {/* Billing Toggle + Cohort Size Estimator */}
      <div className="rounded-2xl border border-border bg-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-3">
          <button
            type="button"
            aria-pressed={!annual}
            onClick={() => setAnnual(false)}
            className={cn(
              "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer",
              !annual ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
            )}
          >
            Monthly
          </button>
          <button
            type="button"
            aria-pressed={annual}
            onClick={() => setAnnual(true)}
            className={cn(
              "px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-2",
              annual ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
            )}
          >
            <span>Annual</span>
            <span
              className={cn(
                "px-2 py-0.5 rounded-md text-[11px] font-mono",
                annual ? "bg-primary-foreground/20 text-primary-foreground" : "bg-primary/10 text-primary"
              )}
            >
              Save 20%
            </span>
          </button>
        </div>

        <div className="flex-1 max-w-md space-y-1.5">
          <div className="flex items-center justify-between text-xs sm:text-sm">
            <label htmlFor="learner-slider" className="font-semibold text-foreground">
              Estimated Active Learners
            </label>
            <span className="font-mono font-bold text-primary">
              {learnerEstimate.toLocaleString()} students
            </span>
          </div>
          <input
            id="learner-slider"
            type="range"
            min={25}
            max={3000}
            step={25}
            value={learnerEstimate}
            onChange={(e) => setLearnerEstimate(Number(e.target.value))}
            className="w-full accent-primary cursor-pointer"
          />
          <p className="text-xs text-muted-foreground">
            Recommended tier:{" "}
            <strong className="text-foreground capitalize">{recommendedPlanId}</strong>
          </p>
        </div>
      </div>

      {/* Pricing Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {PLANS.map((plan) => {
          const isRecommended = recommendedPlanId === plan.id;
          const displayPrice = annual ? plan.annualPrice : plan.monthlyPrice;

          return (
            <div
              key={plan.id}
              className={cn(
                "rounded-2xl border p-6 sm:p-8 flex flex-col justify-between transition-all bg-card",
                isRecommended
                  ? "border-primary ring-2 ring-primary/15 shadow-sm"
                  : "border-border"
              )}
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-heading text-xl font-bold text-foreground">{plan.name}</h2>
                  {isRecommended && (
                    <span className="px-2.5 py-1 rounded-lg bg-primary/10 text-primary text-xs font-semibold">
                      Best Fit
                    </span>
                  )}
                </div>

                <p className="text-sm text-muted-foreground min-h-[40px]">{plan.tagline}</p>

                <div className="pt-2 border-t border-border">
                  {displayPrice === null ? (
                    <div className="font-heading text-3xl font-bold text-foreground">Custom</div>
                  ) : (
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-heading text-4xl font-bold text-foreground">
                        ${displayPrice}
                      </span>
                      <span className="text-xs text-muted-foreground font-mono">/ month</span>
                    </div>
                  )}
                </div>

                <ul className="space-y-2.5 pt-2">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5 text-sm text-foreground">
                      <Check size={16} weight="bold" className="text-primary shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-8">
                <Link
                  href={plan.href}
                  className={cn(
                    "w-full py-3 px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors",
                    isRecommended
                      ? "bg-primary text-primary-foreground hover:bg-primary/90"
                      : "border border-border bg-background hover:bg-muted text-foreground"
                  )}
                >
                  <span>{plan.cta}</span>
                  <ArrowRight size={15} weight="bold" />
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      {/* FAQ Accordion */}
      <div className="max-w-3xl mx-auto space-y-4">
        <h3 className="font-heading text-2xl font-bold text-foreground text-center">
          Frequently Asked Questions
        </h3>
        <div className="divide-y divide-border rounded-2xl border border-border bg-card overflow-hidden">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                  className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-muted/40 transition-colors cursor-pointer"
                >
                  <span className="font-semibold text-sm sm:text-base text-foreground">{item.q}</span>
                  <CaretDown
                    size={16}
                    weight="bold"
                    className={cn(
                      "text-muted-foreground shrink-0 transition-transform duration-200",
                      isOpen && "rotate-180"
                    )}
                  />
                </button>
                {isOpen && (
                  <div className="px-6 pb-4 text-sm text-muted-foreground leading-relaxed">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
