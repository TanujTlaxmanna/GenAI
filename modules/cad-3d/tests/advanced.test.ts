import { describe, expect, it } from 'vitest';
import { evaluateGeometry } from '@engineering-platform/geometry-engine';
import { createSimulation, type JointInput } from '@engineering-platform/physics-engine';
import { requestCadProposal } from '../src/ai-proposal';
import { runProgram } from '../../codeblocks-3d/src/program';
import { emptySection, featureProperties, newPrimitive, newProfile, readSection, removeFeature, revisionPatch } from '../src/document';
import { encodeSvgOutline } from '../src/print-formats';
import { exportModel, importModel, inspectMesh, worldSurface } from '../src/mesh-files';

const outline: [number, number][] = [[0, 0], [10, 0], [10, 4], [0, 4]];
describe('Checkpoint 2 geometry and manufacturing', () => {
  it('evaluates custom extrusion and revolve with analytical volume', async () => {
    const extrusion = newProfile('extrude', outline, 5);
    const revolve = newProfile('revolve', [[4, 0], [8, 0], [8, 10], [4, 10]], 360);
    const meshes = await evaluateGeometry([extrusion, revolve]);
    expect(meshes[0].volume).toBeCloseTo(200, 6);
    expect(Math.abs(meshes[1].volume - Math.PI * 48 * 10)).toBeLessThan(4);
    await expect(evaluateGeometry([newProfile('extrude', [[0, 0], [10, 5], [0, 8], [6, 0]], 4)])).rejects.toThrow(/intersect/);
  });

  it('patterns and mirrors solids without flattening the saved feature graph', async () => {
    const base = newPrimitive('box', 1);
    const pattern = { ...featureProperties('Array'), kind: 'pattern' as const, source: base.id,
      distribution: 'linear' as const, count: 3, spacing: 30 };
    const mirror = { ...featureProperties('Mirror'), kind: 'mirror' as const, source: pattern.id, axis: 0 as const };
    const section = readSection({ ...emptySection, data: { ...emptySection.data, features: [base, pattern, mirror] } });
    const [mesh] = await evaluateGeometry(section.data.features);
    expect(mesh.volume).toBeCloseTo(24_000);
    expect(Math.max(...mesh.vertices.filter((_, i) => i % 3 === 0))).toBeCloseTo(-2);
    expect(revisionPatch(readSection(JSON.parse(JSON.stringify(section)))).sections.cad).toEqual(section);
    expect(removeFeature(section.data, base.id).features).toEqual([]);
  });

  it.each(['stl', 'obj', 'glb', 'gltf', '3mf'] as const)('round-trips %s with correct mm dimensions and volume', async format => {
    const box = newPrimitive('box', 0);
    const surface = worldSurface([box], await evaluateGeometry([box]));
    expect(inspectMesh(surface).dimensions).toEqual([20, 20, 20]);
    const exported = exportModel(surface, format);
    const input = typeof exported === 'string' ? new TextEncoder().encode(exported).buffer : exported;
    const imported = await importModel(input, format, 'mm', 'Round-tripped box');
    const [mesh] = await evaluateGeometry([imported]);
    expect(mesh.volume).toBeCloseTo(8000, 1);
    expect(inspectMesh(worldSurface([imported], [mesh])).triangleCount).toBe(12);
  });

  it('checks incomplete meshes and parses only a plain SVG polygon', async () => {
    const encode = (text: string) => new TextEncoder().encode(text).buffer;
    await expect(importModel(encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3'), 'obj', 'mm', 'Open')).rejects.toThrow('edges');
    await expect(importModel(encode('<svg><script>1</script></svg>'), 'svg', 'mm', 'Active')).rejects.toThrow('plain polygon');
    const profile = await importModel(encode('<svg><polygon points="0,0 10,0 10,4 0,4"/></svg>'), 'svg', 'mm', 'Profile');
    expect((await evaluateGeometry([profile]))[0].volume).toBeCloseTo(200);
    if (profile.kind !== 'extrude') throw new Error('Expected profile import.');
    const outlineFile = await importModel(encode(encodeSvgOutline(profile.profile)), 'svg', 'mm', 'Exported outline');
    expect(outlineFile).toMatchObject({ kind: 'extrude', profile: profile.profile });
  });
});

describe('bounded Codeblocks interpreter', () => {
  it('combines reusable routines, variables, maths, conditions and repetition', () => {
    const program = { version: 1, blocks: [
      { id: 'set', kind: 'math', name: 'step', operator: '+', left: 10, right: 15 },
      { id: 'loop', kind: 'repeat', count: 2, body: [
        { id: 'condition', kind: 'if', left: '$step', comparison: '>', right: 20, body: [
          { id: 'use', kind: 'call', name: 'part' },
        ] },
        { id: 'move', kind: 'move', axes: ['$step', 0, 0] },
      ] },
    ], routines: [{ name: 'part', body: [{ id: 'make', kind: 'shape', shape: 'box', size: [12, 10, 5] }] }] };
    expect(runProgram(program).map(item => [item.block, item.position, item.size])).toEqual([
      ['make', [0, 0, 10], [12, 10, 5]], ['make', [25, 0, 10], [12, 10, 5]],
    ]);
    expect(() => runProgram(program, 1)).toThrow('remaining shape budget');
  });

  it('rejects recursive routines and invalid math before yielding instructions', () => {
    expect(() => runProgram({ version: 1, blocks: [{ id: 'a', kind: 'call', name: 'part' }],
      routines: [{ name: 'part', body: [{ id: 'b', kind: 'call', name: 'part' }] }] })).toThrow('Recursive');
    expect(() => runProgram({ version: 1, routines: [], blocks: [{ id: 'divide', kind: 'math',
      name: 'result', operator: '/', left: 1, right: 0 }] })).toThrow('divide');
  });
});

describe('rigid-body constraints', () => {
  it.each(['fixed', 'ball', 'hinge', 'slider', 'spring', 'motor'] as const)('runs a %s assembly with finite poses', async kind => {
    const box = newPrimitive('box', 0);
    const [mesh] = await evaluateGeometry([box]);
    const a = { id: 'a', ...box.body, ...box.transform, vertices: mesh.vertices, fixed: true, position: [0, 0, 500] as [number, number, number] };
    const b = { ...a, id: 'b', fixed: false, position: [60, 0, 500] as [number, number, number] };
    const joint = { id: 'j', bodies: ['a', 'b'], anchor: [30, 0, 500], kind,
      axis: 'x', travelMm: 15, lengthMm: 60, stiffness: 15, damping: .5, rpm: 30 } as JointInput;
    const simulation = await createSimulation([a, b], [joint]);
    try {
      for (let i = 0; i < 20; i++) simulation.step(8);
      const pose = simulation.snapshot().poses[1];
      expect(pose.position.every(Number.isFinite)).toBe(true);
      if (kind === 'fixed' || kind === 'slider') {
        expect(Math.abs(pose.position[2] - 500)).toBeLessThan(4);
        expect(Math.abs(pose.position[0] - 60)).toBeLessThan(16);
      }
      if (kind === 'motor') expect(Math.abs(pose.rotation[0])).toBeGreaterThan(.1);
    } finally { simulation.dispose(); }
  });
});

it('accepts only typed AI proposals through the injected platform adapter', async () => {
  const program = { version: 1, blocks: [{ id: 'shape', kind: 'shape', shape: 'box', size: [2, 3, 4] }], routines: [] };
  const context = { projectId: 'project', revision: 3 };
  const result = await requestCadProposal({
    async requestProposal(input) {
      expect(input).toMatchObject({ ...context, capability: 'cad_design', contextSlice: { units: 'mm' } });
      return { schemaValid: true, payload: program, warnings: ['Review dimensions.'] };
    },
  }, 'Make a box', context, []);
  expect(result.program).toEqual(program);
  expect(result.details).toEqual(['Review dimensions.']);
  await expect(requestCadProposal({ requestProposal: async () => ({ schemaValid: false, payload: program }) },
    'Make a box', context, [])).rejects.toThrow('validated CAD proposal');
  await expect(requestCadProposal({ requestProposal: async () => ({
    schemaValid: true, payload: { ...program, blocks: [{ id: 'unsupported', kind: 'run-code' }] },
  }) }, 'Make a box', context, [])).rejects.toThrow('Unknown block');
});
