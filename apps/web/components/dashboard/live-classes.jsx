"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ApiClient } from "@/lib/api";

function localInputTime(value) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function LiveClasses({ courseId, tenantId }) {
  const [result, setResult] = useState(null);
  const [requestVersion, setRequestVersion] = useState(0);
  const [editing, setEditing] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now);
  const scope = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller.signal;
    ApiClient.liveClasses(courseId, { tenantId, signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult(data);
    });
    return () => controller.abort();
  }, [courseId, tenantId, requestVersion]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  function reload() {
    setResult(null);
    setError("");
    setRequestVersion(value => value + 1);
  }

  async function request(options) {
    const signal = scope.current;
    setPending(true);
    setError("");
    const response = await ApiClient.liveClasses(courseId, { tenantId, signal, ...options });
    if (signal?.aborted) return;
    setPending(false);
    if (!response.success) {
      setError(response.error);
      return;
    }
    if (options.path === "/google/connect") {
      if (response.data.callbackOrigin !== window.location.origin) {
        setError(`Open EducationOS at ${response.data.callbackOrigin} to connect Google Calendar.`);
        return;
      }
      try {
        sessionStorage.setItem("eos_google_calendar_connection", JSON.stringify({ courseId, tenantId }));
      } catch {
        setError("Allow browser session storage to connect Google Calendar.");
        return;
      }
      window.location.assign(response.data.url);
      return;
    }
    if (options.path?.endsWith("/join")) {
      window.location.assign(response.data.meetUrl);
      return;
    }
    setEditing(null);
    setCancelling(null);
    reload();
  }

  function save(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const payload = {
      title: data.get("title"),
      startsAt: new Date(data.get("startsAt")).toISOString(),
      endsAt: new Date(data.get("endsAt")).toISOString()
    };
    if (data.has("meetUrl")) payload.meetUrl = data.get("meetUrl");
    request(editing.id
      ? { method: "PUT", path: `/${editing.id}`, payload }
      : { method: "POST", payload: {
        ...payload, batchId: data.get("batchId"),
        ...(editing.automatic && { createGoogleMeet: true, requestId: editing.requestId })
      } });
  }

  const timeFormat = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium", timeStyle: "short"
  });
  const batches = result?.batches || [];
  const classes = result?.data || [];
  const google = result?.googleCalendar;
  const automatic = Boolean(google?.enabled && google.email);
  const googleManaged = editing?.googleManaged || editing?.automatic;

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <CardTitle>Live Classes</CardTitle>
        {result?.success && !editing && !cancelling && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={pending} onClick={reload}>Refresh</Button>
            {result.canManage && batches.length > 0 && (
              <Button size="sm" disabled={pending} onClick={() => {
                setError("");
                setEditing({ automatic, requestId: automatic && crypto.randomUUID() });
              }}>
                Schedule Live Class
              </Button>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {!result && <p role="status" className="text-sm text-muted-foreground">Loading live classes…</p>}
        {result && !result.success && (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-destructive">{result.error}</p>
            <Button size="sm" variant="outline" onClick={reload}>Try again</Button>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {google?.configured && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3 text-sm">
            <p className="mr-auto">
              {google.email ? `Google Calendar connected as ${google.email}` : "Google Calendar"}
              {!google.enabled && <span className="ml-2 text-muted-foreground">Automatic scheduling disabled</span>}
            </p>
            {google.enabled && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => request({ method: "POST", path: "/google/connect" })}>
                {google.email ? "Reconnect Google" : "Connect Google Workspace"}
              </Button>
            )}
            {google.email && (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => request({ method: "DELETE", path: "/google/connection" })}>
                Disconnect
              </Button>
            )}
            {google.canConfigure && (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => request({
                method: "PUT", path: "/google/settings", payload: { enabled: !google.enabled }
              })}>
                {google.enabled ? "Disable for institute" : "Enable for institute"}
              </Button>
            )}
          </div>
        )}
        {editing && (
          <form key={editing.id || "new"} onSubmit={save} className="space-y-3 rounded-lg border p-4">
            <fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-3 font-semibold">{editing.id ? "Edit live class" : "New live class"}</legend>
              <label className="grid gap-1 text-sm">
                Class title
                <Input name="title" defaultValue={editing.title} required maxLength={150} />
              </label>
              <label className="grid gap-1 text-sm">
                Batch
                <select name="batchId" defaultValue={editing.batchId || ""} disabled={Boolean(editing.id)} required
                  className="h-9 rounded-md border border-input bg-background px-3 text-sm">
                  <option value="" disabled>Select batch</option>
                  {batches.map(batch => <option key={batch.id} value={batch.id}>{batch.name}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Starts (local time)
                <Input name="startsAt" type="datetime-local" required defaultValue={editing.startsAt && localInputTime(editing.startsAt)} />
              </label>
              <label className="grid gap-1 text-sm">
                Ends (local time)
                <Input name="endsAt" type="datetime-local" required defaultValue={editing.endsAt && localInputTime(editing.endsAt)} />
              </label>
              {!editing.id && automatic && (
                <label className="flex items-center gap-2 text-sm sm:col-span-2">
                  <input type="checkbox" checked={editing.automatic}
                    onChange={event => setEditing(current => ({ ...current, automatic: event.target.checked }))} />
                  Create a Google Meet and invite the batch
                </label>
              )}
              {!googleManaged && (
                <label className="grid gap-1 text-sm sm:col-span-2">
                  Google Meet link
                  <Input name="meetUrl" type="url" required defaultValue={editing.meetUrl} placeholder="https://meet.google.com/abc-defg-hij" />
                </label>
              )}
            </fieldset>
            <div className="flex gap-2">
              <Button type="submit" size="sm" disabled={pending}>
                {pending ? "Saving…" : editing.automatic ? "Create and send invites" : "Save class"}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => setEditing(null)}>Close</Button>
            </div>
          </form>
        )}
        {result?.success && !classes.length && (
          <p className="text-sm text-muted-foreground">
            {result.canManage && !batches.length ? "Create an active batch before scheduling a live class." : "No upcoming live classes."}
          </p>
        )}
        {classes.length > 0 && (
          <ul className="divide-y">
            {classes.map(session => {
              const canJoin = now >= Date.parse(session.joinOpensAt) && now < Date.parse(session.endsAt);
              return (
                <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div>
                    <h3 className="font-medium">{session.title}</h3>
                    <p className="text-sm text-muted-foreground">{session.batchName} · {timeFormat.formatRange(new Date(session.startsAt), new Date(session.endsAt))}</p>
                    {session.googleManaged && <p className="text-xs text-muted-foreground">Synced with Google Calendar</p>}
                    {now < Date.parse(session.joinOpensAt) && (
                      <p className="text-xs text-muted-foreground">Join opens 10 minutes before class.</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" disabled={pending || !canJoin} onClick={() => request({ path: `/${session.id}/join` })}>
                      Join Live Class
                    </Button>
                    {session.canEdit && !editing && !cancelling && (
                      <>
                        <Button size="sm" variant="outline" disabled={pending} onClick={() => { setError(""); setEditing(session); }}>Edit</Button>
                        <Button size="sm" variant="ghost" disabled={pending} onClick={() => setCancelling(session.id)}>Cancel class</Button>
                      </>
                    )}
                    {cancelling === session.id && (
                      <>
                        <Button size="sm" variant="destructive" disabled={pending} onClick={() => request({ method: "DELETE", path: `/${session.id}` })}>Confirm cancellation</Button>
                        <Button size="sm" variant="outline" disabled={pending} onClick={() => setCancelling(null)}>Keep class</Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
