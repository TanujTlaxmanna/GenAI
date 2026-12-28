# Contributing

Follow the Shared Team Development Protocol:

- **Protected shared branches:** `main` (stable releases) and `integration` (shared development). Never push directly or force-push to either branch.
- **Feature branches (create from `integration`):**
  - `feature/person1-3d` — 3D CAD, geometry, physics, and 3D Codeblocks (Person 1)
  - `feature/person2-electronics` — Electronics, circuit simulation, embedded IDE, and hardware (Person 2)
  - `feature/person3-platform` — Platform, API, database, AI orchestration, community, education, security, and DevOps (Person 3)
- **Pull Requests:** Pull the latest approved `integration`, resolve conflicts in your feature branch, run applicable checks/tests, update docs, and open a PR targeting `integration` with a summary of changes, dependencies, and test results.
- **Merging:** Require code review, passing CI (Gate 1+), and team integration approval. Respect module ownership — never overwrite another developer's files without agreement.
- **Commits:** Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `docs(scope): ...`).
- **Status tracking:** Keep `DEVELOPMENT_STATUS.md` updated at every checkpoint and integration gate.
