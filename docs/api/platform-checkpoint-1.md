# Checkpoint 1 platform integration

The running API publishes the implemented endpoints at `GET /api/v1/openapi.json`. The approved [API architecture](api-contracts.md) remains the complete planned inventory.

## Project handoff

1. Load `GET /api/v1/projects/{projectId}` for `currentRevision` and the effective project role.
2. Load `GET /api/v1/projects/{projectId}/revisions/{currentRevision}`. Its success `data` is the document envelope.
3. Mount the module with its complete section wrapper, such as `document.sections.cad`, or use the module's empty state when the wrapper is absent.
4. Send the module's validated patch to `POST /api/v1/projects/{projectId}/revisions` with `expectedRevision`. Pass `isAutosave: true` for debounced autosaves. On success, use the returned `data.revision` on the next save. The host should keep changes in memory and surface a conflict if the API returns `409 REVISION_CONFLICT`.
5. For user-driven restore, an owner calls `POST /api/v1/projects/{projectId}/revisions/{revision}/restore` with `expectedRevision`. Reload the resulting document and remount the editor with its restored section.

Example JSON for step 4:

```json
{
  "expectedRevision": 7,
  "sections": {
    "cad": { "schemaVersion": "1.0.0", "data": { "units": "mm", "features": [] } }
  },
  "isAutosave": true
}
```

The API serializes saves in PostgreSQL, validates versions and preserves sections the request did not change. Edits to a newer unsupported section fail with `VERSION_MISMATCH`. Browser writes require the exact same Origin and the `X-CSRF-Token` from `GET /api/v1/auth/me`. The browser session cookie identifies the actor. Use a new `Idempotency-Key` for each logical project creation or upload intent and reuse it for retries of that request.

The module mount and debounced client autosave wiring are Gate 1 work. The platform shell is available on Person 3's branch and the editors are available on their owners' branches. Integration needs combined-project fixtures and approval before bringing the branches together.

## Verified and pending surfaces

| Surface | Checkpoint 1 behavior |
| --- | --- |
| Identity | Local password registration, login, current session, logout and logout-all. Private profile defaults. Profile display-name management. Role and project membership recorded server-side. |
| Project lifecycle | Create/import, filtered list, metadata change, archive, soft delete and restore, duplicate when no assets are linked, immutable version read and restore, and JSON export in the web shell. |
| Project writers | Owner or editor can save a revision. Owner can restore an older revision and manage project state. Viewer can read authorized projects and revisions. |
| Storage | Private signed JSON uploads, validation, sealing, signed download and reference-aware tombstoning. Local regression tests inject the storage boundary. Live provider validation is pending. |
| Pending | Email verification, recovery, OAuth/MFA, privacy-account export and erasure, invitation and publishing interfaces, alternate object formats, background jobs, bucket purge and offline recovery. Community, classroom, notifications and AI remain in later checkpoints. |
