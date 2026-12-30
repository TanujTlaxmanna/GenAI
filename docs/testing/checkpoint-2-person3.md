# Person 3 Checkpoint 2 test plan

## Baseline

Person 3 developed against integrated Checkpoint 1 commit `4a0405c`. Run the commands at the repository root with Node 24 and the pinned pnpm version.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm test
pnpm --filter @engineering-platform/cad-3d test
pnpm --filter @engineering-platform/electronics test
pnpm build
pnpm test:browser
```

Browser tests can use embedded PostgreSQL locally. CI repeats the platform suite against PostgreSQL 16 with Chrome. The new API tests exercise the provider through an injected HTTP transport. Exercise a live configured provider separately before relying on it in a deployment.

## Verified locally

- Workspace TypeScript checks and the production build passed.
- All 11 platform tests passed, including the four new Checkpoint 2 API scenarios. The Checkpoint 1 CAD and electronics regressions passed with 9 and 13 tests.
- All five Playwright tests passed in Edge with `--workers=1`. The first parallel run had one loopback connection reset during the combined-project regression. The serial rerun completed the read, save and restore assertions.
- The Person 3 branch remains separate for Gate 2. Use the draft PR checks to verify the pushed commit against PostgreSQL 16 and Chrome.

## Manual walkthrough

| Workflow | Verification |
| --- | --- |
| Gallery | Create a combined project. Publish the current revision. Open its gallery page signed out. Check type, tag, search and sort. Rename or save a new working revision and verify the public revision is pinned. Publish an update, then make the project private and see it disappear. |
| Unlisted | Create an unlisted link and open it in a private window. Check it is absent from the gallery and the working project still needs membership. Rotate the link and verify the first link fails. |
| Profiles and collab | Opt in to a creator profile. From a second eligible account, open the profile and like a public project. Grant that account viewer access and verify editing is blocked. Change to editor and verify conditional save succeeds. Revoke and verify access stops. |
| Classroom | Use a provisioned teacher role, create a room, generate and rotate its code. Join as a student. Check that only staff see the roster. Post an assignment, submit an owned project revision, save a new working revision, and review the immutable submission. Check feedback and the inbox from the student account. |
| Learning | Complete an exercise, refresh, and verify the completion remains. Check another user has separate progress. |
| Assistant | Confirm the unconfigured state, then on an authorized provider environment submit a benign question with an optional current project. Confirm text advice, usage increment, and unchanged project revision. Exercise invalid or disallowed requests using the automated fixtures. |
| Responsive | Walk through gallery, classroom, notifications and sharing at desktop and phone widths, in both themes. Check keyboard focus, readable status messages and no horizontal overflow. |
| Gate 2 combined | After team approval to integrate the three branches, create one combined project, save CAD and Circuits independently, share with a viewer, reopen, edit as an editor, and restore a prior combined revision. Validate engineering AI proposal compatibility with the module owners. |

## Checkpoint limitations

This branch provides the gallery, sharing and education foundations. Public details are metadata and saved-section summaries. Interactive public rendering, BOM and source options, signed invitations, comments, collections, follows, additional learning paths, quizzes, grading, LMS, and in-editor AI proposals require later integration or development. Classroom submissions expose the saved document to assigned staff as a read-only JSON view. Production identity provisioning, minor enrollment approval, and provider account configuration remain deployment dependencies. The separate full product master prompt was unavailable in the local attachments and repository.
