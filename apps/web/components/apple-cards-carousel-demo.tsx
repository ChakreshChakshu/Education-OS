"use client";

import React from "react";
import { Carousel, Card } from "@/components/ui/apple-cards-carousel";
import { Buildings, Video, FileText, ShieldCheck, CheckCircle, ArrowRight } from "@phosphor-icons/react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AppleCardsCarouselDemo() {
  const cards = data.map((card, index) => (
    <Card key={card.title} card={card} index={index} />
  ));

  return (
    <div className="w-full py-16 md:py-24">
      <div className="max-w-7xl px-6 mx-auto mb-6">
        <span className="text-xs font-mono font-bold uppercase tracking-wider text-primary bg-primary/10 border border-primary/20 px-3 py-1 rounded-lg inline-block">
          Built for Every Campus
        </span>
        <h2 className="text-2xl sm:text-4xl lg:text-5xl font-extrabold text-foreground mt-3 tracking-tight">
          One platform instead of five separate tools
        </h2>
        <p className="mt-3 text-sm sm:text-base text-muted-foreground max-w-3xl leading-relaxed">
          Manage your branches, stream private video lectures, host live classes, and protect student data in one place.
        </p>
      </div>
      <Carousel items={cards} still />
    </div>
  );
}

const ArchitectureCardDetail = ({
  icon: Icon,
  headline,
  description,
  bullets,
  badgeText
}: {
  icon: any;
  headline: string;
  description: string;
  bullets: string[];
  badgeText: string;
}) => {
  return (
    <div className="space-y-6">
      <div className="p-6 md:p-8 rounded-2xl bg-muted/40 border border-border space-y-4">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-xl bg-primary text-primary-foreground flex items-center justify-center shrink-0 shadow-sm">
            <Icon size={26} weight="bold" />
          </div>
          <div>
            <span className="text-xs font-mono font-bold text-primary uppercase">{badgeText}</span>
            <h4 className="text-xl font-bold text-foreground">{headline}</h4>
          </div>
        </div>

        <p className="text-sm md:text-base text-muted-foreground leading-relaxed">
          {description}
        </p>

        <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {bullets.map((b, i) => (
            <div key={i} className="flex items-center gap-2 p-3 rounded-xl bg-card border border-border/80 text-xs sm:text-sm font-semibold text-foreground">
              <CheckCircle size={18} weight="fill" className="text-primary shrink-0" />
              <span>{b}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 rounded-xl border border-border bg-card">
        <span className="text-xs text-muted-foreground font-mono">
          Ready out of the box for institutes, coaching centers, and universities
        </span>
        <Link href="/register">
          <Button size="sm" className="gap-2 font-bold text-xs cursor-pointer shadow-xs">
            <span>Start Your Institute</span>
            <ArrowRight size={14} weight="bold" />
          </Button>
        </Link>
      </div>
    </div>
  );
};

const data = [
  {
    category: "Your Own Brand",
    title: "Separate Portals for Every Branch",
    src: "https://images.unsplash.com/photo-1541339907198-e08756dedf3f?q=80&w=1600&auto=format&fit=crop",
    content: (
      <ArchitectureCardDetail
        icon={Buildings}
        headline="Separate Portals for Every Branch"
        description="Give each campus or academy branch its own branded storefront, custom colors, and private student list—while keeping central oversight in one dashboard."
        bullets={["Your Own Course URL", "Independent Branch Admins", "Separate Student Lists", "Custom Brand Colors"]}
        badgeText="Multi-Branch Control"
      />
    )
  },
  {
    category: "Smooth Video",
    title: "Private HD Lecture Streaming",
    src: "https://images.unsplash.com/photo-1523240795612-9a054b0db644?q=80&w=1600&auto=format&fit=crop",
    content: (
      <ArchitectureCardDetail
        icon={Video}
        headline="Private HD Lecture Streaming"
        description="Upload your class recordings once. Students on slow or fast connections get smooth playback (360p to 1080p) without public links that anyone can share."
        bullets={["360p to 1080p Auto Quality", "Only Enrolled Students Watch", "Works on Mobile & Desktop", "No Third-Party Ads"]}
        badgeText="Video Library"
      />
    )
  },
  {
    category: "Reliable Exams",
    title: "Crash-Free Quizzes & Grading",
    src: "https://images.unsplash.com/photo-1434030216411-0b793f4b4173?q=80&w=1600&auto=format&fit=crop",
    content: (
      <ArchitectureCardDetail
        icon={FileText}
        headline="Crash-Free Quizzes & Grading"
        description="Run timed MCQ tests that grade themselves instantly, and review student PDF assignments side-by-side with clear rubrics—even when hundreds submit at once."
        bullets={["Instant MCQ Results", "Timed Test Mode", "PDF Rubric Workbench", "Automatic Progress Tracking"]}
        badgeText="Quizzes & Assignments"
      />
    )
  },
  {
    category: "Student Privacy",
    title: "Role-Based Access & Data Safety",
    src: "https://images.unsplash.com/photo-1563986768609-322da13575f3?q=80&w=1600&auto=format&fit=crop",
    content: (
      <ArchitectureCardDetail
        icon={ShieldCheck}
        headline="Role-Based Access & Data Safety"
        description="Instructors only see the courses and batches they teach, admins manage rosters and settings, and students see only their own classes and grades."
        bullets={["Admin, Instructor & Student Roles", "Private Campus Data", "Secure Login & Invites", "Clear Activity Records"]}
        badgeText="Privacy & Roles"
      />
    )
  }
];
