# Person 3 Checkpoint 2 platform API

The implemented endpoints are listed in `GET /api/v1/openapi.json`. They use the existing success and error envelopes, session cookie, same-origin policy and CSRF token. Gallery reads and the lesson catalog are public. Unlisted reads use a same-origin JSON POST with a bearer link token and never grant workspace access.

| Area | Routes under `/api/v1` | Behavior |
| --- | --- | --- |
| Gallery | `GET /gallery`, `GET /gallery/{id}`, `POST /gallery/{id}/link`, `GET /creators/{username}` | Public gallery supports text, type, tag, recent/oldest/most-liked sorting and a keyset cursor. Creator profiles require opt-in. |
| Publishing | `GET/PUT /projects/{id}/publication`, `POST /projects/{id}/share-links`, `DELETE /projects/{id}/share-links/active` | An owner pins the current revision using `expectedRevision`. Metadata and section names are public when published. Private editor data and assets stay behind the existing project ACL. |
| Collaborators | `GET/POST /projects/{id}/members`, `DELETE /projects/{id}/members/{userId}` | An owner grants or updates direct access by eligible username with a viewer or editor role. Repeating an identical grant creates no extra notification. |
| Reactions | `GET/PUT /projects/{id}/reactions` | Toggle a single persisted like on an eligible public project using `{ "liked": true }` or `false`. |
| Classrooms | `GET/POST /classrooms`, `GET/PATCH /classrooms/{id}`, `POST/DELETE /classrooms/{id}/join-code`, `POST /classrooms/join`, `GET/POST/DELETE /classrooms/{id}/members` | Teacher-owned rooms, staff-only roster, co-teacher appointments, expiring rotating join codes, archive controls and AI policy. For member removal append `/{userId}`. |
| Lessons and assignments | `GET /learning-paths`, `GET /lessons/progress`, `PUT /lessons/{id}/progress`, `GET/POST /classrooms/{id}/assignments`, `GET/POST /assignments/{id}/submissions`, `GET /submissions/{id}`, `POST /submissions/{id}/review` | Persist self-reported completion. Students submit an owned saved revision before the due time. Staff can inspect that revision and add feedback. |
| Notifications | `GET /notifications`, `POST /notifications/{id}/read`, `POST /notifications/read-all` | Owner-only inbox with unread count and cursor fields `before` and `id`. Project and classroom events are recorded in their originating transaction. |
| AI | `GET /ai/providers/status`, `GET /ai/usage`, `POST /ai/proposals` | Initial capabilities are `assistant`, `documentation`, and `explanation`. Structured text advice carries a disclaimer, prompt version and optional revision reference. |

## Visibility and classroom rules

- New projects and accounts are private. Public/unlisted reads require an active owner and project. Minor accounts and students in active classrooms cannot publish to either audience. Joining a classroom also turns off the account's public profile.
- A public listing pins the title, description, tags and revision at publication time. Later private saves never update it. Unlisted URLs use a fragment with a randomly generated token. The database stores the digest and the authorized owner sees the token once. Generating a new link or changing visibility revokes the earlier token.
- Direct access by username adds the existing project ACL role immediately and notifies the recipient. It requires an eligible account on both sides. This path does not send email or ask a recipient to accept.
- Teacher and admin roles are provisioned by the deployment operator. Self-registration cannot grant staff permissions. Join codes expire after seven days and rotate or revoke immediately. An enrolled student can see assignments and their own submissions. Staff can inspect the submitted revision with asset references removed. That endpoint gives no access to the student's working project or other revisions.
- Likes are persisted and deduplicated. Most-liked ordering uses live counts and can shift between page requests if readers react while browsing.

## AI configuration

The API uses `AIProviderAdapter`. Set `OPENAI_API_KEY` and `OPENAI_MODEL` on the API host to enable the OpenAI Responses adapter. Use a model that supports Structured Outputs. The request sets `store: false` and has a 30-second timeout. Deployment operators must verify their provider account's retention policy before putting confidential work through the assistant. [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs)

User confirmation is the form submission. It sends the typed prompt with common email/key patterns redacted and optionally project type, section names and revision. It sends no raw saved document, usernames, project titles, caller-provided context, or assets. Pattern redaction is best effort. Keep confidential material out of prompts. Minor accounts and classrooms with AI disabled are denied by the API. Quotas cover 15 requests per user and 500 requests across the platform per UTC day. Submitted attempts consume quota, including provider failures. The API does not persist prompts or responses.

Engineering proposals require Gate 2 coordination with the CAD and electronics owners. Their capabilities return `503 FEATURE_UNAVAILABLE` here. The eventual bridge must pass the domain validator and explicit preview/apply workflow, and must preserve the existing conditional save contract.
