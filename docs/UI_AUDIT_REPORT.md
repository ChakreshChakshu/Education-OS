# EducationOS Frontend UI & Anti-Slop Audit Report

> Audited against `impeccable` (`reference/audit.md`, `reference/product.md`), `design-taste-frontend`, and `huashu-design` principles across `apps/web/app` and `apps/web/components`. Every finding cites verified file paths, line numbers, and tool outputs.

---

## 1. Anti-Patterns Verdict

**Verdict: PARTIAL FAIL (Noticeable AI Tells)**  
While `/t/[slug]/courses` was recently rebuilt with an editorial asymmetric layout, the rest of the public marketing, auth, and legacy storefront surfaces (`activate`, `forgot-password`, `reset-password`, `courses`, `org/[slug]`, `site-footer.tsx`, `parallax-scrolling.tsx`) still exhibit classic AI-slop tells: **gradient clip-text headings**, **purple/indigo-on-dark mesh aesthetics**, **bounce easing (`animate-bounce`)**, **over-rounded `rounded-3xl` cards (20 occurrences)**, and **mixed icon families (`lucide-react` + `@phosphor-icons/react`)**.

---

## 2. Audit Health Score

| # | Dimension | Score | Key Finding |
|---|---|---|---|
| 1 | **Accessibility** | 2 / 4 | Blocking `window.alert()`/`confirm()` (23 calls), `<img>` missing `alt` in 3 dashboard pages, native `<select>`/inputs missing labels in places |
| 2 | **Performance** | 3 / 4 | `next build` passes (24/24 pages), but `npm run lint` crashes (`typescript-eslint` incompatible with TS `7.0.2`); `prefers-reduced-motion` only wired in 2 components |
| 3 | **Responsive Design** | 3 / 4 | `dashboard/layout.js:166` and `apple-cards-carousel.tsx:193` use `h-screen` instead of `100dvh`; rest uses `min-h-screen` |
| 4 | **Theming** | 2 / 4 | `globals.css` has full semantic tokens, but `org/[slug]/*` hardcodes `bg-zinc-950`, `text-zinc-100`, `text-indigo-300`, `bg-indigo-500` |
| 5 | **Anti-Patterns** | 2 / 4 | 10 `detect.mjs` slop hits (`gradient-text`, `bounce-easing`, `ai-color-palette`, `gray-on-color`), 7 files mix `lucide-react` with Phosphor, 20 `rounded-3xl` cards |
| **Total** | | **12 / 20** | **Acceptable — Significant Polish & De-Slop Needed** |

---

## 3. Executive Summary

- **Total issues logged:** 11 grouped findings (**1 P0**, **5 P1**, **4 P2**, **1 P3**).
- **Top 3–5 Critical Issues:**
  1. **[P0]** `apps/web` ESLint (`npm run lint`) crashes due to `typescript@7.0.2` vs `typescript-eslint@8.68.0`.
  2. **[P1]** 6 files use decorative `bg-clip-text + bg-gradient` headings (`gradient-text` AI tell) and `forgot-password/page.js:115` uses `animate-bounce`.
  3. **[P1]** `org/[slug]/layout.js` and `org/[slug]/StorefrontClient.jsx` hardcode AI-default `bg-zinc-950` + `indigo-500`/`indigo-300` + `text-zinc-100` instead of tenant-branded tokens.
  4. **[P1]** 23 `window.alert()` / `window.confirm()` calls block the browser thread and break screen-reader/UI polish.
  5. **[P1]** 7 components import `lucide-react` while the app standard is `@phosphor-icons/react`.

---

## 4. Detailed Findings by Severity

### P0 — Blocking

#### [P0-1] ESLint crashes on `npm run lint`
- **Location:** `apps/web/package.json` (`typescript: ^7.0.2`, `eslint-config-next: 16.3.3`)
- **Category:** Tooling / Verification
- **Impact:** `npm run lint` exits with `Error: typescript-eslint does not support TS 7.0`, preventing automated static UI checks.
- **Recommendation:** Pin `typescript` to `~5.8.x` (supported by `typescript-eslint@8.68.0`) or upgrade `typescript-eslint` once TS 7 is supported.

---

### P1 — Major (WCAG / Systemic Slop / Hardcoded Theme)

#### [P1-1] Decorative `gradient-text` headings across auth, catalog, and footer
- **Location:**
  - `apps/web/app/activate/page.js:108`
  - `apps/web/app/courses/page.js:263`
  - `apps/web/app/forgot-password/page.js:100`
  - `apps/web/app/reset-password/page.js:126`
  - `apps/web/components/site-footer.tsx:180`
  - `apps/web/components/ui/parallax-scrolling.tsx:113`
- **Category:** Anti-Pattern (`impeccable` absolute ban)
- **Impact:** Classic AI-generated tell; weakens typographic contrast and hierarchy.
- **Recommendation:** Replace `text-transparent bg-clip-text bg-gradient-to-r ...` with solid `text-foreground` or `text-primary`, using font weight (`font-heading`) for emphasis.

#### [P1-2] Hardcoded AI-default indigo-on-dark palette & gray-on-color in `org/[slug]`
- **Location:** `apps/web/app/org/[slug]/layout.js:28,39`, `apps/web/app/org/[slug]/StorefrontClient.jsx:164`
- **Category:** Theming / Anti-Pattern (`ai-color-palette`, `gray-on-color`)
- **Impact:** Ignores tenant branding tokens, forces `bg-zinc-950` + `text-zinc-100` on `bg-indigo-500` (washed-out contrast).
- **Recommendation:** Align `org/[slug]` with the semantic token system (`bg-background`, `text-foreground`, `bg-primary`, `text-primary-foreground`) and tenant `applyTenantTheme`.

#### [P1-3] Native `alert()` and `confirm()` dialogs across 8 files (23 occurrences)
- **Location:**
  - `apps/web/app/dashboard/courses/page.js:163,166,186,261`
  - `apps/web/app/dashboard/courses/[id]/page.js:184`
  - `apps/web/app/dashboard/students/page.js:245,265`
  - `apps/web/app/dashboard/tenants/page.js:78,111,113,116,119`
  - `apps/web/app/dashboard/media/page.js:62`
  - `apps/web/app/dashboard/page.js:169,172`
  - `apps/web/components/assessments/assignment-builder-modal.jsx:115,133`
  - `apps/web/components/assessments/mcq-quiz-builder-modal.jsx:141,209,222,230,237`
  - `apps/web/components/dashboard/mobile-app-banner.jsx:29`
- **Category:** Accessibility / UX Polish
- **Impact:** Browser-blocking modal alerts look unpolished, cannot be styled, and interrupt assistive tech.
- **Recommendation:** Replace with inline alert banners / toast notifications and accessible Radix `@radix-ui/react-dialog` confirmation modals.

#### [P1-4] Mixed icon families (`lucide-react` vs `@phosphor-icons/react`)
- **Location:**
  - `apps/web/components/comparison-section.tsx:5`
  - `apps/web/components/ui/dialog.tsx:5`
  - `apps/web/components/ui/dropdown-menu.jsx:5`
  - `apps/web/components/site-footer.tsx:5`
  - `apps/web/components/interactive-spotlight-bento.tsx:13`
  - `apps/web/components/rapid-onboarding-timeline.tsx:5`
  - `apps/web/components/core-architecture-marquee.tsx:23`
- **Category:** Anti-Pattern (`design-taste-frontend` §3.C)
- **Impact:** Inconsistent stroke weight and visual language across marketing and dashboard UI.
- **Recommendation:** Standardize all 7 files on `@phosphor-icons/react` and remove `lucide-react` from `apps/web/package.json`.

#### [P1-5] `<img>` elements missing `alt` attributes
- **Location:**
  - `apps/web/app/dashboard/courses/[id]/page.js:302`
  - `apps/web/app/dashboard/courses/page.js:456`
  - `apps/web/app/dashboard/page.js:450`
- **Category:** Accessibility (WCAG 1.1.1 Non-text Content)
- **Recommendation:** Add descriptive `alt={course.title}` (or `alt=""` if decorative).

---

### P2 — Minor

#### [P2-1] Bounce animation (`animate-bounce`)
- **Location:** `apps/web/app/forgot-password/page.js:115`
- **Category:** Anti-Pattern / Motion
- **Recommendation:** Replace `animate-bounce` with subtle exponential ease-out (`duration-300 ease-out`) or static icon.

#### [P2-2] Over-rounded `rounded-3xl` containers (20 occurrences)
- **Location:** `apps/web/app/courses/page.js`, `apps/web/app/dashboard/courses/page.js`, `apps/web/app/dashboard/students/page.js`, `apps/web/components/*`
- **Category:** Anti-Pattern (`impeccable` — cards top out at `rounded-xl`/`rounded-2xl`)
- **Recommendation:** Normalize cards/panels to `rounded-xl` (12px) or `rounded-2xl` (16px).

#### [P2-3] `h-screen` viewport instability on mobile
- **Location:** `apps/web/app/dashboard/layout.js:166`, `apps/web/components/ui/apple-cards-carousel.tsx:193`
- **Category:** Responsive (`design-taste-frontend` §3.E)
- **Recommendation:** Replace `h-screen` with `h-[100dvh]` / `min-h-[100dvh]`.

#### [P2-4] Missing `prefers-reduced-motion` support outside 2 components
- **Location:** `apps/web/app/globals.css` (global) and animated `motion` components
- **Category:** Accessibility / Motion
- **Recommendation:** Add a global `@media (prefers-reduced-motion: reduce)` rule in `globals.css` or wrap root in `<MotionConfig reducedMotion="user">` in `apps/web/app/layout.js`.

---

### P3 — Polish

#### [P3-1] Missing `PRODUCT.md` / `DESIGN.md` context files
- **Location:** Repo root / `apps/web`
- **Category:** Design System Governance
- **Recommendation:** Run `/impeccable init` or `/impeccable document` later to lock in tokens and brand voice across future edits.

---

## 5. Recommended Execution Order

1. **Fix `npm run lint` (`[P0-1]`)** so ESLint runs cleanly.
2. **De-slop Auth & Catalog (`[P1-1]`, `[P2-1]`)** — remove `gradient-text` and `animate-bounce` from `activate`, `forgot-password`, `reset-password`, `courses/page.js`, `site-footer.tsx`, `parallax-scrolling.tsx`.
3. **Unify `org/[slug]` theming & icons (`[P1-2]`, `[P1-4]`)** — replace hardcoded `zinc-950`/`indigo-*` and migrate the 7 `lucide-react` files to `@phosphor-icons/react`.
4. **A11y & Polish (`[P1-3]`, `[P1-5]`, `[P2-2]`, `[P2-3]`, `[P2-4]`)** — add missing `alt` attributes, `<MotionConfig reducedMotion="user">`, `100dvh`, and replace `alert()`/`confirm()`.
