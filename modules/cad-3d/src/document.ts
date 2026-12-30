import { z } from 'zod';
import type { Feature, Primitive, Transform, Vec2 } from '@engineering-platform/geometry-engine';
import type { JointInput } from '@engineering-platform/physics-engine';

const max = 10_000;
const coordinate = z.number().min(-max).max(max);
const extent = z.number().min(0.1).max(max);
const vec3 = z.tuple([coordinate, coordinate, coordinate]);
const factor = z.number().min(0.01).max(100);
const transform = z.object({
  position: vec3,
  rotation: z.tuple([z.number(), z.number(), z.number(), z.number()])
    .refine(values => Math.abs(Math.hypot(...values) - 1) < 1e-5, 'Rotation must be normalized.'),
  scale: z.tuple([factor, factor, factor]),
});
const id = z.uuid();
const properties = {
  id,
  name: z.string().trim().min(1).max(80),
  color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  transform,
  body: z.object({
    fixed: z.boolean(),
    massKg: z.number().positive().max(1000),
    friction: z.number().min(0).max(1),
    restitution: z.number().min(0).max(1),
  }),
};
export const primitiveNames = ['box', 'sphere', 'cylinder', 'cone', 'pyramid', 'wedge', 'torus', 'hex-prism'] as const;
export const profileSchema = z.array(z.tuple([coordinate, coordinate])).min(3).max(64);
const finiteTriples = (values: number[]) => values.length % 3 === 0;
const featureSchema = z.discriminatedUnion('kind', [
  z.object({ ...properties, kind: z.literal('primitive'), shape: z.enum(primitiveNames), size: z.tuple([extent, extent, extent]) }),
  z.object({ ...properties, kind: z.literal('boolean'), operation: z.enum(['union', 'subtract', 'intersect']), operands: z.tuple([id, id]) }),
  z.object({ ...properties, kind: z.literal('extrude'), profile: profileSchema, height: extent }),
  z.object({ ...properties, kind: z.literal('revolve'), profile: profileSchema, degrees: z.number().min(1).max(360) }),
  z.object({
    ...properties, kind: z.literal('pattern'), source: id, distribution: z.enum(['linear', 'circular']),
    count: z.number().int().min(2).max(12), spacing: coordinate.refine(value => Math.abs(value) >= 0.1, 'Pattern spacing is too small.'),
  }),
  z.object({ ...properties, kind: z.literal('mirror'), source: id, axis: z.union([z.literal(0), z.literal(1), z.literal(2)]) }),
  z.object({
    ...properties, kind: z.literal('mesh'),
    vertices: z.array(coordinate).min(12).max(12_000).refine(finiteTriples, 'Vertex coordinates must be triples.'),
    triangles: z.array(z.number().int().min(0).max(3999)).min(12).max(24_000).refine(finiteTriples, 'Triangle indices must be triples.'),
  }),
]);

const axis = z.enum(['x', 'y', 'z']);
const pair = z.tuple([id, id]);
const coupling = { anchor: vec3, id, bodies: pair };
export const jointSchema = z.discriminatedUnion('kind', [
  z.object({ ...coupling, kind: z.literal('fixed') }),
  z.object({ ...coupling, kind: z.literal('ball') }),
  z.object({ ...coupling, kind: z.literal('hinge'), axis }),
  z.object({ ...coupling, kind: z.literal('slider'), axis, travelMm: extent }),
  z.object({ ...coupling, kind: z.literal('spring'), lengthMm: extent,
    stiffness: z.number().positive().max(5000), damping: z.number().min(0).max(100) }),
  z.object({ ...coupling, kind: z.literal('motor'), axis, rpm: z.number().min(-120).max(120) }),
]);

function inputs(feature: Feature): string[] {
  if (feature.kind === 'boolean') return feature.operands;
  if (feature.kind === 'mirror' || feature.kind === 'pattern') return [feature.source];
  return [];
}

const dataSchema = z.object({
  units: z.literal('mm'),
  features: z.array(featureSchema).max(64),
  joints: z.array(jointSchema).max(24).optional(),
}).superRefine(({ features, joints }, context) => {
  const seen = new Map<string, number>();
  const consumed = new Set<string>();
  features.forEach((feature, index) => {
    const issue = (message: string) => context.addIssue({ code: 'custom', path: ['features', index], message });
    if (seen.has(feature.id)) issue('Duplicate feature ID.');
    let cost = 1;
    for (const operand of inputs(feature)) {
      if (!seen.has(operand) || consumed.has(operand)) issue('Operands must be distinct earlier unconsumed features.');
      consumed.add(operand);
      cost += seen.get(operand) ?? 0;
    }
    if (feature.kind === 'pattern') cost *= feature.count;
    if (cost > 128) issue('The feature graph exceeds its pattern expansion budget.');
    if (feature.kind === 'revolve' && feature.profile.some(([radius]) => radius < 0)) issue('Revolve radii must be nonnegative.');
    if (feature.kind === 'mesh' && feature.triangles.some(index => index >= feature.vertices.length / 3)) issue('A triangle references a missing vertex.');
    seen.set(feature.id, cost);
  });
  const jointIds = new Set<string>();
  const available = new Set(features.filter(feature => feature.kind === 'primitive' && feature.shape !== 'torus' && !consumed.has(feature.id)).map(feature => feature.id));
  joints?.forEach((joint, index) => {
    const [left, right] = joint.bodies;
    if (jointIds.has(joint.id) || left === right || !available.has(left) || !available.has(right)) {
      context.addIssue({ code: 'custom', path: ['joints', index], message: 'A joint needs a unique ID and two distinct supported root bodies.' });
    }
    jointIds.add(joint.id);
  });
});

export const SECTION_VERSION = '1.0.0';
export type CadData = z.infer<typeof dataSchema>;
export type CadFeature = z.infer<typeof featureSchema>;
export type CadSection = { schemaVersion: typeof SECTION_VERSION; data: CadData };
export const emptySection: CadSection = { schemaVersion: SECTION_VERSION, data: { units: 'mm', features: [] } };

export class CadDocumentError extends Error {
  constructor(readonly code: 'INVALID_PARAMETERS' | 'VERSION_MISMATCH' | 'RESOURCE_LIMIT', message: string) { super(message); }
}

export function readSection(input: unknown): CadSection {
  const envelope = z.object({ schemaVersion: z.string(), data: z.unknown() }).safeParse(input);
  if (!envelope.success) throw new CadDocumentError('INVALID_PARAMETERS', 'Expected a versioned CAD section.');
  if (envelope.data.schemaVersion !== SECTION_VERSION) {
    throw new CadDocumentError('VERSION_MISMATCH', 'This CAD section version cannot be edited.');
  }
  const value = dataSchema.safeParse(envelope.data.data);
  if (!value.success) throw new CadDocumentError('INVALID_PARAMETERS', value.error.issues[0].message);
  const section: CadSection = { schemaVersion: SECTION_VERSION, data: value.data };
  if (new TextEncoder().encode(JSON.stringify(section)).byteLength > 240_000) {
    throw new CadDocumentError('RESOURCE_LIMIT', 'The CAD section exceeds its inline project budget.');
  }
  return section;
}

export function roots(data: CadData): CadFeature[] {
  const consumed = new Set(data.features.flatMap(inputs));
  return data.features.filter(feature => !consumed.has(feature.id));
}

export const identity: Transform = { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
export function featureProperties(name: string) {
  return { id: crypto.randomUUID(), name, transform: identity,
    body: { fixed: false, massKg: 0.1, friction: 0.5, restitution: 0 } };
}

export function newPrimitive(shape: Primitive, index: number): Extract<CadFeature, { kind: 'primitive' }> {
  return {
    ...featureProperties(`${shape[0].toUpperCase()}${shape.slice(1)} ${index + 1}`),
    kind: 'primitive', shape,
    transform: { ...identity, position: [index % 4 * 12, Math.floor(index / 4) * 12, 10] },
    size: [20, 20, 20],
  };
}

export function newProfile(kind: 'extrude' | 'revolve', profile: Vec2[], amount: number): CadFeature {
  return kind === 'extrude'
    ? { ...featureProperties('Extrusion'), kind, profile, height: amount }
    : { ...featureProperties('Revolved profile'), kind, profile, degrees: amount };
}

export function newBoolean(operation: Extract<Feature, { kind: 'boolean' }>['operation'], operands: [string, string]): CadFeature {
  return { ...featureProperties(operation), kind: 'boolean', operands, operation };
}

export function removeFeature(data: CadData, targetId: string): CadData {
  const removed = new Set([targetId]);
  for (const feature of data.features) {
    if (inputs(feature).some(id => removed.has(id))) removed.add(feature.id);
  }
  const remaining = data.features.filter(feature => !removed.has(feature.id));
  return { ...data, features: remaining,
    ...(data.joints && { joints: data.joints.filter(joint => !joint.bodies.some(id => removed.has(id))) }) };
}

export function addJoint(data: CadData, joint: JointInput): CadData {
  return { ...data, joints: [...data.joints ?? [], joint] };
}

export function revisionPatch(section: CadSection) {
  return { sections: { cad: readSection(section) } };
}
