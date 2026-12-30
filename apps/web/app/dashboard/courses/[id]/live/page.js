"use client";

import { use } from "react";
import Link from "next/link";
import { LiveClasses } from "@/components/dashboard/live-classes";
import { useAuth } from "@/providers/auth-context";

export default function CourseLiveClassesPage({ params }) {
  const { id: courseId } = use(params);
  const { activeTenant } = useAuth();
  const tenantId = activeTenant?.id;

  return (
    <div className="space-y-4">
      <Link href="/dashboard/courses" className="text-sm text-muted-foreground hover:text-foreground">
        Back to courses
      </Link>
      {tenantId ? (
        <LiveClasses key={`${tenantId}/${courseId}`} courseId={courseId} tenantId={tenantId} />
      ) : (
        <p className="text-sm text-muted-foreground">Select your workspace to see live classes.</p>
      )}
    </div>
  );
}
