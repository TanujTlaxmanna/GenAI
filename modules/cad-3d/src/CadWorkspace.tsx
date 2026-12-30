'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Euler, Quaternion } from 'three';
import type { BooleanOperation, MeshData, Primitive, Transform, Vec3 } from '@engineering-platform/geometry-engine';
import type { Pose } from '@engineering-platform/physics-engine';
import { AdvancedTools } from './advanced-tools';
import type { CadAIAdapter } from './ai-proposal';
import type { ExportFormat, ImportFormat } from './mesh-files';
import { Viewport } from './Viewport';
import { connectEngine } from './engine';
import {
  emptySection, newBoolean, newPrimitive, primitiveNames, profileSchema, readSection, removeFeature, revisionPatch, roots,
  type CadData, type CadFeature, type CadSection,
} from './document';
import './workspace.css';

type WorkspaceProps = {
  projectId?: string;
  aiAdapter?: CadAIAdapter;
  initialSectionData?: unknown;
  revision: number;
  accessRole: 'owner' | 'editor' | 'viewer';
  capabilities: { canEdit: boolean; canSimulate: boolean; hasWebGL2: boolean; canExport?: boolean; canUseAI?: boolean };
  saveAdapter?: { saveRevision: (patch: unknown, expectedRevision: number) => Promise<{ revision: number }> };
  onDirtyChange?: (dirty: boolean) => void;
  onDiagnostics?: (diagnostics: { message: string }[]) => void;
  fileControls?: boolean;
};

const shapes = primitiveNames;
const operations: BooleanOperation[] = ['union', 'subtract', 'intersect'];
const degrees = 180 / Math.PI;
const gridStep = 5;
const asMessage = (error: unknown) => error instanceof Error ? error.message : 'Unexpected workspace error.';

function Field({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const formatted = String(Number(value.toFixed(4)));
  const [draft, setDraft] = useState(formatted);
  useEffect(() => setDraft(formatted), [formatted]);
  return <label className="cad-field">{label}
    <input aria-label={label} type="number" step="any" value={draft} onChange={event => setDraft(event.target.value)}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      onBlur={() => {
        const number = Number(draft);
        if (draft.trim() && Number.isFinite(number) && draft !== formatted) onChange(number);
        setDraft(formatted);
      }} />
  </label>;
}

function VectorFields({ label, value, onChange }: { label: string; value: Vec3; onChange: (value: Vec3) => void }) {
  return <div className="cad-vector">{['X', 'Y', 'Z'].map((axis, index) => (
    <Field key={axis} label={`${label} ${axis}`} value={value[index]} onChange={next => {
      const result: Vec3 = [...value];
      result[index] = next;
      onChange(result);
    }} />
  ))}</div>;
}

function ProfileField({ points, onChange }: { points: [number, number][]; onChange: (points: [number, number][]) => void }) {
  const [text, setText] = useState(JSON.stringify(points));
  const [error, setError] = useState(false);
  useEffect(() => setText(JSON.stringify(points)), [points]);
  return <div className="cad-actions"><label className="cad-field">Profile points<textarea rows={2} maxLength={4096}
    value={text} onChange={event => { setText(event.target.value); setError(false); }} /></label>
    <button type="button" onClick={() => {
      try { onChange(profileSchema.parse(JSON.parse(text))); setError(false); }
      catch { setError(true); }
    }}>Update profile</button>
    {error && <p role="alert">Enter at least three valid coordinate pairs.</p>}
  </div>;
}

export function CadWorkspace(props: WorkspaceProps) {
  const initial = useMemo(() => {
    try {
      return { section: props.initialSectionData === undefined ? emptySection : readSection(props.initialSectionData), error: '' };
    } catch (error) { return { section: emptySection, error: asMessage(error) }; }
  }, [props.initialSectionData]);
  // The host remounts with a new project or restored revision.
  const [section, setSection] = useState(initial.section);
  const [saved, setSaved] = useState(initial.section);
  const [revision, setRevision] = useState(props.revision);
  const [meshes, setMeshes] = useState<MeshData[]>([]);
  const [proposal, setProposal] = useState<{ section: CadSection; meshes: MeshData[]; source: string; details: string[]; ids: string[] }>();
  const [selected, setSelected] = useState<string[]>([]);
  const [projection, setProjection] = useState<'perspective' | 'orthographic'>('perspective');
  const [mode, setMode] = useState<'translate' | 'rotate' | 'scale'>('translate');
  const [workplane, setWorkplane] = useState<'XY' | 'XZ' | 'YZ'>('XY');
  const [snap, setSnap] = useState(false);
  const [message, setMessage] = useState(initial.error);
  const [undo, setUndo] = useState<CadSection[]>([]);
  const [redo, setRedo] = useState<CadSection[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [frame, setFrame] = useState<{ tick: number; poses: Pose[] }>();
  const [running, setRunning] = useState(false);
  const engine = useRef<ReturnType<typeof connectEngine> | undefined>(undefined);
  const editInFlight = useRef(false);
  const saveInFlight = useRef(false);
  const stepInFlight = useRef(false);
  const session = useRef(0);
  const dirty = section !== saved;
  const features = useMemo(() => roots(section.data), [section]);
  const active = selected.length === 1 ? features.find(feature => feature.id === selected[0]) : undefined;
  const editable = !initial.error && props.accessRole !== 'viewer' && props.capabilities.canEdit && !frame && !running;

  useEffect(() => {
    let canceled = false;
    const worker = connectEngine();
    engine.current = worker;
    setReady(true);
    if (initial.section.data.features.length) {
      editInFlight.current = true;
      setBusy(true);
      worker.send({ kind: 'geometry', section: initial.section }).then(reply => {
        if (!canceled && reply.kind === 'geometry') setMeshes(reply.meshes);
      }).catch(error => {
        if (!canceled) setMessage(asMessage(error));
      }).finally(() => {
        if (!canceled) { editInFlight.current = false; setBusy(false); }
      });
    }
    return () => { canceled = true; if (engine.current === worker) engine.current = undefined; worker.dispose(); };
  }, [initial]);
  const liveWorkspace = useRef({ section, editable, proposal });
  useEffect(() => { liveWorkspace.current = { section, editable, proposal }; }, [section, editable, proposal]);
  useEffect(() => { props.onDirtyChange?.(dirty); }, [dirty, props.onDirtyChange]);
  useEffect(() => { if (message) props.onDiagnostics?.([{ message }]); }, [message, props.onDiagnostics]);

  function select(id: string | undefined, additive = false) {
    setSelected(before => !id ? [] : !additive ? [id] : before.includes(id)
      ? before.filter(value => value !== id) : [...before, id]);
  }

  async function evaluate(candidate: CadSection, nextSelected: string[], history: 'edit' | 'undo' | 'redo') {
    if (!editable || proposal || editInFlight.current || stepInFlight.current || !engine.current) return;
    editInFlight.current = true;
    setBusy(true);
    setMessage('');
    try {
      const valid = readSection(candidate);
      const result = await engine.current.send({ kind: 'geometry', section: valid });
      if (result.kind !== 'geometry') throw new Error('Geometry response was invalid.');
      if (history === 'edit') {
        setUndo(previous => [...previous.slice(-49), section]);
        setRedo([]);
      } else if (history === 'undo') {
        setUndo(previous => previous.slice(0, -1));
        setRedo(previous => [...previous, section]);
      } else {
        setRedo(previous => previous.slice(0, -1));
        setUndo(previous => [...previous, section]);
      }
      setSection(candidate === undo.at(-1) || candidate === redo.at(-1) ? candidate : valid);
      setMeshes(result.meshes);
      setSelected(nextSelected.filter(id => result.meshes.some(mesh => mesh.id === id)));
    } catch (error) {
      setMessage(asMessage(error));
    } finally {
      editInFlight.current = false;
      setBusy(false);
    }
  }

  function edit(data: CadData, selection = selected) {
    void evaluate({ ...section, data }, selection, 'edit');
  }

  function update(id: string, change: (feature: CadFeature) => CadFeature) {
    edit({ ...section.data, features: section.data.features.map(feature => feature.id === id ? change(feature) : feature) });
  }

  function applyTransform(id: string, transform: Transform) {
    update(id, feature => ({ ...feature, transform }));
  }

  function add(shape: Primitive) {
    const feature = newPrimitive(shape, section.data.features.length);
    const [x, y, z] = feature.transform.position;
    if (workplane === 'XZ') {
      feature.transform = { ...feature.transform, position: [x, -z, y],
        rotation: new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0)).toArray() };
    } else if (workplane === 'YZ') {
      feature.transform = { ...feature.transform, position: [z, y, -x],
        rotation: new Quaternion().setFromEuler(new Euler(0, Math.PI / 2, 0)).toArray() };
    }
    edit({ ...section.data, features: [...section.data.features, feature] }, [feature.id]);
  }

  function combine(operation: BooleanOperation) {
    if (selected.length !== 2) return;
    const feature = newBoolean(operation, [selected[0], selected[1]]);
    edit({ ...section.data, features: [...section.data.features, feature] }, [feature.id]);
  }

  async function save() {
    if (!props.saveAdapter || !editable || !dirty || saveInFlight.current) return;
    saveInFlight.current = true;
    setSaving(true);
    setMessage('');
    try {
      const result = await props.saveAdapter.saveRevision(revisionPatch(section), revision);
      setSaved(section);
      setRevision(result.revision);
    } catch (error) {
      setMessage(`Save failed. Your edits are still in the workspace. ${asMessage(error)}`);
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  }

  async function step(count: number) {
    const worker = engine.current;
    if (stepInFlight.current || !worker || editInFlight.current) return;
    stepInFlight.current = true;
    const generation = session.current;
    try {
      if (!frame) {
        const result = await worker.send({ kind: 'initialize', section });
        if (result.kind !== 'frame') throw new Error('Simulation initialization failed.');
        if (generation === session.current) setFrame(result.frame);
      }
      if (generation !== session.current) return;
      const result = await worker.send({ kind: 'step', count });
      if (result.kind === 'frame' && generation === session.current) setFrame(result.frame);
    } catch (error) {
      if (generation === session.current) { setRunning(false); setMessage(asMessage(error)); }
    } finally {
      stepInFlight.current = false;
    }
  }

  const runRef = useRef(step);
  useEffect(() => { runRef.current = step; });
  useEffect(() => {
    if (!running) return;
    let time = performance.now();
    let carry = 0;
    const clock = setInterval(() => {
      const now = performance.now();
      carry = Math.min(8, carry + (now - time) * 0.12);
      time = now;
      const count = Math.floor(carry);
      if (count && !stepInFlight.current) {
        carry -= count;
        void runRef.current(count);
      }
    }, 16);
    return () => clearInterval(clock);
  }, [running]);

  function reset() {
    ++session.current;
    setRunning(false);
    setFrame(undefined);
    setMessage('');
    void engine.current?.send({ kind: 'reset' }).catch(error => setMessage(asMessage(error)));
  }

  function downloadFile(data: string | ArrayBuffer, name: string) {
    const url = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function importFile(file: File, units: 'mm' | 'in' | 'm') {
    if (!engine.current || !editable || proposal || editInFlight.current || stepInFlight.current) return;
    const format = file.name.split('.').at(-1)?.toLowerCase() as ImportFormat;
    if (!['stl', 'obj', 'glb', 'gltf', 'svg', '3mf'].includes(format)) throw new Error('Choose an STL, OBJ, GLB, glTF, 3MF or SVG polygon file.');
    if (file.size > 512 * 1024) throw new Error('The import exceeds 512 KiB.');
    editInFlight.current = true;
    setBusy(true);
    let feature: CadFeature;
    try {
      const reply = await engine.current.send({ kind: 'import', bytes: await file.arrayBuffer(), format, units,
        name: file.name.slice(0, -(format.length + 1)).trim().slice(0, 80) || 'Imported geometry' });
      if (reply.kind !== 'import') throw new Error('Invalid import result.');
      feature = reply.feature;
    } finally { editInFlight.current = false; setBusy(false); }
    await evaluate({ ...section, data: { ...section.data, features: [...section.data.features, feature] } }, [feature.id], 'edit');
  }

  async function exportFile(format: ExportFormat) {
    if (!engine.current) throw new Error('Wait for the geometry worker.');
    const reply = await engine.current.send({ kind: 'manufacturing', section, format });
    if (reply.kind !== 'export') throw new Error('Invalid export result.');
    downloadFile(reply.file, 'engineering-model.' + format);
  }

  async function inspect() {
    if (!engine.current) throw new Error('Wait for the geometry worker.');
    const reply = await engine.current.send({ kind: 'manufacturing', section, format: 'inspect' });
    if (reply.kind !== 'inspection') throw new Error('Invalid inspection result.');
    return reply.report;
  }

  async function previewProgram(program: unknown, source: string, details: string[] = []) {
    const worker = engine.current;
    const live = liveWorkspace.current;
    if (live.section !== section || !live.editable || live.proposal) throw new Error('The active workspace changed. Request a new preview.');
    if (!worker || editInFlight.current || stepInFlight.current) throw new Error('Wait for the active CAD operation before previewing.');
    editInFlight.current = true;
    setBusy(true);
    setMessage('');
    try {
      const compiled = await worker.send({ kind: 'program', program, limit: Math.min(48, 64 - section.data.features.length) });
      if (compiled.kind !== 'program' || !compiled.instructions.length) throw new Error('The program did not generate any shapes.');
      const additions = compiled.instructions.map(({ shape, position, degrees: angles, scale, color, size }, index) => {
        const rotation = new Quaternion().setFromEuler(new Euler(...angles.map(angle => angle / degrees) as Vec3)).toArray();
        return { ...newPrimitive(shape, section.data.features.length + index), size, color, transform: { position, rotation, scale } };
      });
      const candidate = readSection({ ...section, data: { ...section.data, features: [...section.data.features, ...additions] } });
      const evaluated = await worker.send({ kind: 'geometry', section: candidate });
      if (evaluated.kind !== 'geometry') throw new Error('The proposal geometry could not be evaluated.');
      setProposal({ section: candidate, meshes: evaluated.meshes, source, details, ids: additions.map(item => item.id) });
    } finally { editInFlight.current = false; setBusy(false); }
  }

  function applyProposal() {
    if (!proposal || !editable || editInFlight.current) return;
    setUndo(previous => [...previous.slice(-49), section]);
    setRedo([]);
    setSection(proposal.section);
    setMeshes(proposal.meshes);
    setSelected(proposal.ids);
    setProposal(undefined);
  }

  async function load(file: File) {
    try {
      if (file.size > 256 * 1024) throw new Error('The CAD section exceeds 256 KiB.');
      await evaluate(readSection(JSON.parse(await file.text())), [], 'edit');
    } catch (error) { setMessage(asMessage(error)); }
  }

  const controlsDisabled = !ready || !editable || busy || !!proposal;
  const canSimulate = ready && !initial.error && props.capabilities.canSimulate && features.length > 0 && !busy && !proposal;
  const activePose = frame?.poses.find(pose => pose.id === active?.id);
  let inspector: ReactNode;
  if (active) {
    const { transform, body } = active;
    const angle = new Euler().setFromQuaternion(new Quaternion(...transform.rotation));
    inspector = <fieldset disabled={controlsDisabled} style={{ border: 0, padding: 0, margin: 0 }}>
      <legend>{active.name}</legend>
      <VectorFields label="Position" value={transform.position} onChange={value => applyTransform(active.id, {
        ...transform, position: snap ? value.map(item => Math.round(item / gridStep) * gridStep) as Vec3 : value,
      })} />
      <VectorFields label="Rotation" value={[angle.x * degrees, angle.y * degrees, angle.z * degrees]} onChange={([x, y, z]) => {
        const rotation = new Quaternion().setFromEuler(new Euler(x / degrees, y / degrees, z / degrees)).toArray();
        applyTransform(active.id, { ...transform, rotation });
      }} />
      <VectorFields label="Scale" value={transform.scale} onChange={scale => applyTransform(active.id, { ...transform, scale })} />
      {active.kind === 'primitive' && <VectorFields label="Size" value={active.size}
        onChange={size => update(active.id, feature => ({ ...feature, size }))} />}
      {active.kind === 'extrude' && <Field label="Extrusion height (mm)" value={active.height}
        onChange={height => update(active.id, feature => ({ ...feature, height }))} />}
      {active.kind === 'revolve' && <Field label="Revolve sweep (degrees)" value={active.degrees}
        onChange={degrees => update(active.id, feature => ({ ...feature, degrees }))} />}
      {(active.kind === 'extrude' || active.kind === 'revolve') && <ProfileField key={active.id} points={active.profile}
        onChange={profile => update(active.id, feature => ({ ...feature, profile }))} />}
      {active.kind === 'pattern' && <div className="cad-vector">
        <Field label="Pattern count" value={active.count} onChange={count => update(active.id, feature => ({ ...feature, count }))} />
        <Field label="Pattern step" value={active.spacing} onChange={spacing => update(active.id, feature => ({ ...feature, spacing }))} />
      </div>}
      <label className="cad-field">Object color<input type="color" value={active.color ?? '#7165ff'}
        onChange={event => update(active.id, feature => ({ ...feature, color: event.target.value }))} /></label>
      <label><input type="checkbox" checked={body.fixed}
        onChange={event => update(active.id, feature => ({ ...feature, body: { ...body, fixed: event.target.checked } }))} /> Fixed body</label>
      <div className="cad-vector">
        {(['massKg', 'friction', 'restitution'] as const).map((key, i) => (
          <Field key={key} label={['Mass (kg)', 'Friction', 'Restitution'][i]} value={body[key]}
            onChange={value => update(active.id, feature => ({ ...feature, body: { ...body, [key]: value } }))} />
        ))}
      </div>
      <button onClick={() => edit(removeFeature(section.data, active.id), [])}>Remove</button>
    </fieldset>;
  }

  return <div className="cad-workspace">
    <header className="cad-top">
      <h1>3D workspace</h1>
      <div className="cad-actions">
        <button disabled={controlsDisabled || !undo.length} onClick={() => void evaluate(undo.at(-1)!, [], 'undo')}>Undo</button>
        <button disabled={controlsDisabled || !redo.length} onClick={() => void evaluate(redo.at(-1)!, [], 'redo')}>Redo</button>
        {props.saveAdapter && <button className="cad-primary" disabled={controlsDisabled || !dirty || saving}
          onClick={() => void save()}>{saving ? 'Saving…' : 'Save project'}</button>}
        {props.fileControls && <button disabled={!!initial.error} onClick={() => downloadFile(JSON.stringify(section, null, 2), 'cad-section.json')}>Download CAD section</button>}
      </div>
    </header>
    {message && <p className="cad-feedback" role="alert">{message}</p>}
    {proposal && <div className="cad-proposal" role="region" aria-label="Model proposal">
      <strong>{proposal.source} preview · {proposal.ids.length} new shapes</strong>
      {proposal.details.length > 0 && <ul>{proposal.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>}
      <div className="cad-actions">
        <button type="button" onClick={applyProposal} disabled={!editable}>Apply preview</button>
        <button type="button" onClick={() => setProposal(undefined)}>Discard preview</button>
      </div>
    </div>}
    <div className="cad-layout">
      <div className="cad-stage">
        <div className="cad-toolbar">
          <select aria-label="Camera projection" value={projection}
            onChange={event => setProjection(event.target.value === 'perspective' ? 'perspective' : 'orthographic')}>
            <option value="perspective">Perspective</option><option value="orthographic">Orthographic</option>
          </select>
          {(['translate', 'rotate', 'scale'] as const).map((value, i) => <button key={value} disabled={controlsDisabled}
            aria-pressed={mode === value} onClick={() => setMode(value)}>{['Move', 'Rotate', 'Scale'][i]}</button>)}
          <select aria-label="Workplane" value={workplane}
            onChange={event => setWorkplane(event.target.value as typeof workplane)}>
            <option value="XY">XY plane</option><option value="XZ">XZ plane</option><option value="YZ">YZ plane</option>
          </select>
          <label><input type="checkbox" checked={snap} onChange={event => setSnap(event.target.checked)} /> Snap</label>
        </div>
        {props.capabilities.hasWebGL2
          ? <Viewport features={proposal ? roots(proposal.section.data) : features} meshes={proposal?.meshes ?? meshes} selected={proposal?.ids ?? selected} poses={frame?.poses} projection={projection} workplane={workplane}
              mode={mode} snap={snap} editable={!controlsDisabled} onSelect={select} onTransform={applyTransform} onError={setMessage} />
          : <p className="cad-help">WebGL2 is unavailable. Use the object list and numeric controls.</p>}
        <p className="cad-help">{workplane} workplane · Z up · mm · Drag to orbit, right-drag to pan, scroll or pinch to zoom.</p>
      </div>
      <aside className="cad-panel" aria-label="CAD controls">
        <section>
          <h2>Add shape</h2>
          <div className="cad-actions">{shapes.map(shape => <button disabled={controlsDisabled} key={shape}
            onClick={() => add(shape)}>{shape[0].toUpperCase() + shape.slice(1)}</button>)}</div>
          {props.fileControls && <p className="cad-muted"><label>Open CAD section
            <input type="file" accept="application/json,.json" disabled={controlsDisabled} onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void load(file);
            }} /></label></p>}
        </section>
        <section>
          <h2>Objects</h2>
          <p className="cad-muted">{busy ? 'Evaluating geometry…' : features.length ? 'Select two objects for a Boolean.' : 'Add a shape to begin.'}</p>
          <ul className="cad-object-list">{features.map(feature => <li key={feature.id}><label>
            <input type="checkbox" checked={selected.includes(feature.id)} onChange={() => select(feature.id, true)} />{feature.name}
          </label></li>)}</ul>
          {selected.length === 2 && <p className="cad-muted">Subtract order: {selected.map(id => features.find(item => item.id === id)?.name).join(' → ')}</p>}
          <div className="cad-actions">{operations.map(operation => <button key={operation}
            disabled={controlsDisabled || selected.length !== 2} onClick={() => combine(operation)}>{operation}</button>)}</div>
        </section>
        {active && <section><h2>Inspector</h2>{inspector}</section>}
        <section>
          <h2>Rigid-body simulation</h2>
          <p className="cad-muted">Gravity and XY floor contact for primitive bodies. Results are a temporary preview.</p>
          <div className="cad-actions">
            <button disabled={!canSimulate} onClick={() => { setMessage(''); setRunning(!running); }}>{running ? 'Pause' : frame ? 'Resume' : 'Run'}</button>
            <button disabled={!canSimulate || running} onClick={() => { setMessage(''); void step(1); }}>Step</button>
            <button disabled={!frame && !running} onClick={reset}>Reset</button>
          </div>
          <p className="cad-muted">{frame ? `Tick ${frame.tick} · ${(frame.tick / 120).toFixed(3)} s` : 'Ready'}</p>
          {activePose && <p className="cad-muted">Z {activePose.position[2].toFixed(2)} mm · vertical velocity {activePose.velocity[2].toFixed(3)} m/s</p>}
        </section>
      </aside>
    </div>
    <AdvancedTools data={section.data} features={features} selected={selected} disabled={controlsDisabled}
      exportAllowed={editable && !proposal && (props.capabilities.canExport ?? true)}
      edit={edit} preview={previewProgram} importFile={importFile} inspect={inspect} exportFile={exportFile} download={downloadFile}
      requestContext={{ projectId: props.projectId, revision }}
      aiAdapter={props.capabilities.canUseAI ? props.aiAdapter : undefined} />
  </div>;
}
