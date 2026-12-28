# Engineering Platform — Documentation Index (Checkpoint 0)

> **Status:** PROPOSED — Pending review and collective approval by Person 1, Person 2, and Person 3.  
> **Scope:** Checkpoint 0 shared architecture, contracts, governance, and planning. No application code, database migrations, or CI workflows have been implemented yet.  
> **Base Commit:** `4462941` (`integration` / `main`)  
> **Branch:** `feature/person3-platform`

## Missing Reference Notice

The separate *Complete Tinkercad-Level Engineering Platform Master Prompt* was **not present** in this repository or in the supplied Checkpoint 0 materials (confirming the same finding in Person 1's proposal on `origin/feature/person1-3d` at commit `24879bf`). All documents below must be reconciled against that master prompt once shared, before locking Checkpoint 0.

## Architecture & Governance

| Document | Covers |
| --- | --- |
| [System Architecture](architecture/system-architecture.md) | Overall platform topology, tech stack evaluation, coordinate/unit conventions, worker & sandbox model, performance budget framework |
| [Frontend Architecture](architecture/frontend-architecture.md) | Multi-page app architecture, complete sitemap & route inventory (69 routes), responsive design system, device capability matrix, workspace mount contract |
| [Backend Architecture](architecture/backend-architecture.md) | Modular monolith API, auth/session model, 8-role RBAC & permission matrix, jobs, logging, error handling, object storage |
| [Community Architecture](architecture/community-architecture.md) | Gallery, publishing visibility, social features, collaboration, challenges, resource marketplace (payments deferred), moderation & safety |
| [Education Architecture](architecture/education-architecture.md) | Learning paths, lessons, classrooms, assignments, LMS investigation scope, child-safety & classroom privacy |
| [AI Integration Architecture](architecture/ai-architecture.md) | Provider-independent AI orchestration layer, 10 AI capabilities, proposal-preview safety invariant, quotas, evals, data protection |
| [Security & Privacy](architecture/security-and-privacy.md) | Threat controls, upload validation, untrusted workload sandboxing limits, privacy/regulatory research checklist |
| [Ownership & Git Workflow](architecture/ownership-and-git-workflow.md) | Monorepo ownership, branch rules, PR/review policy, Checkpoint 0 cross-team dependency matrix & Person 1/Person 2 alignment |

## Data, APIs, Operations & QA

| Document | Covers |
| --- | --- |
| [Database Schema](database/database-schema.md) | PostgreSQL entity catalog, ER diagram, common project envelope, asset metadata, indexing, GDPR deletion, migrations |
| [API Contracts](api/api-contracts.md) | REST `/api/v1` conventions, error envelopes, optimistic concurrency, endpoint catalog, cross-module & PCB-to-CAD handoff contracts |
| [DevOps & Deployment](deployment/devops-and-deployment.md) | Hosting evaluation, environments, CI/CD design, backups/DR, observability, launch checklist & runbook outline |
| [Testing Strategy](testing/testing-strategy.md) | 25+ test categories, responsive/device matrix, starter Requirements Traceability Matrix (RTM), gate exit criteria |

## Related Repository Files

- [`../DEVELOPMENT_STATUS.md`](../DEVELOPMENT_STATUS.md) — Shared team status tracker (Rule 10)
- [`../CONTRIBUTING.md`](../CONTRIBUTING.md) — Branching and PR contribution guide
- Person 1 proposal: `modules/cad-3d/CHECKPOINT-0.md` on `origin/feature/person1-3d` (`24879bf`)
- Person 2 proposal: *Not yet submitted on remote* (`feature/person2-electronics` absent)
