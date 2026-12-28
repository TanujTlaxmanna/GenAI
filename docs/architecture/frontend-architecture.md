# Frontend Architecture, Sitemap & Design System

> **Status:** PROPOSED (Checkpoint 0) — Pending approval from Person 1, Person 2, and Person 3.  
> **Owner:** Person 3 (`apps/web/`, `packages/design-system/`). Module UIs inside workspaces are supplied by Person 1 and Person 2.

## 1. Application Architecture

- **Framework:** Next.js (App Router) + React + TypeScript (strict).
- **Rendering Strategy:**
  - Public marketing, docs, gallery index, creator profiles, templates, legal: SSR/ISR for SEO and fast first paint.
  - Authenticated app, education, admin, engineering workspaces: Client-rendered shells behind server-verified auth gates (`middleware` + API session checks; backend always enforces RBAC).
- **Error, Loading & Empty State Standards:** Every route defines:
  - `loading.tsx` skeleton aligned to layout (prevents CLS).
  - `error.tsx` boundary with retry + request ID display (never exposes stack traces in prod).
  - Explicit empty state with meaningful next action (or explanation if permission-restricted).
  - Offline / connection-lost banner with local dirty-state preservation and recovery prompt.
- **State Separation:**
  - Server data: TanStack Query keyed by entity + revision.
  - Workspace transient UI (selection, camera, active tool, open panel, drag preview): Zustand store per workspace (never written to authored document revision).
  - Authored document state: Owned by P1/P2 modules and persisted via the shared conditional-save adapter.

## 2. Engineering Workspace Mount Contract

`apps/web/engineering-workspaces/` hosts routes and wraps Person 1 & Person 2 components in a consistent responsive shell with shared error boundaries, auth checks, autosave indicator, undo/redo chrome (delegated to module), and AI assistant drawer.

```ts
// Proposed interface concept — finalized in packages/shared-types at Checkpoint 1
interface EngineeringWorkspaceProps {
  projectId: string;
  revision: number;
  initialSectionData: unknown;          // Validated against module schema
  accessRole: 'owner' | 'editor' | 'viewer';
  deviceTier: 'phone' | 'tablet' | 'desktop';
  capabilities: {
    canEdit: boolean;
    canSimulate: boolean;
    canUseAI: boolean;
    canExport: boolean;
    hasWebGL2: boolean;
    hasWebGPU: boolean;
    hasWebSerial: boolean;              // Hardware integration feature detection
  };
  saveAdapter: {
    saveRevision: (patch: unknown, expectedRevision: number) => Promise<{ revision: number }>;
    uploadAsset: (file: File | Blob, meta: unknown) => Promise<{ assetId: string }>;
    getAssetUrl: (assetId: string) => Promise<string>;
  };
  aiAdapter: {
    requestProposal: (input: unknown) => Promise<unknown>; // Returns previewable proposal only
  };
  onDirtyChange: (isDirty: boolean) => void;
  onDiagnostics: (diagnostics: unknown[]) => void;
}
```

## 3. Website Sitemap & Complete Route Inventory (69 Routes)

Legend — **CP:** Target checkpoint (`1`, `2`, `3`). **Roles:** `ALL` (public/visitor+), `USER` (registered+), `EDU` (student/teacher/co-teacher), `TEACHER` (teacher/co-teacher), `MOD` (moderator/admin), `ADMIN` (admin only). **Device:** `P` Phone, `T` Tablet, `D` Desktop (`view` = read/inspect, `lite` = basic edits, `full` = complete workflow).

### 3.1 Public Routes (28)

| # | Route | Purpose | Roles | Device (P/T/D) | CP |
| --- | --- | --- | --- | --- | --- |
| 1 | `/` | Home / landing overview | ALL | full/full/full | 1 |
| 2 | `/product` | Product overview | ALL | full/full/full | 1 |
| 3 | `/features` | Platform features index | ALL | full/full/full | 1 |
| 4 | `/features/3d-cad` | 3D CAD feature showcase | ALL | full/full/full | 1 |
| 5 | `/features/codeblocks` | 3D Codeblocks feature page | ALL | full/full/full | 2 |
| 6 | `/features/circuits` | Circuits & PCB feature page | ALL | full/full/full | 1 |
| 7 | `/features/simulation` | Physics & circuit sim feature page | ALL | full/full/full | 2 |
| 8 | `/features/ai-tools` | AI assistant feature page (honest capabilities) | ALL | full/full/full | 2 |
| 9 | `/features/education` | Education & classrooms feature page | ALL | full/full/full | 2 |
| 10 | `/features/community` | Community ecosystem feature page | ALL | full/full/full | 2 |
| 11 | `/use-cases` | Use cases (hobby, school, prototyping) | ALL | full/full/full | 2 |
| 12 | `/gallery` | Public project gallery (search/filter/sort) | ALL | full/full/full | 2 |
| 13 | `/gallery/[slug]` | Public project details & read-only preview | ALL | view/view/full | 2 |
| 14 | `/community` | Community overview (public preview) | ALL | full/full/full | 2 |
| 15 | `/creators/[username]` | Public creator profile & published work | ALL | full/full/full | 2 |
| 16 | `/challenges` | Public challenges listing | ALL | full/full/full | 3 |
| 17 | `/challenges/[slug]` | Challenge details, rules & rubric | ALL | full/full/full | 3 |
| 18 | `/templates` | Public project templates catalogue | ALL | full/full/full | 1 |
| 19 | `/components` | Public electronic & mechanical component catalogue | ALL | full/full/full | 2 |
| 20 | `/learn` | Learning Center home | ALL | full/full/full | 2 |
| 21 | `/tutorials` | Tutorials index & filters | ALL | full/full/full | 2 |
| 22 | `/docs` | Platform documentation portal | ALL | full/full/full | 1 |
| 23 | `/about` | About the platform & team | ALL | full/full/full | 1 |
| 24 | `/contact` | Contact / support form | ALL | full/full/full | 1 |
| 25 | `/pricing` | Pricing (only if commercially justified; placeholder marked clearly until decided) | ALL | full/full/full | 3 |
| 26 | `/legal/privacy` | Privacy policy (draft until legal review) | ALL | full/full/full | 1 |
| 27 | `/legal/terms` | Terms of service (draft until legal review) | ALL | full/full/full | 1 |
| 28 | `/legal/community-guidelines` | Community guidelines & safety rules | ALL | full/full/full | 2 |

Auth utility routes (supporting account access): `/auth/sign-in`, `/auth/sign-up`, `/auth/forgot-password`, `/auth/verify-email`, `/auth/accept-invite` (CP 1).

### 3.2 Authenticated Application Routes (14)

| # | Route | Purpose | Roles | Device (P/T/D) | CP |
| --- | --- | --- | --- | --- | --- |
| 1 | `/dashboard` | Recent projects, quick create, progress, activity, notifications | USER+ | full/full/full | 1 |
| 2 | `/projects` | My projects (search, filter, archive, restore, bulk actions) | USER+ | full/full/full | 1 |
| 3 | `/projects/new` | Create project (3D, circuit, embedded, physics, combined, template) | USER+ | full/full/full | 1 |
| 4 | `/workspace/[projectId]/3d` | 3D CAD workspace (mounts P1) | USER+ (ACL) | view+lite / full / full | 1 |
| 5 | `/workspace/[projectId]/circuits` | Circuit workspace (mounts P2) | USER+ (ACL) | view+lite / full / full | 1 |
| 6 | `/workspace/[projectId]/codeblocks` | 3D Codeblocks workspace (mounts P1) | USER+ (ACL) | view / lite+full / full | 2 |
| 7 | `/workspace/[projectId]/simulation` | Physics & combined simulation workspace (P1 + P2) | USER+ (ACL) | view / lite / full | 1–2 |
| 8 | `/workspace/[projectId]/embedded` | Embedded code editor & compiler (mounts P2) | USER+ (ACL) | view / lite / full | 2 |
| 9 | `/ai` | Dedicated AI engineering assistant | USER+ (policy) | full/full/full | 2 |
| 10 | `/library/components` | In-app component library & custom parts | USER+ | full/full/full | 2 |
| 11 | `/projects/[projectId]/settings` | Metadata, visibility, sharing, members, versions, export, delete | Owner/Editor | full/full/full | 1 |
| 12 | `/settings/account` | Profile, security, MFA, sessions, privacy, data export, delete | USER+ | full/full/full | 1 |
| 13 | `/notifications` | Notifications inbox & preferences | USER+ | full/full/full | 2 |
| 14 | `/collections` | Saved designs & personal collections | USER+ | full/full/full | 2 |

### 3.3 Education Routes (9)

| # | Route | Purpose | Roles | Device (P/T/D) | CP |
| --- | --- | --- | --- | --- | --- |
| 1 | `/edu/classrooms` | Classroom dashboard (joined & taught) | EDU | full/full/full | 2 |
| 2 | `/edu/classrooms/new` | Create classroom + generate join code | TEACHER | full/full/full | 2 |
| 3 | `/edu/classrooms/[id]` | Classroom details, stream, assignments | EDU (member) | full/full/full | 2 |
| 4 | `/edu/classrooms/[id]/students` | Student roster, invites, safe controls | TEACHER | full/full/full | 2 |
| 5 | `/edu/classrooms/[id]/assignments/new` | Create assignment, template, deadline | TEACHER | full/full/full | 2 |
| 6 | `/edu/assignments/[id]` | Assignment details & student submission | EDU (member) | full/full/full | 2 |
| 7 | `/edu/assignments/[id]/submissions` | Submission review, project view & feedback | TEACHER | lite/full/full | 2–3 |
| 8 | `/edu/progress` | Student learning progress & achievements | EDU | full/full/full | 2 |
| 9 | `/edu/teacher` | Teacher overview dashboard across classes | TEACHER | lite/full/full | 2 |

### 3.4 Community Routes (10)

| # | Route | Purpose | Roles | Device (P/T/D) | CP |
| --- | --- | --- | --- | --- | --- |
| 1 | `/community/home` | Authenticated community feed & highlights | USER+ | full/full/full | 2 |
| 2 | `/community/discover` | Discovery (trending, recent, popular, tags) | USER+ | full/full/full | 2 |
| 3 | `/community/projects/[slug]` | Community project details, comments, fork | USER+ | view/full/full | 2 |
| 4 | `/community/creators/[username]` | Creator profile, follow, published list | USER+ | full/full/full | 2 |
| 5 | `/community/challenges` | Active & past challenges | USER+ | full/full/full | 3 |
| 6 | `/community/challenges/[slug]/submit` | Challenge submission workflow | USER+ | full/full/full | 3 |
| 7 | `/community/collections` | Community-curated collections | USER+ | full/full/full | 2 |
| 8 | `/community/resources` | Resource library (models, templates, guides) | USER+ | full/full/full | 3 |
| 9 | `/community/activity` | User activity feed | USER+ | full/full/full | 2 |
| 10 | `/community/moderation` | Moderation queue, reports, appeals | MOD | lite/full/full | 3 |

### 3.5 Administration Routes (8)

| # | Route | Purpose | Roles | Device (P/T/D) | CP |
| --- | --- | --- | --- | --- | --- |
| 1 | `/admin` | Admin overview & system status | ADMIN | lite/full/full | 3 |
| 2 | `/admin/users` | User management, roles, suspensions | ADMIN | lite/full/full | 3 |
| 3 | `/admin/moderation` | Escalated content moderation & copyright | ADMIN/MOD | lite/full/full | 3 |
| 4 | `/admin/reports` | Abuse/safety/usage reports | ADMIN | lite/full/full | 3 |
| 5 | `/admin/monitoring` | Runtime health, queues, sandbox status | ADMIN | lite/full/full | 3 |
| 6 | `/admin/analytics` | Privacy-respecting usage & AI quota analytics | ADMIN | lite/full/full | 3 |
| 7 | `/admin/audit-logs` | Immutable admin/security audit logs | ADMIN | lite/full/full | 3 |
| 8 | `/admin/config` | Feature flags, AI providers, limits | ADMIN | lite/full/full | 3 |

## 4. Responsive Design System (`packages/design-system`)

### 4.1 Breakpoints & Layout Modes

| Tier | Width | Navigation | Engineering Workspace Layout |
| --- | --- | --- | --- |
| Phone (`xs`/`sm`) | `< 768px` | Bottom bar (core) + slide-out menu drawer | Full-screen canvas/viewer + collapsible bottom sheet for properties/object list; hide unsupported desktop-only controls |
| Tablet (`md`/`lg`) | `768px – 1199px` | Collapsible icon rail / top bar | Split view with toggleable left palette & right inspector drawers; touch + stylus targets |
| Laptop/Desktop (`xl`/`2xl`) | `≥ 1200px` | Persistent sidebar + compact top toolbar | Multi-panel docking workspace (palette, viewport, inspector, bottom timeline/serial/console) + keyboard shortcuts |

### 4.2 Design Token Baseline (CSS Custom Properties + Tailwind Theme)

- **Modes:** Light (default for education/docs readability) and Dark (ergonomic engineering workspaces), respecting `prefers-color-scheme`.
- **Semantic Color Tokens:** `--color-bg`, `--color-surface`, `--color-surface-elevated`, `--color-border`, `--color-text-primary`, `--color-text-muted`, `--color-accent`, `--color-success`, `--color-warning`, `--color-danger`, `--color-info`, plus distinct discipline accents (`--color-cad`, `--color-circuits`, `--color-code`, `--color-physics`, `--color-ai`).
- **Typography:** Clean sans UI font (`Inter` or system stack) + monospace (`JetBrains Mono` or system mono) for code, units, coordinates, and serial output; tabular numerals (`font-variant-numeric: tabular-nums`) in property inspectors.
- **Spacing & Radii:** 4px base grid; consistent touch targets (`≥ 44×44px` on phone/tablet, compact density option on desktop).
- **Accessibility (Target: WCAG 2.2 AA):** Focus-visible rings on every control, semantic landmarks, ARIA labels on icon buttons, reduced-motion respect (`prefers-reduced-motion`), keyboard-accessible textual object lists alongside 3D/circuit canvases (aligned with Person 1).
- **Rule:** Never render a dead/non-functional control on unsupported devices (e.g., hide WebSerial flashing button when `hasWebSerial === false`, explaining browser requirements instead of failing silently).
