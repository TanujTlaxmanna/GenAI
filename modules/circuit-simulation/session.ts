import { getPart, type Part } from '../component-library/catalogue';
import { analyzeCircuit } from '../circuit-engine/connectivity';
import { endpointKey, type Circuit } from '../circuit-engine/types';

export type Analysis = 'dc' | 'transient' | 'ac' | 'digital' | 'firmware';
export type Axis = 'point' | 'seconds' | 'hertz';
export type Signal = { id: string; name: string; unit: 'V' | 'degrees' | 'logic' };
export type Sample = { x: number; values: number[] };
export type Session = {
  axis: Axis;
  engine: string;
  signals: Signal[];
  notes: string[];
  total: number;
  next: () => Sample;
};
export type CircuitAnalysisRequest = {
  analysis: Exclude<Analysis, 'firmware'>;
  circuit: Circuit;
  probeIds: string[];
  samples: number;
  duration: number;
  startHz: number;
  endHz: number;
  sourceId?: string;
};
export type FirmwareRequest = { analysis: 'firmware'; boardId: string; hex: string; duration: number; samples: number; pinIds?: string[] };
export type AnalysisRequest = CircuitAnalysisRequest | FirmwareRequest;

export const maximumSamples = 601;
export const maximumProbes = 6;
export const defaultFirmwareProbes = ['D3', 'D9', 'D13'];

export function validateSamples(value: number): number {
  if (!Number.isInteger(value) || value < 2 || value > maximumSamples) {
    throw new Error('Choose 2 to ' + maximumSamples + ' samples.');
  }
  return value;
}

export function requireRange(value: number, low: number, high: number, name: string): number {
  if (!Number.isFinite(value) || value < low || value > high) {
    throw new Error(name + ' must be between ' + low + ' and ' + high + '.');
  }
  return value;
}

export function circuitPlan(circuit: Circuit, requested: string[]) {
  const analysis = analyzeCircuit(circuit);
  if (analysis.structural.length) throw new Error(analysis.structural[0]!.message);
  const nets = analysis.nets.filter(net => net.members.some(member => member.kind === 'pin'));
  if (!nets.length) throw new Error('Add supported components and connect their pins before running.');
  const labels = nets.map((net, index) => ({
    id: net.id,
    name: net.aliases.join(' / ') || 'N' + (index + 1) + ' (' + net.members.flatMap(member => {
      if (member.kind !== 'pin') return [];
      const instance = circuit.components.find(component => component.id === member.instanceId);
      return instance ? [instance.reference + '.' + member.pinId] : [];
    }).slice(0, 2).join(', ') + ')',
  }));
  const selected = requested.length ? [...new Set(requested)] : labels.slice(0, 3).map(net => net.id);
  if (selected.length > maximumProbes) throw new Error('Select up to ' + maximumProbes + ' probes.');
  const probes = selected.map(id => {
    const net = labels.find(net => net.id === id);
    if (!net) throw new Error('A selected probe no longer resolves. Select it again after editing the circuit.');
    return net;
  });
  const components = circuit.components.map(instance => {
    const part = getPart(instance.partId, instance.partRevision)!;
    const pins = new Map(part.pins.map(pin => [pin.id, analysis.netByEndpoint.get(endpointKey({
      kind: 'pin', instanceId: instance.id, pinId: pin.id,
    }))!.id]));
    return { instance, part, pins };
  });
  return { analysis, nets, components, probes };
}

export function unsupported(part: Part, reference: string, domain: string): never {
  throw new Error(reference + ' (' + part.name + ') has no supported ' + domain + ' model.');
}
