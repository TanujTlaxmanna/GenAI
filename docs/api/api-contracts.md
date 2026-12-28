# API Contracts & Cross-Module Interfaces

> **Status:** PROPOSED (Checkpoint 0) — Source of truth will become Zod + OpenAPI 3.1 inside `packages/api-contracts/` in Checkpoint 1.  
> **Owner:** Person 3 (core envelope & platform routes), co-reviewed by Person 1 & Person 2 (module contracts).

## 1. Transport Conventions

- **Base Path:** `/api/v1` (HTTPS/TLS required outside localhost).
- **Content Type:** `application/json; charset=utf-8` (binary uploads go directly to object storage via presigned URLs).
- **Request Tracing:** Accept or generate `X-Request-Id` on every request and echo it in the response header and error body.
- **Idempotency:** `Idempotency-Key` header supported on create/fork/asset-register/compile-job `POST` routes.
- **Pagination:** Cursor-based (`?limit=24&cursor=<opaque>`) returning `{ items: [...], nextCursor: string | null }`.
- **Optimistic Concurrency:** Revision mutations accept `expectedRevision` (or `If-Match: "rev-<n>"`); mismatch returns `409 Conflict`.
- **Payload Caps:** Standard JSON requests capped (e.g., 2 MB default; larger project envelopes offloaded to object storage via presigned upload). Exact caps finalized in CP 1.
- **Retry Guidance:** Safe/idempotent requests may retry on `429` (respecting `Retry-After`) and `502`/`503`/`504` with exponential backoff + jitter.

## 2. Standard Success & Error Envelopes

```json
// Success
{
  "data": {},
  "meta": { "requestId": "req_...", "timestamp": "2026-12-29T00:00:00Z" }
}

// Error
{
  "error": {
    "code": "REVISION_CONFLICT",
    "message": "Project revision is out of date.",
    "requestId": "req_...",
    "details": { "expectedRevision": 11, "currentRevision": 12 },
    "diagnostics": []
  }
}
```

### Agreed Machine Error Codes (Aligned with Person 1)

| Code | HTTP | Meaning |
| --- | :---: | --- |
| `INVALID_PARAMETERS` | 400 / 422 | Schema validation or invalid engineering input |
| `UNAUTHENTICATED` | 401 | Missing, expired, or revoked session |
| `FORBIDDEN` | 403 | Role or project ACL denies access |
| `NOT_FOUND` | 404 | Resource missing (or hidden to avoid existence leak) |
| `REVISION_CONFLICT` | 409 | Optimistic concurrency mismatch (`expectedRevision` stale) |
| `PAYLOAD_TOO_LARGE` | 413 | Exceeds request or asset byte limit |
| `VERSION_MISMATCH` | 422 | Unsupported `envelopeVersion` or module `schemaVersion` |
| `UNSUPPORTED_OPERATION` | 422 | Feature/format not supported in current engine or device |
| `EVALUATION_FAILURE` | 422 / 500 | Geometry, physics, circuit, or compiler evaluation failed |
| `RESOURCE_LIMIT` | 429 / 413 | Quota, rate limit, CPU/memory/step budget exceeded |
| `FEATURE_UNAVAILABLE` | 503 | External dependency (e.g., AI provider key) not configured |
| `INTERNAL_ERROR` | 500 | Unexpected server failure (details withheld in prod) |

## 3. Core Platform Endpoint Catalog

### 3.1 Auth & Users (CP 1)
- `POST /api/v1/auth/register` — Create account (age-aware defaults)
- `POST /api/v1/auth/login` — Establish server-side session cookie
- `POST /api/v1/auth/logout` — Revoke current session
- `POST /api/v1/auth/logout-all` — Revoke all sessions
- `POST /api/v1/auth/verify-email` / `POST /api/v1/auth/password-reset/request` / `confirm`
- `GET /api/v1/auth/me` — Current user, roles, feature/classroom flags
- `GET|PATCH /api/v1/users/me` — Profile & privacy settings
- `POST /api/v1/users/me/export` — Queue GDPR data export
- `POST /api/v1/users/me/delete` — Request account deletion

### 3.2 Projects & Revisions (CP 1)
- `GET /api/v1/projects` — List user's own & shared projects (filters: type, archived, search)
- `POST /api/v1/projects` — Create project (blank or from template)
- `GET /api/v1/projects/{projectId}` — Project metadata, ACL, `currentRevision`
- `PATCH /api/v1/projects/{projectId}` — Rename, description, visibility, tags, archive/restore
- `DELETE /api/v1/projects/{projectId}` — Soft delete (owner only)
- `GET /api/v1/projects/{projectId}/revisions` — Revision history list
- `GET /api/v1/projects/{projectId}/revisions/{rev}` — Load full envelope (or signed URL if offloaded)
- `POST /api/v1/projects/{projectId}/revisions` — **Conditional save** (`expectedRevision`, changed sections, `isAutosave`, optional `label`); preserves untouched/unknown sections
- `POST /api/v1/projects/{projectId}/revisions/{rev}/restore` — Create new revision restoring snapshot
- `POST /api/v1/projects/{projectId}/duplicate` / `fork` — Clone / attribution-preserving fork
- `POST /api/v1/projects/{projectId}/members` / `PATCH|DELETE .../{userId}` — Collaborator ACL
- `POST /api/v1/projects/{projectId}/share-links` / `DELETE .../{linkId}` — Unlisted token management

### 3.3 Assets (CP 1)
- `POST /api/v1/assets/upload-intent` — Authorize upload, return presigned `PUT` URL
- `POST /api/v1/assets/{assetId}/complete` — Verify checksum/size, mark `ready` or queue scan
- `GET /api/v1/assets/{assetId}/download-url` — Authorized short-lived presigned `GET` URL
- `DELETE /api/v1/assets/{assetId}` — Mark for purge if unreferenced by pinned revisions

### 3.4 AI Orchestration (CP 2–3)
- `POST /api/v1/ai/proposals` — Request structured proposal (`capability`, `projectId`, `revision`, `contextSlice`, `userPrompt`); returns `{ proposalId, capability, payload, schemaValid, domainValidationStatus, warnings, disclaimer }` — **never mutates project**
- `GET /api/v1/ai/usage` — Current user's quota & consumption
- `GET /api/v1/ai/providers/status` — Non-secret availability flags (no keys exposed)

### 3.5 Firmware Compilation Sandbox Contract (Person 2 ↔ Person 3, CP 2)
- `POST /api/v1/projects/{projectId}/compile-jobs` — Queue sandboxed build (`revision`, `boardTarget`, `toolchain`, `sourceFiles` or `firmwareSectionRef`); returns `202 { jobId, status: "queued" }`
- `GET /api/v1/compile-jobs/{jobId}` — Status, structured compiler diagnostics, log/artifact asset IDs
- `POST /api/v1/compile-jobs/{jobId}/cancel` — Best-effort job cancellation

### 3.6 Community, Education, Notifications, Admin & Health
- **Community (CP 2–3):** `/api/v1/gallery`, `/api/v1/projects/{id}/comments`, `/reactions`, `/collections`, `/creators/{username}`, `/challenges`, `/challenges/{id}/submissions`, `/reports`, `/moderation/queue`, `/moderation/actions`, `/appeals`
- **Education (CP 2–3):** `/api/v1/classrooms`, `/classrooms/join`, `/classrooms/{id}/members`, `/classrooms/{id}/assignments`, `/assignments/{id}/submissions`, `/submissions/{id}/review`, `/learning-paths`, `/lessons/{id}/progress`, `/quizzes/{id}/attempts`
- **Notifications (CP 2):** `GET /api/v1/notifications`, `POST /api/v1/notifications/{id}/read`, `POST /api/v1/notifications/read-all`
- **Admin (CP 3):** `/api/v1/admin/users`, `/audit-logs`, `/monitoring`, `/analytics`, `/config`
- **Health (CP 1):** `GET /health/live` (process alive), `GET /health/ready` (DB/storage/queue reachable)

## 4. Cross-Module Handshake: Person 1 ↔ Person 2 (PCB-to-CAD Mechanical Handoff)

Aligned with Person 1's `CHECKPOINT-0.md`. **To be finalized jointly with Person 2 before Gate 1:**

- **Source of Truth:** Person 2's electronics module publishes a versioned `pcbMechanicalSnapshot` tied to a project revision (stored in `sections.electronics` or referenced `pcb_snapshot` asset). Person 1's CAD consumes it read-only for enclosure design and flags missing physical dimensions.
- **Required Fields to Agree:**
  - `snapshotVersion`, `sourceRevision`, `units: "mm"`, `originConvention`, `upAxis: "Z"`
  - `boardOutline`: closed planar polygon + cutouts + `thicknessMm`
  - `mountingHoles[]`: `{ id, xMm, yMm, diameterMm, plated }`
  - `keepOuts[]`: `{ id, layer: "top"|"bottom"|"both", polygon, minClearanceMm }`
  - `components[]`: `{ refDes, partId, positionMm: [x,y,z], rotationQuat: [x,y,z,w], envelopeMm: [dx,dy,dz], modelAssetId? }`
  - `provenance`: `{ componentLibraryVersion, hasMissingDimensions }`

## 5. Planned Real-Time Events (WebSocket — Deferred to CP 2–3)

- `project.revision.updated` (`{ projectId, revision, authorId }`) — prompt refresh / conflict awareness
- `compile_job.updated` (`{ jobId, status }`) — replaces polling for firmware builds
- `notification.created` — live badge updates
- Live presence / CRDT editing evaluated only in Checkpoint 3 after core persistence stability is proven.
