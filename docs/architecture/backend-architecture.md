# Backend Architecture, Auth & RBAC Matrix

> **Status:** PROPOSED (Checkpoint 0) — Pending approval from Person 1, Person 2, and Person 3.  
> **Owner:** Person 3 (`apps/api/`, `packages/database/`, `packages/api-contracts/`).

## 1. Modular Monolith Structure

`apps/api` runs as a single TypeScript Node.js LTS service (proposed: **Fastify** + Zod type provider + auto-generated OpenAPI 3.1 spec). Each domain module owns its routes, service layer, validation schemas, and repository queries:

- `auth/` — Registration, login, logout, email verification, password reset, OAuth, MFA (TOTP for mods/admins, optional for others), session management, RBAC & project-ACL guards.
- `users/` — Profiles, preferences, avatars, privacy settings, GDPR export/deletion workflow.
- `projects/` — CRUD, conditional revision saves (optimistic concurrency), autosave checkpoints, rename, duplicate, fork, archive/restore, version history, import/export orchestration, presigned asset lifecycle.
- `community/` — Gallery queries, publishing visibility, reactions/likes, comments/replies/mentions, bookmarks, collections, follows, challenges, resource catalog, reports & moderation.
- `education/` — Classrooms, join codes, rosters, assignments, submissions, feedback, learning paths, lessons, quizzes, progress, achievements.
- `notifications/` — In-app notification inbox, unread counts, email dispatch (queued), per-user preferences.
- `ai/` (delegates to `modules/ai-orchestration/`) — AuthZ, quotas, PII redaction, prompt versioning, provider adapter invocation, structured output validation, logging.
- `admin/` — User/role management, moderation escalations, audit log queries, system health, feature config.

## 2. Authentication & Session Architecture

- **Primary Web Session:** Server-side opaque session stored in PostgreSQL (cached in Redis when enabled), delivered via `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Supports instant server-side revocation (logout everywhere, compromised account, suspension).
- **Password Hashing:** `argon2id` with calibrated memory/time cost parameters.
- **CSRF Protection:** `SameSite=Lax` + Origin/Referer verification + CSRF token header on state-changing cookie-authenticated requests.
- **OAuth / SSO (Checkpoint 1–2):** Standards-compliant Authorization Code + PKCE (e.g., Google, GitHub); account linking requires verified email.
- **API Tokens (only if CLI/CI access is approved later):** Scoped, hashed at rest, revocable, expiring.
- **Classroom-Safe Auth (Checkpoint 2):** Supports teacher-managed/invite-code student onboarding without forcing unnecessary public profile exposure. Age-gated registration collects minimal data and defaults minor/student profiles to private.
- **No Separate Module Auth:** Person 1 and Person 2 modules never create separate user tables or auth providers; they read the verified session context provided by Person 3.

## 3. Roles & Permission Matrix

**Backend enforcement is mandatory** on every endpoint. Frontend hiding is UX only.

### 3.1 Platform Roles

| Capability | Visitor | Registered | Student | Teacher | Co-Teacher | Pro User | Moderator | Admin |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| View public pages, gallery, templates, docs | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Fork public projects / comment / react | — | ✓ | Classroom policy | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create & edit own projects (within quota) | — | ✓ | ✓ | ✓ | ✓ | ✓ (higher quota) | ✓ | ✓ |
| Publish projects publicly | — | ✓ | Classroom default: Restricted | ✓ | ✓ | ✓ | ✓ | ✓ |
| Use AI assistant (quota & classroom toggle) | — | ✓ | Teacher toggle | ✓ | ✓ | ✓ (higher quota) | ✓ | ✓ |
| Join classrooms & submit assignments | — | — | ✓ | ✓ | ✓ | — | — | — |
| Create classrooms, codes, assignments | — | — | — | ✓ | Assigned classes | — | — | ✓ |
| Manage students & grade/feedback submissions | — | — | — | Own classes | Assigned classes | — | — | ✓ |
| View private student classroom projects | — | — | Own only | Own classes | Assigned classes | — | Reported only | Audit-logged |
| Access moderation queue & hide/warn content | — | — | — | — | — | — | ✓ | ✓ |
| Manage platform roles, bans, config, audit logs | — | — | — | — | — | — | — | ✓ |
| Export/delete own account & personal data | — | ✓ | Guardian/school policy | ✓ | ✓ | ✓ | ✓ | ✓ |

### 3.2 Project-Level ACL Roles (`project_members`)

| Action | Public Visitor | Unlisted Link | Viewer | Editor | Owner |
| --- | :---: | :---: | :---: | :---: | :---: |
| View project & preview | Public only | With token | ✓ | ✓ | ✓ |
| Fork / export (if author permits) | Public + allowFork | With token + allowFork | If permitted | ✓ | ✓ |
| Edit & save new revisions | — | — | — | ✓ | ✓ |
| Restore older revision | — | — | — | — (configurable) | ✓ |
| Manage collaborators & visibility | — | — | — | — | ✓ |
| Archive / delete project | — | — | — | — | ✓ |

## 4. Persistence, Autosave & Optimistic Concurrency

Responding to Person 1's persistence requirements:

- Every project stores an authoritative **`current_revision`** integer in `projects` and immutable snapshots in `project_revisions`.
- **Conditional Save:** Clients send `expectedRevision` (or HTTP `If-Match`). Inside a DB transaction:
  - If `expectedRevision === current_revision`: increment revision, insert snapshot, preserve any unknown or untouched module sections, commit, return new `revision` + `savedAt`.
  - If mismatch: return `409 Conflict` with error code `REVISION_CONFLICT`, current revision metadata, and conflict diff hints so the client never silently overwrites another user's or tab's work.
- **Autosave Cadence:** Debounced client autosave writes to draft/autosave checkpoints without spamming permanent revision history; explicit saves, milestone events, and periodic compaction promote immutable revisions.
- **Client Offline Recovery:** Unsaved mutations queue locally (IndexedDB) tagged with base `revision`; on reconnect, user is prompted to save or resolve conflicts if remote advanced.

## 5. File Storage Architecture

- **Store:** S3-compatible object storage (R2/S3; MinIO locally).
- **Upload Flow:**
  1. Client calls `POST /api/v1/assets/upload-intent` with filename, declared MIME type, byte length, SHA-256 checksum, and target `projectId`.
  2. API validates ACL, quota, allowed extension/MIME, and max byte limit; creates `assets` row with status `pending_upload`; returns short-lived presigned `PUT` URL.
  3. Client uploads directly to object storage.
  4. Client calls `POST /api/v1/assets/{assetId}/complete`.
  5. API verifies object exists, checks real byte size & checksum (and queues async sanitization/virus/zip-bomb scan where applicable), transitions status to `ready`.
- **Download Flow:** Authorized API issues short-lived presigned `GET` URL after verifying project/public ACL. Private assets are never exposed on public buckets.
- **Retention & Deletion:** Soft-deleted projects retain assets for a configurable grace window before permanent object-storage purge + metadata tombstone (GDPR-safe).

## 6. Cross-Cutting Infrastructure

- **Background Jobs:** Async tasks (email notifications, export packaging, thumbnail generation, firmware compile dispatch, asset scanning, retention cleanup, AI eval runs) run on worker processes consuming `BullMQ` (or `pg-boss` initially if Redis is deferred).
- **Error Handling:** Standardized JSON error envelope with stable machine codes, human-readable message, optional `fieldErrors` / module `diagnostics`, and `requestId` (see `docs/api/api-contracts.md`).
- **Logging & Observability:** Structured JSON logs (`pino`) with `requestId`, `userId` (pseudonymized where appropriate), `route`, `status`, `latencyMs`. Never log passwords, cookies, bearer tokens, AI API keys, or private project contents.
- **Rate Limiting:** Tiered per-IP and per-user sliding-window limits (strictest on auth, upload, AI, comments, and sandbox compile endpoints).
- **Idempotency:** `Idempotency-Key` header supported on project creation, asset registration, fork, and compile job submission.
