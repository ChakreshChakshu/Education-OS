"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function FreeCourseEnrollment({ course, enrolled = false }) {
  const { user, addTenant } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  if (enrolled) {
    return <Link className="text-sm font-semibold underline" href={`/dashboard/courses/${course.id}/learn`}>Open classroom</Link>;
  }
  if (course.price !== 0) {
    return <p className="text-sm text-muted-foreground">Online checkout for paid courses is unavailable.</p>;
  }

  async function enroll(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = user
        ? await ApiClient.selfEnrollCourse(course.id)
        : await ApiClient.requestCourseEnrollment(course.id, {
            name: String(form.get("name")).trim(),
            email: String(form.get("email")).trim()
          });
      if (!result.success) {
        setError(result.error || "Could not enroll. Please try again.");
        return;
      }

      if (user) {
        const ready = await addTenant(result.tenantId);
        setMessage(ready ? "Enrollment confirmed." : "Enrollment confirmed. Open your dashboard to select the course workspace.");
        if (ready) router.push(`/dashboard/courses?enrolled=${course.id}`);
      } else {
        setMessage(result.message);
      }
    } catch {
      setError("Could not load your workspace. Open your dashboard to check your enrollment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {message ? <p role="status" className="text-sm">{message}</p> : (
        <form onSubmit={enroll} className="space-y-3">
          {!user && <>
            <label className="block text-sm">Full name
              <Input name="name" autoComplete="name" maxLength={150} required />
            </label>
            <label className="block text-sm">Email
              <Input name="email" type="email" autoComplete="email" required />
            </label>
          </>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Requesting enrollment…" : "Enroll for free"}
          </Button>
        </form>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!user && <Link className="text-sm underline" href={`/login?${new URLSearchParams({
        autoEnroll: course.id, redirect: `/courses/${course.id}`
      })}`}>Sign in to enroll</Link>}
    </div>
  );
}
