# Person 1 CAD workspace

This Checkpoint 1 module provides the browser CAD editor, its revision adapter and a local Next.js preview. The preview starts with an empty document. Add shapes, edit their transforms, combine overlapping solids, or step the rigid-body simulation. The sibling geometry and physics modules own the WASM adapters.

## Run from a fresh checkout

Use Node.js 24 and pnpm 11. Run these commands from the repository root.

```powershell
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter @engineering-platform/cad-3d dev
```

Open the localhost URL printed by Next.js. Use **Download CAD section** and **Open CAD section** to round-trip the versioned JSON locally. The preview has no platform account or server persistence.

## Workspace controls

- Orbit with a drag, pan with right-drag and zoom with scroll or pinch. Switch cameras between perspective and orthographic.
- Choose XY, XZ or YZ before placing a primitive. Enter global position and dimensions in millimetres, Euler angles in degrees and dimensionless scale factors. Snap uses 5 mm translation, 15° gizmo rotation and 0.1× gizmo scale increments.
- Select shapes in the viewport or with the object list checkboxes. Select two eligible roots to combine them. Subtract removes the second selected object from the first. An empty result or invalid command leaves the previous document intact. Remove a Boolean to recover its operands.
- Use Run, Pause, Resume, Step and Reset for the temporary rigid-body preview. The physics floor is always XY at Z = 0. Reset restores the authored display, and simulation poses are excluded from project saves.
- At phone widths the controls stack beneath the 3D canvas. The object list and numeric controls can be used without pointer-based 3D manipulation. Viewer mode and the host's capability flags gate mutations and simulation independently.

## Host integration

Mount the named `CadWorkspace` client component from `@engineering-platform/cad-3d`. Key the mount by project and by explicit restore generation so switching projects or restoring a snapshot replaces the in-memory workspace. Pass the current server revision, the access role and the platform capabilities. Provide the complete `sections.cad` wrapper as `initialSectionData` when it exists. Omit it for a new CAD section.

`saveAdapter.saveRevision(patch, expectedRevision)` receives the documented CAD-only revision patch `{ sections: { cad: { schemaVersion, data } } }`. It must use the platform's conditional revision endpoint and return the committed revision. The platform adapter owns HTTP transport, auth, error normalization and preservation of unrelated/unknown sections. A failed save leaves local edits available. The module exposes dirty state and readable errors through callbacks. The standalone preview omits the adapter.

The geometry worker evaluates authored graph revisions outside the UI thread. It returns root meshes with the request ID and transfers typed buffers. Manifold creates the local tessellation and evaluates the transformed solids for Boolean operations. Node test execution loads the same Manifold API. For a Webpack host, apply the browser-only Emscripten resolution shown in `next.config.ts`, and verify the worker and its WASM asset in the integrated app. The worker owns the Rapier world and advances fixed 1/120-second steps. It converts millimetres to metres and returns authored-space position in millimetres, quaternion orientation and velocity in m/s.

## Limits

- The editor accepts up to 64 authored nodes and 256 KiB for a local CAD section import. Sphere, cylinder and cone tessellation is approximate. A Boolean result uses its authored plane and operand transforms as its geometry origin. This foundation does not include B-rep or programmable constraints.
- Physics supports convex primitive bodies with one floor, mass, friction, restitution and gravity. Boolean bodies and advanced constraints are outside the verified solver scope. Readouts are a rigid-body preview under documented assumptions.
- File open/download covers the CAD JSON section. Platform-backed persistence requires the shared host and API, and standard 3D file interchange is scheduled for a later checkpoint.

## Verify

```powershell
pnpm --dir modules/cad-3d typecheck
pnpm --dir modules/cad-3d test
pnpm --dir modules/cad-3d build
pnpm --dir modules/cad-3d exec playwright install chromium
pnpm --dir modules/cad-3d test:browser
```

Set `CAD_BROWSER_CHANNEL=msedge` to use installed Microsoft Edge. The Vitest suite checks section validation, Boolean volumes and physical trajectories. Playwright exercises the actual browser worker, CAD editing and simulation, and JSON save and restore at a phone viewport width. See [the checkpoint report](CHECKPOINT-1.md) for gate dependencies.

## Checkpoint 2 tools

The **Parametric modeling** panel creates closed XY extrusions and radius/Z revolutions. Edit the profile points and height or sweep in the inspector. Patterns and mirrors keep the source in the feature graph. Pattern spacing is in millimetres along X or degrees around world Z.

Use **3D Codeblocks** to build a bounded block program, preview real geometry and apply it as one undoable edit. Switch to the program's generated JSON to inspect or download it. The integrated project persists resulting features in the CAD section. [Codeblocks program guide](../codeblocks-3d/README.md)

The **Import, export and 3D printing** panel handles STL, OBJ, embedded glTF/GLB and the single-mesh 3MF subset. SVG exchanges a single polygon or source profile. Choose source units for STL, OBJ and SVG. Print inspection, STL and 3MF union the visible solids before handoff. The 3MF prototype follows the core package conventions. [3MF core format](https://github.com/3MFConsortium/spec_core)

Use **Mechanical joints** with two supported primitive roots and at least one dynamic body. The solver uses 1/120-second steps and converts authored millimetres to metres. The panel offers fixed, ball, hinge, slider, spring and velocity-driven motor constraints. [Rapier joints](https://rapier.rs/docs/user_guides/javascript/joint_constraints/)

The optional AI preview takes a host-provided proposal adapter and validates the versioned block program before using the geometry worker. A reviewer explicitly applies the geometry. The production provider and separate Codeblocks persistence need the shared host work at Gate 2. [Checkpoint 2 report](CHECKPOINT-2.md)
