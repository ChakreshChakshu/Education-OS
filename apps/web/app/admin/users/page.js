"use client";

import React, { useEffect, useState } from "react";
import { ApiClient } from "@/lib/api";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

export default function PlatformUsersPage() {
  const [users, setUsers] = useState([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = async (q = query) => {
    setLoading(true);
    setError("");
    const res = await ApiClient.getPlatformUsers(q);
    if (res?.success) {
      setUsers(res.data || []);
    } else {
      setError(res?.error || "Failed to load platform users.");
    }
    setLoading(false);
  };

  useEffect(() => {
    let active = true;
    ApiClient.getPlatformUsers("").then((res) => {
      if (!active) return;
      if (res?.success) {
        setUsers(res.data || []);
      } else {
        setError(res?.error || "Failed to load platform users.");
      }
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const handleRevoke = async (userId) => {
    setError("");
    setMessage("");
    const res = await ApiClient.revokeUserSessions(userId);
    if (res?.success) {
      setMessage(`Revoked ${res.revokedCount} active session(s).`);
    } else {
      setError(res?.error || "Could not revoke user sessions.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Global Users</h1>
          <p className="text-sm text-muted-foreground">Search users across all tenants and revoke active sessions.</p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load(query);
          }}
          className="flex w-full sm:w-auto gap-2"
        >
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or email..." className="w-full sm:w-64 min-w-0 h-10 sm:h-9" />
          <Button type="submit" size="sm" className="shrink-0 cursor-pointer">Search</Button>
        </form>
      </div>

      {error && (
        <div className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs font-semibold flex flex-wrap items-center justify-between gap-3">
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => load(query)} className="h-7 text-xs cursor-pointer">
            Retry
          </Button>
        </div>
      )}

      {message && <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 text-xs font-semibold">{message}</div>}

      <Card className="rounded-2xl overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <div className="p-6 space-y-3"><Skeleton className="h-14 rounded-xl" /></div>
          ) : (
            <div className="divide-y divide-border/70">
              {users.map((u) => (
                <div key={u.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-sm flex flex-wrap items-center gap-1.5">
                      <span className="break-words">{u.name}</span>
                      {u.isPlatformAdmin && <Badge className="text-[10px]">PLATFORM ADMIN</Badge>}
                    </div>
                    <p className="text-xs font-mono text-muted-foreground break-all">{u.email} · {u.tenantCount} workspace(s)</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={u.status === "ACTIVE" ? "default" : "secondary"}>{u.status}</Badge>
                    <Button size="sm" variant="outline" onClick={() => handleRevoke(u.id)} className="text-xs cursor-pointer">
                      Revoke Sessions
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
