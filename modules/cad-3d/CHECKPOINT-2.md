# Person 1 · Checkpoint 2 report

## Scope and baseline

Person 1 independent development, based on approved `integration` commit `4a0405c`. This baseline includes the three Checkpoint 1 workstreams, the combined CAD and Circuits host and the theme refresh. The separate product master prompt remains unavailable. Scope follows the supplied Person 1 prompt and merged architecture.

| Area | Implemented behavior |
| --- | --- |
| Modeling | Parametric polygon extrusion and partial/full revolve with editable source points and height/sweep. Pyramid, wedge, torus and hexagonal prism join the original primitives. Linear and circular patterns and a YZ mirror retain their inputs. X alignment, object colors and atomic undo are available. |
| Codeblocks | Visual block lists with drag and keyboard reordering, shape generation, cursor movement, rotation, scaling, colors, variables, arithmetic, repeats, conditions and reusable routines. The editor shows generated instructions, opens and downloads versioned programs, and stages whole-program previews. The interpreter caps blocks, depth, ticks and generated objects and executes no JavaScript. |
| Interchange | STL, OBJ, embedded glTF/GLB, a single-mesh core 3MF prototype and SVG polygon import and outline export. Import runs in the CAD worker, rejects open/degenerate meshes and external glTF resources, and enforces byte, vertex, triangle and document caps. Model transforms are retained in exports. |
| Manufacturing | Edge and winding inspection, triangle count, dimensions and signed volume. Binary STL and 3MF slicer handoff in millimetres. Print exports union visible solids. Supports, wall thickness and build volume require slicer verification. |
| Physics | Fixed, ball, hinge, slider, centre-to-centre spring and velocity-driven motor joints in the real fixed-timestep Rapier solver. Supported convex primitive bodies only. The authored project remains separate from simulation poses. |
| AI design | Person 1 adapter verifies the host’s structured proposal envelope, validates the bounded block payload, evaluates the geometry in the worker and offers an explicit apply or discard decision. Provider wiring belongs to Person 3. |

## Files and contracts

- New CAD files `src/Codeblocks.tsx`, `src/advanced-tools.tsx`, `src/ai-proposal.ts`, `src/mesh-files.ts`, `src/print-formats.ts`, `tests/advanced.test.ts` and `tests/browser/advanced.spec.ts`.
- Updated CAD workspace, inspector, viewport, document validator, worker transport and styles. Updated `geometry-engine/src/geometry.ts` and `physics-engine/src/simulation.ts`. Added `physics-engine/src/joints.ts` and `codeblocks-3d/src/program.ts`.
- Module APIs include versioned block validation and execution, shape instructions with source block IDs, worker import/export and manufacturing inspection, optional CAD AI proposal adapter, and optional simulation joints. Shared HTTP endpoints, the pnpm workspace and dependencies, database schema and auth remain as approved.
- Project saves still write only `sections.cad` through the Gate 1 conditional revision API. Checkpoint 1 CAD documents load in the new editor. Older editors cannot open the new feature kinds. Review section capability/version negotiation with Person 3 before mixed-version rollout. Codeblocks source uses portable program JSON while the separate section handoff is pending.

## Verification

- CAD unit/integration suite exercises analytical volumes, profile failure, tree-preserving patterns, legacy Boolean and physics behavior, STL/OBJ/glTF/GLB/3MF round-trips, safe SVG subset, flow control, bounded execution, AI envelope rejection and all six joint types.
- Standalone browser suite exercises the existing CAD workflows plus custom profiles, block preview/application and a binary STL export. Combined platform regression covers the production host, theme switching, sibling section preservation, stale revisions and combined restore.
- Local verification passed strict TypeScript, 26 CAD/geometry/physics/Codeblocks tests and 3 standalone Edge browser tests on the final Person 1 build. Four integrated browser tests passed during development. The PR links the final combined CI run.

## Known limitations and dependencies

- Person 3 must provide the authenticated AI adapter and finalize the capability/payload and separate Codeblocks section contract at Gate 2. The module has no provider keys or mock production AI.
- Person 2 and Person 3 must confirm the PCB-to-CAD mechanical snapshot contract and combined asset persistence before a cross-workstream handoff is enabled.
- 3MF is limited to one static core mesh and is round-trip tested locally. Material extensions and external slicer interoperability need verification. Text/custom engineering part libraries, B-rep fillets/chamfers, STEP/IGES, AR, unrestricted glTF materials, mesh repair and advanced concave collision remain outside verified support. The STL export is a slicer input rather than a print certification.
- Profile and mesh bounds, fixed timestep and supported joint ranges are intentional. Slider bodies must share their local axis direction. Current mechanical verification is at solver-test scale. Large models and real device compatibility still need Gate 2 testing.

## GitHub and next approved action

Branch `feature/person1-3d`. Commit and draft PR targeting `integration` are linked in the checkpoint handoff. Independent verification only. Wait for Persons 2 and 3, then review the shared contracts and run Gate 2 combined testing. Checkpoint 3 requires successful integration and explicit team approval.
