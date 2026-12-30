"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ApiClient } from "@/lib/api";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function GoogleCalendarCallback() {
  const started = useRef(false);
  const [error, setError] = useState("");
  const [returnPath, setReturnPath] = useState("/dashboard/courses");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function connect() {
      const params = new URLSearchParams(window.location.search);
      window.history.replaceState(null, "", window.location.pathname);
      try {
        const stored = sessionStorage.getItem("eos_google_calendar_connection");
        sessionStorage.removeItem("eos_google_calendar_connection");
        const { tenantId, courseId } = JSON.parse(stored || "{}");
        if (!uuid.test(tenantId) || !uuid.test(courseId)) {
          setError("Start the Google connection again from Live Classes.");
          return;
        }
        const path = `/dashboard/courses/${courseId}/live`;
        setReturnPath(path);
        if (!params.get("code") || !params.get("state")) {
          setError("Google Calendar connection was cancelled.");
          return;
        }
        const result = await ApiClient.liveClasses(courseId, {
          tenantId, method: "POST", path: "/google/callback",
          payload: { code: params.get("code"), state: params.get("state") }
        });
        if (result.success) window.location.replace(path);
        else setError(result.error);
      } catch {
        setError("Could not connect Google Calendar. Start again from Live Classes.");
      }
    }
    connect();
  }, []);

  return (
    <main className="mx-auto max-w-md space-y-3 p-8">
      <h1 className="text-xl font-semibold">Google Calendar</h1>
      {error ? (
        <>
          <p role="alert" className="text-sm text-destructive">{error}</p>
          <Link className="text-sm text-primary underline" href={returnPath}>Return to courses</Link>
        </>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">Connecting Google Calendar…</p>
      )}
    </main>
  );
}
