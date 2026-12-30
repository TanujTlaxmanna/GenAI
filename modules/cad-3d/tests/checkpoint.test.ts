import { describe, expect, it } from 'vitest';
import { evaluateGeometry } from '@engineering-platform/geometry-engine';
import { createSimulation, STEP_SECONDS } from '@engineering-platform/physics-engine';
import { emptySection, newBoolean, newPrimitive, readSection, removeFeature, revisionPatch, roots } from '../src/document';

describe('CAD document', () => {
  it('round-trips authored features and emits a CAD-only revision patch', () => {
    const section = { ...emptySection, data: { ...emptySection.data, features: [newPrimitive('cone', 0)] } };
    expect(readSection(JSON.parse(JSON.stringify(section)))).toEqual(section);
    expect(revisionPatch(section)).toEqual({ sections: { cad: section } });
    expect(() => readSection({ ...section, schemaVersion: '2.0.0' })).toThrow('cannot be edited');
  });
  it('rejects invalid reference order and duplicate operands', () => {
    const box = newPrimitive('box', 0);
    const op = newBoolean('union', [box.id, box.id]);
    expect(() => readSection({ ...emptySection, data: { ...emptySection.data, features: [box, op] } })).toThrow('Operands');
    expect(() => readSection({ ...emptySection, data: { ...emptySection.data, features: [op, box] } })).toThrow('Operands');
  });
  it('restores hidden operands when removing a Boolean result', () => {
    const box = newPrimitive('box', 0);
    const second = newPrimitive('box', 1);
    const op = newBoolean('union', [box.id, second.id]);
    const data = { ...emptySection.data, features: [box, second, op] };
    expect(roots(data)).toEqual([op]);
    expect(roots(removeFeature(data, op.id))).toEqual([box, second]);
  });
});

describe('Manifold geometry', () => {
  it('evaluates a centered box and scales its physical volume', async () => {
    const box = newPrimitive('box', 0);
    box.transform.scale = [2, 1, 1];
    const [mesh] = await evaluateGeometry([box]);
    expect(mesh.volume).toBeCloseTo(16000);
    expect(mesh.triangles).toHaveLength(36);
    expect(Math.max(...mesh.vertices)).toBe(10); // vertices are local and scale is applied by the viewport
  });
  it.each([['union', 12800], ['subtract', 4800], ['intersect', 3200]] as const)(
    'returns the measured volume for %s of overlapping boxes', async (operation, volume) => {
      const left = newPrimitive('box', 0);
      const right = newPrimitive('box', 1);
      const [result] = await evaluateGeometry([left, right, newBoolean(operation, [left.id, right.id])]);
      expect(result.volume).toBeCloseTo(volume);
    },
  );
  it('reports an empty intersection', async () => {
    const left = newPrimitive('box', 0);
    const right = newPrimitive('box', 8);
    await expect(evaluateGeometry([left, right, newBoolean('intersect', [left.id, right.id])])).rejects.toThrow('empty');
  });
});

describe('Rapier integration', () => {
  it('falls near the analytical trajectory, collides with the floor and keeps fixed bodies stationary', async () => {
    const box = newPrimitive('box', 0);
    const [mesh] = await evaluateGeometry([box]);
    const body = { id: box.id, ...box.body, ...box.transform, vertices: mesh.vertices };
    const simulation = await createSimulation([
      { ...body, position: [0, 0, 1000] },
      { ...body, id: 'fixed', fixed: true, position: [50, 0, 30] },
    ]);
    try {
      for (let i = 0; i < 4; i++) simulation.step(6);
      const { tick, poses } = simulation.snapshot();
      const time = tick * STEP_SECONDS;
      expect(Math.abs(poses[0].position[2] - (1 - 0.5 * 9.81 * time ** 2) * 1000)).toBeLessThan(12);
      expect(poses[0].velocity[2]).toBeCloseTo(-9.81 * time, 3);
      for (let i = 0; i < 80; i++) simulation.step(8);
      const settled = simulation.snapshot().poses;
      expect(Math.abs(settled[0].position[2] - 10)).toBeLessThan(2);
      expect(settled[1].position[2]).toBeCloseTo(30, 3);
    } finally { simulation.dispose(); }
  });
});
