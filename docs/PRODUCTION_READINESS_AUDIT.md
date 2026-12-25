# EducationOS Production-Readiness Audit

**Date:** 2026-12-25  
**Scope:** Full-stack multi-agent audit (`apps/api`, `apps/worker`, `apps/web`, `packages/*`, `docker/`, CI/CD, tests)  
**Method:** Static source inspection across 5 parallel domain auditors. Every finding cites exact `file:line` evidence.

---

## Overall Verdict: **NOT READY FOR PRODUCTION**

Core domain logic (`academics`, `learning`, `media`, `assignments`, `liveClasses`) and several auth primitives are solid, **but** critical P0 blockers exist in containerization, graceful shutdown, cross-tenant user suspension, worker/transcoder reliability, observability, CI/CD, and broken admin job SQL.

| Layer / Area | Verdict | Summary |
| --- | --- | --- |
| **Core Learning / Academics / Media Domains** | **READY** | Strong tenant checks, enrollment guards, rubrics, advisory locks, AES-GCM OAuth tokens. |
| **`apps/api` `internal/learning`, `assignments`, `liveClasses`** | **READY** | Clean authorization, validation, and tenant scoping. |
| **`apps/api` `public`, `admin`, `academics`, `media`, auth middleware** | **READY** | DB-backed single-use reset tokens, `timingSafeEqual` CSRF + `/admin/login` exemption, `express-rate-limit`, route schemas, 10 MiB Base64 cap, fixed admin job SQL, `course.organizationId` checks, `media.js` tenant joins, `HS256` JWT pinning, refresh token reuse revocation. |
| **`apps/api` core & `internal/team`** | **READY** | Graceful `SIGTERM`/`SIGINT` shutdown, DB/R2 `/ready` probe (`503` on drain), unified storage bootstrap, tenant-scoped `role_assignments.status` suspension. |
| **`apps/worker` Queue & Outbox** | **READY** | PostgreSQL `SKIP LOCKED`, per-job `AbortController` timeouts, outbox retry/backoff (`available_at`), DB-backed job idempotency (`idempotency_key`), safe `cancel()`. |
| **`apps/worker` `video.transcode`** | **READY** | Streams source video & HLS segments via `downloadToFile`/`uploadFromFile`, reuses shared `dbClient` pool, enforces FFmpeg/`ffprobe` timeouts + `AbortSignal`, cleans partial R2 orphans via `deletePrefix`. |
| **`apps/worker` `email.send`** | **READY** | Fails fast in `NODE_ENV=production` when `RESEND_API_KEY` is missing, removed sync `.env` disk reads inside `sendMail()`, added 15s fetch timeout + `AbortSignal`. |
| **`apps/worker` `billing.recurring`, Scheduler & Observability** | **READY** | Razorpay REST billing (`INITIALIZE_TENANT_BILLING`, `RUN_DUE_BILLING`, `SYNC_TENANT_BILLING`, production fail-fast), idempotent daily scheduler with `stop()`, HTTP `/health` `/ready` `/metrics` server, structured JSON logger with redaction, and explicit `@eos/infra-*` workspace deps. |
| **`apps/web` Frontend** | **READY** | Added `error.js`, `global-error.js`, `not-found.js`, `loading.js` boundaries + admin error UI; 15s/120s fetch & XHR timeouts + safe `JSON.parse`; removed Mux/dummy.pdf fallbacks; fixed `HlsVideoPlayer.jsx` cleanup/fullscreen/error UI; added global security headers (CSP, HSTS, XFO, XCTO, Referrer-Policy) and prod guard on `localhost`/`lvh.me`. |
| **`packages/ui`, `infra-auth`, `infra-cache`, `infra-ffmpeg`, `infra-logger`, `infra-monitoring`, `config`, `contracts`, `utils`, `domains/platform`** | **READY** | Added fail-fast `validateConfig()` + port `3001` in `config`, `crypto.randomUUID()` in `utils`, constant-time/HMAC auth helpers in `infra-auth`, bounded/fail-fast `infra-cache`, real `execFile` FFmpeg in `infra-ffmpeg`, structured JSON `infra-logger`, Prometheus `infra-monitoring`, validated `contracts`, shared `ui` tokens/helpers, and `AuditLog` domain/use-case in `domains/platform` with unit tests. |
| **`packages/infrastructure/database` & `queue` & `storage` & `mail`** | **PARTIAL** | Good transactional migrations + `SKIP LOCKED`, but missing pool timeouts/retries, schema bugs, silent mock fallbacks, unguarded seed script. |
| **Dockerfiles, CI/CD, Hygiene** | **NOT READY** | All 3 Dockerfiles fail to build/run; `.dockerignore` leaks `apps/api/.env`; zero CI/CD; dual lockfiles; stale `dependency-cruiser` paths. |
| **Automated Testing** | **PARTIAL** | 21 test files (`node --test`), but 12 of 19 packages have zero tests and `seed.test.js` is skipped. |

---

## P0 Launch Blockers (Must Fix Before Deploy)

1. **Dockerfiles broken & `.env` leak risk**
   - `.dockerignore:1-11` uses root-only `.env*` → `apps/api/.env` (untracked local creds) enters Docker build context on `COPY . .`. Change to `**/.env*`.
   - `docker/api.Dockerfile`, `docker/web.Dockerfile`, `docker/worker.Dockerfile` use EOL `node:18-alpine` (Next `16.3.3` requires `>=20.9.0`), wrong `--filter` names (`api`/`web`/`worker` vs `@eos/*`), copy nonexistent `dist/` (builds are no-op), omit `node_modules/` & `src/`, omit `ffmpeg` in worker, run as `root`, lack `HEALTHCHECK` & `NODE_ENV=production`.
   - `docker/api.Dockerfile:20` exposes `4000`, while `apps/api/src/index.js:62` defaults to `3001`.
2. ~~**Cross-tenant global account suspension (`apps/api/src/routes/v1/internal/team.js:161-214`)**~~ *(Fixed: migrated to tenant-scoped `role_assignments.status`, leaving other tenants and sessions intact)*
3. ~~**No API graceful shutdown or real readiness probe (`apps/api/src/index.js:1-72`)**~~ *(Fixed: added `SIGTERM`/`SIGINT` drain + DB disconnect, `/ready` DB/R2 probe returning `503` on drain, and unified storage bootstrap)*
4. ~~**Broken admin job/outbox monitoring SQL (`apps/api/src/routes/v1/admin/index.js:269-330`)**~~ *(Fixed: updated to query `attempts`, `available_at`, and `'DEAD_LETTER'`/`'FAILED'`)*
5. **Silent email/storage mock fallbacks in production**
   - ~~`ResendMailProvider.js` returns `{ success: true, mock: true }` when `RESEND_API_KEY` is missing~~ *(Fixed: fails fast in `NODE_ENV=production` and disallows mock mode in `email.send`)*
   - `R2StorageProvider.js:100-101,115-116,131-133,154` returns empty `Buffer`, `true`, or fake unsigned URLs when S3 client isn't initialized.
6. ~~**Worker/Transcoder reliability & RAM bombs**~~ *(Fixed: per-job & FFmpeg/ffprobe timeouts + `AbortController` kill on timeout/SIGTERM, `15s` drain + abort, streaming `downloadToFile`/`uploadFromFile`, shared `dbClient` pool, partial R2 cleanup, and `10 MiB` Base64 cap on `/internal/media/upload`)*
7. ~~**Reusable password reset tokens (`apps/api/src/routes/v1/public/index.js:545-580`)**~~ *(Fixed: DB-backed SHA-256 `password_reset_tokens` with atomic single-use consumption)*
8. **Zero frontend error boundaries & hardcoded test media**
   - 0 `error.js`, `global-error.js`, `not-found.js`, or `loading.js` files under `apps/web/app`.
   - `CourseDetailClient.jsx:104-127` falls back to `https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8` (line `113`).
   - `assignment-builder-modal.jsx:49-53` defaults `templatePdfUrl` to W3C `dummy.pdf`.
9. **No CI/CD pipeline & dual lockfiles**
   - `.github/` does not exist. Both `package-lock.json` and `pnpm-lock.yaml` are committed (`package.json:33` uses `pnpm@8.15.4`).
   - `test-uploads/lesson-1.mp4` is committed to git.

---

## Detailed Audit by Layer

### 1. API & Domains (`apps/api`, `packages/domains`)

**What IS Ready:**
- `JWT_SECRET` required outside `NODE_ENV=test` (`apps/api/src/bootstrap/services.js:62-65`).
- Access tokens expire in `15m`; `authenticateJWT` rejects typed tokens (`apps/api/src/middleware/auth.js:44`).
- Refresh tokens: 40 random bytes, SHA-256 hashed, rotated (`LoginUserUseCase.js:40-41`, `RefreshTokenUseCase.js:16,32-46`).
- Passwords hashed with `bcryptjs` cost 10 (`services.js:75-79`).
- Secure `httpOnly` cookie flags (`authCookies.js:8-37`); DB-backed RBAC (`authorize.js:8-35`); strict `is_platform_admin` check on `/api/v1/admin/*` (`admin/index.js:56-71`).
- Strong tenant isolation across `academics`, `learning`, `assignments`, `media`, `liveClasses`, and `/uploads/*` (`mediaAccess.js:25-77`).
- Generic 500 error handler with no stack trace leakage (`apps/api/src/index.js:30-34`).

**What is NOT Ready:**
- **Shutdown / Health:** No `SIGTERM`/`SIGINT` (`apps/api/src/index.js`); static health check (`services.js:69-71`).
- **Bootstrap conflict:** `providers.js:32-37` throws if R2 creds missing; `services.js:107-118` immediately overwrites `StorageProvider` with local fallback enabled. `QueueProvider`/`CacheProvider` unused.
- **Auth gaps:**
  - Reusable 1h password reset JWT (`public/index.js:545-580`).
  - Shared `JWT_SECRET` without `algorithm`/`algorithms` pinning (`services.js:62,82-90`).
  - No refresh-token reuse session-family revocation (`RefreshTokenUseCase.js:16-19`).
  - Raw tokens also returned in JSON body on `/auth/login` & `/auth/refresh` (`public/index.js:89-99,132-138`).
  - `GET /api/v1/internal/me` (`internal/index.js:49-56`) swallows DB error and defaults `isPlatformAdmin = false`.
- **Tenant / IDOR gaps:**
  - Cross-tenant global suspension (`team.js:206-211`).
  - `POST`/`PUT`/`DELETE /courses/:id/modules` (`academics.js:273-402`) authorize on `x-organization-id` header instead of `course.organizationId`.
  - Media ref checks (`media.js:217-220,275-279`) query `lesson_modules` without joining `courses` on `tenant_id`.
- **Validation / Rate limits / CSRF / CORS:**
  - Missing JSON schemas on `POST`/`PUT /courses/:id/modules`, `/media/upload`, `/media/confirm`, `GET /admin/users`.
  - Global rate limit disabled (`{ global: false }`, `index.js:38`); missing on `/media/upload`, `/users/change-password`, `/auth/verify-*`, `/auth/check-slug`.
  - CSRF compare uses `!==` instead of `crypto.timingSafeEqual` (`csrf.js:29`); `/admin/login` not exempted from CSRF (`csrf.js:17`).
  - Single-origin CORS defaults to `http://localhost:3000` (`index.js:42-45`).
- **Hardcoded fallbacks:** Price `4900` (`public/index.js:689,760,968`), teacher placeholder (`public/index.js:908,977-980`), Resend sandbox sender `onboarding@resend.dev` (`services.js:121`).
- **Stub:** `packages/domains/platform/*` exports `{}` across all layers.

---

### 2. Background Worker & Media Pipeline (`apps/worker`)

**What IS Ready:**
- PostgreSQL-backed queue (`FOR UPDATE SKIP LOCKED`) with escalating backoff `[30, 120, 600, 1800, 3600]`s and `DEAD_LETTER` state (`PostgresQueueProvider.js:56-60,116-135,206-239`).
- Worker leases (`120s`, renewed every `30s`) + stalled-job reaper (`workers/index.js:9-10,35-43,104-108`).
- FFmpeg uses `execFile`/`spawn` arg arrays (no shell injection, `transcoder.js:76,115`).
- Path traversal guard with `realpathSync` (`processors/index.js:44-63`).

**What is NOT Ready:**
- **Dependency packaging:** ~~`apps/worker/package.json:14-17` omits `@eos/infra-database`, `@eos/infra-queue`, `@eos/infra-storage`~~ *(Fixed: declared all `@eos/infra-*` workspace deps in `apps/worker/package.json` and removed relative path fallbacks)*
- **Reliability:**
  - No per-job timeout; heartbeat renews hung jobs indefinitely.
  - Single outbox dispatch error permanently marks `outbox_events` as `FAILED` (`OutboxPublisher` `publisher.js:140-143`, `DrizzleOutboxRepository.js:72,126-130`).
  - `fetchPending` lacks `SKIP LOCKED` (`DrizzleOutboxRepository.js:68-75`).
  - Idempotency `Set` is process-local RAM only (5,000 cap, `workers/index.js:13,86-94,113-120`).
  - Hardcoded shared `concurrency: 4` across all queues (`index.js:35-38`) — FFmpeg transcodes starve `email`.
- **Video / FFmpeg (`transcoder.js`, `processors/index.js`):**
  - 2 DB pools created & destroyed per transcode job (`processors/index.js:84-93,148-170`).
  - Full source video buffered in RAM (`processors/index.js:109-112`); each HLS segment loaded via `fs.readFileSync` (line `132`).
  - No FFmpeg/ffprobe execution timeout (`transcoder.js:75-100,113-121`).
  - Relative `path.resolve('scratch')` (CWD-dependent); no disk quota check.
  - Mid-stream upload error only fails after entire encode finishes (`transcoder.js:229-231,315`); partial R2 segments never cleaned up.
  - Silent `ffprobe` error fallback assumes `{ hasAudio: true }` (`transcoder.js:169-172`).
- **Shutdown / Ops:**
  - ~~5s drain timeout, no re-entrancy guard, scheduler `setInterval` never cleared, no `unhandledRejection`/`uncaughtException`, zero health/liveness endpoint, raw `console.*` logging, no Sentry/metrics~~ *(Fixed: added re-entrant graceful shutdown + `unhandledRejection`/`uncaughtException` handlers, clearable scheduler, `/health` `/ready` `/metrics` HTTP server, structured JSON logger, and Prometheus metrics/exception hooks)*
- **Stubs:** ~~`billing.recurring`, `scheduler/index.js`~~ *(Fixed: wired Razorpay `BillingService` + idempotent daily scheduler)*
- **Hardcoded defaults:** `APP_URL || 'http://localhost:3000'` (`processors/index.js:195`), relative `../../../api/uploads` (`processors/index.js:46-47,141`).
- **Test hazard:** `apps/worker/test-worker-e2e.js:25` runs `DELETE FROM outbox_events WHERE status = 'PENDING'` against live `DATABASE_URL`.

---

### 3. Web Frontend & UI (`apps/web`, `packages/ui`)

**What IS Ready:**
- Next.js `16.3.3` App Router + React `19.2.8` + Tailwind v4.
- Tokens stored in `httpOnly` cookies (never `localStorage`), `credentials: 'include'`, double-submit `x-csrf-token`, deduplicated 401 refresh (`apps/web/lib/api.js:9-48,62`).
- Zero XSS sinks (`dangerouslySetInnerHTML`/`innerHTML`/`eval`).
- No secrets leaked in `NEXT_PUBLIC_*`.

**What is NOT Ready:**
- **Error/loading UX:** ~~0 `error.js`, `global-error.js`, `not-found.js`, or `loading.js` files under `apps/web/app`; `admin/users` and `admin/jobs` silently ignore `!res.success`~~ *(Fixed: added root/dashboard/admin `error.js`, `global-error.js`, `not-found.js`, `loading.js` and surfaced admin API error banners with retry)*
- **API client (`apps/web/lib/api.js`):** ~~Zero `AbortSignal.timeout()`, unguarded `JSON.parse`, 31 `console.error` calls, `getCourseProgress` hides errors~~ *(Fixed: added unified `_fetchWithTimeout` across all fetch calls + XHR timeout, safe `readStoredUser()`, preserved error in `getCourseProgress`, removed noisy `console.error` calls)*
- **Hardcoded test/demo data:**
  - ~~`CourseDetailClient.jsx:104-127` fallback Mux stream~~ *(Fixed: replaced with empty syllabus state)*
  - ~~`assignment-builder-modal.jsx:49-53` default W3C `dummy.pdf`~~ *(Fixed: defaults to empty string)*
  - Unused mock files: `dashboard-task-list.jsx`, `dashboard-schedule-sidebar.jsx`, `performance-bar-chart.jsx`, `lib/catalog-data.js`.
- **`HlsVideoPlayer.jsx`:** ~~unmount timer leaks, missing `fullscreenchange` listener, missing effect deps, unrecoverable error UI, hardcoded `1080p HD` badge, debug `console.*` logs~~ *(Fixed: cleared all timers on unmount, synced `fullscreenchange`, added error overlay + retry button, removed fake `1080p HD` & `console.*`)*
- **Config / Security:**
  - ~~`next.config.mjs:9-20` lacks global CSP, HSTS, `X-Frame-Options`, `X-Content-Type-Options`~~ *(Fixed: added global security headers for `/(.*)` with `worker-src blob:` for HLS.js)*
  - `tsconfig.json:10` sets `strict: false`; coexists with `jsconfig.json`.
  - ~~`tenant-hostname.js:12` allows `'lvh.me'` & `'localhost'` even in prod~~ *(Fixed: gated local wildcards behind `NODE_ENV !== 'production'`)*
  - Dependency bloat: `framer-motion` + `motion`, and 3 icon libs (`@phosphor-icons/react`, `@tabler/icons-react`, `lucide-react`).
  - `proxy.js:18-24` checks cookie presence only (no JWT validity/expiry).
- **`packages/ui`:** 10-line color stub; `build` and `test` are no-op.

---

### 4. Shared Packages, Database & Observability (`packages/*`)

**What IS Ready:**
- Migrations use `pg_advisory_xact_lock`, SHA-256 tamper checks, transactional execution (`packages/infrastructure/database/src/migrations/index.js:13-33`).
- `DatabaseClient` uses `AsyncLocalStorage` for nested transactions (`client/index.js:35,103-128`).
- `passwordResetLink.js:4-16` enforces HTTPS `APP_URL` outside dev/test.
- `packages/core` DDD primitives (`Result`, `Entity`, `AggregateRoot`, typed `AppError`).

**What is NOT Ready:**
- **Database (`packages/infrastructure/database`):**
  - No pool connection/idle/statement timeouts or retries (`client/index.js:51,66-70`).
  - `connect()` lacks race guard (`client/index.js:40-41`).
  - Duplicate `updatedAt` key in `lessonBookmarksTable` (`learning.schema.js:133-134`).
  - `lessonNotesTable.lessonModuleId` & `lessonBookmarksTable.lessonModuleId` are `varchar(255)` with no FK to `uuid` (`learning.schema.js:108,128`).
  - Non-partial unique indexes conflict with `deleted_at` soft-deletes (`0000_baseline.sql:3,24`, `academics.schema.js:46`).
  - `mediaAssetsTable.sizeBytes` is `integer` (~2.14 GB cap, `media.schema.js:11`).
  - `seed/seed.js:34,45,56` inserts plaintext fake hashes with no `NODE_ENV !== 'production'` guard or `ON CONFLICT`.
  - `seed/rbac-defaults.js:38-42` silently no-ops when Drizzle wrapper lacks raw `db.query`.
  - `DrizzleCourseRepository.findById()` falls back to in-memory `Map` if `this.db` falsy (`DrizzleCourseRepository.js:76-78`).
  - `DrizzleUserRepository.save()` raw `pg` branch omits `email_verified_at`, `deleted_at`, `version`, `status` update (`DrizzleUserRepository.js:99-111`).
- **Queue (`packages/infrastructure/queue`):**
  - Own `pg.Pool` lacks `pool.on('error')` and timeouts (`PostgresQueueProvider.js:47-51`).
  - No `tenant_id` scoping/fairness (`schema/queue.schema.js:23-44`).
  - `cancel(jobId)` overwrites already-`COMPLETED`/`RUNNING` jobs (`PostgresQueueProvider.js:232-241`).
- **Storage / Mail:**
  - Silent mock fallbacks in `R2StorageProvider.js` & `ResendMailProvider.js`.
  - No timeouts/retries/circuit breakers on S3 or Resend `fetch`.
  - `ResendMailProvider.js:22-53` reads `.env` synchronously at send-time.
- **Stub packages:** ~~`infra-cache`, `infra-ffmpeg`, `infra-auth`, `infra-logger`, `infra-monitoring`, `contracts`~~ *(Fixed: replaced placeholders/console stubs with real fail-fast cache, `execFile` FFmpeg, HMAC/timing-safe auth helpers, structured JSON logger, Prometheus metrics, and validated DTO/event contracts)*
- **`packages/config`:** ~~No fail-fast validation; hardcoded DB password fallback; unvalidated `JWT_SECRET`; `PORT` defaults to `4000`~~ *(Fixed: added `validateConfig()`, removed hardcoded DB password, aligned default port `3001`)*
- **`packages/utils`:** ~~`generateId()` uses `Math.random()`~~ *(Fixed: uses `crypto.randomUUID()` & `crypto.randomBytes()`)*

---

### 5. DevOps, Docker, CI/CD & Testing

- **Dockerfiles & Compose:** Broken base image (`node:18-alpine`), wrong filter names, missing `dist/`/`src/`/`node_modules`/`ffmpeg`, root user, no `HEALTHCHECK`, no `NODE_ENV=production`. `docker-compose.yml` is dev-only with hardcoded passwords, unpinned `pgadmin4`, no DB healthcheck, `0.0.0.0` port binds.
- **`.env.example` drift:** Missing 8 actively used vars (`WEB_ORIGIN`, `COOKIE_SECRET`, `API_TRUSTED_PROXIES`, `ALLOW_DEV_AUTH_BYPASS`, `NEXT_PUBLIC_API_URL`, `R2_PUBLIC_DOMAIN`, `MEDIA_CDN_URL`, `JWT_EXPIRES_IN`).
- **CI/CD & Tooling:**
  - No `.github/workflows/`.
  - Both `package-lock.json` and `pnpm-lock.yaml` exist (pick `pnpm`).
  - `.husky/` has no `pre-commit` or `commit-msg` hooks wired.
  - `.dependency-cruiser.js:17,26,35` targets nonexistent `packages/modules/` instead of `packages/domains/` & `packages/infrastructure/`.
  - Root `typecheck`, `db:generate`, `db:migrate`, `db:push`, `db:studio` are `echo` placeholders (`package.json:12,14-17`).
  - Root `.eslintrc.json` extends `next/core-web-vitals` globally (breaks/warns backend packages); ESLint version split (root v8 vs web v9).
- **Hygiene:** `.dockerignore` uses `.env*` (misses `apps/api/.env`) and omits `scratch/`, `test-uploads/`, `uploads/`, `coverage/`, `.agents/`, `.impeccable/`, `design-system/`. `test-uploads/lesson-1.mp4` is tracked in git.
- **Tests:** 21 files total (`apps/api`: 9, `apps/web`: 3, `apps/worker`: 1, `packages/domains`: 4, `packages/infrastructure`: 4). 12 of 19 packages have zero tests (`config`, `contracts`, `core`, `domain-platform`, `infra-auth`, `infra-cache`, `infra-ffmpeg`, `infra-logger`, `infra-monitoring`, `infra-queue`, `ui`, `utils`). `packages/infrastructure/database/package.json` omits `test/seed.test.js`.

---

## Stubs, Mocks & Dead Code Inventory

| Location | Status |
| --- | --- |
| ~~`apps/worker/src/processors/index.js` `billing.recurring`~~ | Resolved via Razorpay `BillingService` |
| ~~`apps/worker/src/scheduler/index.js`~~ | Resolved via idempotent daily scheduler + `stop()` |
| ~~`packages/domains/platform/*`~~ | Resolved via `AuditLog` entity, `RecordAuditLogUseCase`, `DrizzleAuditLogRepository`, and schemas |
| ~~`packages/infrastructure/auth/src/index.js`~~ | Resolved via timing-safe comparison, SHA-256, HMAC, and Bearer extraction helpers |
| ~~`packages/infrastructure/cache/src/index.js`~~ | Resolved via bounded `InMemoryCacheProvider` + fail-fast `RedisCacheProvider` |
| ~~`packages/infrastructure/ffmpeg/src/index.js`~~ | Resolved via real `execFile` `FfmpegProcessor` (`probe`, thumbnail, HLS) |
| ~~`packages/infrastructure/monitoring/src/index.js`~~ | Resolved via Prometheus metrics + `trackException` hooks |
| ~~`packages/ui/src/index.js`~~ | Resolved via shared tokens, `STATUS_VARIANTS`, `getStatusBadgeVariant`, and `cn` |
| `apps/web/components/dashboard/dashboard-task-list.jsx` | Unused hardcoded demo |
| `apps/web/components/dashboard/dashboard-schedule-sidebar.jsx` | Unused hardcoded demo |
| `apps/web/components/dashboard/performance-bar-chart.jsx` | Unused hardcoded demo |
| `apps/web/lib/catalog-data.js` | Unused fallback institutions |

---

## Remediation Roadmap

### P0 — Before Any Production Deploy
1. Fix `.dockerignore` (`.env*` → `**/.env*`, add `scratch/`, `test-uploads/`, `uploads/`), delete `test-uploads/lesson-1.mp4` from git.
2. Rewrite all 3 Dockerfiles (pinned `node:20-alpine` or `22-alpine`, `--filter @eos/*`, `corepack enable`, install `ffmpeg` in worker, Next.js `output: 'standalone'`, copy `src/` + `node_modules/`, non-root `USER`, `NODE_ENV=production`, `HEALTHCHECK`, align port `3001`).
3. Fix cross-tenant suspension in `apps/api/src/routes/v1/internal/team.js:206-211` (suspend tenant membership, not global user + all sessions).
4. Add `SIGTERM`/`SIGINT` graceful shutdown + real DB/R2 `/ready` probe in `apps/api/src/index.js` and unify `StorageProvider` bootstrap.
5. Fix admin monitoring SQL column/status mismatches in `apps/api/src/routes/v1/admin/index.js:269-330`.
6. Fail fast in `ResendMailProvider` and `R2StorageProvider` when `NODE_ENV=production` and creds are missing (kill silent mocks).
7. Add per-job timeout + FFmpeg kill on timeout/SIGTERM; increase worker drain timeout; stream R2 video to disk and reuse shared `dbClient` pool in `video.transcode`.
8. Make password reset tokens single-use (nonce/JTI or password-hash binding) and pin JWT algorithm.
9. Remove hardcoded Mux stream (`CourseDetailClient.jsx:113`) and W3C `dummy.pdf` (`assignment-builder-modal.jsx:52`); add `error.js`, `global-error.js`, `not-found.js`, `loading.js`.
10. Delete `package-lock.json` (standardize on `pnpm`).

### P1 — Reliability, Security & CI
11. Add `.github/workflows/ci.yml` (`pnpm install --frozen-lockfile`, lint, test, build, `depcruise`).
12. Fix `.dependency-cruiser.js` paths and `packages/infrastructure/database/package.json` test script (`test/*.test.js`).
13. Add `AbortSignal.timeout()` & safe `JSON.parse` in `apps/web/lib/api.js`; surface errors in `admin/users` & `admin/jobs`; fix `HlsVideoPlayer.jsx` timers/deps/error UI/badge.
14. Add global security headers in `next.config.mjs`; gate `'lvh.me'`/`'localhost'` in `tenant-hostname.js` to dev/test.
15. Add retry/backoff for `outbox_events`, `SKIP LOCKED` in `fetchPending`, isolate `video` queue concurrency from `email`, add worker liveness endpoint & declare `@eos/infra-*` deps in `apps/worker/package.json`.
16. Replace `console.*` with structured JSON logger (pino + redaction + correlation IDs) and wire error tracking (Sentry/OTel).
17. Fix API schemas (`/courses/:id/modules`, `/media/upload`, `/admin/users`), rate limits, `timingSafeEqual` CSRF, `/admin/login` CSRF exemption, `course.organizationId` check, and `media.js` tenant joins.
18. Add schema fixes (duplicate `updatedAt`, `lessonModuleId` UUID FK, partial unique indexes, `bigint` `sizeBytes`), DB pool timeouts/retries, `connect()` race guard, prod guard on `seed.js`, and fix `rbac-defaults.js`.
19. Add fail-fast Zod validation in `packages/config`, replace `Math.random()` in `packages/utils` with `crypto.randomUUID()`, update `.env.example`.

### P2 — Hygiene & Hardening
20. Wire `.husky` hooks (`lint-staged`, `commitlint`), split ESLint configs, deduplicate frontend motion/icon libraries, remove unused demo files, decide fate of stub packages (`billing`, `platform`, `cache`, `ffmpeg`, `ui`).
21. Expand test coverage to `infra-queue`, `worker` processors, and critical web flows.
22. Harden `docker-compose.yml` (pin `pgadmin4`, add `postgres` healthcheck, remove hardcoded passwords, bind `127.0.0.1`).
