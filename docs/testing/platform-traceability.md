# Person 3 Checkpoint 1 traceability

| Requirement | Evidence | Remaining verification |
| --- | --- | --- |
| Public website and responsive navigation | Production build generates the public pages. Browser tests exercise home, auth, dashboard and project settings at 390 px and 1280 px. | Tablet hardware, independent browser engines and formal accessibility audit. |
| Authentication and account management | Browser registers and signs out. API tests check Argon2id, exact origin, CSRF, session revocation and profile update. | Recovery, email verification and MFA provider setup. Production abuse limits. |
| Private projects and role enforcement | API tests exercise outsider denial, viewer reads, viewer write rejection, project lifecycle and idempotent creation. | Staff and classroom policy after their respective features land. |
| Shared project contract and persistence | PostgreSQL migrations executed via PGlite. Tests exercise conditional concurrent saves, combined sections, version mismatch and restore. | Run CI with PostgreSQL 16 and verify both engineering editor adapters during Gate 1. |
| Asset storage | API tests cover pending-to-ready state, private retrieval authorization and reference-aware deletion. | Live S3-compatible provider and large format validation. |
| CI and developer setup | Workflow provisions PostgreSQL 16 and runs typecheck, API tests, a build and Playwright with the preinstalled Chrome on Ubuntu 24.04. | Review results on the draft PR and enable an agreed required-check rule. |
