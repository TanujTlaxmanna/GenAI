# Integration Gate 1 rehearsal

Branch `test/gate1-combined` combines the three Checkpoint 1 PR heads on top of `origin/integration` at `2b4e298`.

| Workstream | PR | Included head |
| --- | --- | --- |
| 3D CAD and physics | [#4](https://github.com/TanujTlaxmanna/GenAI/pull/4) | `6697104` |
| Electronics | [#5](https://github.com/TanujTlaxmanna/GenAI/pull/5) | `73e7665` |
| Platform | [#6](https://github.com/TanujTlaxmanna/GenAI/pull/6) | `c4e23e5` |

The shared workspace lockfile includes both editors and their dependencies. Root overrides align Next.js, React and React DOM with the versions already used by the platform and CAD. The mounted editors keep their existing components, section validators and manual save controls. Platform navigation exposes both editors for a combined project, and archived or viewer access opens the editors read-only.

Each editor loads the current persisted document, supplies its versioned section to the owning module and submits only its own section with the expected revision. A stale save shows a conflict and preserves unsaved changes. Reload prompts before discarding them. Restoring from project history creates a new revision, and reopening an editor loads the restored section. Debounced autosave and live object storage validation are outside this rehearsal.

## Verify locally

From the test branch, use Node.js 24 and pnpm 11.25.

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test
pnpm --filter @engineering-platform/cad-3d test
pnpm --filter @engineering-platform/electronics test
$env:API_INTERNAL_URL = 'http://127.0.0.1:4125'
$env:PLATFORM_PREVIEW_BUILT = '1'
$env:PLATFORM_BROWSER_CHANNEL = 'msedge'
pnpm build
pnpm test:browser
```

Set `PLATFORM_BROWSER_CHANNEL=chrome` to use a local Chrome installation. The test harness uses ports 3125 and 4125, separate from the standalone Checkpoint 1 preview. Tests use a disposable embedded PostgreSQL instance by default. CI provisions PostgreSQL 16 and uses the runner's Chrome installation.

## Combined-project verification

The browser test signs up, creates a combined project, adds a CAD box and circuit LED, and saves them from their mounted editors. It verifies that later saves preserve the other section, that a stale circuit write from a second tab leaves its local edits available, and that restoring the earlier combined revision restores both editors while retaining the later snapshot in history.

For manual review, start the platform with the [local setup guide](../deployment/local-platform.md), create a combined project and open the editors from **Project settings**. The three workstream PRs have merged into `integration`. The Gate 1 follow-up proposes the tested lockfile and editor wiring for team approval.

Local verification passed: strict TypeScript, the production Next.js build, 29 platform/CAD/electronics tests, and three browser tests in Edge. The combined browser run used the production bundle and disposable PostgreSQL via PGlite.
