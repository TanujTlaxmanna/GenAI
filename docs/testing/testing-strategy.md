# Cross-Platform Testing & QA Strategy

> **Status:** PROPOSED (Checkpoint 0) — Test harnesses will be implemented starting Checkpoint 1.  
> **Owner:** Person 3 (QA Framework & Integration Testing Coordinator). Engineering-specific fixtures are authored by Person 1 and Person 2.

## 1. Comprehensive Test Taxonomy

| Category | Scope | Proposed Tooling | Owner | Gate |
| --- | --- | --- | --- | --- |
| Unit | Pure functions, schema validators, permission checks, geometry/netlist math | Vitest | P1, P2, P3 | Gate 1+ |
| Component | Design system primitives, forms, workspace chrome, keyboard nav | Vitest + Testing Library | P3 (P1/P2 UIs) | Gate 1+ |
| API | Status codes, error envelopes, RBAC denial, `409 REVISION_CONFLICT`, pagination | Vitest + Supertest/inject | P3 | Gate 1+ |
| Database | Migrations up/clean, constraints, transactions, optimistic concurrency, soft/hard delete | Vitest + ephemeral PG | P3 | Gate 1+ |
| Integration | Auth → project → module load/save → asset upload → AI proposal preview | Vitest + Playwright | All 3 | Gate 1+ |
| System / E2E | Critical user journeys across web, API, DB, storage, workers | Playwright | P3 | Gate 1+ |
| Functional | Requirement-by-requirement verification per checkpoint DoD | Automated + Manual checklist | All 3 | Every gate |
| Smoke | Fast health check after deploy (live/ready, login, open/save project) | Playwright / curl | P3 | Gate 1+ / Deploy |
| Regression | Full suite rerun across previously passed features | CI suite | All 3 | Every gate |
| UAT | Scripted teacher/student/hobbyist/pro acceptance walkthroughs | Structured test scripts | Team | Gate 2 / CP 4 |
| Load / Stress / Spike / Soak / Scalability | API concurrency, gallery search, autosave burst, queue saturation, memory leaks | k6 + browser heap profiling | P3 (+ P1/P2) | CP 3–4 |
| Security / Vulnerability / Pentest | AuthZ bypass (IDOR), XSS, CSRF, SSRF, SVG/zip-bomb upload, sandbox escape, dep audit | `pnpm audit`, gitleaks, OWASP ZAP, manual checklist | P3 | CP 1+ / CP 4 |
| Accessibility | WCAG 2.2 AA checks, keyboard-only flows, screen reader labels, contrast | `axe-core` + manual keyboard | P3 (+ P1/P2) | Gate 1+ |
| Usability | Task completion, error recovery clarity, empty states, touch ergonomics | Moderated checklist | All 3 | CP 2–4 |
| Cross-Browser | Chromium, Firefox, Safari (WebKit), Edge (latest 2 majors) | Playwright matrix + manual iOS/Android | P3 (+ P1/P2) | Gate 2 / CP 4 |
| Responsive | Phone (`360×800`, `390×844`), Tablet (`768×1024`, `1024×768`), Laptop (`1280×720`, `1440×900`), Desktop (`1920×1080`) | Playwright viewports + real devices | P3 (+ P1/P2) | Gate 1+ |
| Compatibility | WebGL2 availability, WebGPU fallback, missing WebSerial graceful hiding, low-RAM mobile | Capability-mocked + device tests | All 3 | Gate 2 / CP 4 |
| Resilience & Recovery | Network drop during edit, offline draft recovery, worker crash/cancel, DB backup restore | Playwright offline + chaos drills | P3 (+ P1/P2) | CP 2–4 |
| Deployment Verification | Staging/prod smoke checks, headers (TLS/CSP/CORS), env config check | Automated post-deploy job | P3 | CP 3–4 |

## 2. Engineering Fixture Coordination

- **Person 1 Fixtures:** Primitive dimensions, Boolean topology/volume, invalid/coincident CSG inputs, analytic physics free-fall & replay determinism, Codeblocks resource limits & source diagnostics, import/export round trips.
- **Person 2 Fixtures:** To be defined in Person 2's Checkpoint 0 proposal (netlist/ERC rules, reference circuit sim tolerances, firmware compile pass/fail, PCB-to-CAD mechanical snapshot integrity).
- **Shared Cross-Module Fixtures:** Combined 3D + circuit project save/reload, older schema version handling, unknown-section preservation, missing/corrupt asset handling, concurrent tab conflict (`409`), AI proposal preview & reject/apply, unauthorized cross-user access (`403`/`404`).

## 3. Starter Requirements Traceability Matrix (RTM)

Status codes: `PLANNED` (not started), `SPECIFIED` (Checkpoint 0 doc done), `IN_PROGRESS`, `VERIFIED`, `BLOCKED`.

| Req ID | Requirement Domain | Owner | Target CP | Test Types | Current Status |
| --- | --- | --- | --- | --- | --- |
| RTM-001 | Auth, sessions, password hashing, MFA, revocation | P3 | CP 1 | Unit, API, Security, E2E | SPECIFIED |
| RTM-002 | Backend RBAC (8 roles) & project ACL enforcement | P3 | CP 1 | API, Security (IDOR) | SPECIFIED |
| RTM-003 | Project CRUD, autosave, revisions, `409` conflict, fork/restore | P3 | CP 1 | DB, API, E2E, Resilience | SPECIFIED |
| RTM-004 | Presigned asset upload, checksum, MIME/zip/SVG safety | P3 | CP 1 | API, Security, Integration | SPECIFIED |
| RTM-005 | Public multi-page site (28 routes) & responsive shell | P3 | CP 1–3 | Component, A11y, Responsive, E2E | SPECIFIED |
| RTM-006 | 3D CAD, geometry, physics, Codeblocks integration | P1 (+ P3 shell) | CP 1–3 | Unit, Fixtures, Browser, Integration | PENDING P1 |
| RTM-007 | Electronics, circuit sim, embedded IDE, PCB handoff | P2 (+ P3 shell) | CP 1–3 | Unit, Fixtures, Sandbox, Integration | PENDING P2 |
| RTM-008 | Community gallery, publishing, social, collaboration | P3 | CP 2–3 | API, DB, E2E, Security | SPECIFIED |
| RTM-009 | Challenges, resource library, moderation & appeals | P3 | CP 3 | API, E2E, Security, Audit | SPECIFIED |
| RTM-010 | Education, classrooms, assignments, safety defaults | P3 | CP 2–3 | API, RBAC, Privacy, E2E | SPECIFIED |
| RTM-011 | AI provider abstraction, proposal preview, quotas, evals | P3 (+ P1/P2 val) | CP 2–3 | Unit, Contract, Eval, Security | SPECIFIED |
| RTM-012 | Sandboxed firmware compile / untrusted exec limits | P3 (+ P2) | CP 2–3 | Security, Sandbox Escape, Load | SPECIFIED |
| RTM-013 | CI/CD, staging, monitoring, backup/restore, prod deploy | P3 | CP 1–4 | Smoke, DR Drill, Deploy Verify | SPECIFIED |

## 4. Defect Severity & Release Gate Policy

- **S0 (Blocker):** Data loss, auth/ACL bypass, sandbox escape, cross-tenant leak, broken build, prod crash → blocks merge/release unconditionally.
- **S1 (Critical):** Core workflow broken with no workaround, corrupted saves/exports, major mobile/a11y failure → blocks gate exit.
- **S2 (Major):** Feature partially degraded with workaround → requires documented waiver by all 3 developers for staging; fix before GA if user-impacting.
- **S3 (Minor):** Cosmetic/polish → tracked for follow-up.

**Test Case Template (used from CP 1 onward):** `ID | RTM Link | Preconditions | Steps | Expected Result | Device/Browser | Automated Ref | Status | Notes`.
