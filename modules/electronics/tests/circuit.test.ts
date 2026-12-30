import { describe, expect, it } from 'vitest';
import { catalogue, searchCatalogue } from '../../component-library/catalogue';
import { analyzeCircuit, createNetlist } from '../../circuit-engine/connectivity';
import { connectEndpoints, copyComponent, diagramHeight, editPose, removeEntity, seatPin, stageComponent } from '../../circuit-engine/edits';
import { endpointKey, newCircuit, type Circuit, type Endpoint, type HoleEndpoint, type PinEndpoint } from '../../circuit-engine/types';
import { applyPreviewPatch, type PreviewProject } from '../preview-store';
import { electronicsVersion, makePatch, maximumFileBytes, parseCircuitFile, readSection, serializeCircuitFile } from '../section';

const pin = (instanceId: string, pinId: string): PinEndpoint => ({ kind: 'pin', instanceId, pinId });
const hole = (holeId: string, boardId = 'board-1'): HoleEndpoint => ({ kind: 'hole', boardId, holeId });
const source = catalogue.find(part => part.symbol === 'source')!;
const resistor = catalogue.find(part => part.symbol === 'resistor')!;
const ground = catalogue.find(part => part.symbol === 'ground')!;
const withPart = (circuit: Circuit, id: string, part = resistor) => stageComponent(circuit, part, id, 'breadboard');
const netOf = (circuit: Circuit, endpoint: Endpoint) => analyzeCircuit(circuit).netByEndpoint.get(endpointKey(endpoint));
const supplyCircuit = () => withPart(withPart(newCircuit(), 'supply', source), 'resistor');

describe('catalogue revisions', () => {
  it('searches by category, manufacturer and ordering code', () => {
    expect(searchCatalogue('yageo 52-1k')).toEqual([resistor]);
    expect(searchCatalogue('led', 'Passive components')).toEqual([]);
    expect(catalogue.every(part => part.verification === 'ideal-model' || part.datasheet?.startsWith('https://'))).toBe(true);
    expect(catalogue.every(part => !!part.simulation.limitation)).toBe(true);
    expect(resistor.simulation.model).toBe('resistor');
  });
});

describe('circuit connectivity', () => {
  it('unifies five-hole columns while preserving the center gap', () => {
    const base = seatPin(supplyCircuit(), pin('supply', 'plus'), hole('A4'));
    const circuit = seatPin(base, pin('resistor', '1'), hole('E4'));
    const net = netOf(circuit, pin('supply', 'plus'));
    expect(net?.members).toContainEqual(pin('resistor', '1'));
    expect(net?.members).toContainEqual(hole('B4'));
    expect(net?.members).not.toContainEqual(hole('F4'));
    expect(net?.members).not.toContainEqual(hole('A5'));
  });

  it('models split rails and separate boards as isolated until wired', () => {
    const base = supplyCircuit();
    base.breadboards.push({ id: 'board-2', topology: 'continuous', topologyRevision: '1.0.0' });
    let circuit = seatPin(base, pin('supply', 'plus'), hole('P1-15'));
    circuit = seatPin(circuit, pin('resistor', '1'), hole('P1-20', 'board-2'));
    expect(netOf(circuit, pin('supply', 'plus'))?.members).not.toContainEqual(hole('P1-16'));
    expect(netOf(circuit, pin('supply', 'plus'))?.members).not.toContainEqual(pin('resistor', '1'));
    circuit = connectEndpoints(circuit, 'rail-jumper', hole('P1-14'), hole('P1-16'));
    circuit = connectEndpoints(circuit, 'board-jumper', hole('P1-17'), hole('P1-2', 'board-2'));
    expect(netOf(circuit, pin('supply', 'plus'))?.members).toContainEqual(pin('resistor', '1'));
    expect(netOf(circuit, pin('supply', 'plus'))?.members).toContainEqual(hole('P1-30', 'board-2'));
  });

  it('keeps crossing routes independent unless connected through an explicit junction', () => {
    let circuit = connectEndpoints(supplyCircuit(), 'wire1', pin('supply', 'plus'), pin('resistor', '1'));
    circuit = connectEndpoints(circuit, 'wire2', pin('supply', 'minus'), pin('resistor', '2'));
    circuit.views.schematic.routes = [
      { connectionId: 'wire1', color: '#33b4aa', points: [{ x: 64, y: 64 }] },
      { connectionId: 'wire2', color: '#edbe58', points: [{ x: 64, y: 64 }] },
    ];
    expect(netOf(circuit, pin('supply', 'plus'))?.members).not.toContainEqual(pin('supply', 'minus'));
    circuit.junctions.push({ id: 'join', positions: { schematic: { x: 64, y: 64 }, breadboard: { x: 64, y: 64 } } });
    const joint: Endpoint = { kind: 'junction', junctionId: 'join' };
    circuit = connectEndpoints(circuit, 'lead1', pin('supply', 'plus'), joint);
    circuit = connectEndpoints(circuit, 'lead2', pin('supply', 'minus'), joint);
    expect(analyzeCircuit(circuit).electrical.map(issue => issue.code)).toContain('SHORTED_SUPPLY');
  });

  it('shares labelled nets and ground across both editors', () => {
    let circuit = withPart(supplyCircuit(), 'reference', ground);
    circuit.netLabels.push(
      { id: 'label-a', name: 'VCC', endpoint: pin('supply', 'plus') },
      { id: 'label-b', name: 'vcc', endpoint: pin('resistor', '1') },
      { id: 'label-c', name: 'GND', endpoint: pin('supply', 'minus') },
    );
    expect(netOf(circuit, pin('resistor', '1'))?.aliases).toEqual(['VCC']);
    expect(netOf(circuit, pin('supply', 'minus'))?.members).toContainEqual(pin('reference', 'gnd'));
    const original = createNetlist(circuit);
    circuit = editPose(circuit, 'resistor', 'schematic', { x: 64, y: 96, quarterTurns: 1 });
    expect(createNetlist(circuit)).toEqual(original);
  });

  it('rejects occupied holes, invalid endpoints, self-wires and reversed duplicates', () => {
    const base = seatPin(supplyCircuit(), pin('supply', 'plus'), hole('A1'));
    expect(() => seatPin(base, pin('resistor', '1'), hole('A1'))).toThrow('one lead or wire end');
    expect(() => connectEndpoints(base, 'invalid', hole('A0'), hole('A2'))).toThrow('missing endpoint');
    expect(() => connectEndpoints(base, 'invalid', hole('A2'), hole('A2'))).toThrow('two distinct endpoints');
    const wired = connectEndpoints(base, 'first', hole('A2'), hole('A3'));
    expect(() => connectEndpoints(wired, 'duplicate', hole('A3'), hole('A2'))).toThrow('already connects');
    expect(base.connections).toHaveLength(0);
  });

  it('distinguishes unpowered and conflicting DC networks without simulation', () => {
    expect(analyzeCircuit(withPart(newCircuit(), 'resistor')).electrical.map(issue => issue.code))
      .toEqual(['FLOATING_PIN', 'FLOATING_PIN', 'MISSING_SUPPLY']);
    let circuit = withPart(withPart(newCircuit(), 'first', source), 'second', source);
    circuit.components[1]!.values.voltage = 3;
    circuit = connectEndpoints(circuit, 'plus-link', pin('first', 'plus'), pin('second', 'plus'));
    circuit = connectEndpoints(circuit, 'minus-link', pin('first', 'minus'), pin('second', 'minus'));
    expect(analyzeCircuit(circuit).electrical.map(issue => issue.code)).toEqual(['CONFLICTING_SUPPLIES']);
  });

  it('duplicates without sharing connections and removes dangling references atomically', () => {
    let circuit = seatPin(supplyCircuit(), pin('resistor', '1'), hole('A1'));
    circuit = connectEndpoints(circuit, 'wire', pin('resistor', '2'), pin('supply', 'plus'));
    circuit.views.breadboard.routes.push({ connectionId: 'wire', color: '#33b4aa', points: [] });
    const duplicate = copyComponent(circuit, 'resistor', 'resistor-copy', 'breadboard');
    expect(duplicate.components.map(item => item.reference)).toEqual(['V1', 'R1', 'R2']);
    expect(duplicate.attachments).toEqual(circuit.attachments);
    expect(duplicate.connections).toEqual(circuit.connections);
    const removed = removeEntity(duplicate, 'resistor');
    expect(removed.attachments).toEqual([]);
    expect(removed.connections).toEqual([]);
    expect(removed.views.breadboard.routes).toEqual([]);
    expect(analyzeCircuit(removed).structural).toEqual([]);
  });

  it('releases seated pins when a breadboard pose changes and preserves schematic-only edits', () => {
    const circuit = seatPin(supplyCircuit(), pin('resistor', '2'), hole('B1'));
    const pose = { x: 96, y: 96, quarterTurns: 0 as const };
    expect(editPose(circuit, 'resistor', 'schematic', pose).attachments).toEqual(circuit.attachments);
    expect(editPose(circuit, 'resistor', 'breadboard', pose).attachments).toEqual([]);
  });

  it('keeps surviving diagram objects visible after a second board is removed', () => {
    const circuit = supplyCircuit();
    circuit.breadboards.push({ id: 'board-2', topology: 'split', topologyRevision: '1.0.0' });
    const moved = editPose(circuit, 'resistor', 'breadboard', { x: 160, y: 760, quarterTurns: 0 });
    const removed = removeEntity(moved, 'board-2');
    expect(diagramHeight(removed, 'breadboard')).toBeGreaterThan(760);
  });
});

describe('versioned documents and saves', () => {
  it('round-trips layout and wiring and never stores derived graphs', () => {
    const circuit = connectEndpoints(supplyCircuit(), 'wire', pin('resistor', '1'), pin('supply', 'plus'));
    circuit.views.schematic.annotations.push({ id: 'note', text: 'Series branch', position: { x: 48, y: 48 } });
    const result = parseCircuitFile(serializeCircuitFile(circuit));
    expect(result).toEqual({ schemaVersion: electronicsVersion, data: circuit });
    expect(result.data).not.toHaveProperty('nets');
  });

  it('rejects unknown schema versions, oversized files and dangling IDs', () => {
    expect(() => readSection({ schemaVersion: '2.0.0', data: newCircuit() }))
      .toThrow(expect.objectContaining({ code: 'VERSION_MISMATCH' }));
    expect(() => parseCircuitFile(' '.repeat(maximumFileBytes + 1)))
      .toThrow(expect.objectContaining({ code: 'PAYLOAD_TOO_LARGE' }));
    const bad = supplyCircuit();
    bad.connections.push({ id: 'wire', ends: [pin('gone', '1'), hole('A1')] });
    expect(() => makePatch(bad)).toThrow('missing endpoint');
  });

  it('updates only electronics and rejects stale saves', () => {
    const unknown = { schemaVersion: '7.2.1', data: { raw: ['preserve', null] } };
    const project: PreviewProject = {
      envelopeVersion: '1.0.0', projectId: 'test', projectType: 'circuit', revision: 5,
      units: { authoredLength: 'mm', simulationSystem: 'SI', upAxis: 'Z', handedness: 'right', rotationFormat: 'quaternion_xyzw_rad' },
      sections: { cad: { schemaVersion: '1.0.0', data: {} }, futureModule: unknown },
      assetRefs: [],
    };
    const patch = makePatch(supplyCircuit());
    const updated = applyPreviewPatch(project, patch, 5);
    expect(updated.revision).toBe(6);
    expect(updated.sections).toEqual({ ...project.sections, ...patch.sections });
    expect(() => applyPreviewPatch(updated, patch, 5)).toThrow(expect.objectContaining({ code: 'REVISION_CONFLICT' }));
  });
});
