# DevOps, Hosting & Deployment Strategy

> **Status:** PROPOSED (Checkpoint 0) — No cloud infrastructure, production deployment, or CI workflows have been provisioned yet.  
> **Owner:** Person 3 (`infrastructure/`).

## 1. Hosting & Infrastructure Evaluation

**Important:** **Vercel alone is NOT sufficient** for this platform. While Vercel fits the Next.js frontend nicely, serverless function timeouts, ephemeral disks, lack of privileged/isolated compiler toolchains, and WebSocket constraints require separate hosting for the API, workers, and untrusted compilation sandboxes.

| Workload | Option A (Managed Low-Ops) | Option B (Container / Cloud) | Recommendation |
| --- | --- | --- | --- |
| Web Frontend (`apps/web`) | Vercel (Next.js native CDN, preview PRs) | Cloudflare Pages/OpenNext or Docker on Fly.io/ECS | Evaluate Vercel for fast PR previews; verify pricing & COOP/COEP header controls |
| Backend API (`apps/api`) | Fly.io / Render / Railway (persistent Node container + WS) | AWS ECS Fargate / GCP Cloud Run | Persistent container host cleanly supports Fastify, WebSockets, and long uploads |
| PostgreSQL 16+ | Neon / Supabase Managed PG (PITR, branching) | AWS RDS / Cloud SQL | Managed PostgreSQL with automated backups & PITR |
| Redis (Jobs / Rate Limit) | Upstash Redis / Managed Redis | ElastiCache / Self-hosted on private network | Optional in early CP 1 (can defer via `pg-boss` until Redis needed) |
| Object Storage | Cloudflare R2 (zero egress) | AWS S3 | S3-compatible API; MinIO for local dev |
| Sandbox Workers (Firmware / Heavy Sim) | Dedicated isolated worker VM with gVisor/Firecracker (`--network=none`) | AWS Fargate/Batch isolated subnet with egress block | **Mandatory isolation** from API & primary DB |
| CDN / DNS / TLS | Cloudflare DNS + TLS 1.3 + WAF | CloudFront + Route 53 + ACM | Enforces HTTPS everywhere, DDoS protection, rate limiting at edge |
| Observability | Sentry (errors) + Grafana Cloud / Better Stack (logs/metrics) | Self-hosted Prometheus/Loki/Grafana | OpenTelemetry instrumentation avoids vendor lock-in |

## 2. Environments

| Environment | Purpose | Data Policy | Deployment Trigger |
| --- | --- | --- | --- |
| `development` | Local machine (Docker Compose: PG + MinIO + optional Redis) | Synthetic/seed only | Manual |
| `testing` | Ephemeral CI containers per PR | Fresh migrated DB + fixtures | Every PR |
| `staging` | Production-like pre-release verification & UAT | Sanitized synthetic data (no real prod PII) | Merge to `integration` (CP 3+) |
| `production` | Live platform | Real user data, encrypted at rest & in transit | Tagged release from `main` after Gate approval (CP 4) |

## 3. Planned CI/CD Pipeline (GitHub Actions — Implemented Starting CP 1)

Proposed workflow stages under `.github/workflows/` (synced with `infrastructure/ci-cd/`):

1. **PR Gate (all branches → `integration` / `main`):**
   - Install with frozen lockfile (`pnpm install --frozen-lockfile`)
   - Lint (`eslint`) & format check (`prettier`)
   - Typecheck (`tsc --noEmit`) across all workspaces
   - Unit & component tests (`vitest`)
   - Schema / OpenAPI contract drift check
   - Security: secret scan (`gitleaks`), dependency audit (`pnpm audit` high/critical gate), license check
   - Build affected packages/apps
   - Integration tests against ephemeral PostgreSQL + MinIO services (Gate 1+)
   - E2E smoke tests (`playwright`, Gate 1+)
2. **Staging Deploy (CP 3):** Build immutable container images tagged by commit SHA → run forward-only DB migrations → deploy → run post-deploy smoke test → notify team.
3. **Production Deploy (CP 4):** Manual approval environment gate (all 3 developers) → pre-deploy DB backup check → blue/green or rolling deploy → migration verify → live synthetic smoke tests → auto-alert on error-rate spike.

## 4. Backup, Disaster Recovery & Rollback

| Aspect | Proposed Target (Finalize Before CP 4) |
| --- | --- |
| PostgreSQL Backups | Continuous WAL / PITR + daily encrypted logical snapshot stored in separate account/region |
| Object Storage | Versioning enabled on critical asset buckets + lifecycle cleanup for orphaned temp uploads |
| Restore Verification | Automated quarterly/pre-release restore drill into an isolated staging DB (untested backups do not count) |
| Initial RPO / RTO Targets | RPO ≤ 15 min (PITR), RTO ≤ 2 hours (document actual measured drill time before claiming met) |
| App Rollback | Immutable SHA-tagged images/deployments allow single-step rollback to prior revision |
| DB Migration Rollback | Expand-and-contract migrations ensure previous app version stays compatible during rollback window |

## 5. Production Launch Checklist (Preview for CP 4)

- [ ] All Integration Gates signed off by Persons 1, 2, and 3
- [ ] Zero unresolved critical/high security or data-loss defects
- [ ] Legal review completed for Privacy Policy, Terms, Child Safety (COPPA/FERPA/DPDP/GDPR), and LGPL/GPL licenses
- [ ] Production secrets rotated & injected via secret manager (zero `.env` committed)
- [ ] TLS, HSTS, CSP, CORS allowlist, and rate limits verified
- [ ] Sandbox isolation verified (no network egress, CPU/RAM/timeout kills tested)
- [ ] Backup & restore drill completed and timed
- [ ] Monitoring dashboards, uptime probes, and on-call alert routing active
- [ ] End-to-end production smoke test passed (auth, create/save/restore project, 3D/circuit load, asset upload, AI status)

## 6. Monitoring & Recovery Runbook Outline (Expanded in CP 3)

- **Golden Signals:** Latency (p50/p95/p99), traffic, error rate (5xx + domain rejection spikes), saturation (DB connections, queue depth, worker CPU/RAM, disk/object quota).
- **Alerts:** `/health/ready` failure > 2 min, 5xx rate > 1%, queue backlog threshold, sandbox OOM/timeout spikes, AI spend threshold (80% / 100% cap), failed backup job, disk/DB storage > 80%.
- **Incident Workflow:** Detect → Triage (check status/logs by `requestId`) → Mitigate (feature flag / rate limit / rollback) → Communicate → Post-incident review & regression test.
