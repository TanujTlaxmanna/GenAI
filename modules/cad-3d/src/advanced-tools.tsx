'use client';

import { useState } from 'react';
import type { JointInput } from '@engineering-platform/physics-engine';
import type { Vec3 } from '@engineering-platform/geometry-engine';
import { Codeblocks } from './Codeblocks';
import { addJoint, featureProperties, newProfile, profileSchema, type CadData, type CadFeature } from './document';
import type { ExportFormat } from './mesh-files';
import { encodeSvgOutline } from './print-formats';

import { requestCadProposal, type CadAIAdapter } from './ai-proposal';

type Props = {
  data: CadData; features: CadFeature[]; selected: string[]; disabled: boolean; exportAllowed: boolean;
  edit(data: CadData, selected?: string[]): void;
  preview(program: unknown, source: string, details?: string[]): Promise<void>;
  importFile(file: File, units: 'mm' | 'in' | 'm'): Promise<void>;
  exportFile(format: ExportFormat): Promise<void>;
  inspect(): Promise<{ dimensions: number[]; triangleCount: number; volume: number }>;
  download(data: string, name: string): void;
  aiAdapter?: CadAIAdapter;
  requestContext: { projectId?: string; revision: number };
};

const seedProfiles = {
  extrude: '[[-12,-8],[12,-8],[12,8],[-12,8]]',
  revolve: '[[5,-8],[12,-8],[12,8],[5,8]]',
};
const jointKinds: JointInput['kind'][] = ['fixed', 'ball', 'hinge', 'slider', 'spring', 'motor'];

export function AdvancedTools(props: Props) {
  const [profileKind, setProfileKind] = useState<'extrude' | 'revolve'>('extrude');
  const [profileText, setProfileText] = useState(seedProfiles.extrude);
  const [amount, setAmount] = useState('8');
  const [pattern, setPattern] = useState<'linear' | 'circular'>('linear');
  const [count, setCount] = useState('3');
  const [spacing, setSpacing] = useState('25');
  const [axis, setAxis] = useState<'x' | 'y' | 'z'>('z');
  const [joint, setJoint] = useState<JointInput['kind']>('fixed');
  const [parameter, setParameter] = useState('20');
  const [units, setUnits] = useState<'mm' | 'in' | 'm'>('mm');
  const [prompt, setPrompt] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [inspection, setInspection] = useState<{ data: CadData; text: string }>();
  const selected = props.selected.flatMap(id => props.features.filter(feature => feature.id === id));

  function append(feature: CadFeature) {
    props.edit({ ...props.data, features: [...props.data.features, feature] }, [feature.id]);
  }
  async function action(run: () => void | Promise<void>) {
    setError('');
    setPending(true);
    try { await run(); }
    catch (error) { setError(error instanceof Error ? error.message : 'The operation failed.'); }
    finally { setPending(false); }
  }
  function createJoint() {
    if (selected.length !== 2 || selected.some(feature => feature.kind !== 'primitive' || feature.shape === 'torus')) {
      throw new Error('Select two supported primitive bodies.');
    }
    const [a, b] = selected;
    if (a.body.fixed && b.body.fixed) throw new Error('At least one joint body must be dynamic.');
    const anchor = a.transform.position.map((value, i) => (value + b.transform.position[i]) / 2) as Vec3;
    const base = { id: crypto.randomUUID(), bodies: [a.id, b.id] as [string, string], anchor };
    const value = Number(parameter);
    let next: JointInput;
    switch (joint) {
      case 'hinge': next = { ...base, kind: joint, axis }; break;
      case 'slider': next = { ...base, kind: joint, axis, travelMm: value }; break;
      case 'spring': next = { ...base, kind: joint, lengthMm: value, stiffness: 15, damping: .5 }; break;
      case 'motor': next = { ...base, kind: joint, axis, rpm: value }; break;
      default: next = { ...base, kind: joint };
    }
    props.edit(addJoint(props.data, next));
  }
  async function aiProposal() {
    if (!props.aiAdapter) return;
    const { program, details } = await requestCadProposal(props.aiAdapter, prompt, props.requestContext, props.features);
    await props.preview(program, 'AI proposal', details);
  }

  const disabled = props.disabled || pending;
  return <section className="cad-advanced" aria-label="Advanced CAD tools">
    {error && <p className="cad-feedback" role="alert">{error}</p>}
    <details>
      <summary>Parametric modeling</summary>
      <fieldset disabled={disabled} className="cad-advanced-panel">
        <label className="cad-field">Profile operation<select value={profileKind} onChange={event => {
          const next = event.target.value as typeof profileKind;
          setProfileKind(next); setProfileText(seedProfiles[next]); setAmount(next === 'extrude' ? '8' : '360');
        }}>
          <option value="extrude">Extrude profile</option><option value="revolve">Revolve profile</option>
        </select></label>
        <label className="cad-field">{profileKind === 'extrude' ? 'Profile XY points (mm)' : 'Profile radius and Z points (mm)'}
          <textarea rows={3} maxLength={4096} value={profileText} onChange={event => setProfileText(event.target.value)} /></label>
        <label className="cad-field">{profileKind === 'extrude' ? 'Height (mm)' : 'Sweep (degrees)'}
          <input type="number" value={amount} onChange={event => setAmount(event.target.value)} /></label>
        <button type="button" onClick={() => void action(() => append(newProfile(profileKind, profileSchema.parse(JSON.parse(profileText)), Number(amount))))}>Add profile solid</button>
        <label className="cad-field">Pattern<select value={pattern} onChange={event => {
          const value = event.target.value as typeof pattern;
          setPattern(value); setSpacing(value === 'linear' ? '25' : '90');
        }}><option value="linear">Linear along X</option><option value="circular">Circular around Z</option></select></label>
        <div className="cad-vector">
          <label className="cad-field">Count<input type="number" min={2} max={12} value={count} onChange={event => setCount(event.target.value)} /></label>
          <label className="cad-field">Step ({pattern === 'linear' ? 'mm' : 'degrees'})<input type="number" value={spacing} onChange={event => setSpacing(event.target.value)} /></label>
        </div>
        <div className="cad-actions">
          <button type="button" disabled={selected.length !== 1} onClick={() => append({
            ...featureProperties(pattern === 'linear' ? 'Linear pattern' : 'Circular pattern'),
            kind: 'pattern', source: selected[0].id, distribution: pattern, count: Number(count), spacing: Number(spacing),
          })}>Pattern selection</button>
          <button type="button" disabled={selected.length !== 1} onClick={() => append({
            ...featureProperties('Mirror X'), kind: 'mirror', source: selected[0].id, axis: 0,
          })}>Mirror across YZ</button>
          <button type="button" disabled={selected.length !== 2} onClick={() => {
            const [reference, target] = selected;
            props.edit({ ...props.data, features: props.data.features.map(feature => feature.id === target.id
              ? { ...feature, transform: { ...feature.transform,
                position: [reference.transform.position[0], feature.transform.position[1], feature.transform.position[2]] } }
              : feature) });
          }}>Align X positions</button>
        </div>
      </fieldset>
    </details>
    <details><summary>3D Codeblocks</summary><fieldset disabled={disabled}>
      <Codeblocks preview={program => void action(() => props.preview(program, 'Codeblocks'))} download={props.download} />
    </fieldset></details>
    <details><summary>Import, export and 3D printing</summary><div className="cad-advanced-panel">
      <label className="cad-field">Source units for STL, OBJ and SVG<select value={units} disabled={disabled} onChange={event => setUnits(event.target.value as typeof units)}>
        <option value="mm">Millimetres</option><option value="in">Inches</option><option value="m">Metres</option>
      </select></label>
      <label className="cad-field">Import model<input type="file" accept=".stl,.obj,.glb,.gltf,.svg,.3mf" disabled={disabled} onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (file) void action(() => props.importFile(file, units));
      }} /></label>
      <p className="cad-muted">glTF and GLB use metre/Y-up conventions. SVG imports one polygon as a 5 mm extrusion.</p>
      <div className="cad-actions">
        <button type="button" disabled={pending || !props.features.length} onClick={() => void action(async () => {
          const info = await props.inspect();
          setInspection({ data: props.data, text: `${info.triangleCount} triangles · ${info.dimensions.map(value => value.toFixed(2)).join(' × ')} mm · ${info.volume.toFixed(2)} mm³.` });
        })}>Inspect print mesh</button>
        {(['stl', 'obj', 'glb', 'gltf', '3mf'] as const).map(format => <button key={format} type="button"
          disabled={!props.exportAllowed || pending || !props.features.length} onClick={() => void action(() => props.exportFile(format))}>Export {format.toUpperCase()}</button>)}
        {selected.length === 1 && (selected[0].kind === 'extrude' || selected[0].kind === 'revolve') &&
          <button type="button" disabled={!props.exportAllowed || pending} onClick={() => {
            const feature = selected[0];
            if (feature.kind === 'extrude' || feature.kind === 'revolve') props.download(encodeSvgOutline(feature.profile), 'profile.svg');
          }}>Export SVG outline</button>}
      </div>
      {inspection?.data === props.data && <p role="status">{inspection.text} Edge and winding checks passed.</p>}
      <p className="cad-muted">Open the STL in your slicer as millimetres. Print exports union the visible solids. Check build volume, supports and wall thickness in your slicer.</p>
    </div></details>
    <details><summary>Mechanical joints</summary>
      <fieldset disabled={disabled} className="cad-advanced-panel">
        <p className="cad-muted">Select two supported primitive bodies. Joints use the middle of their origins. Springs connect their centres.</p>
        <label className="cad-field">Joint type<select value={joint} onChange={event => setJoint(event.target.value as typeof joint)}>
          {jointKinds.map(kind => <option key={kind} value={kind}>{kind}</option>)}
        </select></label>
        {(joint === 'hinge' || joint === 'motor' || joint === 'slider') && <label className="cad-field">World axis<select value={axis} onChange={event => setAxis(event.target.value as typeof axis)}>
          <option value="x">X</option><option value="y">Y</option><option value="z">Z</option>
        </select></label>}
        {(joint === 'motor' || joint === 'slider' || joint === 'spring') && <label className="cad-field">
          {joint === 'motor' ? 'Target speed (rpm)' : joint === 'spring' ? 'Rest length (mm)' : 'Travel each way (mm)'}
          <input type="number" step="any" value={parameter} onChange={event => setParameter(event.target.value)} />
        </label>}
        <button type="button" disabled={selected.length !== 2} onClick={() => void action(createJoint)}>Add joint</button>
        {(props.data.joints ?? []).map(item => <div className="cad-actions" key={item.id}>
          <span>{item.kind} · {item.bodies.map(id => props.features.find(feature => feature.id === id)?.name).join(' / ')}</span>
          <button type="button" onClick={() => props.edit({ ...props.data, joints: props.data.joints?.filter(joint => joint.id !== item.id) })}>Remove joint</button>
        </div>)}
      </fieldset>
    </details>
    {props.aiAdapter && <details><summary>AI design proposal</summary><fieldset disabled={disabled} className="cad-advanced-panel">
      <label className="cad-field">Design request<textarea rows={3} maxLength={1500} value={prompt} onChange={event => setPrompt(event.target.value)} /></label>
      <button type="button" disabled={!prompt.trim()} onClick={() => void action(aiProposal)}>Request proposal preview</button>
    </fieldset></details>}
  </section>;
}
