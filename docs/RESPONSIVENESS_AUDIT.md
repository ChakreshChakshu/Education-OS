# EducationOS Web Responsiveness Audit

**Date:** 2026-12-27  
**Scope:** Full `apps/web` surface (`app/**`, `components/**`, `globals.css`, `layout.js`)  
**Viewports:** Mobile (`320px`, `375px`, `390px`), Tablet (`768px`, `1024px`), Desktop (`1280px`, `1440px+`)  
**Design Standards Applied:**
- `design-taste-frontend` (`min-h-[100dvh]`, standardized breakpoints, CSS Grid over flex-math, no desktop CTA wrap, single-line `<=80px` nav)
- `impeccable` / `adapt.md` (44×44px touch targets, 16px input font to avoid iOS zoom, viewport collision padding on overlays, semantic z-index scale, fluid headings, `overflow-x-clip` preserving `sticky`, progressive disclosure)
- `ui-ux-pro-max` (responsive layout/spacing, readable contrast/scale, table scroll/card adaptation)

---

## Executive Summary

**Overall Verdict: NOT MOBILE-READY (17 P0 Critical blockers).**  
Desktop (`1280px+`) and the public marketing pages (`features`, `pricing`, `solutions`, `contact`, main hero) scale well, **but** authenticated shells (`/dashboard`, `/admin`), `HlsVideoPlayer`, modals/wizards, tables, and `/org/[slug]` storefront break badly on **320–390px** mobile and feel cramped on **768px** tablets.

| Surface | P0 | P1 | P2 | Top Blocker |
| --- | ---: | ---: | ---: | --- |
| **Dashboard Shell & Core Pages** | 5 | 7 | 3 | Permanent in-flow `w-68` sidebar leaves **48px** on 320px; header overflows; students tables unscrollable. |
| **Admin Panel, `globals.css` & UI Primitives** | 3 | 9 | 6 | Permanent `w-64` sidebar leaves **64px** on 320px; `dialog.tsx` clips vertically; unlayered `globals.css` overrides Tailwind v4 utilities. |
| **Public Site, Storefront & Auth** | 6 | 6 | 4 | Storefront filter/header/footer overflow; `TiltedGridHero` fixed height clips mobile cards; register subdomain & auth email pill overflow. |
| **Course Player, Learning & Assessments** | 3 | 8 | 9 | `HlsVideoPlayer` control bar (~436px) overflows & clips settings menu; iOS Safari fullscreen broken; modal tab bars overflow. |
| **Total** | **17** | **30** | **23** | **70 total findings** |

---

## 1. P0 Critical — Broken / Clipped / Unusable on Mobile

### Shells, Navigation & Global CSS
1. **Dashboard permanent sidebar** — `apps/web/app/dashboard/layout.js:55,173-177,200-217`  
   `sidebarOpen` defaults `true` in-flow (`w-68` = 272px → leaves **48px** for `<main>` on 320px, **103px** on 375px). No mobile drawer, backdrop, scroll lock, hamburger trigger, or close-on-route-change.  
   **Fix:** Add `mobileNavOpen` state (`false`), render rail `hidden lg:flex`, drawer `fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] lg:static` with backdrop and `lg:hidden min-h-[44px] min-w-[44px]` hamburger in header.
2. **Dashboard `<header>` overflows at 320–390px** — `apps/web/app/dashboard/layout.js:354-432`  
   Search + portal toggle + unhidden `"Neon Cloud Live"` badge (`:410-413`) + theme + bell + `px-6` consume ~335px.  
   **Fix:** `px-3 sm:px-6 gap-2`, `hidden xl:inline-flex` on status badge, `min-w-0 flex-1` on left breadcrumb side, `shrink-0 gap-1.5 sm:gap-3` on right controls.
3. **Admin permanent `w-64` sidebar** — `apps/web/app/admin/layout.js:55-56`  
   Squeezes `<main>` to **64px** on 320px, **119px** on 375px, **512px** on 768px.  
   **Fix:** `hidden md:flex w-64 ...` + mobile sticky top bar (`md:hidden`) with slide-over drawer.
4. **Unlayered typography in `globals.css` overrides Tailwind v4 utilities** — `apps/web/app/globals.css:258-277,293-306`  
   Unlayered `h1`–`h4` and `.text-xs`/`.text-sm`/`.text-base` beat `@layer utilities` (`text-2xl`, `sm:text-sm`, `CardTitle` `text-base`).  
   **Fix:** Wrap defaults in `@layer base { ... }` and use fluid heading sizes (`clamp()`).

### Modals, Tables & Video Player
5. **`DialogContent` clips vertically & hugs mobile edges** — `apps/web/components/ui/dialog.tsx:36`  
   No `max-h`, no `overflow-y-auto`, no mobile margin on `<640px`.  
   **Fix:** `w-[calc(100%-2rem)] max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl p-4 sm:p-6`.
6. **Students tables lack `overflow-x-auto`** — `apps/web/app/dashboard/students/page.js:659-660,750-751`  
   Action buttons clip off right edge on 320–390px (both skeleton and data tables).  
   **Fix:** Wrap in `<div className="w-full overflow-x-auto">` with `min-w-[520px] sm:min-w-full`.
7. **Dashboard modals/wizards missing `dvh` height caps** —
   - `apps/web/app/dashboard/students/page.js:1164-1165` (Enroll modal)
   - `apps/web/app/dashboard/students/page.js:1333-1334` (Create Batch modal)
   - `apps/web/app/dashboard/tenants/page.js:341` (`max-h-[90vh]` → `90dvh`)
   - `apps/web/components/dashboard/course-creation-wizard.jsx:274-275,342` (`items-center` clips top; `max-h-[68vh]` → `68dvh`)
   - `apps/web/components/dashboard/command-palette.jsx:242,276` (add `w-[calc(100%-1.5rem)] max-h-[85dvh] flex flex-col`)
8. **Course Creation Wizard rigid `grid-cols-3` on mobile** — `apps/web/components/dashboard/course-creation-wizard.jsx:299,347,391`  
   Inputs shrink to ~70–80px wide at 320–375px; stepper labels truncate.  
   **Fix:** `grid-cols-1 sm:grid-cols-3`; hide inactive stepper labels below `sm`.
9. **`HlsVideoPlayer` control bar overflows 320–390px** — `apps/web/components/media/HlsVideoPlayer.jsx:664-712`  
   Combined controls (~436px) exceed available ~232–264px inside 320px viewport.  
   **Fix:** Hide volume slider on mobile (`hidden sm:block`), compact gaps/padding (`p-2 sm:p-4`, `gap-1 sm:gap-3`), hide quick-skip/speed toggles below `sm`.
10. **`HlsVideoPlayer` settings menu clipped by `overflow-hidden`** — `apps/web/components/media/HlsVideoPlayer.jsx:548,743`  
    At 320px, `aspect-video` is only 180px tall; upward-opening `bottom-10` menu clips off top.  
    **Fix:** Add `max-h-[calc(100%-3.5rem)] overflow-y-auto` or render bottom sheet on `<sm`.
11. **`HlsVideoPlayer` fullscreen broken on iOS Safari** — `apps/web/components/media/HlsVideoPlayer.jsx:434-446`  
    `container.requestFullscreen()` rejects silently on iOS yet still sets `isFullscreen = true`.  
    **Fix:** Fall back to `videoRef.current?.webkitEnterFullscreen?.()` and only toggle state on success / `fullscreenchange`.

### Public Storefront, Landing & Auth
12. **Storefront level filter bar overflows** — `apps/web/app/org/[slug]/StorefrontClient.jsx:104`  
    **Fix:** `flex flex-wrap sm:flex-nowrap overflow-x-auto` (or `grid grid-cols-2 sm:flex`).
13. **Storefront footer overflows** — `apps/web/app/org/[slug]/layout.js:87`  
    **Fix:** `flex flex-wrap items-center justify-center gap-x-6 gap-y-2`.
14. **Storefront header crowds on 320–390px** — `apps/web/app/org/[slug]/layout.js:35-69`  
    **Fix:** `min-w-0 truncate` on tenant name; `hidden sm:inline-flex` on `Student Portal`.
15. **`TiltedGridHero` fixed height clips mobile cards** — `apps/web/components/core-architecture-marquee.tsx:160`, `tilted-grid-hero.tsx:365`  
    **Fix:** `min-h-[680px] sm:min-h-[720px] md:h-[760px]` instead of hard `h-[680px]` + clip.
16. **Register subdomain input overflows at 320–375px** — `apps/web/app/register/page.js:460-472`  
    **Fix:** `min-w-0` on `<input>`, hide `https://` prefix below `sm`.
17. **Auth email identity pills overflow on long emails** — `apps/web/app/activate/page.js:186-197`, `apps/web/app/reset-password/page.js:211-222`  
    **Fix:** `flex flex-col sm:flex-row sm:items-center gap-2` + `min-w-0 truncate max-w-full`.

---

## 2. P1 High — Overflow, Clipping, iOS Zoom, Tablet Splits & `dvh`

### Global & Primitives
- Missing `overflow-x-clip` on root `html`/`body` and `min-w-0` on Admin `<main>` (`globals.css:235-250`, `layout.js:30-33`, `admin/layout.js:97`).
- iOS Safari auto-zoom on `<Input>` (`components/ui/input.jsx:9` — use `text-base md:text-sm`).
- `TabsList` centered flex clips left tab when overflowing (`components/ui/tabs.jsx:13` — add `max-w-full overflow-x-auto justify-start sm:justify-center`).
- Small touch targets on `Button size="sm"` (`h-8`, `button.tsx:21`) and `DialogPrimitive.Close` (`24x24px`, `dialog.tsx:41` → `min-h-[40px] min-w-[40px]`).

### Admin Panel
- Fixed `w-64` search input overflows 320px (`admin/users/page.js:64-66` → `w-full sm:w-64 min-w-0`).
- Long emails/slugs/job names overflow rows (`admin/users/page.js:88-95`, `admin/tenants/page.js:58-63`, `admin/jobs/page.js:69-72` → `min-w-0 flex-1`, `break-all`).
- Non-wrapping page headers (`admin/page.js:90`, `admin/jobs/page.js:94` → `flex-col sm:flex-row`).
- 5-col KPI grid cramped at `1024px` (`admin/page.js:110,119` → `grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5`).
- Chart Y-axis clip (`left: -16` → `0`) and long X-axis names (`admin/page.js:186,252,254`).

### Dashboard
- Main column missing `min-w-0`; excessive `p-6` mobile padding; `min-h-screen` → `min-h-dvh` (`dashboard/layout.js:89,102,352,435`).
- Analytics chart headers collide, X-axis lacks `minTickGap={24}`, 5th KPI card orphaned (`analytics/page.js:158,230-264`, `analytics-hub.jsx:103-147`).
- Tenants modal `grid-cols-4` color presets cramped + URL wrap (`tenants/page.js:194,409` → `grid-cols-2 sm:grid-cols-4`, `break-all`).
- Dashboard Overview KPI `grid-cols-2 p-5` tight on 320px; header search wrap; `flex block` conflict (`dashboard/page.js:645-647,718-733,790`).
- Settings 5-tab grid orphans 5th tab; avatar row crowds (`settings/page.js:407,488,522,1165`).
- Media Library filter bar lacks `flex-wrap` (`media/page.js:104-121,144-150`).
- Breadcrumb crowds mobile header (`components/dashboard-breadcrumb.jsx:64,94` → hide parents below `sm`).

### Player, Courses & Assessments
- Modal tab bars overflow (`mcq-quiz-builder-modal.jsx:290-326`, `assignment-builder-modal.jsx:185-221` → `overflow-x-auto whitespace-nowrap`).
- Question editor header unwrapped (`mcq-quiz-builder-modal.jsx:416-443` → `flex-wrap`).
- Grading split-pane cramped on tablet + fixed `h-[580px]` (`instructor-grading-workbench.jsx:256-272` → `xl:grid-cols-12`, `h-[55dvh] md:h-[480px] xl:h-[580px]`).
- Lesson `CardHeader` crushes title (`courses/[id]/learn/page.js:149-175` → `flex-col sm:flex-row`).
- Course detail tabs wrap with broken underline (`courses/[id]/page.js:407` → `overflow-x-auto whitespace-nowrap`).
- Direct URL `max-w-sm` overflows 320px (`courses/[id]/page.js:612` → `max-w-full`).
- Assignment receipt squeezes filename (`assignment-submission-player.jsx:384-395` → `flex-col sm:flex-row`).
- `HlsVideoPlayer` sub-44px buttons (`h-8 w-8`) & `h-2` seek bar (`HlsVideoPlayer.jsx:636,669-731,815`).

### Public & Auth
- `min-h-screen` / `min-h-[85vh]` → `100dvh` / `85dvh` (`layout.js:34`, `courses/[id]/page.js:118,128,144`, `login/page.js:194`, `register/page.js:215`, `forgot-password/page.js:90,261`, `reset-password/page.js:113,332`, `activate/page.js:97,285`, `parallax-scrolling.tsx:66`).
- Storefront card footer crowds (`StorefrontClient.jsx:161` → `flex-wrap gap-3`).
- Course detail header/footer/badge wrap & preview modal `max-h-[90dvh]`; `sticky top-24` → `lg:sticky lg:top-24` (`courses/[id]/page.js:187-197,498,552`, `CourseDetailClient.jsx:40,138,198,222`).
- Modal edge padding/height (`apple-cards-carousel.tsx:216`, `t/[slug]/courses/page.js:801`, `courses/page.js:735`).
- Course filter `<select>` overflow (`courses/page.js:390-415` → `w-full sm:w-auto max-w-full`).
- Touch targets `<44px` (`public-navbar.jsx:96`, `apple-cards-carousel.tsx:136,144,218`, `site-footer.tsx:125-152`).

---

## 3. P2 Medium — Polish, Edge Cases & Tablet Rhythm

- **Overlay z-index & collision bounds:** `dropdown-menu.jsx:33,47` & `tooltip.jsx:17` add `collisionPadding={8}` + tiered z-index (`z-50` dialog, `z-[60]` dropdown, `z-[70]` tooltip); `dialog.tsx:62` add `gap-2 sm:gap-0` on `DialogFooter`.
- **Card padding on 320px:** `card.jsx:19,44,51` → `p-4 sm:p-6`.
- **Explicit viewport meta:** `layout.js:23-26` add `export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }`.
- **Lesson viewer polish:** `HlsVideoPlayer.jsx:586-592` resume toast position; `courses/[id]/lesson/[lessonId]/page.js:478` PDF min-height, `:850` drawer tab label, `:366` action wrap; duplicate `<LiveClasses>` in `courses/[id]/learn/page.js:241,293`.
- **Uploader & builders:** `media-uploader.jsx:251-299` filename stack + `max-w-full`; `dvh` caps on `assignment-builder-modal.jsx:155`, `mcq-quiz-builder-modal.jsx:261,349`, `courses/[id]/page.js:826`; tiny move/delete buttons (`courses/[id]/page.js:548,639`, `mcq-quiz-builder-modal.jsx:391`, `mcq-quiz-player.jsx:305,383`).
- **Pricing & marketing micro-wraps:** `pricing-5/index.tsx:78` (`md:grid-cols-2 lg:grid-cols-3`), `feature-workflow-explorer.jsx:199,243,356,391`, `interactive-product-showcase.jsx:279,308`, `register/page.js:567`, `t/[slug]/courses/page.js:317,560,570,874`, `courses/page.js:765`, `t/[slug]/courses/page.js:826`, `core-architecture-marquee.tsx:249`.
- **Live & students polish:** `live/page.js:103` (`flex-1`), `live-classes.jsx:171,175` (`min-w-0 w-full` on `datetime-local`), `students/page.js:609` (`overflow-x-auto`), `student-class-card.jsx:47` (tap target), `admin/layout.js:76` (`min-h-[44px]`), `admin/page.js:194-195,207,254-255` (`fontSize: 12`, `flex-wrap`), `breadcrumb.jsx:47` (`truncate`).

---

## Verified Clean Areas
- `@media (prefers-reduced-motion: reduce)` present in `apps/web/app/globals.css:3-10`.
- `apps/web/app/page.js` hero, `contact`, `features`, `pricing`, `solutions` scale cleanly with `min-h-[100dvh]`.
- `public-navbar.jsx` is single-line `h-16` on desktop with mobile toggle at `md:`.
- `comparison-section.tsx`, `rapid-onboarding-timeline.tsx`, `pricing-interactive.jsx`, `solution-audience-switcher.jsx`, `site-footer.tsx` watermark all collapse cleanly.

---

## Recommended Fix Waves
1. **Wave 1 (Shells + Foundation — biggest win fast):** `globals.css` (`@layer base` + `overflow-x-clip`), `dashboard/layout.js` (drawer + header), `admin/layout.js` (drawer + `min-w-0`), `dialog.tsx`, `input.jsx` (`text-base md:text-sm`), `tabs.jsx`.
2. **Wave 2 (Core Product Mobile UX):** `HlsVideoPlayer.jsx` (controls + settings sheet + iOS fullscreen), `students/page.js` (table scroll + modals), `course-creation-wizard.jsx`, `command-palette.jsx`, `courses/[id]/page.js` + `learn/page.js` + `lesson/[lessonId]/page.js`.
3. **Wave 3 (Assessments, Admin Pages & Storefront):** `mcq-quiz-builder-modal.jsx`, `assignment-builder-modal.jsx`, `instructor-grading-workbench.jsx`, `admin/{page,users,tenants,jobs}.js`, `org/[slug]/*`, `register/page.js`, `activate/page.js`, `reset-password/page.js`, `TiltedGridHero`.
4. **Wave 4 (P2 Polish + `dvh` sweep):** `min-h-screen` → `min-h-[100dvh]`, remaining touch targets (`>=44px`), chart ticks, overlay collision padding & z-index tiers.
