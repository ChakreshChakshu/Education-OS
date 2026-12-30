# EducationOS Public Website & Interactive Feature Pages — End-to-End Plan

> **Updated:** 2026-12-26 (verified against `courseFeatures` @ `4e8ee83`)  
> **Implementation Status:** All planned pages and shared interactive components are **built**. The only remaining functional gap is wiring `/contact` form submissions to a backend API/email endpoint (currently local client state only).
>
> **Design Read:** B2B2C SaaS marketing & student-discovery surfaces for institutes (buyers) and learners (end users), using an editorial academic-modern aesthetic built on Tailwind v4 semantic tokens (`apps/web/app/globals.css`), `Outfit` (`font-heading`), `Inter` (`font-sans`), `JetBrains Mono` (`font-mono`), `@phosphor-icons/react`, and `motion/react`.

---

## 1. Anti-Slop & Engineering Guardrails

Every new/updated public component must pass these gates before shipping:
- **Zero AI-slop tells (`detect.mjs` = 0 hits):**
  - No `bg-clip-text` gradient text.
  - No centered dark-mesh / purple-blob hero.
  - No `animate-bounce` or elastic easing (use exponential ease-out `[0.22, 1, 0.36, 1]`).
  - No `rounded-3xl` on cards (cap at `rounded-xl` / `rounded-2xl`).
  - No `h-screen` (use `min-h-[100dvh]`).
  - No `lucide-react` (100% `@phosphor-icons/react`).
  - No `alert()` / `confirm()` (inline status/error banners only).
  - No fake telemetry/growth claims (e.g., `+18% growth`, `99.99% Uptime` filler cards) — describe real shipped capabilities.
- **Accessibility & Motion:**
  - `prefers-reduced-motion` already enforced in `globals.css`.
  - All interactive tabs/accordions/toggles use native `<button type="button">` with `aria-expanded` / `aria-selected` and keyboard support.

---

## 2. Shared Public Shell & Navigation

### `apps/web/components/public/public-navbar.jsx` `[NEW]`
- Sticky `bg-background/85 backdrop-blur-md border-b border-border/80`.
- Left: EducationOS logo (`GraduationCap` + `font-heading`).
- Center links (max 5):
  - `Features` → `/features`
  - `Solutions` → `/solutions`
  - `Pricing` → `/pricing`
  - `For Students` → `/courses`
  - `Contact` → `/contact`
- Right actions:
  - `Sign In` (`/login`)
  - `Start Your Institute` (`/register`)
- Mobile: responsive drawer/menu toggle (`List` / `X` icons) with clean vertical links.

### `apps/web/components/site-footer.tsx` `[EXTEND]`
- Update footer links to point to `/features`, `/solutions`, `/pricing`, `/courses`, `/contact`, `/login`, `/register` (already de-slopped from `gradient-text` and `lucide-react`).

---

## 3. Two Separate Homepages (Client vs. Student)

### A. `/` — Client (Institute & Educator) Homepage (`apps/web/app/page.js`) `[REBUILD]`
**Audience:** Coaching institutes, colleges, universities, and training academies.
**Sections:**
1. **Asymmetric Editorial Hero (12-col grid):**
   - **Left (6 cols):** Eyebrow (`FOR INSTITUTIONS & ACADEMIES`), `font-heading` H1 (*"Run your entire academy under your own brand"*), concise 2-line value prop, primary CTA (`Start Your Institute` → `/register`), secondary CTA (`Explore Features` → `/features`), plus subtle text link (`Are you a student? Browse courses → /courses`).
   - **Right (6 cols):** **`InteractiveProductShowcase`** (`apps/web/components/public/interactive-product-showcase.jsx`) `[NEW]`:
     - Interactive 4-tab switcher (`layoutId="hero-tab"`) letting buyers click through live UI mockups of real EducationOS modules:
       1. *Course Builder* (toggle module type: Video / Reading / Quiz / PDF Assignment).
       2. *Live Google Meet* (interactive batch selector + "Join opens 10m before class" state).
       3. *Cohort Roster* (filterable student rows + batch assignment dropdown).
       4. *Institute Analytics* (real Recharts mini-preview).
2. **Core Capabilities Strip (Bento / Asymmetric 2+3 Layout — not identical 3x3 icon cards):**
   - Branded Campus Portal (`/t/[slug]/courses`)
   - Private HLS Video Streaming (360p/720p/1080p)
   - Google Meet + Calendar Sync (Personal Gmail & Workspace)
   - Server-Graded Quizzes & Rubric PDF Grading
   - Multi-Instructor RBAC & Real-Time Analytics
3. **3-Step Launch Sequence (`01 · Register` → `02 · Publish` → `03 · Enroll & Teach`):**
   - Interactive step selector showing what happens in minutes.
4. **Comparison Table (Replacing legacy `comparison-section.tsx`):**
   - *"Fragmented Tools (Zoom + Drive + Sheets)"* vs *"EducationOS Unified Campus"*.
5. **Bottom CTA:** `Launch Your Institute` (`/register`) + `Book a Demo` (`/contact`).

### B. `/courses` — Student Discovery Homepage (`apps/web/app/courses/page.js`) `[REFINE]`
**Audience:** Students looking for courses across verified institutes.
- Keep existing API fetching (`ApiClient.getPublicCourses`, `ApiClient.getEnrollments`) and checkout/enrollment flows intact.
- Upgrade Hero to editorial student-first layout:
  - Headline: *"Learn from verified institutes, live and self-paced."*
  - Quick banner: *"Already enrolled? Sign in to My Learning → /login"*.
  - Remove remaining centered ambient blur slop; keep `rounded-2xl` cards and interactive level/institution filters.

### C. `/t/[slug]/courses` — Per-Institute Student Homepage
- Already rebuilt with editorial hero, Featured Program spotlight, `layoutId` level pills, Grid/List toggle, and Quick Peek modal.

---

## 4. Dedicated Feature, Solution, Pricing & Contact Pages

### A. `/features` (`apps/web/app/features/page.js`) `[NEW]`
**Interactive Component:** `FeatureWorkflowExplorer` (`apps/web/components/public/feature-workflow-explorer.jsx`) `[NEW]`
- Sticky/scrollable category pills (`All`, `Curriculum & Video`, `Live Classes`, `Assessments`, `Team & Analytics`) with `motion.span layoutId`.
- Each pillar includes an **interactive mini-simulator** (e.g., toggle HLS quality `360p / 720p / 1080p`, toggle quiz timer/auto-grade preview, toggle `ADMIN / INSTRUCTOR / STUDENT` RBAC permissions preview so buyers *feel* how permissions work).

### B. `/solutions` (`apps/web/app/solutions/page.js`) `[NEW]`
**Interactive Component:** `SolutionAudienceSwitcher` (`apps/web/components/public/solution-audience-switcher.jsx`) `[NEW]`
- Interactive 3-segment switcher for:
  1. **Coaching & Test-Prep Institutes** (Batch cohorts, live Meet classes, MCQ quizzes, quick student roster).
  2. **Colleges & Universities** (Multi-branch campuses, credit tracking, rubric PDF grading, instructor teams).
  3. **Cohort-Based Academies** (Branded `/t/[slug]/courses` storefront, self-enrollment, HLS recorded lectures).
- Switching tabs animates tailored pain points, recommended setup checklist, and direct CTA (`/register?type=...`).

### C. `/pricing` (`apps/web/app/pricing/page.js`) `[NEW]`
**Interactive Component:** `PricingInteractive` (`apps/web/components/public/pricing-interactive.jsx`) `[NEW]`
- **Billing Cycle Toggle:** `Monthly` vs `Annual (Save 20%)` with animated price transition.
- **3 Clear Tiers:**
  - `Starter` (Free / Early Campus — up to 50 active learners, 3 courses, local/standard media)
  - `Growth` (Most Popular — up to 1,000 learners, unlimited courses, private HLS video, Google Meet sync, multi-instructor team)
  - `Institution` (Custom — unlimited learners, multi-branch campuses, dedicated storage & SLA)
- **Interactive Cohort Estimator:** Slider for active students (`50` → `5,000`) highlighting the best-fit plan in real time.
- **Feature Comparison Matrix + Accessible FAQ Accordion.**

### D. `/contact` (`apps/web/app/contact/page.js`) `[NEW]`
- Clean 2-column layout:
  - Left: Direct contact info, onboarding expectations, link to `/register` for instant self-serve launch.
  - Right: Demo / Sales Inquiry form (Institute Name, Work Email, Role, Team/Student Size, Message) with client-side validation and inline confirmation state (no `alert()`).

---

## 5. End-to-End Build & Verification Checklist

1. **Step 1 — Shared Shell:** Create `PublicNavbar` + update `SiteFooter`.
2. **Step 2 — Feature, Solution, Pricing & Contact Pages:** Build `/features`, `/solutions`, `/pricing`, `/contact` + their interactive components.
3. **Step 3 — Client Homepage (`/`):** Build `InteractiveProductShowcase` and refactor `apps/web/app/page.js` (remove slop, separate client CTA from student `/courses`).
4. **Step 4 — Student Homepage (`/courses`):** Refine hero copy & layout in `apps/web/app/courses/page.js` for B2C learners.
5. **Step 5 — Automated Verification Gate:**
   - `node .agents/skills/impeccable/scripts/detect.mjs --json apps/web/app apps/web/components` → **0 hits**
   - `grep -rn "lucide-react\|alert(\|confirm(\|rounded-3xl" apps/web/app apps/web/components` → **0 hits**
   - `cd apps/web && npx eslint . --quiet && npm test && npm run build` → **0 errors, all tests pass, all routes built**
