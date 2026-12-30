import { z } from 'zod';
import { analyzeCircuit } from '../circuit-engine/connectivity';
import { canvasWidth, maximumBoards, maximumDiagramY, maximumParts } from '../circuit-engine/edits';
import type { Circuit } from '../circuit-engine/types';

export const electronicsVersion = '1.0.0';
export const maximumFileBytes = 2 * 1024 * 1024;

const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const point = z.strictObject({ x: z.number().min(0).max(canvasWidth), y: z.number().min(0).max(maximumDiagramY) });
const pose = point.extend({ quarterTurns: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]) });
const pin = z.strictObject({ kind: z.literal('pin'), instanceId: id, pinId: id });
const hole = z.strictObject({ kind: z.literal('hole'), boardId: id, holeId: id });
const endpoint = z.discriminatedUnion('kind', [pin, hole, z.strictObject({
  kind: z.literal('junction'), junctionId: id,
})]);
export const wireColors = ['#33b4aa', '#e07b70', '#edbe58', '#8caaf0', '#b795ea'] as const;
const view = z.strictObject({
  routes: z.array(z.strictObject({
    connectionId: id, points: z.array(point).max(16), color: z.enum(wireColors),
  })).max(1000),
  annotations: z.array(z.strictObject({
    id, text: z.string().trim().min(1).max(120), position: point,
  })).max(250),
});

export const circuitSchema = z.strictObject({
  components: z.array(z.strictObject({
    id, partId: id, partRevision: z.string().max(24).regex(/^\d+\.\d+\.\d+$/),
    reference: z.string().regex(/^[A-Z][A-Z0-9_-]{0,79}$/),
    values: z.record(id, z.number().positive()),
    poses: z.strictObject({ breadboard: pose, schematic: pose }),
  })).max(maximumParts),
  breadboards: z.array(z.strictObject({
    id, topology: z.enum(['continuous', 'split']), topologyRevision: z.literal('1.0.0'),
  })).max(maximumBoards),
  attachments: z.array(z.strictObject({ pin, hole })).max(1000),
  junctions: z.array(z.strictObject({
    id, positions: z.strictObject({ breadboard: point, schematic: point }),
  })).max(250),
  connections: z.array(z.strictObject({ id, ends: z.tuple([endpoint, endpoint]) })).max(1000),
  netLabels: z.array(z.strictObject({
    id, endpoint, name: z.string().trim().regex(/^[A-Za-z0-9_+./-]{1,32}$/),
  })).max(250),
  views: z.strictObject({ breadboard: view, schematic: view }),
});

export type ElectronicsSection = { schemaVersion: typeof electronicsVersion; data: Circuit };
export type ElectronicsPatch = { sections: { electronics: ElectronicsSection } };

export class CircuitFileError extends Error {
  constructor(readonly code: 'INVALID_PARAMETERS' | 'VERSION_MISMATCH' | 'PAYLOAD_TOO_LARGE',
              message: string) {
    super(message);
    this.name = 'CircuitFileError';
  }
}

export function readSection(input: unknown): ElectronicsSection {
  const container = z.strictObject({ schemaVersion: z.string(), data: z.unknown() }).safeParse(input);
  if (!container.success) {
    throw new CircuitFileError('INVALID_PARAMETERS', 'Expected a versioned electronics section.');
  }
  if (container.data.schemaVersion !== electronicsVersion) {
    throw new CircuitFileError('VERSION_MISMATCH', 'This electronics document version is unsupported.');
  }
  const result = circuitSchema.safeParse(container.data.data);
  if (!result.success) {
    const path = result.error.issues[0]?.path.join('.');
    throw new CircuitFileError('INVALID_PARAMETERS', 'Invalid circuit data' + (path ? ' at ' + path : '') + '.');
  }
  const issues = analyzeCircuit(result.data).structural;
  if (issues.length) throw new CircuitFileError('INVALID_PARAMETERS', issues[0]!.message);
  return { schemaVersion: electronicsVersion, data: result.data };
}

export function makePatch(data: Circuit): ElectronicsPatch {
  return { sections: { electronics: readSection({ schemaVersion: electronicsVersion, data }) } };
}

export function parseCircuitFile(text: string): ElectronicsSection {
  if (new TextEncoder().encode(text).byteLength > maximumFileBytes) {
    throw new CircuitFileError('PAYLOAD_TOO_LARGE', 'The circuit file exceeds 2 MiB.');
  }
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new CircuitFileError('INVALID_PARAMETERS', 'The circuit file is not valid JSON.');
  }
  return readSection(input);
}

export function serializeCircuitFile(circuit: Circuit) {
  const section = makePatch(circuit).sections.electronics;
  const formatted = JSON.stringify(section, null, 2) + '\n';
  const encoder = new TextEncoder();
  if (encoder.encode(formatted).byteLength <= maximumFileBytes) return formatted;
  const compact = JSON.stringify(section) + '\n';
  if (encoder.encode(compact).byteLength <= maximumFileBytes) return compact;
  throw new CircuitFileError('PAYLOAD_TOO_LARGE', 'The circuit file exceeds 2 MiB.');
}
