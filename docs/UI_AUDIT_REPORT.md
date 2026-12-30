# EducationOS Frontend UI & Anti-Slop Audit Report

> **Updated:** 2026-12-26 (refreshed against `courseFeatures` @ `4e8ee83`)  
> Verified against `apps/web/app`, `apps/web/components`, and `apps/web/package.json`.

---

## 1. Anti-Patterns Verdict

**Verdict: MOSTLY PASS (Minor Cleanup Remaining)**  
Almost all P0/P1/P2 findings from the initial audit have been resolved:
- **0 hits** in `apps/web/{app,components}` for `lucide-react` imports, `confirm()`, `rounded-3xl`, `bg-clip-text`, `animate-bounce`, standalone `h-screen` (only `min-h-screen`), `test-streams.mux.dev`, and `dummy.pdf`.
- `typescript` is pinned to `^5.8.3` in `apps/web/package.json`.
- `globals.css` enforces global `@media (prefers-reduced-motion: reduce)`.
- `apps/web/app/org/[slug]/layout.js` now uses semantic tokens (`bg-background`, `text-foreground`, `bg-primary`, `text-primary-foreground`).
- `design.md` and `design-system/` exist in the repository root.

---

## 2. Audit Health Score

| # | Dimension | Score | Current Status on `4e8ee83` |
|---|---|---|---|
| 1 | **Accessibility** | 3.5 / 4 | `confirm()` removed (0 hits); `<img>` tags all have `alt` attributes; global `prefers-reduced-motion` wired. **Remaining:** 3 `alert()` calls in `mcq-quiz-builder-modal.jsx`. |
| 2 | **Performance & Tooling** | 3.5 / 4 | `typescript` pinned to `^5.8.3` (resolving TS 7 vs `typescript-eslint` crash); fresh `pnpm --filter @eos/web build` still needed to clear stale Nov 25 `.next` bundle. |
| 3 | **Responsive Design** | 4 / 4 | Standalone `h-screen` removed across `apps/web/{app,components}` (0 hits; uses `min-h-screen` / `min-h-[100dvh]`). |
| 4 | **Theming** | 3 / 4 | `org/[slug]/layout.js` uses semantic tokens; **remaining:** hardcoded `zinc-950` / `indigo-*` classes in `StorefrontClient.jsx` and `CourseDetailClient.jsx`. |
| 5 | **Anti-Patterns** | 3.5 / 4 | 0 `bg-clip-text`, 0 `animate-bounce`, 0 `rounded-3xl`, 0 `lucide-react` imports. **Remaining:** unused `"lucide-react": "^1.48.0"` dependency in `apps/web/package.json`. |
| **Total** | | **17.5 / 20** | **Clean — Small Targeted Cleanup Left** |

---

## 3. Resolved Findings (Verified on `4e8ee83`)

| Original ID | Finding | Current Status |
|---|---|---|
| `[P0-1]` | ESLint crash (`typescript@7.0.2`) | **Fixed** — `typescript` pinned to `^5.8.3` in `apps/web/package.json`. |
| `[P1-1]` | `bg-clip-text` gradient-text headings (6 files) | **Fixed** — `0` matches in `apps/web/{app,components}`. |
| `[P1-2]` (partial) | Hardcoded palette in `org/[slug]/layout.js` | **Fixed** — uses `bg-background`, `text-foreground`, `bg-primary`, `text-primary-foreground`. |
| `[P1-3]` (partial) | 23 `alert()` / `confirm()` calls | **Mostly Fixed** — `confirm()` is at `0`; only 3 `alert()` calls remain. |
| `[P1-4]` (partial) | 7 files importing `lucide-react` | **Mostly Fixed** — `0` imports remain; remove unused package dep. |
| `[P1-5]` | Missing `alt` attributes on `<img>` | **Fixed** — all `<img>` tags in `apps/web/{app,components}` include `alt`. |
| `[P2-1]` | `animate-bounce` in `forgot-password/page.js` | **Fixed** — `0` matches in `apps/web/{app,components}`. |
| `[P2-2]` | 20 `rounded-3xl` containers | **Fixed** — `0` matches in `apps/web/{app,components}`. |
| `[P2-3]` | Standalone `h-screen` viewport classes | **Fixed** — `0` matches in `apps/web/{app,components}`. |
| `[P2-4]` | Missing global `prefers-reduced-motion` | **Fixed** — present in `apps/web/app/globals.css:3`. |
| `[P3-1]` | Missing `DESIGN.md` / design system docs | **Fixed** — `design.md` and `design-system/` exist in repo root. |

---

## 4. Remaining Open Items

### P1 — Replace Last 3 Native `alert()` Calls
- **Location:** `apps/web/components/assessments/mcq-quiz-builder-modal.jsx:262,267,272`
- **Action:** Replace with inline validation error state inside the modal.

### P1 — Migrate Hardcoded `zinc-950` / `indigo-*` in Legacy `/org/[slug]` Storefront
- **Location:**
  - `apps/web/app/org/[slug]/StorefrontClient.jsx`
  - `apps/web/app/org/[slug]/courses/[courseId]/CourseDetailClient.jsx`
- **Action:** Replace hardcoded `bg-zinc-950` / `bg-zinc-900` / `bg-indigo-*` / `text-indigo-*` classes with semantic tokens (`bg-background`, `bg-card`, `bg-primary`, `text-primary`, `text-primary-foreground`) so tenant branding applies consistently.

### P2 — Remove Unused `lucide-react` Dependency
- **Location:** `apps/web/package.json` (`"lucide-react": "^1.48.0"`)
- **Action:** Uninstall `lucide-react` (`0` imports remain in `apps/web/app` and `apps/web/components`).

### P2 — Rebuild Stale `.next` Output
- **Location:** `apps/web/.next` (built 2026-11-25)
- **Action:** Run `rm -rf apps/web/.next && pnpm --filter @eos/web build` so compiled chunks match current source.

---

## 5. Recommended Execution Order

1. Replace the 3 `alert()` calls in `mcq-quiz-builder-modal.jsx`.
2. Migrate `org/[slug]/StorefrontClient.jsx` and `CourseDetailClient.jsx` to semantic tokens.
3. Remove unused `lucide-react` from `apps/web/package.json`.
4. Run a fresh `pnpm --filter @eos/web build`.
