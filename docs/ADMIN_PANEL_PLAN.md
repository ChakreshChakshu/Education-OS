# EducationOS Admin Panel — Architecture & Implementation Plan

> **Updated:** 2026-12-26 (refreshed against `courseFeatures` @ `4e8ee83`)  
> Grounded in the current EducationOS codebase (`apps/api`, `apps/web`, `apps/worker`, `packages/infrastructure/database`). Both Tier 1 (Institute Admin) and Tier 2 (Platform Super-Admin) are now **implemented**, with only minor follow-ups noted below.

---

## 1. Current Baseline (What Exists Today — Verified on `4e8ee83`)

| Surface | Path / Route | Status | Capability |
|---|---|---|---|
| **Overview** | `apps/web/app/dashboard/page.js` | ✅ Built | Role-aware overview (Admin/Instructor vs Student) |
| **Analytics** | `apps/web/app/dashboard/analytics/page.js` + `GET /internal/academics/analytics` | ✅ Built | Active students, completion, quiz pass rate, pending grading, course breakdown |
| **Live Schedule** | `apps/web/app/dashboard/live/page.js` + `GET /internal/academics/live-classes` | ✅ Built | Cross-course live class schedule with Google Meet + Calendar OAuth |
| **Media Library** | `apps/web/app/dashboard/media/page.js` + `GET/POST/DELETE /internal/media` | ✅ Built | Tenant media listing, transcode retry, deletion |
| **Courses & LMS** | `apps/web/app/dashboard/courses/page.js`, `[id]/page.js` | ✅ Built | Create/publish courses, modules, Grading Workbench, weighted gradebook, Live Classes |
| **Students & Batches** | `apps/web/app/dashboard/students/page.js` + `PATCH /internal/team/:userId/status` | ✅ Built | Roster, batches, enrollment, status updates, tenant-scoped member suspension |
| **Settings & Team** | `apps/web/app/dashboard/settings/page.js` + `GET /internal/tenants/current/activity` | ✅ Built | Profile, Security, Branding, Team & Instructors (`ADMIN`/`INSTRUCTOR`), Activity & Delivery feed |
| **Workspaces** | `apps/web/app/dashboard/tenants/page.js` | ✅ Built | Switch/create tenant workspaces |
| **Platform Super-Admin** | `apps/web/app/admin/{login,page,tenants,users,jobs}` + `/api/v1/admin/*` | ✅ Built | Operator login, overview/health, tenant directory & suspend toggle, user search & session revoke, job/outbox monitor & retry |
| **RBAC & Migration** | `packages/infrastructure/database/src/seed/rbac-defaults.js`, `migrations/0006_platform_admin.sql` | ✅ Built | `ADMIN`, `INSTRUCTOR`, `STUDENT`, `user.suspend`, `users.is_platform_admin` |

### Remaining Small Gaps vs. Original Plan
- No dedicated `/admin/health` page (system/integration health summary is rendered inside `/admin/page.js` overview instead).
- No bulk CSV student import yet.
- Platform `RecordAuditLogUseCase` exists in `packages/domains/platform` with tests, but is not yet wired into `apps/api` routes.

---

## 2. Two-Tier Admin Architecture

EducationOS separates **Tenant-Scoped Institute Administration** (`/dashboard/*`) from **Operator-Wide Platform Administration** (`/admin/*`):

```
┌─────────────────────────────────────────────────────────────────────────┐
│ Tier 1: Institute Admin (/dashboard/*)                                  │
│ Auth: Authenticated user + tenant role ADMIN (tenant.manage)            │
│ Scope: Strictly isolated to request.tenantId                            │
├─────────────────────────────────────────────────────────────────────────┤
│ • Overview & Analytics (/dashboard/analytics)                    [NEW]  │
│ • Cross-Course Live Schedule (/dashboard/live)                   [NEW]  │
│ • Media & Transcode Library (/dashboard/media)                   [NEW]  │
│ • Students, Batches & Suspension (/dashboard/students)         [EXTEND] │
│ • Team, Branding & Activity Log (/dashboard/settings)          [EXTEND] │
└─────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────┐
│ Tier 2: Platform Super-Admin (/admin/*)                                 │
│ Auth: Platform operator gate (users.is_platform_admin OR env/RBAC)      │
│ Scope: Cross-tenant read/control, zero tenant data leakage to non-ops   │
├─────────────────────────────────────────────────────────────────────────┤
│ • Tenants & Institutions (/admin/tenants)                        [NEW]  │
│ • Global Users & Sessions (/admin/users)                         [NEW]  │
│ • Outbox & Worker Jobs Queue (/admin/jobs)                       [NEW]  │
│ • System Integrations & Health (/admin/health)                   [NEW]  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Phase 1 — Institute Admin Completion (`/dashboard/*`)

**Goal:** Give institute `ADMIN`s full operational control over their own tenant without touching cross-tenant data.

### 3.1 Backend Endpoints (`apps/api/src/routes/v1/internal/`)

1. **Analytics (`GET /internal/academics/analytics`)** `[NEW]`
   - **Guard:** `authorize('tenant.manage')` + `requireTenant`
   - **Data sources (existing tables):**
     - `enrollments`: active / completed / dropped counts, 30-day enrollment trend
     - `student_progress`: average completion %, top/bottom courses by completion
     - `quiz_attempts`: pass rate, average score
     - `assignment_submissions`: pending grading count (`status = 'SUBMITTED'`)
     - `live_classes`: upcoming + ongoing count (`ends_at > NOW() AND cancelled_at IS NULL`)
   - **Contract:** `{ success: true, data: { summary, courseBreakdown, pendingGrading } }`

2. **Media Library (`GET /internal/media`, `DELETE /internal/media/:id`, `POST /internal/media/:id/retry`)** `[NEW]`
   - **Guard:** `authorize('media.upload')` (GET) / `authorize('tenant.manage')` (DELETE/retry)
   - **File:** `apps/api/src/routes/v1/internal/media.js`
   - **Behavior:**
     - `GET /internal/media`: lists `media_assets` where `tenant_id = request.tenantId AND deleted_at IS NULL` with `status` (`ENCODING` / `READY` / `FAILED`), `size_bytes`, `mime_type`, and lesson usage count.
     - `POST /internal/media/:id/retry`: re-queues `MediaUploaded` in `outbox_events` if `status = 'FAILED'`.
     - `DELETE /internal/media/:id`: soft-deletes DB row and deletes object from `PrivateStorageProvider` if unreferenced by active `lesson_modules`.

3. **Cross-Course Live Classes (`GET /internal/academics/live-classes`)** `[NEW]`
   - **Guard:** `authorize('lesson.publish')` + `requireTenant`
   - **Behavior:** Lists all upcoming & ongoing `live_classes` across all courses in `request.tenantId`, joined with `courses` and `batches`.

4. **User Suspension in Tenant (`PATCH /internal/team/:userId/status`)** `[NEW]`
   - **Guard:** `authorize('user.suspend')` + `requireTenant` (permission already exists in `rbac-defaults.js`!)
   - **Behavior:** Allows suspending/reactivating a student or staff member belonging to `request.tenantId`, and revoking their active `user_sessions` on suspend. Blocks self-suspension and last-admin suspension.

5. **Tenant Activity & Delivery Feed (`GET /internal/tenants/current/activity`)** `[NEW]`
   - **Guard:** `authorize('tenant.manage')`
   - **Behavior:** Reads recent `outbox_events` / `jobs` scoped to `request.tenantId` (invitations sent, video transcodes, status) so admins can verify whether invitation emails succeeded or failed.

### 3.2 Frontend Pages (`apps/web/app/dashboard/`)

1. **`/dashboard/analytics` (`apps/web/app/dashboard/analytics/page.js`)** `[NEW]`
   - KPI cards (Active Students, Avg Completion, Quiz Pass Rate, Pending Grading).
   - Per-course breakdown table with direct links to Grading Workbench.
2. **`/dashboard/media` (`apps/web/app/dashboard/media/page.js`)** `[NEW]`
   - Filterable asset table (`All`, `Video`, `PDF/Image`, `Failed`), storage total, Retry Transcode + Delete actions.
3. **`/dashboard/live` (`apps/web/app/dashboard/live/page.js`)** `[NEW]`
   - Unified institute schedule showing live/upcoming sessions across all courses + batches, with 1-click Join.
4. **Sidebar (`apps/web/app/dashboard/layout.js`)** `[EXTEND]`
   - In `ADMIN` portal mode, add `Analytics`, `Live Schedule`, and `Media Library` links (keep `INSTRUCTOR` mode focused on Courses, Live Schedule, Students).
5. **Settings (`apps/web/app/dashboard/settings/page.js`)** `[EXTEND]`
   - Add an `Activity & Delivery` section/tab showing recent email/transcode job statuses.

---

## 4. Phase 2 — Platform Super-Admin Panel (`/admin/*`)

**Goal:** Give the EducationOS platform operator visibility and emergency controls across all tenants without weakening tenant isolation for normal users.

### 4.1 Security & Isolation Model (Critical)

- **Dedicated Flag + Permission:** Add migration `0006_platform_admin.sql`:
  - `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_platform_admin BOOLEAN NOT NULL DEFAULT false;`
  - Never grant platform-admin access via `x-tenant-id` or tenant `ADMIN` role.
- **Separate Route Prefix:** Mount under `/api/v1/admin/*` (`apps/api/src/routes/v1/admin/index.js`) with a strict `requirePlatformAdmin` `onRequest`/`preHandler` hook that queries `users.is_platform_admin = true AND status = 'ACTIVE' AND deleted_at IS NULL` directly from Postgres (never trusting stale JWT claims alone).
- **Frontend Guard:** `apps/web/app/admin/layout.js` + `proxy.js` check `/internal/me` (`isPlatformAdmin`) and redirect non-operators to `/dashboard`.

### 4.2 Backend Endpoints (`apps/api/src/routes/v1/admin/`) `[NEW]`

| Endpoint | Purpose |
|---|---|
| `GET /admin/overview` | Total tenants, active users, published courses, storage bytes, failed jobs count |
| `GET /admin/tenants` | Paginated all tenants with course/enrollment/staff counts and status (`ACTIVE`/`SUSPENDED`) |
| `PATCH /admin/tenants/:id/status` | Suspend or reactivate a tenant (`ACTIVE` ↔ `SUSPENDED`) |
| `GET /admin/users` | Search users across platform by email/name/status |
| `POST /admin/users/:id/revoke-sessions` | Force sign-out by revoking rows in `user_sessions` |
| `GET /admin/jobs` | Inspect `jobs` + `outbox_events` (`PENDING`, `PROCESSING`, `FAILED`, `COMPLETED`) |
| `POST /admin/jobs/:id/retry` | Reset failed job/outbox item back to `PENDING` |

### 4.3 Frontend Pages (`apps/web/app/admin/`) `[NEW]`

1. `/admin` — Platform Overview & System Health (DB, R2, Resend, Google Calendar status).
2. `/admin/tenants` — Tenant Directory, stats, Suspend/Activate toggle.
3. `/admin/users` — Global User Search, status, session revocation.
4. `/admin/jobs` — Outbox & Worker Queue Monitor with Failed-Job Retry.

---

## 5. Verification Plan

Every phase ships with automated tests before moving to the next:

- **Phase 1:**
  - `apps/api/test/admin-institute.test.js`: verify `STUDENT`/`INSTRUCTOR` get `403` on `tenant.manage` / `user.suspend` routes, verify cross-tenant `media_assets` and `live_classes` isolation, verify `retry` re-queues `FAILED` assets only.
  - `apps/web`: `npm test && npm run build`.
- **Phase 2:**
  - `apps/api/test/platform-admin.test.js`: verify tenant `ADMIN` (with `is_platform_admin = false`) gets `403` on all `/api/v1/admin/*` routes, verify `is_platform_admin = true` can list/suspend tenants and retry failed jobs.
  - `apps/web`: `npm test && npm run build`.

---

## 6. Execution Status (Updated 2026-12-26)

1. **Step 1 (Phase 1A):** ✅ **Done** — `GET /internal/academics/analytics`, `GET /internal/academics/live-classes`, `/dashboard/analytics`, `/dashboard/live`, sidebar links in `apps/web/app/dashboard/layout.js:155-158`.
2. **Step 2 (Phase 1B):** ✅ **Done** — `GET/POST/DELETE /internal/media`, `PATCH /internal/team/:userId/status` (tenant-scoped via `0008_tenant_member_status.sql`), `GET /internal/tenants/current/activity`, `/dashboard/media`.
3. **Step 3 (Phase 2A):** ✅ **Done** — `0006_platform_admin.sql`, `apps/api/src/routes/v1/admin/index.js` (`/login`, `/overview`, `/tenants`, `/tenants/:id/status`, `/users`, `/users/:id/revoke-sessions`, `/jobs`, `/jobs/:id/retry`), `apps/api/test/admin-panel.test.js`.
4. **Step 4 (Phase 2B):** ✅ **Done** — `/admin/{login,page,tenants,users,jobs}` UI pages and `apps/web/proxy.js` auth redirect guard. *(Minor omission: no standalone `/admin/health` route; overview covers it.)*
