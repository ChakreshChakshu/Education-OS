# EducationOS Production-Readiness Audit

**Updated:** 2026-12-26 (refreshed against `courseFeatures` @ `4e8ee83`)  
**Baseline:** `courseFeatures` @ `4e8ee83` (includes `main` @ `1e73f84` and `prod-fix-1..6` PRs #8–#16)  
**Method:** Static audit across `apps/api`, `apps/worker`, `apps/web`, `packages/*`, `docker/`, CI/CD, and tests, verified directly against current source.

---

## Overall Verdict: **CONDITIONALLY READY FOR v1 HOSTING**

All critical app-level P0 blockers from the 2026-12-25 audit have been fixed in `prod-fix-1..6` (API graceful shutdown, `/ready` DB/R2 probe, cross-tenant suspension scoping, single-use hashed password reset tokens, timing-safe CSRF, admin job SQL, fail-fast prod checks for Resend/R2, worker shared DB pool + timeouts + 15s drain, web error/loading boundaries + global security headers + removal of hardcoded test media, config validation, and `crypto.randomUUID()`).

**Remaining before first public deploy:**
1. Run a fresh `pnpm build` (clears stale `apps/web/.next` chunk from Nov 25 that still held the old `test-streams.mux.dev` string; source has 0 hits).
2. Add a GitHub Actions CI workflow (`.github/workflows/ci.yml` — `.github/` does not exist yet).
3. Verify Docker builds in a container runtime (updated Dockerfiles written, not yet executed with `docker build`).
4. Clean up uncommitted `apps/api/package-lock.json` (and review the `@fastify/middie` bump in `apps/api/package.json`) so the repo stays pnpm-only (`pnpm-lock.yaml`).

---

## Readiness Matrix

| Layer / Area | Verdict | Current Status |
| --- | --- | --- |
| **`apps/api` Core (`index.js`, `health.js`, `bootstrap`)** | **READY** | `SIGTERM`/`SIGINT` graceful shutdown + `fastify.close()`; `/health` + `/ready` (3s DB timeout + R2 prod check). |
| **`apps/api` Auth, Reset & CSRF** | **READY** | 15m access JWT, SHA-256 rotated refresh tokens, single-use DB-backed hashed password reset tokens (`public/index.js:572-595`), `timingSafeEqual` CSRF + `/admin/login` exempt (`csrf.js:19,36-37`). |
| **`apps/api` `internal/team` (Multi-Tenant)** | **READY** | Scoped to `role_assignments.status` for `request.tenantId` with last-admin guard (`team.js`). |
| **`apps/api` `internal/learning`, `assignments`, `liveClasses`** | **READY** | Strong tenant scoping, enrollment guards, rubrics, advisory locks, AES-GCM OAuth tokens. |
| **`apps/api` `admin` Job/Outbox SQL** | **READY** | Updated to handle `DEAD_LETTER` and `FAILED` (`admin/index.js:103,290,337`). |
| **`apps/worker` Queue, Billing & Health** | **READY** | Shared `DatabaseClient` pool, per-job timeouts, 15s drain, `@eos/infra-*` declared in `apps/worker/package.json`. Tenant SaaS Razorpay billing sync (`apps/worker/src/services/billing.js`, `razorpay.js`) and daily scheduler (`apps/worker/src/scheduler/index.js`) are implemented. Worker liveness/readiness/Prometheus server exists (`apps/worker/src/health/index.js`: `/health`, `/ready`, `/metrics`). *(Note: student course checkout is separate and still disabled.)* |
| **`packages/infrastructure/mail` & `storage`** | **READY** | `ResendMailProvider` and `R2StorageProvider` fail fast in `NODE_ENV=production` when creds are missing (no silent prod mock). |
| **`packages/config` & `packages/utils`** | **READY** | `loadConfig`/`validateConfig` strict prod checks (port `3001`, non-default DB URL & 32+ char `JWT_SECRET`, HTTPS `APP_URL`); `generateId()` uses `crypto.randomUUID()`. |
| **`packages/infrastructure/database`** | **READY (Monitor at Scale)** | Transactional advisory-locked migrations `0000`–`0010` (`0010_schema_hardening.sql` alters `media_assets.size_bytes` to `BIGINT`; `0001` deduplicates & adds unique index on `student_progress`; `0007` adds hashed `password_reset_tokens`; `0009` adds outbox retry/idempotency). `seed.js` refuses `NODE_ENV=production`. |
| **`apps/web` Frontend** | **READY** | `error.js`, `global-error.js`, `not-found.js`, `loading.js`, `dashboard/error.js`, `admin/error.js` present; global CSP, HSTS, `X-Frame-Options`, `nosniff` in `next.config.mjs`; `output: 'standalone'` enabled; `test-streams.mux.dev` & `dummy.pdf` removed from source. Rebuild `.next/` before deploy. |
| **Dockerfiles & `.dockerignore`** | **READY (Needs Build Test)** | Rewritten with pinned `node:20.19-alpine`, `corepack` + `pnpm@8.15.4`, `@eos/*` filters, `ffmpeg` in worker, Next.js standalone runner, non-root `USER node`, `NODE_ENV=production`, `HEALTHCHECK`, port `3001`. `.dockerignore` now uses `**/.env*` and ignores `scratch/`, `test-uploads/`, `uploads/`. |
| **Monorepo Hygiene** | **PARTIAL** | Root `package-lock.json` and tracked `test-uploads/lesson-1.mp4` removed; `scratch/` and `test-uploads/` in `.gitignore`. Uncommitted `apps/api/package-lock.json` still exists locally and should be removed. |
| **CI/CD & Test Coverage** | **PARTIAL** | Still no `.github/workflows/ci.yml`. Hardening tests added in `prod-fix-1..6`, but formal CI gating is missing. |

---

## Fixes Verified in `prod-fix-1..6` (`main` @ `48ba698`)

- **API Graceful Shutdown:** `apps/api/src/index.js:80,96-97` handles `SIGTERM`/`SIGINT` and closes Fastify.
- **Health / Readiness:** `apps/api/src/routes/health.js` adds `/health` and `/ready` (3s DB query timeout + R2 client presence in production + 503 during shutdown).
- **Cross-Tenant Suspension Fix:** `apps/api/src/routes/v1/internal/team.js` updates `role_assignments.status` scoped to `tenant_id` and blocks suspending the last active admin.
- **Single-Use Password Reset:** `apps/api/src/routes/v1/public/index.js:572-595` validates and atomically consumes hashed reset tokens from `PasswordResetTokenRepository`.
- **CSRF Hardening:** `apps/api/src/middleware/csrf.js:19,36-37` exempts `/admin/login` and compares tokens with `crypto.timingSafeEqual`.
- **Admin Job SQL:** `apps/api/src/routes/v1/admin/index.js:103,290,337` matches `FAILED` and `DEAD_LETTER`.
- **No Silent Prod Mocks:**
  - `packages/infrastructure/mail/src/ResendMailProvider.js:25-26` throws if `RESEND_API_KEY` missing in production.
  - `packages/infrastructure/storage/src/R2StorageProvider.js:48,254,284` enforces real R2 client & private URLs in production.
- **Worker Hardening:** Shared `DatabaseClient` (`apps/worker/src/processors/index.js:21`), per-job timeouts and 15s drain (`apps/worker/src/workers/index.js:12-29`), explicit `@eos/infra-*` deps (`apps/worker/package.json`).
- **Web Hardening:** Error/loading boundaries under `apps/web/app/`, global security headers in `apps/web/next.config.mjs`, hardcoded Mux/dummy.pdf removed from source.
- **Config & Utils:** Fail-fast `validateConfig()` in `packages/config/src/index.js`; `crypto.randomUUID()` in `packages/utils/src/index.js`; prod guard in `packages/infrastructure/database/src/seed/seed.js:7-8`.

---

## Fixes Applied in This Update (2026-12-26)

- `.dockerignore`: Changed `.env*` → `**/.env*` so `apps/api/.env` cannot leak into Docker build context; excluded `**/node_modules/`, `**/.next/`, `scratch/`, `test-uploads/`, `uploads/`, `coverage/`, `.agents/`, `.impeccable/`, `design-system/`.
- `.gitignore`: Added `scratch/` and `test-uploads/`.
- Removed `package-lock.json` (standardized on `pnpm@8.15.4` + `pnpm-lock.yaml`).
- Removed tracked `test-uploads/lesson-1.mp4` from git (`storage.test.js` recreates it dynamically during tests).
- `apps/web/next.config.mjs`: Added `output: 'standalone'` for container deployment.
- Rewrote `docker/api.Dockerfile`, `docker/web.Dockerfile`, `docker/worker.Dockerfile`:
  - Upgraded from EOL `node:18-alpine` to `node:20.19-alpine` (satisfies Next.js 16 `>=20.9.0`).
  - Enabled `corepack` with pinned `pnpm@8.15.4`.
  - Fixed `--filter @eos/*` names (`@eos/api...` + `@eos/infra-storage...`, `@eos/web...`, `@eos/worker...`).
  - Added `ffmpeg` (`apk add --no-cache ffmpeg`) to `worker.Dockerfile`.
  - Copied runtime `src/`, `packages/`, and `node_modules/` (no broken `dist/` copies).
  - Set `NODE_ENV=production`, non-root `USER node`, aligned API port `3001`, added `HEALTHCHECK` on API (`/health`) and Web (`/`).

---

## Remaining Follow-Ups (Post-v1 / Before Scale)

1. Run `rm -rf apps/web/.next && pnpm --filter @eos/web build` before deploying to purge the stale Nov 25 `.next` bundle (`test-streams.mux.dev`).
2. Test `docker build -f docker/{api,web,worker}.Dockerfile .` on a Docker host before shipping containers.
3. Add `.github/workflows/ci.yml` (`pnpm install --frozen-lockfile`, lint, test, build).
4. Discard/remove uncommitted `apps/api/package-lock.json` (and either revert or sync the `@fastify/middie` bump in `pnpm-lock.yaml`).
5. Wire an external error-tracking/OTel exporter (e.g., Sentry DSN) into `packages/infrastructure/monitoring/src/index.js` exception hooks (in-memory Prometheus metrics are already exposed at `/metrics` on the worker health server).
6. Implement student course-checkout payment gateway separately if paid storefront courses are planned (`courseAvailability.js` currently returns `403 Paid checkout is currently unavailable.`).
7. Set `EOS_VALIDATE_CONFIG=true` in production environments so `packages/config` fails fast at boot.
