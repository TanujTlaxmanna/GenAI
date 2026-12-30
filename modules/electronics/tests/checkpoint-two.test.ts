import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getPart } from '../../component-library/catalogue';
import { analyzeCircuit } from '../../circuit-engine/connectivity';
import { connectEndpoints, stageComponent } from '../../circuit-engine/edits';
import { endpointKey, newCircuit, type Circuit, type PinEndpoint } from '../../circuit-engine/types';
import { createAnalogSession } from '../../circuit-simulation/analog';
import { createFirmwareSession } from '../../circuit-simulation/avr';
import { createDigitalSession, gateValue, logic } from '../../circuit-simulation/digital';
import type { CircuitAnalysisRequest, Session } from '../../circuit-simulation/session';
import { uno } from '../../embedded-ide/boards';
import { parseIntelHex } from '../../embedded-ide/intel-hex';
import { parseBundle } from '../../firmware-compiler/bundle';
import { createCompileAdapter } from '../../firmware-compiler/jobs';

const pin = (instanceId: string, pinId: string): PinEndpoint => ({ kind: 'pin', instanceId, pinId });
const net = (circuit: Circuit, endpoint: PinEndpoint) => analyzeCircuit(circuit).netByEndpoint.get(endpointKey(endpoint))!.id;
const part = (circuit: Circuit, instance: string, id: string) =>
  stageComponent(circuit, getPart(id, '1.0.0')!, instance, 'schematic');
const wire = (circuit: Circuit, a: PinEndpoint, b: PinEndpoint) => connectEndpoints(circuit, 'w-' + circuit.connections.length, a, b);

function analogFixture(load: string) {
  let circuit = part(newCircuit(), 'v', 'ideal-dc-source');
  circuit = part(circuit, 'g', 'reference-ground');
  circuit = part(circuit, 'r', 'yageo-cfr25-1k');
  circuit = part(circuit, 'load', load);
  circuit = wire(circuit, pin('v', 'plus'), pin('r', '1'));
  circuit = wire(circuit, pin('v', 'minus'), pin('g', 'gnd'));
  const diode = load === 'nexperia-1n4148';
  circuit = wire(circuit, pin('r', '2'), pin('load', diode ? 'a' : '1'));
  return wire(circuit, pin('g', 'gnd'), pin('load', diode ? 'k' : '2'));
}

function request(circuit: Circuit, kind: CircuitAnalysisRequest['analysis'], probe: PinEndpoint): CircuitAnalysisRequest {
  return { circuit, analysis: kind, probeIds: [net(circuit, probe)], samples: 501, duration: 0.005,
    startHz: 1000 / (2 * Math.PI), endHz: 1000 / (2 * Math.PI) };
}

function allSamples(session: Session) { return Array.from({ length: session.total }, () => session.next()); }

function hexRecord(address: number, type: number, data: number[]) {
  const bytes = [data.length, address >> 8, address & 255, type, ...data];
  const checksum = (-bytes.reduce((sum, byte) => sum + byte, 0)) & 255;
  return ':' + [...bytes, checksum].map(byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

// A short ATmega328P fixture for browser-independent emulation tests. The native Arduino compiler fixture is separate.
const gpioHex = [
  hexRecord(0, 0, [0x00, 0xe2, 0x04, 0xb9, 0x05, 0xb9, 0xff, 0xcf]),
  hexRecord(0, 1, []),
].join('\n');

describe('analog models', () => {
  it('solves a sourced resistor divider and requires an explicit analog reference', () => {
    const circuit = analogFixture('yageo-cfr25-1k');
    expect(createAnalogSession(request(circuit, 'dc', pin('r', '2'))).next().values[0]).toBeCloseTo(2.5, 10);
    const floating = { ...circuit, netLabels: [], components: circuit.components.filter(component => component.id !== 'g'),
      connections: circuit.connections.filter(connection => connection.ends.every(endpoint => endpoint.kind !== 'pin' || endpoint.instanceId !== 'g')) };
    expect(() => createAnalogSession({ ...request(circuit, 'dc', pin('r', '2')), circuit: floating }))
      .toThrow('ground symbol');
  });

  it('matches the analytic RC step response and the cutoff magnitude and phase', () => {
    const circuit = analogFixture('ideal-capacitor');
    const samples = allSamples(createAnalogSession(request(circuit, 'transient', pin('r', '2'))));
    expect(samples[0]!.values).toEqual([0]);
    expect(samples[100]!.x).toBeCloseTo(0.001, 10);
    expect(samples[100]!.values[0]).toBeCloseTo(5 * (1 - Math.exp(-1)), 1);
    const cutoff = createAnalogSession(request(circuit, 'ac', pin('r', '2'))).next();
    expect(cutoff.values[0]).toBeCloseTo(Math.SQRT1_2, 8);
    expect(cutoff.values[1]).toBeCloseTo(-45, 8);
  });

  it('solves the generic piecewise diode knee and reports the model limitation', () => {
    const circuit = analogFixture('nexperia-1n4148');
    const session = createAnalogSession(request(circuit, 'dc', pin('r', '2')));
    expect(session.next().values[0]).toBeCloseTo(0.7 + (5 - 0.7) / 501, 10);
    expect(session.notes.join(' ')).toContain('Generic piecewise-linear diode');
  });

  it('rejects digital models in the analog solver and bounded or stale probe requests', () => {
    const circuit = analogFixture('ideal-capacitor');
    const configured = request(circuit, 'transient', pin('r', '2'));
    expect(() => createAnalogSession({ ...configured, samples: 1000 })).toThrow('samples');
    expect(() => createAnalogSession({ ...configured, probeIds: ['missing'] })).toThrow('no longer resolves');
    expect(() => createAnalogSession({ ...configured, circuit: part(circuit, 'u', 'ideal-logic-not') })).toThrow('analog model');
  });

  it.skipIf(!process.env.LCAPY_PYTHON)('agrees with pinned Lcapy linear circuit references', () => {
    const fixture = fileURLToPath(new URL('./analog-reference.py', import.meta.url));
    const { divider, transientAt1ms, cutoffMagnitude, cutoffPhaseDegrees } = JSON.parse(execFileSync(
      process.env.LCAPY_PYTHON!, [fixture], { encoding: 'utf8', timeout: 45000 },
    ));
    const rc = analogFixture('ideal-capacitor');
    const resistive = analogFixture('yageo-cfr25-1k');
    expect(createAnalogSession(request(resistive, 'dc', pin('r', '2'))).next().values[0]).toBeCloseTo(divider, 8);
    const step = allSamples(createAnalogSession(request(rc, 'transient', pin('r', '2'))));
    expect(Math.abs(step[100]!.values[0]! - transientAt1ms)).toBeLessThan(0.012);
    const cutoff = createAnalogSession(request(rc, 'ac', pin('r', '2'))).next();
    expect(cutoff.values[0]).toBeCloseTo(cutoffMagnitude, 8);
    expect(cutoff.values[1]).toBeCloseTo(cutoffPhaseDegrees, 8);
  }, 50000);
});

describe('digital and Uno firmware', () => {
  it('handles truth tables, floating values and conflicts', () => {
    const { low, high, highImpedance, unknown } = logic;
    expect(gateValue('and', low, highImpedance)).toBe(low);
    expect(gateValue('or', high, unknown)).toBe(high);
    expect(gateValue('xor', high, low)).toBe(high);
    expect(gateValue('not', highImpedance)).toBe(unknown);
    expect(gateValue('mux', high, low, high)).toBe(low);
    let circuit = part(part(newCircuit(), 'high', 'ideal-logic-high'), 'low', 'ideal-logic-low');
    circuit = wire(circuit, pin('high', 'q'), pin('low', 'q'));
    expect(createDigitalSession(request(circuit, 'digital', pin('high', 'q'))).next().values).toEqual([unknown]);
  });

  it('captures D on a rising clock edge and replays deterministically', () => {
    let circuit = part(newCircuit(), 'source', 'ideal-logic-high');
    circuit = part(circuit, 'clock', 'ideal-logic-clock');
    circuit = part(circuit, 'latch', 'ideal-logic-dff');
    circuit = wire(circuit, pin('source', 'q'), pin('latch', 'd'));
    circuit = wire(circuit, pin('clock', 'q'), pin('latch', 'clk'));
    const config = { ...request(circuit, 'digital', pin('latch', 'q')), duration: 0.02, samples: 21 };
    const data = allSamples(createDigitalSession(config));
    expect(data[0]!.values).toEqual([logic.unknown]);
    expect(data[5]!.values).toEqual([logic.high]);
    expect(allSamples(createDigitalSession(config))).toEqual(data);
    expect(() => createDigitalSession({ ...config, duration: 20 })).toThrow('duration');
  });

  it('validates Intel HEX and executes actual AVR instructions', () => {
    expect(parseIntelHex(gpioHex, uno.flashBytes)[0]).toBe(0xe200);
    expect(() => parseIntelHex(gpioHex.replace('E2', 'E3'), uno.flashBytes)).toThrow('Intel HEX');
    expect(() => parseIntelHex(gpioHex.split('\n')[0]!, uno.flashBytes)).toThrow('end record');
    const verified = createFirmwareSession({ analysis: 'firmware', boardId: uno.id, hex: gpioHex, duration: 0.005, samples: 5 });
    expect(verified.next().values.at(-1)).toBe(logic.highImpedance);
    expect(verified.next().values.at(-1)).toBe(logic.high);
    expect(() => createFirmwareSession({ analysis: 'firmware', boardId: 'mega', hex: gpioHex, duration: 0.05, samples: 5 }))
      .toThrow('Uno R3');
  });
});

describe('compiler boundary', () => {
  const bundle = { schemaVersion: '1.0.0', boardId: uno.id,
    files: [{ path: 'sketch.ino', content: 'void setup() {}\nvoid loop() {}' }] };

  it('rejects traversal, duplicate and reserved filenames and unsupported targets', () => {
    expect(parseBundle(bundle)).toEqual(bundle);
    for (const path of ['../lib.h', 'x/y.h', 'COM1.cpp', 'SKETCH.INO', 'x.bat']) {
      expect(() => parseBundle({ ...bundle, files: [...bundle.files, { path, content: '' }] })).toThrow();
    }
    expect(() => parseBundle({ ...bundle, boardId: 'unspecified' })).toThrow('Uno R3');
  });

  it('submits the established project-scoped compile request and validates the artifact', async () => {
    const requests: { path: string; body: unknown; key?: string }[] = [];
    const adapter = createCompileAdapter(async (path, options) => {
      requests.push({ path, body: options.body, key: options.idempotencyKey });
      return (options.method === 'POST' ? { jobId: 'build-1' }
        : { status: 'succeeded', artifactAssetIds: ['hex-1'] }) as never;
    }, async ids => {
      expect(ids).toEqual(['hex-1']);
      return gpioHex;
    });
    expect(await adapter(parseBundle(bundle), { projectId: 'project-1', revision: 7, signal: new AbortController().signal }))
      .toEqual({ hex: gpioHex, log: undefined });
    expect(requests[0]).toEqual({ path: '/projects/project-1/compile-jobs', key: expect.any(String),
      body: { revision: 7, boardTarget: uno.fqbn, toolchain: 'arduino-cli', sourceFiles: bundle.files } });
    expect(requests[1]?.path).toBe('/compile-jobs/build-1');
  });
});
