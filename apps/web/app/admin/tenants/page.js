"use client";

import React, { useEffect, useState } from "react";
import { ApiClient } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export default function PlatformTenantsPage() {
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    const res = await ApiClient.getPlatformTenants();
    if (res?.success) setTenants(res.data);
    else setError(res?.error || "Could not load tenants.");
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const toggleStatus = async (tenant) => {
    const next = tenant.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setBusyId(tenant.id);
    const res = await ApiClient.updatePlatformTenantStatus(tenant.id, next);
    setBusyId(null);
    if (res?.success) {
      setTenants((prev) => prev.map((t) => (t.id === tenant.id ? { ...t, status: next } : t)));
    } else {
      setError(res?.error || "Could not update tenant.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">Tenants & Institutions</h1>
        <p className="text-sm text-muted-foreground">All registered campuses on EducationOS.</p>
      </div>

      {error && <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs font-semibold">{error}</div>}

      <Card className="rounded-2xl overflow-hidden">
        <CardHeader>
          <CardTitle className="text-base font-bold">Institutions ({tenants.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="p-6 space-y-3"><Skeleton className="h-14 rounded-xl" /></div>
          ) : (
            <div className="divide-y divide-border/70">
              {tenants.map((t) => (
                <div key={t.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm break-words">{t.name}</p>
                    <p className="text-xs font-mono text-muted-foreground break-all">/{t.slug} · {t.courseCount} courses · {t.studentCount} students · {t.staffCount} staff</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={t.status === "ACTIVE" ? "default" : "destructive"}>{t.status}</Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === t.id}
                      onClick={() => toggleStatus(t)}
                      className="text-xs cursor-pointer"
                    >
                      {t.status === "ACTIVE" ? "Suspend" : "Activate"}
                    </Button>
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
