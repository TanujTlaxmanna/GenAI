# Education & Classroom Architecture

> **Status:** PROPOSED (Checkpoint 0) — Implementation starts at Checkpoint 2–3 after Gate 1 approval.  
> **Owner:** Person 3 (`apps/api/education/`, `apps/web/education/`).

## 1. Educational Domains

| Component | Description | Checkpoint |
| --- | --- | --- |
| Learning Paths & Tutorials | Structured paths across 3D CAD, Circuits, Codeblocks, Embedded Programming, and Physics; markdown/media lessons with interactive project templates | CP 2 |
| Guided Exercises | Step-by-step exercises launching real workspaces from a pinned starter revision (validation hooks supplied by P1/P2 where applicable) | CP 2–3 |
| Quizzes & Assessments | Multiple-choice, numeric/tolerance, and project-linked assessments with attempt history and server-side grading | CP 2–3 |
| Progress & Achievements | Persisted lesson completion, streaks/milestones, badge criteria derived from real events (no hardcoded fake badges) | CP 2 |
| Classrooms | Teacher-created classes, rotating/revocable join codes, manual invites, co-teacher assignment, archive lifecycle | CP 2 |
| Assignments | Instructions, starter template project, due dates, late-submission policy, rubric notes, linked module type | CP 2 |
| Submissions & Review | Immutable revision snapshot submitted by student, teacher/co-teacher inspection in read-only workspace, feedback comments, status (`draft`, `submitted`, `returned`, `graded`), grade optional | CP 2–3 |
| Teacher Dashboard | Cross-class overview, pending reviews, student completion summary, curated class collections | CP 2–3 |

## 2. Classroom Safety & Privacy Defaults

- **Least Exposure:** Student accounts enrolled in a classroom default to:
  - Private profile (hidden from public creator directory).
  - Public gallery publishing disabled unless explicitly enabled by teacher/guardian policy and age eligibility.
  - Comments/direct social discovery restricted to classroom scope where configured.
  - Optional teacher toggle to **disable AI assistance** per classroom or per assignment (for exam/learning integrity).
- **Roster Access Control:** Only the assigned `teacher`, `co_teacher`s, and audit-logged admins (for support/safety) may inspect private student classroom submissions. Classmates cannot see each other's drafts unless the teacher explicitly creates a shared review collection.
- **Join Code Safety:** High-entropy human-friendly codes, expiration/rotation controls, join-rate limiting, and optional teacher approval queue.

## 3. External LMS Integration Investigation (Research Only)

No unsupported LMS integrations are claimed or promised. Planned investigation items for Checkpoint 2–3:

| Integration | Scope to Evaluate | Status |
| --- | --- | --- |
| Google Classroom API | OAuth scopes, roster sync, assignment export, Google verification & privacy review cost | Investigation only (not committed) |
| LTI 1.3 (Canvas / Moodle / Schoology) | Launch authentication, deep linking, grade passback, institutional security review | Investigation only (not committed) |
| Roster CSV Import | Safe client/server-validated bulk invite template (no external OAuth required) | Candidate for CP 3 |

## 4. Regulatory & Child-Safety Note

If targeting K-12 students or minors in US, EU/UK, or India, applicable frameworks (COPPA, FERPA, GDPR-K / UK Age Appropriate Design Code, India DPDP Act 2023) require verifiable legal review, parental/school consent flows, data minimization, and retention limits **before onboarding real minor users in production**. Tracked in `docs/architecture/security-and-privacy.md`.
