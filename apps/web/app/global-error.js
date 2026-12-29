"use client";

import React from "react";
import Link from "next/link";

export default function GlobalError({ error, reset }) {
  return (
    <html lang="en">
      <body className="min-h-[100dvh] flex items-center justify-center bg-zinc-950 text-zinc-100 p-6 font-sans">
        <div className="max-w-md w-full rounded-2xl border border-zinc-800 bg-zinc-900 p-8 text-center space-y-5 shadow-2xl">
          <div className="space-y-2">
            <p className="text-xs font-mono uppercase tracking-wider text-red-400">Application Error</p>
            <h1 className="text-2xl font-extrabold tracking-tight">Something went wrong</h1>
            <p className="text-sm text-zinc-400">
              {error?.message || "A critical error interrupted rendering. Reload or retry below."}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => reset?.()}
              className="px-4 py-2 rounded-lg bg-white text-zinc-950 text-sm font-semibold hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              Try Again
            </button>
            <Link
              href="/"
              className="px-4 py-2 rounded-lg border border-zinc-700 text-zinc-200 text-sm font-semibold hover:bg-zinc-800 transition-colors"
            >
              Return Home
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
