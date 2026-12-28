# Database Schema & Shared Project Envelope

> **Status:** PROPOSED (Checkpoint 0) — PostgreSQL 16+ with Drizzle ORM (`packages/database/`). No migrations executed yet.  
> **Owner:** Person 3 (steward). Breaking schema changes require review from Person 1 & Person 2.

## 1. Entity Relationship Overview

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : has
    USERS ||--o{ USER_ROLES : holds
    USERS ||--o{ PROJECTS : owns
    USERS ||--o{ PROJECT_MEMBERS : collaborates
    PROJECTS ||--o{ PROJECT_REVISIONS : snapshots
    PROJECTS ||--o{ PROJECT_MEMBERS : grants
    PROJECTS ||--o{ PROJECT_ASSETS : attaches
    PROJECTS ||--o{ COMMENTS : receives
    PROJECTS ||--o{ REACTIONS : receives
    USERS ||--o{ CLASSROOM_MEMBERS : joins
    CLASSROOMS ||--o{ CLASSROOM_MEMBERS : contains
    CLASSROOMS ||--o{ ASSIGNMENTS : assigns
    ASSIGNMENTS ||--o{ ASSIGNMENT_SUBMISSIONS : collects
    PROJECTS ||--o{ ASSIGNMENT_SUBMISSIONS : submitted_as
    CHALLENGES ||--o{ CHALLENGE_SUBMISSIONS : collects
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ AI_REQUESTS : initiates
    AI_PROMPT_VERSIONS ||--o{ AI_REQUESTS : versions
```

## 2. Common Project Document Envelope (`packages/project-schema`)

Stored inside `project_revisions.document_json` (`JSONB`) for small/medium documents, or referenced via `document_asset_id` in object storage when exceeding a size threshold (e.g., > 2 MB — final threshold tuned in CP 1). Directly aligned with Person 1's `CHECKPOINT-0.md` proposal:

```json
{
  "envelopeVersion": "1.0.0",
  "projectId": "uuid",
  "revision": 12,
  "projectType": "combined",
  "units": {
    "authoredLength": "mm",
    "simulationSystem": "SI",
    "upAxis": "Z",
    "handedness": "right",
    "rotationFormat": "quaternion_xyzw_rad"
  },
  "sections": {
    "cad":        { "schemaVersion": "1.0.0", "data": {} },
    "physics":    { "schemaVersion": "1.0.0", "data": {} },
    "codeblocks": { "schemaVersion": "1.0.0", "data": {} },
    "electronics":{ "schemaVersion": "1.0.0", "data": {} },
    "firmware":   { "schemaVersion": "1.0.0", "data": {} },
    "metadata":   { "schemaVersion": "1.0.0", "data": { "tags": [], "bomSummary": [] } }
  },
  "assetRefs": [
    { "assetId": "uuid", "role": "mesh|pcb_snapshot|thumbnail|export", "sha256": "...", "mediaType": "...", "byteLength": 0 }
  ]
}
```

**Schema Guarantees:**
- Each module section is **independently versioned**.
- Saving one section preserves untouched and **unknown future sections** intact (no silent data stripping).
- Unsupported write `envelopeVersion` or section `schemaVersion` is rejected with `422 VERSION_MISMATCH`.
- **Derived data excluded:** Tessellated mesh caches, WASM handles, and live solver runtime state are never persisted as authoritative document data.

## 3. PostgreSQL Table Catalog

### 3.1 Identity & Access
| Table | Key Columns | Notes |
| --- | --- | --- |
| `users` | `id (uuid PK)`, `email (unique)`, `username (unique)`, `display_name`, `avatar_asset_id`, `password_hash`, `email_verified_at`, `is_minor_account`, `status (active/suspended/deleted)`, `privacy_settings (jsonb)`, `created_at`, `updated_at`, `deleted_at` | Soft delete + tombstone anonymization on GDPR purge |
| `oauth_accounts` | `id`, `user_id FK`, `provider`, `provider_account_id`, `unique(provider, provider_account_id)` | OAuth/SSO linkage |
| `sessions` | `id`, `user_id FK`, `token_hash (unique)`, `expires_at`, `revoked_at`, `ip_prefix`, `user_agent`, `created_at` | Server-revocable sessions |
| `mfa_factors` | `id`, `user_id FK`, `type (totp)`, `secret_encrypted`, `enabled_at` | Mandatory for `admin` & `moderator` |
| `user_roles` | `user_id FK`, `role (enum: registered_user, student, teacher, co_teacher, professional_user, moderator, admin)`, `granted_by`, `granted_at`, `PK(user_id, role)` | `visitor` is unauthenticated |

### 3.2 Projects, Revisions & Assets
| Table | Key Columns | Notes |
| --- | --- | --- |
| `projects` | `id (uuid PK)`, `owner_id FK`, `slug (unique nullable)`, `title`, `description`, `project_type (3d/circuit/embedded/physics/combined)`, `visibility (private/unlisted/public)`, `allow_fork`, `allow_source_view`, `current_revision (int)`, `published_revision (int nullable)`, `thumbnail_asset_id`, `forked_from_project_id`, `forked_from_revision`, `archived_at`, `deleted_at`, `created_at`, `updated_at` | Authoritative concurrency counter |
| `project_revisions` | `id (uuid PK)`, `project_id FK`, `revision (int)`, `envelope_version`, `section_versions (jsonb)`, `document_json (jsonb nullable)`, `document_asset_id (uuid nullable)`, `author_id FK`, `label`, `is_autosave (bool)`, `created_at`, `UNIQUE(project_id, revision)` | Immutable snapshots |
| `project_members` | `project_id FK`, `user_id FK`, `role (owner/editor/viewer)`, `invited_by`, `created_at`, `PK(project_id, user_id)` | Collaboration ACL |
| `project_invites` | `id`, `project_id FK`, `email`, `role`, `token_hash`, `expires_at`, `accepted_at` | Revocable invitations |
| `share_links` | `id`, `project_id FK`, `token_hash (unique)`, `revoked_at`, `expires_at`, `created_by` | Unlisted link-only access |
| `assets` | `id (uuid PK)`, `project_id FK nullable`, `owner_id FK`, `storage_key (unique)`, `original_name`, `media_type`, `format`, `byte_length`, `sha256`, `unit_meta (jsonb)`, `status (pending_upload/scanning/ready/quarantined/deleted)`, `retention_until`, `created_at`, `deleted_at` | Matches P1 asset metadata contract |
| `project_tags` | `project_id FK`, `tag`, `PK(project_id, tag)` | Indexed for gallery filtering |
| `compile_jobs` | `id`, `project_id FK`, `revision`, `requested_by`, `toolchain`, `status (queued/running/succeeded/failed/timeout)`, `log_asset_id`, `artifact_asset_id`, `diagnostics (jsonb)`, `started_at`, `finished_at` | Supports P2 sandboxed firmware builds |

### 3.3 Community & Safety
| Table | Key Columns | Notes |
| --- | --- | --- |
| `reactions` | `user_id FK`, `project_id FK`, `type (like/star/bookmark)`, `created_at`, `PK(user_id, project_id, type)` | Deduplicated real counts |
| `comments` | `id`, `project_id FK`, `parent_id nullable`, `author_id FK`, `body`, `status (visible/hidden/removed)`, `created_at`, `updated_at` | Threaded comments |
| `collections` / `collection_items` | `collections(id, owner_id, title, visibility)`, `collection_items(collection_id, project_id, position)` | User & curated collections |
| `follows` | `follower_id FK`, `following_id FK`, `created_at`, `PK(follower_id, following_id)` | Social graph |
| `challenges` / `challenge_submissions` | `challenges(id, slug, title, rules, rubric_json, starts_at, ends_at, status)`, `challenge_submissions(id, challenge_id, project_id, submitted_revision, user_id, score_json, rank, status)` | Immutable submission snapshot |
| `reports` | `id`, `reporter_id FK`, `target_type`, `target_id`, `reason_code`, `details`, `status (open/in_review/resolved/dismissed)`, `assigned_mod_id`, `created_at` | Abuse & copyright intake |
| `moderation_actions` | `id`, `report_id nullable`, `moderator_id FK`, `target_type`, `target_id`, `action`, `reason`, `created_at` | Append-only |
| `appeals` | `id`, `moderation_action_id FK`, `appellant_id FK`, `message`, `status`, `reviewer_id`, `decided_at` | Appeals workflow |
| `user_blocks` | `blocker_id FK`, `blocked_id FK`, `created_at`, `PK(blocker_id, blocked_id)` | Blocking/muting |

### 3.4 Education
| Table | Key Columns | Notes |
| --- | --- | --- |
| `classrooms` | `id`, `teacher_id FK`, `name`, `description`, `join_code_hash`, `join_code_expires_at`, `ai_enabled (bool)`, `public_sharing_enabled (bool)`, `archived_at`, `created_at` | Classroom safety flags |
| `classroom_members` | `classroom_id FK`, `user_id FK`, `role (student/co_teacher)`, `joined_at`, `PK(classroom_id, user_id)` | Roster ACL |
| `assignments` | `id`, `classroom_id FK`, `title`, `instructions`, `starter_project_id`, `starter_revision`, `due_at`, `allow_late`, `ai_enabled_override`, `created_at` | Linked templates |
| `assignment_submissions` | `id`, `assignment_id FK`, `student_id FK`, `project_id FK`, `submitted_revision`, `status (draft/submitted/returned/graded)`, `feedback`, `grade_numeric`, `submitted_at`, `reviewed_at` | Immutable submitted snapshot |
| `learning_paths` / `lessons` / `lesson_progress` / `quiz_attempts` / `achievements` | Standard normalized curriculum & per-user progress tables | Real event-derived progress |

### 3.5 Notifications, AI & Governance
| Table | Key Columns | Notes |
| --- | --- | --- |
| `notifications` | `id`, `user_id FK`, `type`, `payload (jsonb)`, `read_at`, `created_at` | In-app inbox |
| `ai_prompt_versions` | `id`, `prompt_key`, `version`, `system_template`, `output_schema_version`, `owner_module`, `active`, `created_at` | Prompt versioning |
| `ai_requests` | `id`, `user_id FK`, `project_id nullable`, `provider`, `model`, `prompt_version_id FK`, `capability`, `input_tokens`, `output_tokens`, `latency_ms`, `status (succeeded/schema_failed/domain_rejected/provider_error/rate_limited)`, `error_code`, `created_at` | Quota, cost & observability (no raw secrets) |
| `audit_logs` | `id`, `actor_id nullable`, `actor_role`, `action`, `target_type`, `target_id`, `metadata (jsonb)`, `ip_prefix`, `request_id`, `created_at` | Append-only |
| `export_jobs` / `deletion_requests` | Job status, signed download expiry, grace-period timestamps | GDPR lifecycle |
| `system_settings` | `key PK`, `value (jsonb)`, `updated_by`, `updated_at` | Feature flags & limits |

## 4. Indexing, Migrations & Retention

- **Indexes:** GIN index on `projects` search vector (`title`, `description`) and `project_tags`; composite B-tree on `(visibility, updated_at DESC)`, `(project_id, revision DESC)`, `(user_id, read_at, created_at DESC)`, `(classroom_id, due_at)`.
- **Migrations:** Forward-only SQL migrations checked into `packages/database/migrations/` (generated via `drizzle-kit`), tested on clean DB + copy of staging snapshot in CI before promotion. Destructive drops follow expand-and-contract across two releases.
- **Autosave Compaction:** Periodic job prunes obsolete intermediate `is_autosave = true` snapshots while preserving named saves, published snapshots, assignment/challenge submissions, and restore points.
