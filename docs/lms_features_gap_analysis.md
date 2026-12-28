# EducationOS (EOS) vs. LMS Core Features Gap Analysis

**Document Code:** DOC-18  
**Updated:** 2026-12-26 (verified against `courseFeatures` @ `4e8ee83`)  
**Scope:** Education Operating System (EOS) Monorepo vs. Industry Standard LMS Feature Specifications  
**Status:** Living Architecture & Audit Specification  

---

## Executive Summary

This document establishes a baseline audit comparing the **Education Operating System (EOS)** codebase against the 14 Core Feature Categories of a modern enterprise Learning Management System (LMS).

EOS is engineered as a Clean Architecture, Domain-Driven Design (DDD) modular monolith with multi-tenant data isolation, Neon Cloud PostgreSQL, Fastify REST APIs, Cloudflare R2 object storage with HLS adaptive bitrate video transcoding, Google Meet/Calendar live classes, and a Next.js 16 App Router frontend.

### Summary Metrics

```mermaid
pie title EducationOS LMS Feature Readiness (84 Sub-Features)
    "Complete (Implemented & Integrated)" : 27
    "Incomplete / Partial (WIP or Basic)" : 25
    "Gap (Missing Entirely)" : 32
```

| Total Sub-Features Assessed | Complete (Ready) | Incomplete (Partial / Basic) | Gap (Not Built) |
| :---: | :---: | :---: | :---: |
| **14 Categories (84 items)** | **27 (32%)** | **25 (30%)** | **32 (38%)** |

> **Major additions since the prior DOC-18 revision:** Versioned assignments & file submissions (`assignments.js`), rubrics & weighted gradebook (`learning.js`), server-side quiz attempts/scoring (single-choice + multi-select `MULTIPLE_CHOICE`), live classes with Google Meet + Calendar OAuth PKCE (`liveClasses.js`, `liveClassGoogleCalendar.js`), tenant analytics (`/dashboard/analytics`), media & transcode library (`/dashboard/media`), platform super-admin console (`/admin/*`), tenant SaaS Razorpay billing worker & scheduler (`apps/worker/src/services/billing.js`), `@fastify/helmet` + `@fastify/rate-limit`, and worker `/health`, `/ready`, `/metrics` server.

---

## High-Level Status by Category

| Category | Status Overview | Implemented Strengths | Primary Gaps |
| :--- | :---: | :--- | :--- |
| **1. User & Role Management** | 🟡 **Partial** | Multi-tenant RBAC, JWT + rotated refresh sessions, tenant suspension | No SSO/OAuth2/SAML, no MFA, no CSV bulk import |
| **2. Course Creation & Management** | 🟡 **Partial** | Course wizard, publish flow, HLS video, PDFs, media library, storefront | No drag-and-drop builder, no SCORM/xAPI/LTI, no cloning/prereqs |
| **3. Content Delivery & Learning** | 🟡 **Partial** | HLS ABR streaming, notes cloud sync, bookmarks with video seek | No native mobile apps, no offline mode, no captions/transcripts |
| **4. Assessment & Evaluation** | ✅ **Substantial** | Server-graded quizzes, versioned PDF assignments, rubrics, weighted gradebook | No question banks/randomization, no essay/matching, no proctoring |
| **5. Progress Tracking & Reporting** | 🟡 **Partial** | Real-time analytics dashboard, completion tracking, platform overview | No exportable/scheduled reports, no watch-time telemetry, no at-risk ML |
| **6. Communication & Collaboration** | 🟡 **Partial** | Google Meet + Calendar OAuth live classes, transactional emails via outbox | No discussion forums, no internal chat/announcements, no SMS/Web Push |
| **7. Engagement & Gamification** | ❌ **Major Gap** | Dashboard UI trophy & badge visuals | No backend gamification ledger, no certificates, no course ratings |
| **8. Certification & Compliance** | ❌ **Major Gap** | Credit tracking, tenant activity feed, `RecordAuditLogUseCase` (unwired) | No automated PDF certificates, no expiry/recertification |
| **9. Administration & Configuration** | ✅ **Substantial** | Institute admin + Platform Super-Admin (`/admin`), branding, multi-tenancy | No course approval workflows, no i18n UI dictionary |
| **10. Integrations & Interoperability** | ❌ **Major Gap** | Cloudflare R2, Resend, Google Calendar OAuth, Razorpay worker | No OpenAPI/Swagger, no outgoing webhooks, no LTI/SCORM/SIS/CRM |
| **11. E-Commerce & Monetization** | 🟡 **Partial** | Storefront pricing, Razorpay *tenant* SaaS billing sync & scheduler | Student course checkout disabled (`403`); no coupons, bundles, invoices |
| **12. Security, Privacy & Compliance** | ✅ **Substantial** | RBAC, httpOnly cookies, timing-safe CSRF, helmet, rate limits, hashed resets | No GDPR export/erasure UI, no CIDR IP allowlisting |
| **13. Accessibility & Inclusivity** | 🟡 **Partial** | Dark mode, `prefers-reduced-motion`, Radix primitives, `<img>` alt text | No WCAG 2.1 AA audit, no WebVTT closed captions, no RTL |
| **14. Performance, Scalability & Support**| ✅ **Substantial** | Modular monolith DDD, `SKIP LOCKED` queue, outbox retry, worker health/metrics | No multi-region clustering, no ticketing helpdesk, `/contact` unwired |

---

## Detailed Comparative Breakdown

### 1. User & Role Management

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Multiple roles** | 🟡 **Incomplete** | `packages/infrastructure/database/src/seed/rbac-defaults.js` seeds `ADMIN`, `INSTRUCTOR`, `STUDENT`. | Missing explicit `MANAGER` and `GUEST` permission bundles. |
| **Role-based access control (RBAC)** | ✅ **Complete** | `roleAssignmentsTable`, `authorize.js`, `0008_tenant_member_status.sql`. | Tenant-scoped permissions and member suspension (`PATCH /internal/team/:userId/status`). |
| **User registration & self-enrollment** | ✅ **Complete** | `/api/v1/public/auth/register`, free enrollment routes in `public/index.js`. | Paid self-enrollment awaits student checkout gateway. |
| **Bulk import (CSV)** | ❌ **Gap** | None found. | No CSV parser or batch user creation endpoint. |
| **SSO, social login, MFA** | ❌ **Gap** | Auth is email/password with bcrypt. | Google OAuth exists only for Calendar/Meet, not user login; no SAML or TOTP MFA. |
| **Groups, cohorts, departments** | 🟡 **Incomplete** | `batchesTable`, `organizationsTable`, `userTenantMembershipsTable`. | Supports cohort batches and branch organizations; no nested department trees. |
| **Personal profiles & dashboards** | ✅ **Complete** | `apps/api/src/routes/v1/internal/users.js`, `apps/web/app/dashboard/page.js`. | Profile editing & role-aware dashboards. |

---

### 2. Course Creation & Management

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Course builder with drag-and-drop** | 🟡 **Incomplete** | `course-creation-wizard.jsx`, `apps/web/app/dashboard/courses/[id]/page.js`, `PATCH /courses/:id/modules/order`. | Reordering API & UI exist; no drag-and-drop library (`@dnd-kit`). |
| **Multiple content types (SCORM, xAPI, LTI, etc.)** | 🟡 **Incomplete** | Supports `VIDEO` (HLS/MP4), `DOCUMENT` (PDF), `QUIZ`, `ASSIGNMENT`, and Live Classes. | **Gap:** No runtime for SCORM 1.2/2004, xAPI, cmi5, H5P, or LTI 1.3. |
| **Content library & reusable objects** | ✅ **Complete** | `apps/web/app/dashboard/media/page.js`, `GET/POST/DELETE /internal/media`, Cloudflare R2. | Tenant-scoped asset listing, transcode retry, and safe deletion. |
| **Course templates and cloning** | ❌ **Gap** | None found. | No clone/duplicate endpoint for courses or syllabi. |
| **Versioning, drafts, scheduled publishing** | 🟡 **Incomplete** | `status`, `version`, and `POST /internal/academics/courses/:id/publish`. | No scheduled release timer or diff/branch version control. |
| **Prerequisites & learning paths** | ❌ **Gap** | None found. | No course prerequisite validation or sequential course dependencies. |
| **Course catalog with search & tags** | ✅ **Complete** | `/courses`, `/catalog`, `/t/[slug]/courses`, `/storefront/:slug`. | Catalog with search, level filters, credit display, and storefront branding. |
| **Multilingual content support** | 🟡 **Incomplete** | `language` column on `courses` (defaults to `'en'`). | No multi-language translation management or alternate audio tracks. |

---

### 3. Content Delivery & Learning Experience

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Responsive web interface** | ✅ **Complete** | Next.js 16 App Router + Tailwind v4 + Drawer menus. | Standalone `h-screen` issues removed. |
| **Native mobile apps** | ❌ **Gap** | Only a promotional web banner exists. | No React Native, Flutter, iOS, or Android apps. |
| **Offline access & progress sync** | ❌ **Gap** | None found. | No Service Worker caching, IndexedDB offline store, or background sync. |
| **Video streaming (HLS, controls, captions)** | 🟡 **Incomplete** | `apps/worker/src/services/transcoder.js`, `HlsVideoPlayer.jsx`. | Multi-bitrate HLS (360p, 720p, 1080p). **Gap:** No WebVTT closed captions or transcripts. |
| **Self-paced & cohort-based modes** | ✅ **Complete** | Cohort batches (`batchesTable`), live classes, and self-paced lesson player. | Supports both self-paced and scheduled batch delivery. |
| **Bookmarks, notes, resume playback** | ✅ **Complete** | `lessonNotesTable`, `lessonBookmarksTable`, `learning.js`. | Cloud-synced notes with debounce + timestamped bookmarks. |
| **Adaptive recommendations & AI** | ❌ **Gap** | None found. | No recommendation engine or AI tutor (`packages/domains/ai` not created). |
| **Microlearning support** | 🟡 **Incomplete** | Chapter timeline splits and modular lessons. | No spaced-repetition scheduler or push nudges. |

---

### 4. Assessment & Evaluation

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Quizzes & exams (various question types)** | 🟡 **Incomplete** | `packages/domains/learning/application/quiz.js`, `ScoringService.js`, `learning.js`. | Server-graded single-choice & multi-select `MULTIPLE_CHOICE`. **Gap:** No essay, fill-in-the-blank, or matching. |
| **Question banks with randomization** | ❌ **Gap** | Quizzes are stored inside `lesson_modules`. | No standalone question repository or randomized question draws. |
| **Timed tests, attempt limits, proctoring** | 🟡 **Incomplete** | `POST /quizzes/start`, `GET/POST /quizzes/:moduleId/attempts` in `learning.js`. | Server-side attempt tracking built; no proctoring SDK integration. |
| **Assignment submission & file uploads** | ✅ **Complete** | `0002_assignment_submissions.sql`, `apps/api/src/routes/v1/internal/assignments.js`, `assignment-submission-player.jsx`. | Versioned student submissions, file hash validation, secure download endpoint. |
| **Rubrics and grading scales** | ✅ **Complete** | Rubric JSON + `passing_score` in `assignment_submissions`, `PATCH /score-results/:id/override`, `POST /grade-items/:gradeItemId/manual-score`. | Configurable rubrics, pass thresholds, manual score overrides, and statuses. |
| **Auto-grading & manual grading** | ✅ **Complete** | `ScoringService.js`, `PATCH /assignments/submissions/:id/grade`, `instructor-grading-workbench.jsx`. | Server-side quiz auto-grading + instructor manual grading workbench. |
| **Peer review, self-assessment, surveys** | ❌ **Gap** | None found. | No peer review workflows or survey modules. |
| **Gradebook with weighted grading** | ✅ **Complete** | `GET /courses/:courseId/gradebook`, `GET /courses/:courseId/my-scores`, `GET /scores/my-summary`, `GET /scores/tenant-summary`, `course-gradebook.jsx`. | Full gradebook API and instructor/student score views. |

---

### 5. Progress Tracking & Reporting

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Learner progress & completion tracking** | ✅ **Complete** | `studentProgressTable` (unique index via `0001_progress_and_notes.sql`), `/courses/:id/progress`. | Real-time percentage calculation and deduplicated completion records. |
| **Time-spent & engagement analytics** | 🟡 **Incomplete** | `apps/web/app/dashboard/analytics/page.js`, `GET /internal/academics/analytics`. | Real KPIs & course breakdown; lacks granular video watch-time telemetry. |
| **Custom, scheduled, exportable reports** | ❌ **Gap** | None found. | No CSV/PDF report generation or automated report scheduling. |
| **Dashboards (learners, instructors, admins)**| ✅ **Complete** | `/dashboard`, `/dashboard/analytics`, `/admin` platform overview. | Dedicated portals for learners, instructors, institute admins, and platform operators. |
| **Skills gap & competency tracking** | ❌ **Gap** | None found. | No competency framework or skill taxonomy. |
| **Predictive insights (at-risk detection)** | ❌ **Gap** | None found. | No automated heuristic or ML model to flag inactive students. |

---

### 6. Communication & Collaboration

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Discussion forums & Q&A boards** | ❌ **Gap** | None found. | No discussion threads, comments, or lesson Q&A boards. |
| **Announcements & internal messaging** | ❌ **Gap** | None found. | No campus announcement feed or direct student-instructor messaging. |
| **Email, SMS, push notifications** | 🟡 **Incomplete** | `ResendMailProvider.js` via outbox queue (`apps/worker`). | Transactional emails (activation, password reset, invites); no SMS or Web Push. |
| **Live chat & chatbot support** | ❌ **Gap** | None found. | No live chat widget or AI learning assistant. |
| **Virtual classroom (Zoom, Teams, Meet)** | ✅ **Complete** | `0004_live_classes.sql`, `0005_google_calendar.sql`, `liveClasses.js`, `liveClassGoogleCalendar.js`, `/dashboard/live`, `/dashboard/courses/[id]/live`. | Batch-scoped live classes with Google Meet + Calendar OAuth PKCE sync. |
| **Wikis, shared documents, group work** | ❌ **Gap** | None found. | No collaborative doc editor or group project workspace. |
| **Calendar and event scheduling** | 🟡 **Incomplete** | Google Calendar integration for live classes + `/dashboard/live`. | Lacks general recurring campus calendar or `.ics` feed export. |

---

### 7. Engagement & Gamification

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Badges, points, leaderboards** | 🟡 **Incomplete** | Trophy & badge UI components in dashboard. | No backend points ledger, badge award rules, or cohort leaderboards. |
| **Certificates & digital credentials** | ❌ **Gap** | Copy mentions certificates on marketing/storefront pages only. | No certificate PDF generator, verification hash, or Open Badges API. |
| **Social learning (likes, shares, comments)** | ❌ **Gap** | None found. | No social interactions or community activity feeds. |
| **Learner feedback & course ratings** | ❌ **Gap** | None found. | No 5-star rating schema or student review collection. |

---

### 8. Certification & Compliance

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Automated certificate generation** | ❌ **Gap** | None found. | No HTML/PDF rendering canvas for diplomas. |
| **Expiry, recertification, renewal alerts**| ❌ **Gap** | None found. | No expiration dates or recertification cron tasks. |
| **Continuing education (CE/CPD) credits** | 🟡 **Incomplete** | `credits` integer field on `coursesTable`. | Stores academic credits; lacks formal CPD accreditation reporting. |
| **Audit trails and activity logs** | 🟡 **Incomplete** | `GET /internal/tenants/current/activity` (outbox/delivery feed) and `RecordAuditLogUseCase` in `packages/domains/platform`. | `RecordAuditLogUseCase` is unit-tested but not yet wired into `apps/api` routes. |
| **Compliance training escalation** | ❌ **Gap** | None found. | No overdue compliance reminders or managerial escalation triggers. |

---

### 9. Administration & Configuration

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Centralized admin console** | ✅ **Complete** | Institute Admin (`/dashboard/*`) + Platform Super-Admin (`/admin/*` + `/api/v1/admin/*`). | Covers tenants, users, session revocation, jobs/outbox retry, media, analytics. |
| **Branding & white-labeling** | ✅ **Complete** | Dynamic theme engine, custom hex palettes, `apps/web/app/dashboard/settings/page.js`. | *(Note: legacy `/org/[slug]` client views still have hardcoded indigo/zinc classes.)* |
| **Multi-tenancy for institutions** | ✅ **Complete** | `tenantsTable`, `apps/web/proxy.js` subdomain proxy, `0008_tenant_member_status.sql`. | Isolated tenant partitions with `{slug}.{rootDomain}` routing. |
| **Automated enrollment notifications** | ✅ **Complete** | Outbox `EnrollmentCreated` event triggers worker email with activation link. | Automated transactional email delivery upon student addition. |
| **Course approval workflows** | ❌ **Gap** | None found. | No multi-step approval workflow (e.g., Instructor → Dean → Published). |
| **Language & localization settings** | 🟡 **Incomplete** | Stored in user profile and course metadata. | No UI internationalization dictionary (e.g., `next-intl` or `i18next`). |
| **Backup, restore, retention policies** | 🟡 **Incomplete** | Relies on Neon Cloud Postgres automated continuous backups. | No self-service admin UI for snapshot export or custom data retention. |

---

### 10. Integrations & Interoperability

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Open APIs & webhooks** | 🟡 **Incomplete** | RESTful Fastify API with modular routes. | **Gap:** No public developer API keys, OpenAPI/Swagger UI, or outgoing webhooks. |
| **HR systems (HRIS), SIS, CRM** | ❌ **Gap** | None found. | No sync connectors for Workday, Banner, Canvas SIS, or Salesforce. |
| **Content marketplaces & libraries** | ❌ **Gap** | None found. | No import connectors for Coursera, Udemy, or LinkedIn Learning. |
| **Plagiarism detection** | ❌ **Gap** | None found. | No integration with Turnitin, Copyleaks, or Unicheck. |
| **Standards (SCORM, xAPI, LTI, QTI)** | ❌ **Gap** | None found. | Complete gap on e-learning interoperability standards. |

---

### 11. E-Commerce & Monetization

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Course pricing & public storefront** | ✅ **Complete** | `/storefront/:slug/courses`, `/courses`, `/t/[slug]/courses`. | Displays course prices, credits, curriculum outlines, and previews. |
| **Payment gateway (Stripe, PayPal, Razorpay)** | 🟡 **Incomplete** | `apps/worker/src/services/billing.js`, `razorpay.js`, and `scheduler/index.js` implement **tenant SaaS** Razorpay billing sync. | **Gap:** Student course checkout is still disabled (`courseAvailability.js:14` returns `403 Paid checkout is currently unavailable.`). |
| **Bundles, coupons, subscriptions** | ❌ **Gap** | None found (for student purchases). | No discount codes, course bundles, or student subscription plans. |
| **Invoicing & tax handling** | ❌ **Gap** | Razorpay invoice lookup exists for tenant billing only. | No VAT/GST calculation or downloadable student PDF tax invoices. |
| **Affiliate & reseller management** | ❌ **Gap** | None found. | No referral links or affiliate revenue sharing. |

---

### 12. Security, Privacy & Compliance

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Data encryption (in transit & at rest)** | ✅ **Complete** | Neon Cloud TLS/Postgres, bcrypt password hashing, SHA-256 tokens, encrypted Google OAuth refresh tokens. | Strong cryptographic defaults across auth, storage, and integrations. |
| **Session security, CSRF & rate limiting** | ✅ **Complete** | `authCookies.js`, `timingSafeEqual` CSRF, `@fastify/helmet`, `@fastify/rate-limit`, `0007_password_reset_tokens.sql`. | httpOnly cookies, rotated refresh tokens, single-use hashed reset tokens. |
| **GDPR / FERPA / HIPAA Compliance** | 🟡 **Incomplete** | Soft-delete columns (`deletedAt`, `deletedBy`) exist across models. | Missing self-service GDPR "export my data" or "delete account" flows. |
| **Architecture security & static audits** | ✅ **Complete** | `.dependency-cruiser.js`, `security-hardening.test.js`, `media-security.test.js`, `enrollment-security.test.js`. | Automated boundary rules and security regression tests. |
| **IP restrictions & session kill-switch** | 🟡 **Incomplete** | `POST /api/v1/admin/users/:id/revoke-sessions` implemented for operators. | Missing organization-level CIDR IP allowlisting. |

---

### 13. Accessibility & Inclusivity

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **WCAG 2.1 Compliance** | 🟡 **Incomplete** | Radix UI primitives, `prefers-reduced-motion`, `<img>` `alt` text. | 3 `alert()` calls remain in `mcq-quiz-builder-modal.jsx`; no formal screen-reader audit yet. |
| **Dark mode & high-contrast themes** | ✅ **Complete** | Tailwind v4 semantic tokens with dark/light switching. | Legacy `/org/[slug]` client views still need token migration. |
| **Captions & audio descriptions** | ❌ **Gap** | None found. | Video pipeline does not generate or display WebVTT subtitle tracks. |
| **Right-to-Left (RTL) language support** | ❌ **Gap** | None found. | Missing `dir="rtl"` layout styles for Arabic/Hebrew. |

---

### 14. Performance, Scalability & Support

| Sub-Feature | Status | Evidence in Codebase | Notes / Gaps |
| :--- | :---: | :--- | :--- |
| **Scalable micro-architecture** | ✅ **Complete** | Modular Monolith (Clean Architecture + DDD bounded contexts). | Clean domain boundaries allow extracting services if scale requires. |
| **High-throughput background jobs** | ✅ **Complete** | `outbox_events` with retry/idempotency (`0009`), Postgres `SKIP LOCKED`, `apps/worker/src/health/index.js` (`/health`, `/ready`, `/metrics`). | Decoupled async video encoding, email dispatch, and tenant billing sync. |
| **Media delivery scalability** | ✅ **Complete** | Cloudflare R2 object storage + presigned upload URLs + FFmpeg HLS ABR. | Large media bypasses API servers. |
| **Built-in help center & tutorials** | 🟡 **Incomplete** | Onboarding timeline, `/features`, `/solutions`, and `/docs`. | No interactive product tour or end-user helpdesk knowledge base. |
| **Customer support (chat/tickets)** | 🟡 **Incomplete** | `/contact` inquiry form page exists (`apps/web/app/contact/page.js`). | Form is client-side state only; no backend/ticket persistence wired. |

---

## Prioritized Next Steps

### Phase 1: Commercial Launch & Audit Completeness
1. **Student Course Checkout:** Wire Razorpay/Stripe checkout for paid storefront courses (replacing the `403` guard in `courseAvailability.js`).
2. **Wire Platform Audit Logs:** Connect `RecordAuditLogUseCase` (`packages/domains/platform`) into sensitive API mutations (tenant suspension, role changes, grading overrides, session revocations).
3. **Wire `/contact` Form:** Back `apps/web/app/contact/page.js` with an API endpoint that dispatches notifications via the outbox/email worker.

### Phase 2: Community & Credentialing
1. **Certificates:** Render verifiable completion PDFs with a verification hash endpoint.
2. **Discussions & Announcements:** Add lesson-level Q&A threads and campus announcements.
3. **Question Banks & Rich Assessments:** Extract reusable question banks with randomization and essay/short-answer types.

### Phase 3: Enterprise Standards & Scale
1. **SSO/MFA & Bulk Import:** Add Google/SAML SSO, TOTP MFA, and CSV roster import.
2. **Accessibility & Interoperability:** Automated WebVTT subtitle generation in FFmpeg worker, i18n/RTL, OpenAPI/webhooks, and SCORM/LTI 1.3.
