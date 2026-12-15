"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ApiClient } from "@/lib/api";
import { useAuth } from "@/providers/auth-context";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShieldCheck, LockKey, EnvelopeSimple, WarningCircle } from "@phosphor-icons/react";

export default function PlatformAdminLoginPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!authLoading && user?.isPlatformAdmin) {
      router.replace("/admin");
    }
  }, [authLoading, user, router]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const res = await ApiClient.adminLogin(email.trim().toLowerCase(), password);
      if (!res?.success) {
        setError(res?.error || "Invalid operator credentials.");
        return;
      }
      window.location.assign("/admin");
    } catch (err) {
      setError(err.message || "Sign-in failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="h-12 w-12 rounded-2xl bg-primary text-primary-foreground flex items-center justify-center shadow-sm">
            <ShieldCheck size={26} weight="bold" />
          </div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight text-foreground">
            EducationOS Platform Console
          </h1>
          <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
            Restricted Operator Authentication
          </p>
        </div>

        <Card className="rounded-2xl border-border shadow-md">
          <CardHeader>
            <CardTitle className="text-base font-bold">Operator Sign In</CardTitle>
            <CardDescription className="text-xs">
              Sign in with a verified platform operator account. Institute and student accounts are not permitted here.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div role="alert" className="p-3 rounded-xl border border-destructive/30 bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2">
                  <WarningCircle size={16} weight="bold" className="shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <EnvelopeSimple size={14} className="text-muted-foreground" />
                  <span>Operator Email</span>
                </label>
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="operator@educationos.com"
                  className="h-10 rounded-xl"
                  autoFocus
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <LockKey size={14} className="text-muted-foreground" />
                  <span>Password</span>
                </label>
                <Input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-10 rounded-xl"
                />
              </div>

              <Button type="submit" disabled={submitting} className="w-full h-10 rounded-xl font-bold text-xs cursor-pointer">
                {submitting ? "Verifying Operator..." : "Sign In to Platform Console"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
