"use client";

import React, { useEffect, useState } from "react";
import { ApiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowsClockwise, ArrowCounterClockwise } from "@phosphor-icons/react";

export default function PlatformJobsPage() {
  const [outbox, setOutbox] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    const res = await ApiClient.getPlatformJobs();
    if (res?.success) {
      setOutbox(res.data?.outbox || []);
      setJobs(res.data?.jobs || []);
    } else {
      setError(res?.error || "Failed to load outbox and queue telemetry.");
    }
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    ApiClient.getPlatformJobs().then((res) => {
      if (!active) return;
      if (res?.success) {
        setOutbox(res.data?.outbox || []);
        setJobs(res.data?.jobs || []);
      } else {
        setError(res?.error || "Failed to load outbox and queue telemetry.");
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const handleRetry = async (id, kind) => {
    setBusyId(id);
    setError("");
    const res = await ApiClient.retryPlatformJob(id, kind);
    setBusyId(null);
    if (res?.success) {
      load();
    } else {
      setError(res?.error || "Could not schedule retry for this item.");
    }
  };

  const renderList = (items, kind, title) => (
    <Card className="rounded-2xl overflow-hidden">
      <CardHeader>
        <CardTitle className="text-base font-bold">{title} ({items.length})</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {loading ? (
          <div className="p-6"><Skeleton className="h-14 rounded-xl" /></div>
        ) : items.length === 0 ? (
          <p className="p-6 text-xs text-muted-foreground text-center">No entries.</p>
        ) : (
          <div className="divide-y divide-border/70">
            {items.map((item) => (
              <div key={item.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-bold text-xs font-mono break-all">{item.name}</p>
                  {item.lastError && <p className="text-xs text-destructive break-words w-full max-w-full sm:max-w-xl">{item.lastError}</p>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={item.status === "FAILED" ? "destructive" : item.status === "COMPLETED" ? "default" : "secondary"}>
                    {item.status}
                  </Badge>
                  {item.status === "FAILED" && (
                    <Button size="sm" variant="outline" disabled={busyId === item.id} onClick={() => handleRetry(item.id, kind)} className="text-xs gap-1 cursor-pointer">
                      <ArrowCounterClockwise size={13} />
                      <span>Retry</span>
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Outbox & Worker Queues</h1>
          <p className="text-sm text-muted-foreground">Monitor and retry failed background jobs and outbox events.</p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-1.5 cursor-pointer">
          <ArrowsClockwise size={15} className={loading ? "animate-spin" : ""} />
          <span>Refresh</span>
        </Button>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs font-semibold flex flex-wrap items-center justify-between gap-3">
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" onClick={load} className="h-7 text-xs cursor-pointer">
            Retry
          </Button>
        </div>
      )}

      {renderList(outbox, "outbox", "Outbox Events")}
      {renderList(jobs, "job", "Worker Jobs")}
    </div>
  );
}
