# Run the platform foundation locally

Use Node.js 24, pnpm 11.25 and Docker Compose, or provide a PostgreSQL 16+ development database. Use a separate database from any real project data.

1. Copy `.env.example` to `.env`, then run `docker compose -f infrastructure/docker/platform.compose.yml up -d`.
2. Run `pnpm install --frozen-lockfile --ignore-scripts` and `pnpm db:migrate` from the repository root.
3. Start `pnpm dev:api` and `pnpm dev:web` in separate terminals. Visit `http://localhost:3000` and create a development account. The browser origin must match `APP_ORIGIN` exactly.
4. Stop the processes with Ctrl+C. Use `docker compose -f infrastructure/docker/platform.compose.yml down` to stop the local database while keeping the volume.

Next.js proxies `/api/v1` to `http://127.0.0.1:4100` by default. Set `API_INTERNAL_URL` in the web process environment before dev/build to change this. Bind the API to a private interface and use an HTTPS frontend origin outside local development. The API checks Origin and session CSRF for mutations. Production cookies are HTTPS-only and HttpOnly. The rate limit is per API process and source address. A shared reverse proxy needs an explicitly configured trusted-proxy and distributed limit strategy before public traffic. [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

## Optional object storage

Provision a private S3-compatible bucket. Configure `S3_BUCKET`, `AWS_REGION`, AWS credentials or an IAM role, and `S3_ENDPOINT` for a compatible provider. Scope the credentials to this bucket. Allow the exact web origin to issue PUT with `Content-Type` and `X-Amz-Checksum-Sha256`, and allow GET if the host fetches downloaded blobs. Configure a bucket lifecycle to expire `incoming/` objects after a grace period. Keep ready-object access private.

The Checkpoint 1 API accepts JSON asset payloads up to 2 MB. A signed upload goes to an incoming key, and completion verifies its exact bytes, content type, SHA-256 and JSON structure before sealing it at a separate key. A caller needs project access to obtain a short-lived download URL. Deletion tombstones unreferenced metadata. Ready-object retention and physical purge belong to the later storage operations workflow. Check the signed PUT/GET behavior against the target provider as part of Gate 1. [AWS presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html), [S3 object integrity](https://docs.aws.amazon.com/AmazonS3/latest/userguide/checking-object-integrity-upload.html)

## Verify

Run `pnpm typecheck`, `pnpm test`, and `pnpm build`. For Chromium browser tests, run `pnpm exec playwright install chromium`, then `pnpm test:browser`. Set `PLATFORM_BROWSER_CHANNEL=msedge` to use an installed Edge, or set `PLATFORM_PREVIEW_BUILT=1` and build with `API_INTERNAL_URL=http://127.0.0.1:4125` to test the optimized bundle. Tests run migrations in PostgreSQL via PGlite by default. To repeat against a disposable PostgreSQL service, set `TEST_DATABASE_URL` before testing. CI uses a fresh PostgreSQL 16 service.

`GET /health/live` checks the API process. `GET /health/ready` checks the database schema and the bucket if configured. `GET /api/v1/openapi.json` describes the routes implemented in this checkpoint. Status and errors include an opaque request ID. Logs omit request bodies and session headers.

The production rollout remains a later checkpoint. Before rollout, verify scoped storage credentials, region and privacy policy, HTTPS and session handling, storage retention, recovery, backups, monitoring and scale limits. This setup uses local development credentials only.
