# AI Platform & Orchestration Architecture

> **Status:** PROPOSED (Checkpoint 0) — Implementation starts at Checkpoint 2 after Gate 1 approval.  
> **Owner:** Person 3 (`modules/ai-orchestration/`, `apps/api/ai/`). Domain validation stays strictly with Person 1 & Person 2.

## 1. Core Architectural Invariants

1. **Provider-Independent:** No business logic or module calls a vendor SDK directly. Everything flows through a unified `AIProviderAdapter` interface supporting interchangeable providers (e.g., OpenAI, Anthropic, Google Gemini, or OpenAI-compatible self-hosted endpoints) configured via server-side environment secrets.
2. **Proposal-Only Safety Rule (Mandatory):** **AI output NEVER mutates project state automatically and NEVER bypasses geometry, electrical, compiler, or security validation.** Every AI engineering output is returned as a structured, typed **proposal** that:
   - Passes Zod / JSON Schema structural validation inside `modules/ai-orchestration`.
   - Passes domain validation inside Person 1's module (geometry/CSG/Codeblocks) or Person 2's module (ERC/netlist/component existence/compiler).
   - Displays in an explicit **Preview / Diff** UI requiring user confirmation before creating a normal undoable command/revision.
3. **Zero Hardcoded Credentials:** API keys reside exclusively in server secrets managers; clients never receive provider keys.
4. **Honest Capabilities:** If no AI provider credential is configured in an environment, endpoints return `503 FEATURE_UNAVAILABLE` (explicitly disclosed in UI) — never fabricated mock AI responses pretending to be real generation.

## 2. Provider Adapter Architecture

```mermaid
flowchart LR
    UI["Workspace / AI Page"] --> API["apps/api/ai (AuthZ, Quotas, Classroom Policy)"]
    API --> ORCH["modules/ai-orchestration"]
    ORCH --> REDACT["Context Builder & PII Redactor"]
    ORCH --> PROMPT["Versioned Prompt Registry"]
    ORCH --> ROUTER["Model Router & Fallback Policy"]
    ROUTER --> ADAPTER["AIProviderAdapter Interface"]
    ADAPTER --> P1["Provider A (e.g. Gemini)"]
    ADAPTER --> P2["Provider B (e.g. OpenAI)"]
    ADAPTER --> P3["Provider C (e.g. Anthropic / Local)"]
    ADAPTER --> VAL["Structured Output Validator (Zod)"]
    VAL --> MOD["Domain Validator (P1 CAD / P2 Electronics)"]
    MOD --> PREVIEW["User Preview & Explicit Apply"]
    ORCH --> OBS["Usage Metering, Cost & Eval Logs"]
```

## 3. All 10 AI Capabilities & Module Validation Ownership

| # | Capability | Orchestration Owner | Context Input (Bounded) | Output Schema | Domain Validator Owner | Target CP |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | AI Engineering Assistant (Q&A) | P3 | Active project summary, selected items | Structured text + citations to project IDs | Advisory only | CP 2 |
| 2 | AI Circuit Generation | P3 | Prompt + component library IDs + constraints | Proposed schematic graph / netlist patch | **P2** (`circuit-engine` ERC + real part lookup) | CP 2–3 |
| 3 | AI 3D Design Assistance | P3 | Prompt + CAD scene summary + units (`mm`) | Proposed feature-graph / CAD commands | **P1** (`cad-3d` / `geometry-engine` bounds & topology) | CP 2–3 |
| 4 | AI Code Generation (Embedded / Codeblocks) | P3 | Target MCU / block palette + pin map | Proposed source code or block AST | **P2** (compiler sandbox) / **P1** (block validator) | CP 2–3 |
| 5 | AI Code Conversion Integration | P3 | Source code + target language/board | Converted code + diff + warnings | **P2** (compiler sandbox) / **P1** (grammar check) | CP 3 |
| 6 | AI Debugging | P3 | Compiler/runtime/interpreter diagnostics | Explanation + proposed patch | **P2** / **P1** (re-run real validator) | CP 3 |
| 7 | AI Circuit Error Analysis | P3 | ERC/simulation diagnostics + netlist slice | Root-cause analysis + suggested fixes | **P2** (`circuit-engine` / `circuit-simulation`) | CP 3 |
| 8 | AI Optimization | P3 | Current design metrics + target objective | Ranked alternatives + trade-off warnings | **P1** (physics/printability) / **P2** (power/BOM) | CP 3 |
| 9 | AI Project Documentation | P3 | Revision snapshot, BOM, code summary | Draft README/docs markdown | User review before save/publish | CP 2 |
| 10 | AI Explanations | P3 | Selected component, error, or concept | Plain-language explanation (level-adapted) | Advisory (labeled AI-generated) | CP 2 |

## 4. Controls, Quotas, Logging & Evaluation

- **Prompt Versioning:** Prompts live in version-controlled templates (`promptId`, `version`, `schemaVersion`, `temperature/maxTokens`, owner). Every `ai_requests` log references the exact `prompt_version`.
- **Context Management:** Strict token budgets and relevance slicing (send active selection + summarized schema, never blind full binary blobs or unrelated projects).
- **Rate Limits & Cost Quotas:** Per-user, per-role, per-classroom, and global daily/monthly token & request ceilings enforced server-side.
- **Data Protection:**
  - Strip secrets, emails, auth tokens, and unnecessary PII before outbound provider calls.
  - Default to zero-retention / no-model-training enterprise API settings where supported by the chosen provider.
  - Classroom policy toggle disables AI completely when required.
  - Disclose to users which provider processes prompts in privacy documentation.
- **Evaluation & Regression Testing:** Maintain a golden test suite of representative prompts paired with real P1/P2 validator pass-rate checks (schema validity, hallucinated component IDs, unsafe voltage/geometry errors) run before promoting prompt/model changes.
- **Error Handling:** Classify provider timeouts, rate limits (`429`), content-filter refusals, malformed JSON (`SCHEMA_VALIDATION_FAILED`), and domain-validation rejections cleanly with actionable UI feedback and no silent retries causing double billing.
