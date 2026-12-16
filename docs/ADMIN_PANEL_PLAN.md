# EducationOS Admin Panel — Architecture & Implementation Plan

> Grounded in the current EducationOS codebase (`apps/api`, `apps/web`, `apps/worker`, `packages/infrastructure/database`). Every route, permission, and table cited below exists in the repository; proposed additions are explicitly marked **[NEW]**.

---

## 1. Current Baseline (What Exists Today)

| Surface | Path / Route | Current Capability | Gap |
|---|---|---|---|
| **Overview** | `apps/web/app/dashboard/page.js` | Role-aware overview (Admin/Instructor vs Student) | No real-time completion/quiz/assignment analytics |
| **Courses & LMS** | `apps/web/app/dashboard/courses/page.js`, `[id]/page.js` | Create/publish courses, modules, Grading Workbench, Live Classes | No cross-course live schedule or media asset manager |
| **Students & Batches** | `apps/web/app/dashboard/students/page.js` | Roster, create batches, enroll, assign batch, update status | No bulk CSV enroll, no student suspension UI |
| **Settings & Team** | `apps/web/app/dashboard/settings/page.js` | Profile, Security, Branding, Team & Instructors (`ADMIN`/`INSTRUCTOR`), Preferences | No audit log or email/outbox delivery visibility |
| **Workspaces** | `apps/web/app/dashboard/tenants/page.js` | Switch/create tenant workspaces | Tenant-scoped only; no platform-wide operator view |
| **RBAC** | `packages/infrastructure/database/src/seed/rbac-defaults.js` | Roles: `ADMIN`, `INSTRUCTOR`, `STUDENT`. Permissions include `tenant.manage`, `user.suspend`, `media.upload`, `course.*`, `lesson.*` | `user.suspend` has no API/UI; no `SUPER_ADMIN` / `platform.manage` role |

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

## 6. Recommended Execution Order

1. **Step 1 (Phase 1A):** `GET /internal/academics/analytics` + `GET /internal/academics/live-classes` + `/dashboard/analytics` & `/dashboard/live`.
2. **Step 2 (Phase 1B):** `GET/DELETE/POST /internal/media` + `PATCH /internal/team/:userId/status` + `/dashboard/media` + Activity tab.
3. **Step 3 (Phase 2A):** Migration `0006_platform_admin.sql` + `requirePlatformAdmin` + `/api/v1/admin/*` routes + tests.
4. **Step 4 (Phase 2B):** `/admin/*` UI pages + `proxy.js` guard + full `npm test && npm run build`.
