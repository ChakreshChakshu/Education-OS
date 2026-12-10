"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "@/providers/auth-context";
import { ApiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { FilmStrip, ArrowsClockwise, Trash, ArrowCounterClockwise } from "@phosphor-icons/react";

function formatBytes(bytes) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export default function MediaLibraryPage() {
  const { activeTenant, dashboardAccess } = useAuth();
  const [assets, setAssets] = useState([]);
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [message, setMessage] = useState(null);

  const canManage = dashboardAccess.canManageCourses && dashboardAccess.portalMode !== "STUDENT";

  const loadAssets = async () => {
    if (!canManage || !activeTenant?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const res = await ApiClient.getMediaLibrary({ tenantId: activeTenant.id });
    if (res?.success && Array.isArray(res.data)) {
      setAssets(res.data);
    } else {
      setMessage({ type: "error", text: res?.error || "Could not load media library." });
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAssets();
  }, [canManage, activeTenant?.id]);

  const handleRetry = async (id) => {
    setBusyId(id);
    setMessage(null);
    const res = await ApiClient.retryMediaTranscode(id, { tenantId: activeTenant.id });
    setBusyId(null);
    if (res?.success) {
      setMessage({ type: "success", text: "Transcode re-queued." });
      loadAssets();
    } else {
      setMessage({ type: "error", text: res?.error || "Retry failed." });
    }
  };

  const handleDelete = async (id) => {
    if (!confirm("Delete this media asset permanently?")) return;
    setBusyId(id);
    setMessage(null);
    const res = await ApiClient.deleteMediaAsset(id, { tenantId: activeTenant.id });
    setBusyId(null);
    if (res?.success) {
      setAssets((prev) => prev.filter((a) => a.id !== id));
      setMessage({ type: "success", text: "Media asset deleted." });
    } else {
      setMessage({ type: "error", text: res?.error || "Could not delete asset." });
    }
  };

  if (!canManage) {
    return (
      <Card className="max-w-xl mx-auto mt-8">
        <CardHeader>
          <CardTitle>Media Library</CardTitle>
          <CardDescription>Instructor or Admin access is required.</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const filtered = assets.filter((a) => {
    if (filter === "VIDEO") return a.mimeType?.startsWith("video/");
    if (filter === "FAILED") return a.status === "FAILED";
    return true;
  });

  const totalBytes = assets.reduce((sum, a) => sum + (a.sizeBytes || 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
            <FilmStrip size={24} className="text-primary" weight="duotone" />
            <span>Media & Transcode Library</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {assets.length} assets · {formatBytes(totalBytes)} stored for {activeTenant?.name}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {["ALL", "VIDEO", "FAILED"].map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? "default" : "outline"}
              onClick={() => setFilter(f)}
              className="text-xs cursor-pointer"
            >
              {f}
            </Button>
          ))}
          <Button variant="outline" size="sm" onClick={loadAssets} disabled={loading} className="gap-1.5 cursor-pointer">
            <ArrowsClockwise size={15} className={loading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {message && (
        <div className={`p-3 rounded-xl border text-xs font-semibold ${
          message.type === "error"
            ? "border-destructive/30 bg-destructive/10 text-destructive"
            : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700"
        }`}>
          {message.text}
        </div>
      )}

      <Card className="rounded-2xl overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="p-6 space-y-3">
              <Skeleton className="h-14 rounded-xl" />
              <Skeleton className="h-14 rounded-xl" />
            </div>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No media assets match this filter.</p>
          ) : (
            <div className="divide-y divide-border/70">
              {filtered.map((a) => (
                <div key={a.id} className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/20">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-bold text-foreground truncate">{a.filename}</p>
                    <p className="text-xs font-mono text-muted-foreground">
                      {a.mimeType} · {formatBytes(a.sizeBytes)} · {a.lessonCount} lesson(s)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={a.status === "READY" ? "default" : a.status === "FAILED" ? "destructive" : "secondary"}
                      className="text-[10px]"
                    >
                      {a.status}
                    </Badge>
                    {dashboardAccess.canManageTenant && a.status === "FAILED" && (
                      <Button size="sm" variant="outline" disabled={busyId === a.id} onClick={() => handleRetry(a.id)} className="text-xs gap-1 cursor-pointer">
                        <ArrowCounterClockwise size={13} />
                        <span>Retry</span>
                      </Button>
                    )}
                    {dashboardAccess.canManageTenant && (
                      <Button size="sm" variant="ghost" disabled={busyId === a.id} onClick={() => handleDelete(a.id)} className="text-destructive hover:bg-destructive/10 cursor-pointer">
                        <Trash size={14} />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
