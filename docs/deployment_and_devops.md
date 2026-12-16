# 14 – Deployment & DevOps

## Purpose

This document defines the deployment and DevOps architecture for the Education Operating System (EOS).

It establishes a containerized, VPS-friendly production setup using Docker Compose, Nginx, Cloudflare Edge, and automated GitHub Actions CI/CD. It guarantees immutable releases, zero-downtime rolling upgrades, automated offsite database backups, and rapid disaster recovery.

---

# Core Design Principles

- **Infrastructure as Code (IaC):** Declarative Docker Compose service topology (`docker-compose.yml`).
- **Immutable Container Releases:** Version-tagged Docker images built and published via automated CI/CD.
- **Zero Manual Server Mutations:** All server upgrades deployed automatically via GitHub Actions pipelines.
- **Environment Isolation:** Complete decoupling of `.env.development`, `.env.staging`, and `.env.production`.
- **Security Hardened by Default:** HTTPS-only, non-root Docker containers, UFW firewall, Fail2Ban, and SSH key authentication.
- **Automated Offsite Backups:** Encrypted nightly database dumps uploaded to Cloudflare R2 object storage.

---

# Production Deployment Topology

```text
                                Internet Traffic
                                       │
                                       ▼
                       Cloudflare CDN / DNS / DDoS Edge
                                       │
                                       ▼
                       Nginx Reverse Proxy (Host / Port 443)
                                       │
         ┌─────────────────────────────┼─────────────────────────────┐
         ▼                             ▼                             ▼
   Fastify API Container         Worker Container            Grafana Container
   (apps/api:v1.0.0)             (apps/worker:v1.0.0)        (Port 3000)
         │                             │                             │
         └─────────────────────────────┼─────────────────────────────┘
                                       ▼
                            PostgreSQL DB Container
                            (Docker Volume: pgdata)

Prometheus scrapes metrics continuously from API, Worker, PostgreSQL, and Nginx.
```

---

# Container Service Architecture

### Primary Production Stack
- **`api`:** Fastify Node.js HTTP Application Server (`apps/api`).
- **`worker`:** Background Job Processing & Outbox Worker (`apps/worker`).
- **`postgres`:** PostgreSQL 16 relational database with persistent Docker volume (`pgdata`).
- **`nginx`:** High-performance TLS termination, reverse proxy, and static file server.
- **`prometheus`:** Time-series metrics collection server.
- **`grafana`:** Metrics visualization dashboard.

### Local Development Auxiliary Stack
- **`mailpit`:** Local SMTP mock server for email testing (`http://localhost:8025`).
- **`adminer`:** Lightweight Web DB GUI (`http://localhost:8080`).
- **`minio`:** Local S3-compatible object storage emulator.

---

# Private media rollout

Apply migrations with `pnpm --filter @eos/api migrate` against the intended staging database before starting the updated API and worker. The migrations add assignment submissions and worker leases. Duplicate progress rows are copied to `student_progress_archive` before enforcing uniqueness.

1. Set the web deployment’s `API_ORIGIN` to the Fastify origin. Set `R2_PRIVATE_BUCKET_NAME` for the API and worker and configure their bucket-scoped credentials. Set the shared HTTPS `APP_URL` for activation and recovery emails.
2. Disable the private bucket’s public development URL and custom domains. Exclude protected media responses from CDN caching. Keep service account access to the legacy bucket while the API still serves existing objects. [Cloudflare public bucket controls](https://developers.cloudflare.com/r2/buckets/public-buckets/)
3. Inventory existing objects and media records. Import unregistered files and verify course ownership before updating references or closing legacy public origins. After the new paths work, retire the legacy public endpoints and invalidate cached URLs.
4. In staging, verify source uploads, media confirmation, HLS transcoding and playback, assignment uploads and downloads, and access checks with users from two workspaces. Verify email delivery and confirm that authorized course thumbnails still load.

For a reverse proxy, set the request body limit for PDF submission routes to at least 50 MiB and the limit for the legacy base64 media upload route to 100 MiB. Leave other API routes at their smaller request limit. Presigned R2 clients must use the required headers returned by the API, including the declared content type. [Cloudflare presigned upload guidance](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)

---

# Google Calendar for Live Classes

Enable the Google Calendar API and Google Meet REST API in the EducationOS Google Cloud project. Create a Web application OAuth client and register the exact web redirect URI, such as `https://educationos.example/google-calendar/callback` or `http://localhost:3000/google-calendar/callback` for local development. Configure the Google consent screen and add pilot instructors as test users when using an external app in testing. [Google OAuth configuration](https://developers.google.com/workspace/guides/configure-oauth-consent)

Set `GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`, `GOOGLE_CALENDAR_REDIRECT_URI`, and `GOOGLE_CALENDAR_TOKEN_KEY` on the API. Generate the token key from 32 random bytes and store it as 64 hex characters. Use the same secret key across API instances and deployments so saved connections can be read. Run the versioned database migrations before enabling the integration.

From **Curriculum Builder → Live Classes**, an institute admin enables Google Calendar. Each instructor then connects their own Google Workspace account from the configured web origin. EducationOS invites active batch members using their account email at scheduling time. Instructors can update the guest list in Calendar when the batch roster changes. Meet's Restricted mode requires uninvited callers to request admission. [Google Meet access controls](https://support.google.com/meet/answer/9302870)

---

# Reverse Proxy Configuration (Nginx)

Nginx handles edge concerns, leaving Fastify to process pure application logic:

```nginx
server {
    listen 443 ssl http2;
    server_name api.skillyards.com;

    ssl_certificate /etc/letsencrypt/live/api.skillyards.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/api.skillyards.com/privkey.pem;

    # Security Headers
    add_header X-Frame-Options "DENY";
    add_header X-Content-Type-Options "nosniff";
    add_header X-XSS-Protection "1; mode=block";

    # Gzip & Brotli Compression
    gzip on;
    gzip_types text/plain application/json application/javascript text/css;

    # Maximum Payload Limit (1GB for Direct Upload Metadata)
    client_max_body_size 10M;

    location / {
        proxy_pass http://api:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

# CI/CD Pipeline Protocol (GitHub Actions)

```text
Git Push (main branch)
       │
       ▼
1. Install Monorepo Dependencies (pnpm install)
       │
       ▼
2. Static Analysis & Linting (pnpm lint && dependency-cruiser)
       │
       ▼
3. Run Unit & Integration Tests (pnpm test)
       │
       ▼
4. Build Production Artifacts (pnpm build)
       │
       ▼
5. Build & Push Docker Images to Registry (ghcr.io/eos/api:sha-xyz)
       │
       ▼
6. Deploy to Production VPS via SSH Commands
       ├── Pull latest container images (docker compose pull)
       ├── Run database migrations (pnpm db:migrate)
       ├── Rolling container update (docker compose up -d)
       └── Verify health probe GET /health/ready
```

---

# Offsite Database Backup Script

Nightly backup worker compresses, encrypts, and uploads PostgreSQL dumps to Cloudflare R2:

```bash
#!/bin/bash
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_FILE="/tmp/eos_db_${TIMESTAMP}.sql.gz"
ENCRYPTED_FILE="/tmp/eos_db_${TIMESTAMP}.sql.gz.enc"

# 1. Export & Compress PostgreSQL Database
docker exec -t eos_postgres pg_dump -U eos_user -d eos_production | gzip -9 > "$BACKUP_FILE"

# 2. AES-256 Symmetric Encryption
openssl enc -aes-256-cbc -salt -pbkdf2 -in "$BACKUP_FILE" -out "$ENCRYPTED_FILE" -k "$BACKUP_PASSPHRASE"

# 3. Upload to Cloudflare R2 Offsite Bucket via AWS CLI / Rclone
aws s3 cp "$ENCRYPTED_FILE" "s3://eos-backups-bucket/db/${TIMESTAMP}.sql.gz.enc" --endpoint-url "$R2_ENDPOINT"

# 4. Clean Temporary Local Backup Files
rm -f "$BACKUP_FILE" "$ENCRYPTED_FILE"
```

### Retention Schedule
- **Daily Backups:** Retained for 30 days.
- **Weekly Backups:** Retained for 12 weeks.
- **Monthly Backups:** Retained indefinitely.

---

# Disaster Recovery Plan (DRP)

In the event of complete VPS loss:
1. Provision new Ubuntu LTS VPS instance.
2. Clone repository & inject production secrets (`.env.production`).
3. Run `docker compose up -d postgres`.
4. Download latest encrypted backup from Cloudflare R2, decrypt via `openssl`, and restore:
   ```bash
   gunzip -c eos_db_backup.sql | docker exec -i eos_postgres psql -U eos_user -d eos_production
   ```
5. Deploy API, Worker, and Nginx containers (`docker compose up -d`).
6. Point Cloudflare DNS to new VPS IP address (Downtime $< 15\text{ minutes}$).

---

# Architectural Decision Records (ADRs)

---

## ADR-051: Containerized Deployment via Docker Compose

### Status
**Accepted**

### Context
Manual VPS software setup creates subtle configuration drift between development and production.

### Decision
Package all services as Docker containers orchestrated by Docker Compose.

### Benefits
- 100% reproducible environments across local dev, staging, and production.
- Simple single-command deployments and scaling.

---

## ADR-052: Automated GitHub Actions CI/CD

### Status
**Accepted**

### Context
Manual SSH deployments risk human error and missed test executions.

### Decision
Automate all linting, testing, image building, and deployment via GitHub Actions.

### Benefits
- Guaranteed test suite execution before production code updates.
- Fast, repeatable release cycles with automated rollback.

---

## ADR-053: Nginx Reverse Proxy & TLS Termination

### Status
**Accepted**

### Context
Fastify application processes should focus exclusively on API business logic rather than TLS management, compression, or static assets.

### Decision
Position Nginx in front of Node.js container services.

### Benefits
- High-performance TLS termination and Gzip/Brotli compression.
- Centralized rate-limiting and security header enforcement.

---

## ADR-054: Cloudflare Edge Integration

### Status
**Accepted**

### Context
Protecting production origin servers against DDoS attacks while caching static assets globally.

### Decision
Proxy incoming DNS traffic through Cloudflare CDN/WAF.

### Benefits
- Free DDoS mitigation and global edge caching.
- Zero egress bandwidth fees for Cloudflare R2 storage integration.

---

# Guiding Principle

> **EOS is deployed as a containerized platform using Docker Compose on a VPS, with Cloudflare at the edge, Nginx as the reverse proxy, Fastify for application services, and GitHub Actions providing automated CI/CD. Every deployment is immutable, reproducible, observable, and easily recoverable, ensuring reliable operations today while providing a clear path to future horizontal scaling and orchestration platforms such as Kubernetes.**
