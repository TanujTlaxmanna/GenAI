'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createStore, useStore } from 'zustand';
import { categories, getPart, searchCatalogue, type Part } from '../component-library/catalogue';
import { getHoles } from '../circuit-engine/breadboard';
import { analyzeCircuit, createNetlist } from '../circuit-engine/connectivity';
import {
  canvasWidth, connectEndpoints, copyComponent, diagramHeight, editPose, gridSize, maximumBoards, maximumDiagramY,
  removeEntity, seatPin, snap, stageComponent,
} from '../circuit-engine/edits';
import {
  endpointKey, newCircuit, type Circuit, type Diagnostic, type Endpoint, type Point, type Pose, type View,
} from '../circuit-engine/types';
import type { CompileAdapter } from '../firmware-compiler/jobs';
import { Diagram, PartSymbol, type Tool } from './diagram';
import { download } from './download';
import { FirmwarePanel } from './firmware-panel';
import { makePatch, maximumFileBytes, parseCircuitFile, readSection, serializeCircuitFile, wireColors } from './section';
import { CircuitSimulationPanel } from './simulation-panel';
import styles from './workspace.module.css';

export interface ElectronicsWorkspaceProps {
  projectId: string;
  revision: number;
  initialSectionData?: unknown;
  accessRole: 'owner' | 'editor' | 'viewer';
  deviceTier: 'phone' | 'tablet' | 'desktop';
  capabilities: {
    canEdit: boolean; canExport: boolean; canSimulate: boolean; canUseAI: boolean;
    hasWebGL2: boolean; hasWebGPU: boolean; hasWebSerial: boolean;
  };
  saveAdapter: {
    saveRevision: (patch: unknown, expectedRevision: number) => Promise<{ revision: number }>;
    uploadAsset?: (file: File | Blob, meta: unknown) => Promise<{ assetId: string }>;
    getAssetUrl?: (assetId: string) => Promise<string>;
  };
  aiAdapter?: { requestProposal: (input: unknown) => Promise<unknown> };
  compileAdapter?: CompileAdapter;
  onDirtyChange?: (isDirty: boolean) => void;
  onDiagnostics?: (diagnostics: Diagnostic[]) => void;
}

type History = { past: Circuit[]; present: Circuit; future: Circuit[] };
type Interaction = {
  view: View;
  tool: Tool;
  pending: Endpoint | null;
  focused: Endpoint | null;
  selected: string[];
  zoom: number;
  inspector: 'properties' | 'checks';
};
const maxUndoDepth = 60;
const newId = () => crypto.randomUUID();
const roundPoint = ({ x, y }: Point) => ({
  x: Math.max(0, Math.min(canvasWidth, Math.round(x / gridSize) * gridSize)),
  y: Math.max(0, Math.min(maximumDiagramY, Math.round(y / gridSize) * gridSize)),
});
const readableError = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

export function ElectronicsWorkspace(props: ElectronicsWorkspaceProps) {
  const initial = useMemo(() => {
    try {
      return { circuit: props.initialSectionData === undefined
        ? newCircuit() : readSection(props.initialSectionData).data };
    } catch (error) {
      return { message: readableError(error, 'The project could not be loaded.') };
    }
  }, [props.initialSectionData]);
  if ('message' in initial) return <p className={styles.loadFailure} role="alert">{initial.message}</p>;
  return <Editor key={props.projectId} {...props} initial={initial.circuit} />;
}

function Editor({ projectId, initial, revision: startRevision, accessRole, deviceTier, capabilities, saveAdapter, compileAdapter,
  onDiagnostics, onDirtyChange }: ElectronicsWorkspaceProps & { initial: Circuit }) {
  const [history, setHistory] = useState<History>({ past: [], present: initial, future: [] });
  const [saved, setSaved] = useState(initial);
  const [revision, setRevision] = useState(startRevision);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const file = useRef<HTMLInputElement>(null);
  const [interaction] = useState(() => createStore<Interaction>(() => ({
    view: 'breadboard', tool: 'select', pending: null, focused: null, selected: [], zoom: 1, inspector: 'properties',
  })));
  const { view, tool, pending, focused, selected, zoom, inspector } = useStore(interaction);
  const setInteraction = interaction.setState;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Part['category'] | undefined>();
  const [splitRails, setSplitRails] = useState(true);
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [annotationPoint, setAnnotationPoint] = useState<Point>({ x: 48, y: 154 });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pane, setPane] = useState<'circuit' | 'simulation' | 'firmware'>('circuit');
  const [firmwareOpened, openFirmware] = useState(false);
  const clipboard = useRef<Circuit['components'][number] | null>(null);

  const circuit = history.present;
  const height = diagramHeight(circuit, view);
  const canEdit = accessRole !== 'viewer' && capabilities.canEdit;
  const activeTool = canEdit ? tool : tool === 'pan' ? 'pan' : 'select';
  const dirty = saved !== circuit;
  const analysis = useMemo(() => analyzeCircuit(circuit), [circuit]);
  const diagnostics = useMemo(() => [...analysis.structural, ...analysis.electrical], [analysis]);
  const parts = useMemo(() => searchCatalogue(query, category), [query, category]);
  const selectedId = selected.length === 1 ? selected[0] : undefined;
  const component = circuit.components.find(part => part.id === selectedId);
  const definition = component && getPart(component.partId, component.partRevision);
  const selectedWire = circuit.connections.find(wire => wire.id === selectedId);
  const wireStyle = circuit.views[view].routes.find(route => route.connectionId === selectedId);

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => { onDiagnostics?.(diagnostics); }, [diagnostics, onDiagnostics]);

  const endpointOptions = useMemo(() => {
    const pins = circuit.components.flatMap(instance =>
      (getPart(instance.partId, instance.partRevision)?.pins ?? []).map(pin => ({
        endpoint: { kind: 'pin', instanceId: instance.id, pinId: pin.id } as const,
        name: instance.reference + ' · ' + pin.name,
      })));
    const holes = view === 'breadboard' ? circuit.breadboards.flatMap((board, index) => getHoles(board).map(hole => ({
      endpoint: { kind: 'hole', boardId: board.id, holeId: hole.id } as const,
      name: 'Board ' + (index + 1) + ' · ' + hole.id,
    }))) : [];
    const junctions = circuit.junctions.map((point, index) => ({
      endpoint: { kind: 'junction', junctionId: point.id } as const,
      name: 'Junction ' + (index + 1),
    }));
    return [...pins, ...junctions, ...holes];
  }, [circuit, view]);

  const endpointName = (endpoint: Endpoint) => endpointOptions.find(option =>
    endpointKey(option.endpoint) === endpointKey(endpoint))?.name ?? endpointKey(endpoint);

  function commit(next: Circuit, notice = '') {
    if (!canEdit || next === circuit) return;
    try {
      makePatch(next);
      setHistory(current => ({
        past: [...current.past.slice(1 - maxUndoDepth), current.present], present: next, future: [],
      }));
      setError('');
      setMessage(notice);
    } catch (cause) {
      setError(readableError(cause, 'The circuit edit could not be applied.'));
    }
  }

  function select(id: string, multi = false) {
    setInteraction(previous => ({
      selected: multi ? previous.selected.includes(id)
        ? previous.selected.filter(value => value !== id) : [...previous.selected, id] : [id],
      focused: multi ? previous.focused : null,
      inspector: 'properties',
    }));
  }

  function setWorkspaceTool(next: Tool) {
    setInteraction({ tool: next, pending: null });
    setError('');
    setMessage('');
  }

  function onEndpoint(endpoint: Endpoint) {
    if (activeTool === 'pan') return;
    if (activeTool !== 'wire' && activeTool !== 'seat') {
      if (endpoint.kind === 'pin') select(endpoint.instanceId);
      if (endpoint.kind === 'junction') select(endpoint.junctionId);
      setInteraction({ focused: endpoint });
      return;
    }
    if (!pending) {
      setInteraction({ pending: endpoint });
      setError('');
      return;
    }
    try {
      const id = newId();
      const next = activeTool === 'wire'
        ? connectEndpoints(circuit, id, pending, endpoint)
        : seatPin(circuit, pending, endpoint);
      commit(next, activeTool === 'wire' ? 'Wire added.' : 'Pin seated on the breadboard.');
      setInteraction({ pending: null, selected: activeTool === 'wire' ? [id] : selected });
    } catch (cause) {
      setError(readableError(cause, 'Could not connect those endpoints.'));
    }
  }

  function stage(part: Part, at?: Point) {
    if (!canEdit) return;
    try {
      const id = newId();
      commit(stageComponent(circuit, part, id, view, at));
      select(id);
    } catch (cause) {
      setError(readableError(cause, 'Could not add the component.'));
    }
  }

  function move(id: string, point: Point, quarterTurns?: Pose['quarterTurns']) {
    const target = circuit.components.find(entry => entry.id === id);
    if (!target) return;
    const old = target.poses[view];
    const next = editPose(circuit, id, view, { ...point, quarterTurns: quarterTurns ?? old.quarterTurns });
    const wasSeated = view === 'breadboard' && circuit.attachments.some(attachment => attachment.pin.instanceId === id);
    commit(next, wasSeated ? 'Pins released. Seat them in the new holes.' : '');
  }

  function undo() {
    if (!canEdit || !history.past.length) return;
    setHistory({ past: history.past.slice(0, -1), present: history.past.at(-1)!, future: [circuit, ...history.future] });
    setInteraction({ selected: [], pending: null, focused: null });
    setError('');
    setMessage('Edit undone.');
  }

  function redo() {
    if (!canEdit || !history.future.length) return;
    setHistory({ past: [...history.past, circuit], present: history.future[0]!, future: history.future.slice(1) });
    setInteraction({ selected: [], pending: null, focused: null });
    setError('');
    setMessage('Edit redone.');
  }

  function duplicate() {
    if (!canEdit || !component) return;
    try {
      const id = newId();
      commit(copyComponent(circuit, component.id, id, view));
      select(id);
    } catch (cause) {
      setError(readableError(cause, 'Could not duplicate the component.'));
    }
  }

  function paste() {
    const copied = clipboard.current;
    if (!canEdit || !copied) return;
    const part = getPart(copied.partId, copied.partRevision);
    if (!part) return;
    try {
      const id = newId();
      const next = stageComponent(circuit, part, id, view);
      const target = next.components.at(-1)!;
      const poses = { ...target.poses,
        [view]: { ...target.poses[view], quarterTurns: copied.poses[view].quarterTurns } };
      commit({ ...next, components: [...next.components.slice(0, -1), { ...target, poses, values: { ...copied.values } }] },
        'Component pasted.');
      select(id);
    } catch (cause) {
      setError(readableError(cause, 'Could not paste the component.'));
    }
  }

  function removeSelection() {
    if (!canEdit || !selected.length) return;
    commit(selected.reduce(removeEntity, circuit), 'Removed selection.');
    setInteraction({ selected: [], focused: null, pending: null });
    if (tool === 'route') setWorkspaceTool('select');
  }

  function setWireStyle(color: string, points: Point[] = wireStyle?.points ?? []) {
    if (!selectedWire) return;
    const current = circuit.views[view];
    commit({ ...circuit, views: { ...circuit.views, [view]: {
      ...current, routes: [...current.routes.filter(route => route.connectionId !== selectedWire.id), {
        connectionId: selectedWire.id, color, points,
      }],
    } } });
  }

  function onCanvas(at: Point) {
    const point = roundPoint(at);
    if (activeTool === 'junction') {
      const id = newId();
      commit({ ...circuit, junctions: [...circuit.junctions, { id, positions: {
        breadboard: view === 'breadboard' ? point : { x: 80, y: 128 },
        schematic: view === 'schematic' ? point : { x: 80, y: 128 },
      } }] });
      select(id);
      setWorkspaceTool('wire');
    } else if (activeTool === 'route' && selectedWire) {
      setWireStyle(wireStyle?.color ?? wireColors[0], [...(wireStyle?.points ?? []), point]);
    } else if (activeTool === 'select') {
      setAnnotationPoint(point);
      setInteraction({ selected: [], focused: null });
    }
  }

  async function save() {
    if (!canEdit || !dirty || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await saveAdapter.saveRevision(makePatch(circuit), revision);
      setSaved(circuit);
      setRevision(result.revision);
      setMessage('Saved revision ' + result.revision + '.');
    } catch (cause) {
      setError(readableError(cause, 'Could not save the circuit.'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if (pane !== 'circuit') return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable]')) return;
    const key = event.key.toLowerCase();
    const command = event.ctrlKey || event.metaKey;
    if (key === 'escape') setWorkspaceTool('select');
    if (!canEdit) return;
    if (command && key === 's') { event.preventDefault(); void save(); }
    if (command && key === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
    if (command && key === 'y') { event.preventDefault(); redo(); }
    if (command && key === 'c' && component) { event.preventDefault(); clipboard.current = component; setMessage('Component copied.'); }
    if (command && key === 'v' && clipboard.current) { event.preventDefault(); paste(); }
    if (key === 'delete' && selected.length) { event.preventDefault(); removeSelection(); }
    const directions: Record<string, Point> = {
      arrowleft: { x: -gridSize, y: 0 }, arrowright: { x: gridSize, y: 0 },
      arrowup: { x: 0, y: -gridSize }, arrowdown: { x: 0, y: gridSize },
    };
    const direction = directions[key];
    if (component && direction && !target.closest('button, a')) {
      event.preventDefault();
      const point = component.poses[view];
      move(component.id, snap({ x: point.x + direction.x, y: point.y + direction.y }, height));
    }
  }

  const toolPrompt = activeTool === 'wire' || activeTool === 'seat'
    ? (pending ? 'From ' + endpointName(pending) + ' · choose destination' : activeTool === 'wire'
      ? 'Choose a pin, hole or junction to start a wire.' : 'Choose a component pin and a breadboard hole.')
    : activeTool === 'junction' ? 'Choose where to place the junction.'
      : activeTool === 'route' ? 'Click the canvas to add wire bends.' : '';
  const net = focused && analysis.netByEndpoint.get(endpointKey(focused));
  const addNote = () => {
    const current = circuit.views[view];
    commit({ ...circuit, views: { ...circuit.views, [view]: {
      ...current, annotations: [...current.annotations, { id: newId(), text: note.trim(), position: annotationPoint }],
    } } });
    setNote('');
  };

  return <section className={styles.workspace} aria-label="Electronics workspace" data-device-tier={deviceTier}
    onKeyDown={keyboard} tabIndex={0}>
    <header className={styles.header}>
      <div>
        <h1>Circuit workspace</h1>
        <p>Revision {revision} <span aria-hidden="true">·</span> {canEdit ? dirty ? 'Unsaved changes' : 'Saved' : 'View only'}</p>
      </div>
      <div className={styles.headerActions} hidden={pane !== 'circuit'}>
        {canEdit && <>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={async event => {
            const picked = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!picked) return;
            try {
              if (picked.size > maximumFileBytes) throw new Error('The circuit file exceeds 2 MiB.');
              commit(parseCircuitFile(await picked.text()).data, 'Circuit file imported.');
              setInteraction({ selected: [], pending: null, focused: null });
            } catch (cause) {
              setError(readableError(cause, 'Could not import the circuit file.'));
            }
          }} />
          <button type="button" onClick={() => file.current?.click()}>Import</button>
        </>}
        {capabilities.canExport && <button type="button" onClick={() => {
          try { download('circuit.electronics.json', serializeCircuitFile(circuit)); }
          catch (cause) { setError(readableError(cause, 'Could not export this circuit.')); }
        }}>Export</button>}
        {canEdit && <button type="button" className={styles.primary} onClick={() => void save()}
          disabled={!dirty || saving}>{saving ? 'Saving…' : 'Save circuit'}</button>}
      </div>
    </header>

    <div className={styles.segment + ' ' + styles.featureTabs} aria-label="Electronics tool">
      <button type="button" aria-pressed={pane === 'circuit'} onClick={() => setPane('circuit')}>Circuit</button>
      <button type="button" aria-pressed={pane === 'simulation'} onClick={() => setPane('simulation')}>Simulation</button>
      <button type="button" aria-pressed={pane === 'firmware'} onClick={() => { openFirmware(true); setPane('firmware'); }}>Firmware</button>
    </div>
    {pane === 'simulation' && <CircuitSimulationPanel circuit={circuit} revision={revision} analysis={analysis}
      canSimulate={capabilities.canSimulate} canExport={capabilities.canExport} />}
    {firmwareOpened && <div hidden={pane !== 'firmware'}><FirmwarePanel projectId={projectId} revision={revision}
      deviceTier={deviceTier} canEdit={canEdit} canExport={capabilities.canExport} canSimulate={capabilities.canSimulate}
      compileAdapter={compileAdapter} /></div>}
    <div className={styles.columns} hidden={pane !== 'circuit'}>
      <aside className={styles.catalogue} aria-label="Component catalogue">
        <h2>Components</h2>
        <input type="search" aria-label="Search components" placeholder="Search components" value={query}
          onChange={event => setQuery(event.currentTarget.value)} />
        <select aria-label="Component category" value={category ?? ''} onChange={event => {
          setCategory(categories.find(value => value === event.currentTarget.value));
        }}>
          <option value="">All categories</option>
          {categories.map(value => <option key={value}>{value}</option>)}
        </select>
        <div className={styles.partList}>
          {parts.map(part => <button type="button" key={part.id} className={styles.part}
            disabled={!canEdit} draggable={canEdit} onDragStart={event => {
              event.dataTransfer.setData('text/plain', part.id);
              event.dataTransfer.effectAllowed = 'copy';
            }} onClick={() => stage(part)} title={part.description}>
            <svg viewBox="-34 -27 68 54" aria-hidden="true"><PartSymbol part={part} /></svg>
            <span><strong>{part.name}</strong><small>{part.partNumber ?? 'Ideal primitive'}</small></span>
            {canEdit && <span className={styles.addIcon} aria-hidden="true">+</span>}
          </button>)}
          {!parts.length && <p className={styles.help}>No matching components.</p>}
        </div>
        {canEdit && view === 'breadboard' && <div className={styles.boardControls}>
          <h3>Breadboards</h3>
          <select aria-label="Rail layout" value={splitRails ? 'split' : 'continuous'}
            onChange={event => setSplitRails(event.currentTarget.value === 'split')}>
            <option value="split">Split rails</option><option value="continuous">Continuous rails</option>
          </select>
          <button type="button" disabled={circuit.breadboards.length >= maximumBoards} onClick={() => {
            const id = newId();
            commit({ ...circuit, breadboards: [...circuit.breadboards, {
              id, topology: splitRails ? 'split' : 'continuous', topologyRevision: '1.0.0',
            }] });
            select(id);
          }}>Add breadboard</button>
        </div>}
      </aside>

      <div className={styles.editor} role="region" aria-label="Circuit editor">
        <div className={styles.canvasHeader}>
          <div className={styles.segment} aria-label="Diagram view">
            {(['breadboard', 'schematic'] as const).map(mode => <button type="button" key={mode}
              aria-pressed={mode === view} onClick={() => {
                setWorkspaceTool('select'); setInteraction({ view: mode, focused: null });
              }}>{mode === 'breadboard' ? 'Breadboard' : 'Schematic'}</button>)}
          </div>
          <div className={styles.zoom} aria-label="Zoom">
            <button type="button" aria-label="Zoom out" disabled={zoom <= 0.65} onClick={() =>
              setInteraction(state => ({ zoom: Math.max(0.65, state.zoom - 0.15) }))}>−</button>
            <button type="button" aria-label="Reset zoom" onClick={() => setInteraction({ zoom: 1 })}>{Math.round(zoom * 100)}%</button>
            <button type="button" aria-label="Zoom in" disabled={zoom >= 2.2} onClick={() =>
              setInteraction(state => ({ zoom: Math.min(2.2, state.zoom + 0.15) }))}>+</button>
          </div>
        </div>
        <div className={styles.tools} aria-label="Editor tools">
          {canEdit && <>
            <button type="button" aria-pressed={activeTool === 'select'} onClick={() => setWorkspaceTool('select')}>Select</button>
            <button type="button" aria-pressed={activeTool === 'wire'} onClick={() => setWorkspaceTool('wire')}>Wire</button>
            {view === 'breadboard' && <button type="button" aria-pressed={activeTool === 'seat'}
              onClick={() => setWorkspaceTool('seat')}>Seat pin</button>}
            <button type="button" aria-pressed={activeTool === 'junction'}
              onClick={() => setWorkspaceTool('junction')}>Junction</button>
          </>}
          <button type="button" aria-pressed={activeTool === 'pan'} onClick={() =>
            setWorkspaceTool(activeTool === 'pan' ? 'select' : 'pan')}>Pan</button>
          {canEdit && <span className={styles.history}>
            <button type="button" disabled={!history.past.length} onClick={undo}>Undo</button>
            <button type="button" disabled={!history.future.length} onClick={redo}>Redo</button>
          </span>}
        </div>
        {toolPrompt && <div className={styles.prompt} role="status">{toolPrompt}</div>}
        <Diagram circuit={circuit} analysis={analysis} view={view} selected={selected} tool={activeTool} pending={pending}
          zoom={zoom} canEdit={canEdit} onSelect={select} onEndpoint={onEndpoint} onMove={move} onPlacePart={stage}
          onCanvas={onCanvas} />
        <div className={styles.canvasFooter}>
          <span>{circuit.components.length} {circuit.components.length === 1 ? 'part' : 'parts'} · {circuit.connections.length} {circuit.connections.length === 1 ? 'wire' : 'wires'}</span>
          {capabilities.canExport && <button type="button" onClick={() => {
            try { download('circuit.netlist.json', JSON.stringify(createNetlist(circuit, analysis), null, 2) + '\n'); }
            catch (cause) { setError(readableError(cause, 'Could not export the netlist.')); }
          }}>Download netlist</button>}
        </div>
      </div>

      <aside className={styles.properties} aria-label="Circuit inspector">
        <div className={styles.segment} aria-label="Inspector view">
          <button type="button" aria-pressed={inspector === 'properties'} onClick={() => setInteraction({ inspector: 'properties' })}>Inspector</button>
          <button type="button" aria-pressed={inspector === 'checks'} onClick={() => setInteraction({ inspector: 'checks' })}>
            Checks <span className={styles.count}>{diagnostics.length}</span>
          </button>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {message && <p className={styles.notice} role="status">{message}</p>}
        {inspector === 'checks' ? <div className={styles.checks}>
          <h2>Electrical checks</h2>
          {diagnostics.length ? <ul>{diagnostics.map((issue, index) =>
            <li key={issue.code + '-' + index} data-severity={issue.severity}>
              <strong>{issue.severity === 'error' ? 'Error' : 'Warning'}</strong> {issue.message}
              {issue.entityIds.length > 0 && <button type="button" onClick={() => select(issue.entityIds[0]!)}>Inspect</button>}
            </li>)}</ul> : <p className={styles.help}>No issues found by the static checks.</p>}
        </div> : <>
          {component && definition && <div className={styles.selection}>
            <small>{component.reference}</small>
            <h2>{definition.name}</h2>
            <p>{definition.description}</p>
            {definition.datasheet && <a href={definition.datasheet} target="_blank" rel="noreferrer">Manufacturer datasheet</a>}
            {Object.entries(definition.parameters).map(([name, parameter]) =>
              <form key={component.id + name + component.values[name]} onSubmit={event => {
                event.preventDefault();
                const value = Number(new FormData(event.currentTarget).get('value'));
                commit({ ...circuit, components: circuit.components.map(entry => entry.id === component.id
                  ? { ...entry, values: { ...entry.values, [name]: value } } : entry) });
              }}>
                <label>{parameter.label} ({parameter.unit})
                  <input type="number" name="value" step="any" min="0" required aria-label={parameter.label}
                    readOnly={!canEdit} defaultValue={component.values[name]} />
                </label>
                {canEdit && <button type="submit">Apply value</button>}
              </form>)}
            {canEdit && <>
              <div className={styles.actionGroup}>
                <button type="button" onClick={() => move(component.id, component.poses[view],
                  ((component.poses[view].quarterTurns + 1) % 4) as Pose['quarterTurns'])}>Rotate</button>
                <button type="button" onClick={duplicate}>Duplicate</button>
              </div>
              <div className={styles.nudge} aria-label="Move component">
                {([{ name: 'left', mark: '←', x: -1, y: 0 }, { name: 'up', mark: '↑', x: 0, y: -1 },
                  { name: 'down', mark: '↓', x: 0, y: 1 }, { name: 'right', mark: '→', x: 1, y: 0 }]).map(direction =>
                  <button type="button" key={direction.name} aria-label={'Move ' + direction.name} onClick={() => {
                    const { x, y } = component.poses[view];
                    move(component.id, snap({ x: x + gridSize * direction.x, y: y + gridSize * direction.y }, height));
                  }}>{direction.mark}</button>)}
              </div>
              {view === 'breadboard' && circuit.attachments.some(item => item.pin.instanceId === component.id) &&
                <button type="button" onClick={() => commit({
                  ...circuit, attachments: circuit.attachments.filter(item => item.pin.instanceId !== component.id),
                }, 'Pins released.')}>Release pins</button>}
            </>}
          </div>}
          {selectedWire && canEdit && <div className={styles.selection}>
            <h2>Wire</h2>
            <p>{selectedWire.ends.map(endpointName).join(' → ')}</p>
            <div className={styles.swatches} aria-label="Wire color">{wireColors.map((color, index) =>
              <button type="button" key={color} aria-label={['Teal', 'Coral', 'Gold', 'Blue', 'Violet'][index]}
                aria-pressed={(wireStyle?.color ?? wireColors[0]) === color}
                style={{ backgroundColor: color }} onClick={() => setWireStyle(color)} />)}</div>
            <div className={styles.actionGroup}>
              <button type="button" aria-pressed={activeTool === 'route'}
                onClick={() => setWorkspaceTool(activeTool === 'route' ? 'select' : 'route')}>Route bends</button>
              {!!wireStyle?.points.length && <button type="button" onClick={() => setWireStyle(wireStyle.color, [])}>Reset bends</button>}
            </div>
          </div>}
          {canEdit && selected.length > 0 && <button type="button" className={styles.remove}
            onClick={removeSelection}>{selected.length === 1 ? 'Delete selected' : 'Delete ' + selected.length + ' selected'}</button>}
          {(canEdit || focused) && <div className={styles.endpointTools}>
            <label>Endpoint
              <select value="" aria-label="Choose endpoint" onChange={event => {
                const option = endpointOptions.find(entry => endpointKey(entry.endpoint) === event.currentTarget.value);
                if (option) onEndpoint(option.endpoint);
              }}>
                <option value="" disabled>Choose an endpoint</option>
                {endpointOptions.map(option => <option key={endpointKey(option.endpoint)}
                  value={endpointKey(option.endpoint)}>{option.name}</option>)}
              </select>
            </label>
            {focused && <>
              <p>{endpointName(focused)}{net?.aliases.length ? ' · ' + net.aliases.join(', ') : ''}</p>
              {canEdit && <form onSubmit={event => {
                event.preventDefault();
                if (!label.trim()) return;
                commit({ ...circuit, netLabels: [...circuit.netLabels, { id: newId(), endpoint: focused, name: label.trim() }] });
                setLabel('');
              }}>
                <label>Net label<input value={label} maxLength={32}
                  placeholder="e.g. VCC" onChange={event => setLabel(event.currentTarget.value)} /></label>
                <button type="submit" disabled={!label.trim()}>Add label</button>
              </form>}
            </>}
          </div>}
          <div className={styles.objects}>
            <h2>Objects</h2>
            {circuit.components.map(entry => <button type="button" key={entry.id}
              aria-pressed={selected.includes(entry.id)} onClick={event => select(entry.id, event.shiftKey)}>
              {entry.reference} · {getPart(entry.partId, entry.partRevision)?.name}</button>)}
            {circuit.breadboards.map((board, index) => <button type="button" key={board.id}
              aria-pressed={selected.includes(board.id)} onClick={event => select(board.id, event.shiftKey)}>
              Board {index + 1} · {board.topology}</button>)}
            {circuit.connections.map((wire, index) => <button type="button" key={wire.id}
              aria-pressed={selected.includes(wire.id)} onClick={event => select(wire.id, event.shiftKey)}>Wire {index + 1}</button>)}
            {circuit.junctions.map((junction, index) => <button type="button" key={junction.id}
              aria-pressed={selected.includes(junction.id)} onClick={event => select(junction.id, event.shiftKey)}>Junction {index + 1}</button>)}
            {circuit.netLabels.map(entry => <button type="button" key={entry.id}
              aria-pressed={selected.includes(entry.id)} onClick={event => select(entry.id, event.shiftKey)}>Label · {entry.name}</button>)}
            {circuit.views[view].annotations.map(annotation => <button type="button" key={annotation.id}
              aria-pressed={selected.includes(annotation.id)} onClick={event => select(annotation.id, event.shiftKey)}>
              Note · {annotation.text}</button>)}
          </div>
          {canEdit && <form className={styles.annotationForm} onSubmit={event => {
            event.preventDefault();
            if (note.trim()) addNote();
          }}>
            <label>Annotation<input value={note} maxLength={120} placeholder="Add a note"
              onChange={event => setNote(event.currentTarget.value)} /></label>
            <button type="submit" disabled={!note.trim()}>Place note</button>
            <p className={styles.help}>Select a spot on the canvas to position a note.</p>
          </form>}
        </>}
      </aside>
    </div>
  </section>;
}
