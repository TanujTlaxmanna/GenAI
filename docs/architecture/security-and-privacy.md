# Security, Sandboxing & Privacy Architecture

> **Status:** PROPOSED (Checkpoint 0) — Baseline security controls mandatory from Checkpoint 1 onward.  
> **Owner:** Person 3 (Platform Security Lead).

## 1. Web & API Security Controls

| Control Area | Baseline Standard |
| --- | --- |
| Authentication | `argon2id` password hashing, opaque server-side sessions (`HttpOnly`, `Secure`, `SameSite=Lax`), rotation on privilege change, optional MFA (mandatory for `admin` & `moderator`). |
| Authorization | Deny-by-default RBAC + project ACL checked server-side on every endpoint and presigned asset request. Never trust client-supplied `userId`/`role`. |
| Input Validation | Strict Zod schema validation on body, query, path params, headers, and uploaded metadata; reject unknown fields where sensitive. |
| Injection Defense | Parameterized queries only (Drizzle ORM); no dynamic SQL string concatenation; no `eval`/`new Function` on server or client. |
| XSS & CSP | Output escaping, sanitized Markdown, strict `Content-Security-Policy` (nonce-based scripts where feasible), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, frame protections. |
| CSRF & CORS | `SameSite=Lax` + Origin check + CSRF header on cookie mutations; explicit CORS allowlist (never `*` with credentials). |
| Rate Limiting | Tiered sliding-window limits on auth, password reset, signup, uploads, AI proposals, comments, join codes, and compile jobs. |
| Secrets Management | Environment/secret-store injection only (GitHub Secrets / cloud secrets manager); `.env` gitignored; automated secret scanning in CI. |
| Dependency Security | Lockfile committed (`pnpm-lock.yaml`), `pnpm audit` / Dependabot / license checks (including flagging **LGPL-2.1 `OpenCascade.js`** compliance review before bundling). |
| Audit Logging | Immutable append-only audit events for role changes, suspensions, moderation actions, admin access to private student data, visibility changes, deletions, and config edits. |

## 2. File Upload & Parser Safety

Applies to images, STL, OBJ, SVG, GLTF/GLB, 3MF, STEP/IGES, and firmware/component files:

- Verify extension allowlist, real MIME/magic bytes, byte length cap, and SHA-256 checksum post-upload.
- Store on a separate storage origin/domain with `Content-Disposition: attachment` for untrusted downloads so browsers cannot execute uploaded active content under app origin.
- **SVG:** Parse away from UI thread; strip `<script>`, `<foreignObject>`, event handlers, and external `href`/entity references (aligned with Person 1).
- **3MF / Archives:** Guard against zip bombs (cap extracted byte count, file count, nesting depth, and expansion ratio).
- **Mesh/CAD Parsers:** Enforce vertex/triangle/memory limits inside dedicated Web Workers or isolated server workers.

## 3. Untrusted Workload Sandboxing (Mandatory)

Firmware compilation (`avr-gcc`, `arduino-cli`, ESP toolchains, etc.), heavy server-side simulations, and any user-submitted code **must never execute on the primary API server**.

| Resource Boundary | Proposed Default Sandbox Limit (Tune After P2 Benchmarks) |
| --- | --- |
| Isolation Technology | Ephemeral rootless container / microVM (e.g., gVisor or Firecracker worker pool; strict Docker `--cap-drop=ALL --security-opt no-new-privileges` minimum in staging) |
| Network | **Disabled (`--network=none`)** — zero egress to internet, internal VPC, metadata services (`169.254.169.254`), or primary DB |
| Filesystem | Read-only rootfs + ephemeral size-capped tmpfs scratch dir destroyed after job |
| CPU | 1–2 vCPU quota (hard cgroup limit) |
| Memory | 512 MB–1 GB hard limit (OOM-kill without affecting host) |
| Wall-Clock Timeout | 30–60 s default compile timeout (hard kill + log) |
| Output Size | Capped stdout/stderr log size + artifact binary size quota |
| Credentials | Zero primary DB/Redis/AI/signing secrets mounted inside sandbox |

> **Client-Side Codeblocks Safety:** Aligned with Person 1 — Codeblocks compiles to a bounded instruction representation interpreted under step/time/geometry-count limits; never runs `eval` or arbitrary JS.

## 4. Privacy, Data Protection & Account Lifecycle

- **Data Minimization:** Collect only fields necessary for accounts, classrooms, and engineering workflows.
- **Private Project Protection:** Private projects and classroom submissions are excluded from public caches, search indexes, sitemaps, and unauthenticated thumbnail URLs.
- **AI Data Protection:** Redact credentials/PII before sending context to external AI providers; honor classroom AI-off toggles; do not use private user projects for model training.
- **Data Export (Portability):** Authenticated users can request an async export archive (profile metadata, owned projects JSON, assets) with a time-limited download link.
- **Account & Project Deletion:** Soft-delete grace period for accidental recovery, followed by irreversible purge of DB rows (or anonymized tombstone where required for collaborative/audit integrity) and object storage blobs.
- **Regulatory Research Checklist (Requires Qualified Legal Counsel Before Production):**
  - **GDPR** (EU/UK): lawful basis, DSAR export/erasure, DPA with subprocessors (AI, hosting, email), breach notification.
  - **COPPA** (US <13) & **FERPA** (US schools): verifiable parental/school consent, zero behavioral advertising to minors.
  - **India DPDP Act 2023**: notice/consent requirements, verifiable parental consent for children under 18, grievance mechanism.
  - **Open-Source Licensing:** Confirm notice/dynamic-linking/source obligations for LGPL libraries (e.g., `OpenCascade.js` if adopted by P1; any GPL toolchains if bundled server-side by P2).
