import { z } from 'zod';
import type { Feature, Primitive, Transform } from '@engineering-platform/geometry-engine';

const max = 10_000;
const coordinate = z.number().min(-max).max(max);
const extent = z.number().min(0.1).max(max);
const factor = z.number().min(0.01).max(100);
const transform = z.object({
  position: z.tuple([coordinate, coordinate, coordinate]),
  rotation: z.tuple([z.number(), z.number(), z.number(), z.number()])
    .refine(values => Math.abs(Math.hypot(...values) - 1) < 1e-5, 'Rotation must be normalized.'),
  scale: z.tuple([factor, factor, factor]),
});
const id = z.uuid();
const properties = {
  id,
  name: z.string().trim().min(1).max(80),
  transform,
  body: z.object({
    fixed: z.boolean(),
    massKg: z.number().positive().max(1000),
    friction: z.number().min(0).max(1),
    restitution: z.number().min(0).max(1),
  }),
};
const featureSchema = z.discriminatedUnion('kind', [
  z.object({
    ...properties,
    kind: z.literal('primitive'),
    shape: z.enum(['box', 'sphere', 'cylinder', 'cone']),
    size: z.tuple([extent, extent, extent]),
  }),
  z.object({
    ...properties,
    kind: z.literal('boolean'),
    operation: z.enum(['union', 'subtract', 'intersect']),
    operands: z.tuple([id, id]),
  }),
]);
const dataSchema = z.object({
  units: z.literal('mm'),
  features: z.array(featureSchema).max(64),
}).superRefine(({ features }, context) => {
  const seen = new Set<string>();
  const consumed = new Set<string>();
  features.forEach((feature, index) => {
    if (seen.has(feature.id)) context.addIssue({ code: 'custom', path: ['features', index], message: 'Duplicate feature ID.' });
    if (feature.kind === 'boolean') {
      for (const operand of feature.operands) {
        if (!seen.has(operand) || consumed.has(operand)) {
          context.addIssue({ code: 'custom', path: ['features', index], message: 'Operands must be distinct earlier unconsumed features.' });
        }
        consumed.add(operand);
      }
    }
    seen.add(feature.id);
  });
});

export const SECTION_VERSION = '1.0.0';
export type CadData = z.infer<typeof dataSchema>;
export type CadFeature = z.infer<typeof featureSchema>;
export type CadSection = { schemaVersion: typeof SECTION_VERSION; data: CadData };
export const emptySection: CadSection = { schemaVersion: SECTION_VERSION, data: { units: 'mm', features: [] } };

export class CadDocumentError extends Error {
  constructor(readonly code: 'INVALID_PARAMETERS' | 'VERSION_MISMATCH', message: string) { super(message); }
}

export function readSection(input: unknown): CadSection {
  const envelope = z.object({ schemaVersion: z.string(), data: z.unknown() }).safeParse(input);
  if (!envelope.success) throw new CadDocumentError('INVALID_PARAMETERS', 'Expected a versioned CAD section.');
  if (envelope.data.schemaVersion !== SECTION_VERSION) {
    throw new CadDocumentError('VERSION_MISMATCH', 'This CAD section version cannot be edited.');
  }
  const value = dataSchema.safeParse(envelope.data.data);
  if (!value.success) throw new CadDocumentError('INVALID_PARAMETERS', value.error.issues[0].message);
  return { schemaVersion: SECTION_VERSION, data: value.data };
}

export function roots(data: CadData): CadFeature[] {
  const consumed = new Set(data.features.flatMap(feature => feature.kind === 'boolean' ? feature.operands : []));
  return data.features.filter(feature => !consumed.has(feature.id));
}

export const identity: Transform = { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] };
const defaultBody = { fixed: false, massKg: 0.1, friction: 0.5, restitution: 0 };

export function newPrimitive(shape: Primitive, index: number): CadFeature {
  return {
    kind: 'primitive', id: crypto.randomUUID(), shape, name: `${shape[0].toUpperCase()}${shape.slice(1)} ${index + 1}`,
    transform: { ...identity, position: [index % 4 * 12, Math.floor(index / 4) * 12, 10] },
    size: [20, 20, 20], body: defaultBody,
  };
}

export function newBoolean(operation: Extract<Feature, { kind: 'boolean' }>['operation'], operands: [string, string]): CadFeature {
  return { id: crypto.randomUUID(), name: operation, kind: 'boolean', operands, operation, body: defaultBody, transform: identity };
}

export function removeFeature(data: CadData, targetId: string): CadData {
  const removed = new Set([targetId]);
  // Deleting a Boolean result restores its operands; later dependants are invalidated.
  for (const feature of data.features) {
    if (feature.kind === 'boolean' && feature.operands.some(id => removed.has(id))) removed.add(feature.id);
  }
  return { ...data, features: data.features.filter(feature => !removed.has(feature.id)) };
}

export function revisionPatch(section: CadSection) {
  return { sections: { cad: readSection(section) } };
}
