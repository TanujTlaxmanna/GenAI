# Electronics workspace

Checkpoint 2 adds the [simulation and firmware tools](../circuit-simulation/README.md). The standalone preview exposes analog and digital runs, the waveform controls, the Uno sketch editor and the browser emulator. Install dependencies with the shared root lockfile as described in that guide.

Checkpoint 1 supplies the circuit editor, component catalogue, breadboard topology, shared electrical graph, schematic, static checks and initial persistence. The preview starts with an empty circuit. Its saves use real IndexedDB transactions and remain in the current browser profile.

## Run and verify

Use Node.js 24 and pnpm 11.25. From the repository root run `pnpm install --frozen-lockfile --ignore-scripts`. Then run `pnpm dev` from `modules/electronics` and open the loopback URL printed by Next.js. The preview routes live in this module.

| Command | Coverage |
| --- | --- |
| `pnpm typecheck` | Strict TypeScript checks across the UI, circuit engine and catalogue imports |
| `pnpm test` | Vitest checks for catalogue search, topology, diagnostics, editing, file round trips and conditional saves |
| `pnpm exec playwright install chromium` followed by `pnpm test:e2e` | Chromium editing, cross-tab save conflicts, downloads and imports, and phone/tablet/desktop layouts |
| `pnpm build` | Production build of the module preview |

On a machine with Chrome installed, set `ELECTRONICS_BROWSER_CHANNEL=chrome` to use it for Playwright. Browser tests start and stop a server on `127.0.0.1:4178`.

## Edit a circuit

1. Search or filter the catalogue and select a part to place it. On desktop, drag a part onto the current diagram to place it at a specific coordinate.
2. In Breadboard, use **Seat pin** to choose a component pin and a free hole. Seat each lead explicitly. Use **Wire** to connect pins, holes or junctions. The inspector endpoint picker supports keyboard access to the same operations.
3. Switch to Schematic to arrange the same components as symbols. When a connection runs through the breadboard and has no schematic route, the involved pins share a net label. An added junction needs wires to connect it to existing endpoints.
4. Select a component to edit its values, rotate, duplicate, nudge or delete it. Drag to move it. Moving or rotating a seated part in the breadboard view releases its pins so they can be seated again. Shift-click object rows to select several objects for deletion. Wire properties control color and view-specific bends.
5. Inspect **Checks** for floating pins, a missing DC supply, a shorted supply or incompatible DC sources directly across a pair of nets. Inspectors and saved modules share the same diagnostics. Select **Download netlist** to export a versioned engineering JSON netlist from the current graph.
6. Select **Save circuit** to write a revision. **Export** downloads a versioned electronics section and **Import** validates and stages such a file as an undoable edit. Save the staged import to persist it. If another tab saved first, export or copy the unsaved edits before reloading.

With focus in the editor, use Ctrl/Cmd+Z and Shift+Ctrl/Cmd+Z for undo and redo, Ctrl/Cmd+C and Ctrl/Cmd+V to copy and paste one selected component, Delete to remove a selection, and Ctrl/Cmd+S to save. Copy and paste carries values and orientation. It allocates fresh IDs and leaves the pasted component electrically unconnected.

## Data and integration interfaces

| Interface | Contract |
| --- | --- |
| `component-library/catalogue.ts` | `catalogue`, `getPart(id, revision)` and `searchCatalogue(query, category)` expose revisioned in-repo component records with pin IDs, source links, properties, and capability limitations. Pin count is the length of the pin array. Unspecified limits have no sourced value. |
| `circuit-engine/types.ts` and `breadboard.ts` | `Circuit` is the source of truth for components, separate view poses, boards, pin attachments, junctions, connections, labels, routes and notes. Generic board definitions each have 30 columns, two five-hole terminal groups per column and four rails. Each rail is either continuous or split after column 15. Board instances never share conductors implicitly. |
| `circuit-engine/connectivity.ts` | `analyzeCircuit(circuit)` derives unique nets and structural and electrical diagnostics. A wire crossing in either view has no effect on connectivity. Net labels connect matching names case-insensitively within the circuit. `GND` shares the ground symbol net. Net records are derived per revision and can change after a split or merge. `createNetlist(circuit)` emits versioned pin membership and diagnostics. |
| `section.ts` | `readSection`, `parseCircuitFile`, `serializeCircuitFile` and `makePatch` validate independent electronics schema `1.0.0`. The versioned section is `{ schemaVersion, data }`. File operations reject invalid references, unknown catalogue revisions and unsupported versions before applying edits. Circuit files are capped at 2 MiB. |
| `workspace.tsx` | Named client component `ElectronicsWorkspace` supports the documented shared props. Pass `initialSectionData` as `envelope.sections.electronics` or omit it to start blank. It calls `saveAdapter.saveRevision({ sections: { electronics } }, expectedRevision)` and uses the returned revision. Set a new host mount key when explicitly loading another revision of the same project. |
| Platform save endpoint | Person 3's host adapter can forward the electronics patch through `POST /api/v1/projects/{projectId}/revisions` with `expectedRevision` using the final platform request shape. The platform owns session, ACLs, DB persistence, revision response and error-envelope decoding. Preserve untouched and future sections. |

The editor accepts `canEdit` and `canExport`. A viewer never receives edit or save actions even if a stale capability flag claims otherwise. The host must enforce authorization on every server request. Circuit pose units are diagram grid coordinates and have no connection to PCB/CAD millimetres.

## Catalogue sources and limits

- YAGEO CFR-25 carbon film family and 1 kΩ ordering code. [YAGEO CFR datasheet](https://yageogroup.com/content/datasheet/asset/file/YAGEO-CFR_DATASHEET)
- Kingbright WP7113ID package and diode polarity. [Kingbright datasheet](https://www.kingbrightusa.com/images/catalog/SPEC/WP7113ID.pdf)
- Nexperia 1N4148 package and diode polarity. [Nexperia datasheet](https://assets.nexperia.com/documents/data-sheet/1N4148_1N4448.pdf)

The ideal DC source and ground are schematic primitives. Component placement and pin seating use schematic pin identities and generic breadboard holes. Physical package fit remains outside this model. Phone editing provides catalogue access, basic edit controls and scrollable diagrams. Full catalogue coverage, physical device integration and PCB work belong to later checkpoints. The separate product master prompt and its Module 5 inventory remain unavailable for reconciliation.
