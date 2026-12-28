# Community Ecosystem Architecture

> **Status:** PROPOSED (Checkpoint 0) — Implementation starts at Checkpoint 2–3 after Gate 1 approval.  
> **Owner:** Person 3 (`apps/api/community/`, `apps/web/community/`).

## 1. Core Principles

- **No Fake Engagement:** All counts (views, likes, reactions, forks, followers, leaderboard scores) derive strictly from real persisted events with deduplication/anti-abuse controls. No seeded fake popularity metrics.
- **Safety by Default:** Minor/student accounts default to classroom-safe visibility. Public publishing obeys platform and classroom policy checks.
- **Deferred Payments:** Resource marketplace commerce/payments remain explicitly **deferred** until legal, tax, payment-processor, and operational reviews are completed.

## 2. Subsystems & Target Checkpoints

| Subsystem | Capabilities | Checkpoint |
| --- | --- | --- |
| Project Gallery | Public/featured/trending/recent/popular views, full-text search, category & tag filters, sorting, cursor pagination | CP 2 |
| Project Publishing | Visibility modes (`private`, `unlisted` with revocable token, `public`), generated previews (server/client-validated), descriptions, docs, BOM/component lists, source visibility toggle, version snapshot pinning | CP 2 |
| Social Features | Creator profiles, likes, reactions, threaded comments & replies, `@mentions`, bookmarks, personal/curated collections, following/followers (where policy permits), in-app notifications | CP 2 |
| Collaboration | Project invitations, `owner`/`editor`/`viewer` ACL, shared project list, change/revision history, conflict resolution (`409 REVISION_CONFLICT`), restore points. Real-time multi-cursor/CRDT co-editing evaluated in CP 3 only after stability baselines exist. | CP 2–3 |
| Challenges & Competitions | Engineering/electronics/programming/3D challenges, eligibility rules, submission snapshots (immutable at deadline), judging rubrics, transparent scoring, leaderboards, published results | CP 3 |
| Resource Library / Marketplace | 3D models, custom shapes, circuit templates, component definitions, Codeblocks packs, learning guides. Free/community-shared resources only in v1; **monetization deferred**. | CP 3 |
| Moderation & Safety | User content reports, prioritized moderation queue, rate-limit/spam heuristics, blocking & muting, copyright/DMCA intake workflow, immutable moderation audit logs, appeals flow, classroom-safe filtering | CP 3 |

## 3. Publishing & Forking Semantics

- **Snapshot Pinning:** Publishing a project pins a specific `project_revision` so ongoing private edits do not silently break the public page until the author clicks *Publish Update*.
- **Fork Provenance:** Forking creates a new project owned by the forking user, copying the allowed revision snapshot and storing `forked_from_project_id` + `forked_from_revision` (preserving attribution even if the original is later renamed; handles deleted originals gracefully).
- **Visibility Transitions:** Moving a `public` project back to `private` revokes public gallery visibility immediately while preserving authorized collaborators' access. Unlisted share tokens can be rotated/revoked anytime.

## 4. Abuse & Spam Controls (Design Requirements)

- New-account posting/commenting rate limits and link throttling.
- Deduplicated likes/views (`UNIQUE(user_id, project_id)` for likes; windowed counting for views).
- User-generated text rendered safely (sanitized Markdown, strict CSP, no raw HTML/script execution).
- Every moderation decision (`hide`, `remove`, `warn`, `suspend`, `restore`, `appeal_decision`) writes an append-only `moderation_actions` + `audit_logs` entry referencing actor, target, reason code, and timestamp.
