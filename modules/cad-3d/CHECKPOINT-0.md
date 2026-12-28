# Person 1 architecture proposal

Checkpoint 0 · Proposed for review by all three developers

## Scope and approval

Reviewed the shared protocol, the supplied Person 1 prompt and the GenAI scaffold at `4462941`. The separate Complete Tinkercad-Level Engineering Platform Master Prompt was unavailable in the supplied materials and repository. Reconcile this proposal against it before approval. Rendering, geometry, physics and Codeblocks have no implementation at this checkpoint. Technology and interfaces below are proposals. Team approval covers the platform stack, naming and error conventions, auth, persistence, design system, schema, ownership and branch governance.

## Technology evaluation

| Candidate | License and browser fit | Trade-off and recommendation |
| --- | --- | --- |
| Three.js | MIT, browser renderer | First viewport candidate. Direct integration has fewer framework dependencies. Measure scene updates, picking, frame time and GPU memory. [Three.js](https://github.com/mrdoob/three.js) |
| React Three Fiber | MIT, browser React renderer | Consider if Person 3 adopts React and agrees on a compatible major. Integrates declarative UI with Three.js and adds lifecycle coordination. [Compatibility and installation](https://r3f.docs.pmnd.rs/getting-started/installation) |
| Manifold | Apache-2.0, WASM bindings | First mesh CSG candidate. Measure cold startup, Boolean latency and peak memory. Test topology and tolerance on representative inputs. [Manifold](https://github.com/elalish/manifold) |
| OpenCascade.js | LGPL-2.1 with OCCT exception. Verify the chosen build and bundled dependencies before adoption. Browser WASM port. | Evaluate custom build size, memory and binding complexity for B-rep, fillet, chamfer and professional exchange. Validate operation coverage and import fidelity with fixtures. [OpenCascade.js](https://github.com/donalffons/opencascade.js), [OCCT licensing](https://dev.opencascade.org/resources/licensing) |
| Rapier | Apache-2.0, browser WASM/TypeScript | First rigid-body candidate. Test contact throughput, fixed-step replay and joint coverage. Replay depends on engine version, input values and insertion order. [Rapier](https://github.com/dimforge/rapier/tree/master/typescript), [determinism conditions](https://rapier.rs/docs/user_guides/javascript/determinism/) |
| Cannon-es | MIT, JavaScript | Simple loading and debugging. Retain as a comparison baseline for startup and dense contacts. [Cannon-es](https://github.com/pmndrs/cannon-es) |
| Bullet via Ammo.js | zlib, Emscripten bindings | Compare solver and constraint coverage if Rapier leaves a gap. Account for heap lifetime, data conversion and payload size. [Ammo.js](https://github.com/kripken/ammo.js) |
| JoltPhysics.js | MIT, Emscripten bindings | Evaluate if dense rigid-body scenes need another option. Measure browser builds, worker overhead and target-device support. [JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js) |
| Blockly and optional Monaco | Apache-2.0 and MIT respectively, browser editors | Blockly is the first candidate for block editing and workspace serialization. Consider Monaco for desktop text preview after the language and round-trip semantics are agreed. Measure startup, keyboard access and touch usability. [Blockly](https://github.com/google/blockly), [serialization](https://docs.blockly.com/guides/configure/serialization/), [Monaco](https://github.com/microsoft/monaco-editor) |

Use dedicated workers as the first candidate for geometry, simulation and program execution. Start with transferable buffers and lazy WASM loading. Measure startup and copy costs before proposing shared memory or threading, which would require Person 3 to review deployment headers and browser coverage. Set numeric performance budgets with the team from measured desktop and mobile baselines. [Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)

## Module ownership and interfaces

The interface names describe responsibilities for review. They do not establish shared package exports, transport routes or runtime APIs.

| Directory | Owner and boundary | Proposed interface |
| --- | --- | --- |
| `modules/cad-3d/` | Person 1. Scene document, commands, undo history, viewport, import/export adapters and workspace components. | Apply command to a versioned CAD document. Return a new revision and affected IDs or structured diagnostics. Resolve geometry and model assets by stable ID. |
| `modules/geometry-engine/` | Person 1. Primitive and feature evaluation, tessellation, CSG and mesh validation. | Evaluate a bounded feature request with inputs, units and tolerance. Return evaluated geometry, representation and diagnostics. Release native resources when superseded. |
| `modules/physics-engine/` | Person 1. Collider conversion, solver and mechanical constraints. | Initialize from a CAD revision and simulation configuration. Accept tick-indexed commands. Emit transforms, observations and diagnostics associated with the run and tick. |
| `modules/codeblocks-3d/` | Person 1. Toolbox, program schema, validation, interpreter and block diagnostics. | Compile block workspace to versioned instructions with source block IDs. Execute under a budget and return candidate CAD commands. Commit valid commands as one undoable operation. |
| `apps/web/engineering-workspaces/` | Proposed Person 3 owner for routing, access, shell and design system. Person 1 supplies 3D workspace components from the CAD module. | Mount workspace with project context, capabilities, save adapter and shared design tokens. |
| `packages/project-schema/`, `packages/api-contracts/`, `packages/shared-types/`, `packages/database/`, `packages/design-system/`, `packages/shared-utils/`, `apps/api/`, `infrastructure/`, `tests/`, `docs/` and root files | Proposed Person 3 steward for common platform paths and coordination. Require team confirmation and agree file-level ownership for contributions. | Publish shared validation and API contracts. Keep module tests colocated unless the team agrees to a shared harness. |
| Electronics, component library, circuit engine and simulation, embedded IDE and firmware compiler modules | Person 2. Own electrical semantics and electronic component metadata. | Provide stable component references, agreed placement metadata and authorized model assets for enclosure design. |
| `modules/ai-orchestration/` | Person 3. Provider integration, permissions, observability and quotas. | Return structured proposals and diagnostics. Person 1 validates supported geometry operations, previews them and applies changes only after user confirmation. |

Workers take a request ID and source revision. Replies carry these IDs so clients discard stale results. Define success, failure and cancellation explicitly. Proposed error categories include invalid parameters, unsupported operation, resource limit, version mismatch, revision conflict and evaluation failure. Negotiate shared naming and error envelopes with Person 3.

## CAD and geometry

The authoring document stores an ordered feature graph, stable object IDs, parameter values, transforms, groups, object flags, workplanes and appearance references. Geometry evaluation is separate from rendering. Rendering consumes triangulated output tagged with the source revision and diagnostics. Selection, camera and transient gizmos belong to workspace state. A drag previews changes and commits once, preserving atomic undo/redo. Display tolerances, kernel tolerances and picking tolerances are separate settings.

Checkpoint 1 proposes the viewport, perspective/orthographic orbit, pan and zoom, grid, workplanes, axes, selection, move/rotate/scale, snapping, and core primitives (box, sphere, cylinder and cone). Validate mesh union, subtraction and intersection before advertising them. Core work also includes serialization and the physics baseline. Before Gate 1, agree which of grouping, duplication, clipboard, locking, visibility, precision input and undo/redo belong in the foundation given team capacity.

Checkpoint 2 expands to pyramids, wedges, toruses, polyhedra, text, architectural/mechanical parts, connectors, fasteners and custom generators. Also plan alignment, mirroring, patterns, measurement, colour/material, shortcuts and context menus. Evaluate profile extrusion and revolve against representative fixtures. Loft, sweep, B-rep fillet/chamfer and constraint solving are advanced kernel work for later approved scope. Preserve feature inputs when producing derived meshes so editing remains possible. Report degenerate geometry and unsupported inputs through diagnostics.

Phones prioritize viewing, project management and lightweight transforms with touch targets. Tablets add touch modelling, precision entry and stylus evaluation. Desktop exposes full viewport panels and keyboard shortcuts. Provide keyboard-accessible controls and a textual object list for interaction and selection.

## Persistence and project contract

Propose a versioned shared JSON envelope with project ID, revision, document schema version and independently versioned CAD, physics, Codeblocks and electronics sections. Save authoring intent and initial simulation configuration. Mesh caches, engine handles and live solver state are derived. Asset references need stable IDs, checksum, media type, byte length and format; binary assets belong in platform-managed storage. Preserve unknown sections across module-specific saves. Reject unsupported write versions and plan migrations with fixtures. Use immutable revision snapshots or another team-approved optimistic concurrency design so autosave reports conflicts and avoids overwriting changes.

Propose millimetres for authored CAD and metres, kilograms and seconds at the simulation boundary. Use a shared right-handed, Z-up world convention pending Person 2 and Person 3 approval, with explicit import/render adapters, radians, normalized quaternions in x/y/z/w order and unit/axis metadata on external assets. Agree transform composition and authored origin before cross-module integration.

Person 3 to define storage for project membership/access, versioned documents and asset metadata/blob lifecycle, including retention and deletion. No new database technology is proposed. Required platform capabilities are authorized workspace/project lookup, revision load and conditional save, asset upload registration and authorized retrieval, and structured AI proposal execution. Agree endpoint naming, payload limits, retries/idempotency, permissions, and conflict/error semantics in shared API review. Person 1 will not provision separate auth, storage or AI providers.

Person 2 and Person 1 to agree on PCB origin, orientation, unit conversion, transform conventions, board outline and thickness, mounting-hole and keep-out schema, component placement and physical envelopes, and asset provenance. Prefer versioned board snapshots tied to a project revision. CAD consumes authoritative mechanical metadata and flags missing sizes. The electrical module remains responsible for circuits and simulation.

## Import, export and manufacturing

| Format | Proposed direction and checkpoint | Fidelity and validation |
| --- | --- | --- |
| STL, OBJ | Import/export in 2 | Mesh interchange. Confirm source scale when absent. Track optional OBJ materials only if supported by the chosen adapter. |
| SVG | Import planar profiles, export planar outlines in 2 if validated | Restrict to supported local paths/shapes. Normalize transforms, fill rules and units. Reject active content and unresolved external references. |
| GLTF/GLB | Import/export in 2 | Render assets and materials. Explicit axis, unit and external-resource handling. |
| 3MF | Prototype import/export in 2, subject to manufacturing fixtures | Unit and package validation. Cap expansion and validate referenced resources. |
| STEP, IGES | Investigate and validate import/export in 3 | B-rep kernel and fixture round trips required. Document unsupported entities and healing or precision changes. |

Inspect degeneracy, winding, self-intersection, non-manifold edges and watertightness where applicable. Expose printability warnings and a file handoff to a slicer. Keep source unit, conversion, provenance and reusable asset links. Apply byte, vertex, path and decompression limits, and perform parsing away from the UI thread. Printability checks are advisory until validated against the target workflow.

## Codeblocks, simulation and AR

Codeblocks checkpoint 2 covers shape, transform, colour and position blocks, variables and math, loops and branches, functions and reusable blocks, and parameter-driven repetition/patterns. Store block workspace and version; generate an instruction representation with a mapping to source blocks. Interpret bounded instructions without executing arbitrary JavaScript. Surface validation and runtime diagnostics on the originating block. Start with read-only generated text. Consider bidirectional edits only for a grammar with proven round trips.

Physics checkpoint 1 starts with gravity, collision, static and dynamic bodies, simple colliders, mass, friction, restitution and basic run/pause/reset/step. Use fixed simulation steps with bounded catch-up and interpolated rendering. Reset restores authored initial state. Tie mass/density, velocity and diagnostics to solver units, and keep simulation changes separate from authored transforms until the user applies a result. For checkpoints 2–3, evaluate hinges, sliders, fixed/ball joints, springs, motors and assemblies. Add force and torque inputs, velocity/acceleration and momentum readouts, material properties, run/pause/resume/reset/step and speed controls, contact and force visualization and tick logs where supported. Label values derived from the solver and disclose timestep, approximations and validation range. Dynamic concave shapes need eligible colliders or validated convex decomposition.

AR checkpoint 3 evaluates WebXR placement, scale and assembly viewing on actual supported devices, with a standard 3D viewer as fallback. Feature detection, secure context, permission handling and a tested compatibility matrix are acceptance requirements. [WebXR](https://developer.mozilla.org/en-US/docs/Web/API/WebXR_Device_API)

## Verification plan and approval checklist

- Geometry fixtures cover primitive dimensions, transforms, Boolean volume and topology, invalid and coincident inputs, and import/export round trips with explicit tolerances.
- Physics fixtures compare analytic free fall, conservation in applicable idealized fixtures, contact and joint limits, and repeatable reset/replay. Identify the tested integrator settings and tolerances.
- Codeblocks fixtures cover schema migrations, control flow, deterministic operation ordering, resource limits, source diagnostics and atomic failure.
- Integration fixtures cover save/restore, concurrent edits, access control, missing assets, cross-module navigation, combined CAD/electronics models, AI preview approval and older schema versions.
- Browser verification covers keyboard/touch and responsive layouts, worker cancellation/recovery, large-model responsiveness and memory, and agreed desktop/mobile browser targets.
- Person 3 confirms shared architecture, contracts, protection and CI review policy for main/integration. Person 2 confirms mechanical handoff. All three record approved decisions, review paths and integration status in the shared development status after the applicable gate.
- Branch proposal starts from the only remote branch available at drafting, main at `4462941`. Establish the approved integration branch before opening the integration-targeted PR. Submit Checkpoint 0 for review and wait for collective approval before implementing Checkpoint 1.
