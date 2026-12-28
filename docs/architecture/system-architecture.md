# Overall System Architecture

> **Status:** PROPOSED (Checkpoint 0) — Requires approval from Person 1, Person 2, and Person 3 before implementation begins.  
> **Owner:** Person 3 (Platform Architect & Integration Coordinator).

## 1. Architectural Principles

1. **One Unified Platform:** Single monorepo, single identity/auth system, single PostgreSQL database, single object store, single design system, and one versioned project document envelope.
2. **Modular Monolith First:** Start with one typed web frontend (`apps/web`) and one modular API service (`apps/api`), plus isolated background/sandbox workers only where workloads require isolation (compilation, heavy simulation, async processing). Do **not** introduce premature microservices.
3. **Strict Module Ownership:** Person 1 owns 3D CAD, geometry, physics, and 3D Codeblocks. Person 2 owns electronics, circuits, simulation, embedded IDE, and firmware. Person 3 owns platform shell, auth, DB, APIs, AI orchestration, community, education, security, and DevOps.
4. **No Fake Functionality:** Simulations, compilers, AI calls, community metrics, and deployments must reflect real backends or be clearly labeled `planned`, `prototype`, or `unsupported`.
5. **Untrusted Execution Isolation:** User firmware compilation, user-submitted code, and untrusted simulation workloads never execute inside the main API server process.

## 2. High-Level Topology

```mermaid
flowchart TD
    subgraph Clients["Clients (Phone / Tablet / Laptop / Desktop)"]
        WEB["apps/web (React / Next.js Shell)"]
        P1W["Person 1 Web Workers (Geometry / Physics / Codeblocks WASM)"]
        P2W["Person 2 Web Workers (Circuit Sim / Netlist / Embedded)"]
        WEB --> P1W
        WEB --> P2W
    end

    CDN["CDN / Edge TLS / WAF"]
    WEB --> CDN

    subgraph Platform["Backend Platform (Person 3)"]
        API["apps/api (Modular Monolith REST + WS)"]
        AI["modules/ai-orchestration (Provider-Independent Layer)"]
        QUEUE["Job Queue (Redis / pg-boss)"]
        API --> AI
        API --> QUEUE
    end

    CDN --> API

    subgraph Data["Persistence Layer"]
        PG[("PostgreSQL (Source of Truth)")]
        OBJ[("S3-Compatible Object Storage (Blobs / Models / Exports)")]
        REDIS[("Redis (Cache / Rate Limit / Sessions / PubSub)")]
    end

    API --> PG
    API --> OBJ
    API --> REDIS
    WEB -. "Presigned URL (Direct Upload/Download)" .-> OBJ

    subgraph Sandbox["Isolated Workers (No Primary DB Access, Egress Blocked)"]
        FW["Firmware Compiler Sandbox"]
        SIM["Heavy Simulation / CAD Export Worker"]
    end

    QUEUE --> FW
    QUEUE --> SIM
    FW --> OBJ
    SIM --> OBJ

    subgraph External["External Providers (Configured via Secrets)"]
        LLMP["AI Model Providers (Multi-Provider Adapters)"]
        AUTH["OAuth / Email Providers"]
        OBS["Logs / Metrics / Error Tracking"]
    end

    AI --> LLMP
    API --> AUTH
    API --> OBS
    Sandbox --> OBS
```

## 3. Technology Stack Evaluation & Proposed Baseline

All entries are **proposals** for collective team sign-off. No packages are installed in Checkpoint 0.

| Layer | Proposed Baseline | Alternatives Evaluated | License / Notes | Approval Status |
| --- | --- | --- | --- | --- |
| Monorepo Tooling | `pnpm` workspaces + Turborepo | npm workspaces, Nx | MIT. Fast caching & strict dependency boundaries. | Proposed |
| Language | TypeScript (strict mode) across web, API, shared packages, module interfaces | JS, Python everywhere | Python reserved only for isolated workers/AI evals if justified. | Proposed |
| Frontend Framework | Next.js (App Router) + React | Vite + React Router | MIT. SSR/SEO for 28 public routes + authenticated app shell in one codebase. **React major version must be verified compatible with R3F if Person 1 adopts R3F.** | Proposed |
| Styling & UI | Tailwind CSS + accessible primitives (Radix UI / shadcn-style owned components in `packages/design-system`) | MUI, Chakra, Ant Design | MIT. Zero runtime lock-in, strong responsive & keyboard/a11y support. | Proposed |
| State & Data Fetching | TanStack Query (server state) + Zustand (transient UI/workspace state) | Redux Toolkit | MIT. Lightweight, avoids polluting authored document state with selection/camera state. | Proposed |
| Backend Runtime & API | Node.js LTS + Fastify (or Hono) modular REST API + OpenAPI 3.1 contract | Next.js Route Handlers only, NestJS, Express | Dedicated API server cleanly supports long-lived WS, uploads, rate limits, and non-Vercel hosting. Avoids tying backend to Vercel serverless limits. | Proposed |
| Schema & Validation | Zod (shared runtime + TS types in `packages/project-schema` & `packages/api-contracts`) | Ajv, Valibot, io-ts | MIT. Single validation definition for frontend, API, AI structured outputs, and workers. | Proposed |
| Database & ORM | PostgreSQL 16+ with Drizzle ORM | Prisma | Apache-2.0. SQL-transparent migrations, strong JSONB support, low cold-start overhead. | Proposed |
| Cache / Queue / Rate Limit | Redis (with BullMQ for background jobs) — *optionally start with `pg-boss` in Checkpoint 1 if Redis provisioning is deferred* | RabbitMQ, SQS | Minimizes infrastructure footprint early while allowing clean scale-up. | Proposed |
| Object Storage | S3-compatible API (Cloudflare R2 or AWS S3; MinIO for local dev) | DB bytea blobs (rejected for large assets) | Keeps PostgreSQL fast and backups lean; supports presigned direct upload/download. | Proposed |
| Real-Time / Collab | WebSockets (`ws` / Socket.IO) deferred to Checkpoint 2–3; Yjs/CRDT evaluated for co-editing | Polling only | Start with optimistic concurrency (`expectedRevision`) in Checkpoint 1. | Proposed |
| 3D / Geometry / Physics / Codeblocks | Deferred to Person 1 proposal (`Three.js` / `R3F`, `Manifold`, optional `OpenCascade.js` LGPL check, `Rapier`, `Blockly`) | See `modules/cad-3d/CHECKPOINT-0.md` | Person 3 confirms browser/worker/header compatibility; Person 1 owns final engine selection with team sign-off. | Pending Person 1 + Team |
| Electronics / Sim / Embedded | Deferred to Person 2 proposal | *Awaiting `feature/person2-electronics`* | Must declare browser WASM vs server sandbox requirements (e.g., `ngspice`, `avr-gcc`, `arduino-cli`, `esptool`). | Pending Person 2 + Team |
| AI Orchestration | Provider-independent adapter interface (`modules/ai-orchestration`) supporting OpenAI / Anthropic / Gemini / local-compatible endpoints | Single-vendor SDK (rejected) | Credentials stored server-side only; structured JSON validation against Zod schemas. | Proposed |
| Testing | Vitest (unit/component/API), Playwright (E2E/responsive/cross-browser), k6 (load), axe-core (a11y) | Jest, Cypress | Fast TS-native execution; shared configs in root/tests. | Proposed |
| CI/CD | GitHub Actions | GitLab CI, CircleCI | Integrated with PR checks and branch protection on `main` and `integration`. | Proposed |

## 4. Monorepo Structure

Matches the scaffold established at commit `4462941`:

```text
GenAI/
├── apps/
│   ├── web/                       # Next.js web app (routes, layouts, shells)
│   │   ├── public-pages/          # Public marketing, docs, gallery, legal
│   │   ├── dashboard/             # User dashboard, projects, account
│   │   ├── education/             # Classrooms, lessons, assignments
│   │   ├── community/             # Discovery, profiles, challenges, moderation
│   │   └── engineering-workspaces/# Route hosts & adapters mounting P1/P2 UIs
│   └── api/                       # Modular monolith backend API
│       ├── auth/                  # Identity, sessions, OAuth, RBAC middleware
│       ├── users/                 # Profiles, preferences, account lifecycle
│       ├── projects/              # CRUD, revisions, autosave, forks, assets
│       ├── community/             # Social, gallery, challenges, moderation
│       ├── education/             # Classrooms, assignments, progress, LMS
│       └── notifications/         # In-app & email notification dispatch
├── modules/
│   ├── cad-3d/                    # [P1] Scene doc, commands, viewport, workspace UI
│   ├── geometry-engine/           # [P1] Feature eval, CSG, tessellation, validation
│   ├── physics-engine/            # [P1] Colliders, solver, joints, diagnostics
│   ├── codeblocks-3d/             # [P1] Blockly toolbox, compiler, bounded interpreter
│   ├── electronics/               # [P2] Schematic/PCB data model & workspace UI
│   ├── circuit-engine/            # [P2] Netlist, ERC/DRC, component placement metadata
│   ├── circuit-simulation/        # [P2] Analog/digital/MCU simulation adapters
│   ├── component-library/         # [P2] Electrical & mechanical part definitions
│   ├── embedded-ide/              # [P2] Code editor, serial monitor, debugger UI
│   ├── firmware-compiler/         # [P2] Build specs & sandbox runner contract
│   └── ai-orchestration/          # [P3] Provider adapters, prompts, quotas, evals
├── packages/
│   ├── shared-types/              # [P3 steward] Core TS types, IDs, enums, error codes
│   ├── shared-utils/              # [P3 steward] Pure helpers (dates, units, hashes)
│   ├── project-schema/            # [P3 steward + P1/P2 sections] Versioned JSON envelope
│   ├── api-contracts/             # [P3 steward + P1/P2 endpoints] Zod / OpenAPI specs
│   ├── database/                  # [P3 steward] Drizzle schema, migrations, seeders
│   └── design-system/             # [P3 steward] Tokens, primitives, icons, themes
├── infrastructure/
│   ├── ci-cd/                     # GitHub Actions workflows & scripts
│   ├── docker/                    # Local dev Compose & sandbox container specs
│   ├── deployment/                # IaC / hosting configs (staging, prod)
│   └── monitoring/                # Dashboards, alert rules, OTel configs
├── tests/                         # Cross-module unit, integration, e2e, perf, security
└── docs/                          # Shared architecture, DB, API, deployment, QA docs
```

> **Note on `apps/web` vs Next.js App Router:** In Checkpoint 1, either Next.js `app/` lives at `apps/web/src/app/` importing feature views from `apps/web/{public-pages,dashboard,education,community,engineering-workspaces}`, keeping the scaffolded directories cleanly organized without duplicating code.

## 5. Coordinate System, Units & Transform Conventions

Responding directly to Person 1's proposal in `modules/cad-3d/CHECKPOINT-0.md`:

| Property | Proposed Standard | Adapter Rule |
| --- | --- | --- |
| Authored CAD / Mechanical Length | **Millimetres (`mm`)** | PCB outlines, hole positions, and CAD features share `mm`. |
| Physics / Simulation Boundary | **SI (`m`, `kg`, `s`, `N`, `rad`)** | Explicit `mm ↔ m` (`0.001` / `1000`) conversion at engine boundary. |
| World Handedness & Up Axis | **Right-handed, Z-up** (CAD/engineering standard) | Explicit rotation adapter when converting to Three.js / glTF (Y-up). |
| Angles & Rotations | **Radians** internally; normalized quaternions **`[x, y, z, w]`** | UI displays degrees where ergonomic; storage stays canonical radians/quaternions. |
| External Assets | Must carry `unit`, `upAxis`, `sourceFormat`, `checksum` | Reject/warn when unit metadata is missing on import (user confirmation prompt). |

*Status: Proposed — requires explicit sign-off from Person 1 AND Person 2 (PCB/3D origin alignment).*

## 6. Browser Workers & Header Policy

- **Baseline (Checkpoint 1–2):** Dedicated Web Workers using **transferable `ArrayBuffer`s** and lazy WASM loading (aligned with Person 1). Every worker message includes `{ requestId, sourceRevision, payload }`; stale replies are discarded by the UI.
- **`SharedArrayBuffer` / COOP + COEP Headers:** **Deferred** until measured benchmarks justify multi-threaded WASM. Enabling `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` affects embedded third-party assets, OAuth popups, and external images — Person 3 must review and test deployment headers before turning them on globally.
- **Worker Cancellation & Crash Recovery:** Workspaces must enforce per-operation timeouts, allow user cancellation, terminate wedged workers cleanly, and fall back to the last valid revision without losing unsaved authoring state.

## 7. Performance Budget Framework (To Be Measured at Gate 1)

Specific numeric budgets will be locked after Checkpoint 1 prototype baselines on representative low-end phone, tablet, and desktop hardware — **no invented numbers claimed as verified today**. Categories to budget:

1. Public page Core Web Vitals (LCP, INP, CLS) and initial JS payload.
2. Authenticated shell TTI and API p95 latency (project load/save, gallery search).
3. WASM cold-start time, peak worker heap memory, and viewport frame time (owned jointly with P1/P2).
4. Autosave payload size, debounce interval, and offline queue memory ceiling.

## 8. Open Decisions Requiring Team Approval

1. Confirm availability/reconciliation of the original *Complete Tinkercad-Level Engineering Platform Master Prompt*.
2. Confirm `pnpm` + Turborepo + Next.js + Fastify + PostgreSQL/Drizzle + Redis/BullMQ + S3/R2 stack.
3. Confirm React major version compatibility if Person 1 adopts React Three Fiber.
4. Verify LGPL-2.1 compliance review requirement if Person 1 includes `OpenCascade.js`.
5. Confirm whether Person 2 requires server-side sandboxed firmware compilation (`arduino-cli`/`avr-gcc`/ESP toolchain) or browser-only simulation for Checkpoint 1–2.
6. Confirm Z-up right-handed world convention and `mm` authored units across Person 1 and Person 2.
