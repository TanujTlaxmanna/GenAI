# Module Ownership, Git Workflow & Team Synchronization

> **Status:** PROPOSED (Checkpoint 0) — Enforces the Shared Team Development Protocol.  
> **Steward:** Person 3 (Integration Coordinator — no unilateral merge authority).

## 1. Directory & Shared File Ownership

No developer may overwrite another developer's owned files without review and explicit agreement.

| Path | Primary Owner | Co-Reviewers | Notes |
| --- | --- | --- | --- |
| `modules/cad-3d/` | Person 1 | — | Scene doc, commands, viewport, workspace UI |
| `modules/geometry-engine/` | Person 1 | — | CSG, tessellation, mesh validation |
| `modules/physics-engine/` | Person 1 | — | Colliders, solver, joints, diagnostics |
| `modules/codeblocks-3d/` | Person 1 | — | Blockly, compiler, bounded interpreter |
| `modules/electronics/` | Person 2 | — | Schematic/PCB authoring & UI |
| `modules/circuit-engine/` | Person 2 | — | Netlist, ERC/DRC, mechanical metadata |
| `modules/circuit-simulation/` | Person 2 | — | Analog/digital/MCU simulation |
| `modules/component-library/` | Person 2 | P1 (for 3D models) | Electrical + mechanical component records |
| `modules/embedded-ide/` | Person 2 | — | Embedded editor, serial monitor, debug UI |
| `modules/firmware-compiler/` | Person 2 | P3 (sandbox contract) | Toolchain specs & build requests |
| `modules/ai-orchestration/` | Person 3 | P1 & P2 (validators) | Provider-independent AI service layer |
| `apps/api/` | Person 3 | P1/P2 (module routes) | Modular monolith REST/WS API |
| `apps/web/public-pages/`, `dashboard/`, `education/`, `community/` | Person 3 | — | Platform pages & shells |
| `apps/web/engineering-workspaces/` | Person 3 (shell/routing) | P1 & P2 (mounted UIs) | Hosts module workspace components |
| `packages/project-schema/` | Person 3 (envelope) | P1 (`cad`/`physics`/`codeblocks`), P2 (`electronics`/`firmware`) | Versioned shared project schema |
| `packages/api-contracts/` | Person 3 (envelope/core) | P1 & P2 (module endpoints) | Shared Zod / OpenAPI contracts |
| `packages/database/` | Person 3 | P1/P2 (review breaking changes) | Schema, migrations, seeds |
| `packages/design-system/` | Person 3 | P1 & P2 (workspace UX feedback) | Shared tokens & UI primitives |
| `packages/shared-types/`, `packages/shared-utils/` | Person 3 (steward) | P1 & P2 | Minimal shared primitives only |
| `infrastructure/`, `tests/` (cross-module) | Person 3 | P1 & P2 (module test harnesses) | CI/CD, Docker, sandboxes, QA |
| `docs/`, `DEVELOPMENT_STATUS.md`, `CONTRIBUTING.md`, root configs | Person 3 (steward) | All three | Shared documentation & governance |

## 2. Git Branch Topology & Governance

| Branch | Purpose | Push Policy | Merge Policy |
| --- | --- | --- | --- |
| `main` | Stable production releases | Protected (no direct push, no force-push) | PR from `integration` only; all 3 approve + green CI |
| `integration` | Shared development branch | Protected (no direct push, no force-push) | PR from feature branches; review + green CI + gate approval |
| `feature/person1-3d` | Person 1 workspace | Person 1 | Syncs from `integration`; PRs into `integration` |
| `feature/person2-electronics` | Person 2 workspace | Person 2 | Syncs from `integration`; PRs into `integration` |
| `feature/person3-platform` | Person 3 workspace | Person 3 | Syncs from `integration`; PRs into `integration` |

### Governance Actions Required After Team Approval

1. Enable GitHub branch protection rules on `main` and `integration` (require PR, min 1–2 reviews, require status checks, dismiss stale approvals, block force-pushes & deletions).
2. Update `CONTRIBUTING.md` (currently says "branch from `main`", which conflicts with Protocol Rule 3 — PR updated on `feature/person3-platform`).
3. Confirm Person 2 creates `feature/person2-electronics` from `integration` (`4462941`) and submits their Checkpoint 0 proposal.

### Commit Convention (Proposed)

Conventional Commits: `<type>(<scope>): <imperative summary>`  
Examples: `docs(arch): propose checkpoint 0 shared platform architecture`, `feat(projects): add conditional revision save`, `fix(cad): preserve transform on cancel`.

## 3. Repository State Observed at Checkpoint 0 Drafting

| Branch / Ref | Commit | Status |
| --- | --- | --- |
| `origin/main` | `4462941` | Scaffold only |
| `origin/integration` | `4462941` | Scaffold only |
| `origin/feature/person1-3d` | `24879bf` | Submitted `modules/cad-3d/CHECKPOINT-0.md` |
| `origin/feature/person2-electronics` | *Does not exist* | Pending Person 2 |
| `feature/person3-platform` (local) | Branched from `4462941` | Checkpoint 0 documentation in progress |

## 4. Checkpoint 0 Cross-Developer Dependency & Alignment Matrix

### 4.1 Responses to Person 1's Questions (`modules/cad-3d/CHECKPOINT-0.md`)

| Person 1 Requirement / Question | Person 3 Response in Checkpoint 0 | Status |
| --- | --- | --- |
| Shared project JSON envelope with independent module sections & unknown-section preservation | Defined in `docs/database/database-schema.md` (`projects` + `project_revisions` + `packages/project-schema`) | Proposed |
| Optimistic concurrency for autosave | `expectedRevision` / `If-Match` returning `409 REVISION_CONFLICT` | Proposed |
| Units (`mm` authored, SI sim boundary) & right-handed Z-up | Documented in `docs/architecture/system-architecture.md` §5; pending P2 confirmation | Proposed |
| Asset storage with stable ID, checksum, MIME, byte length, retention & deletion | S3-compatible presigned flow documented in `docs/architecture/backend-architecture.md` §5 | Proposed |
| Dedicated workers first; COOP/COEP deferred until measured | Agreed in `docs/architecture/system-architecture.md` §6 | Proposed |
| Standard worker/API error categories (`INVALID_PARAMETERS`, `UNSUPPORTED_OPERATION`, `RESOURCE_LIMIT`, `VERSION_MISMATCH`, `REVISION_CONFLICT`, `EVALUATION_FAILURE`) | Included verbatim in `docs/api/api-contracts.md` §2 | Proposed |
| AI outputs previewed only; P1 validates geometry before applying | Enforced in `docs/architecture/ai-architecture.md` §3 | Proposed |
| Workspace mount contract (no separate auth/storage/AI in P1) | Defined in `docs/architecture/frontend-architecture.md` §2 | Proposed |
| `OpenCascade.js` LGPL-2.1 licensing check | Flagged in `system-architecture.md` §8 & `security-and-privacy.md` | Open Review |
| React major version if R3F chosen | Flagged before Checkpoint 1 `package.json` lock | Open Review |

### 4.2 Open Alignment Items Needed from Person 2

1. Submit `modules/electronics/CHECKPOINT-0.md` on `feature/person2-electronics`.
2. Confirm electronics/circuit/embedded engine choices (browser WASM vs server sandbox).
3. Define PCB-to-CAD mechanical handoff schema (origin, units, orientation, outline, thickness, mounting holes, keep-outs, component 3D envelopes, versioned board snapshots) with Person 1.
4. Specify firmware compilation toolchain requirements (CPU/RAM/time/image size, target MCUs, offline package caching) so Person 3 can size the sandbox worker.
5. Specify hardware flashing/serial expectations (WebSerial browser support vs local bridge agent) so unsupported browsers hide non-functional controls cleanly.
6. Confirm AI circuit/code analysis input & validation contracts with Person 3.

## 5. Checkpoint Gate Rule

Every checkpoint ends with all three developers submitting a Checkpoint Report (Protocol Rule 8). **No developer starts the next checkpoint until:**
1. All three reports are submitted.
2. PRs targeting `integration` are reviewed, CI-green (Gate 1+), and merged.
3. Combined verification passes and all three approve proceeding.
