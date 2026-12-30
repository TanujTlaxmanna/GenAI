import { type LogicModel } from '../component-library/catalogue';
import { circuitPlan, requireRange, unsupported, validateSamples, type CircuitAnalysisRequest, type Session } from './session';

export const logic = { low: 0, high: 1, unknown: 2, highImpedance: 3 } as const;
export type Logic = typeof logic[keyof typeof logic];
const { low, high, unknown, highImpedance } = logic;

function invert(value: Logic): Logic {
  return value === high ? low : value === low ? high : unknown;
}

export function gateValue(model: LogicModel, a: Logic, b: Logic = unknown, select: Logic = unknown): Logic {
  switch (model) {
    case 'not': return invert(a);
    case 'and':
    case 'nand': {
      const value = a === low || b === low ? low : a === high && b === high ? high : unknown;
      return model === 'and' ? value : invert(value);
    }
    case 'or':
    case 'nor': {
      const value = a === high || b === high ? high : a === low && b === low ? low : unknown;
      return model === 'or' ? value : invert(value);
    }
    case 'xor': return a <= high && b <= high ? (a === b ? low : high) : unknown;
    case 'mux': {
      const value = select === low ? a : select === high ? b : a === b ? a : unknown;
      return value === highImpedance ? unknown : value;
    }
    default: throw new Error('The selected digital model is not a combinational gate.');
  }
}

function combine(previous: Logic, next: Logic): Logic {
  if (previous === highImpedance) return next;
  if (next === highImpedance || next === previous) return previous;
  return unknown;
}

type Gate = { model: LogicModel | 'ground'; output: number; inputs: number[] };
type Clock = { gate: Gate; half: number; transitions: number };
type Latch = { gate: Gate; q: Logic; lastClock: Logic };

export function createDigitalSession(request: CircuitAnalysisRequest): Session {
  const { analysis, nets, components, probes } = circuitPlan(request.circuit, request.probeIds);
  const fatal = analysis.electrical.find(problem => problem.severity === 'error');
  if (fatal) throw new Error(fatal.message);
  if (nets.length > 128 || components.length > 96) throw new Error('Digital analysis is limited to 128 nets and 96 components.');
  const total = validateSamples(request.samples);
  const duration = requireRange(request.duration, 1e-7, 10, 'Digital duration');
  const nodes = new Map(nets.map((net, index) => [net.id, index]));
  const clocks: Clock[] = [];
  const latches: Latch[] = [];
  const gates: Gate[] = components.map(({ part, instance, pins }) => {
    const model = part.simulation.model;
    if (part.symbol !== 'logic' && model !== 'ground') unsupported(part, instance.reference, 'digital');
    const gate: Gate = {
      model: model as Gate['model'], output: nodes.get(pins.get(model === 'ground' ? 'gnd' : 'q')!)!,
      inputs: part.pins.filter(pin => pin.role === 'logic-in').map(pin => nodes.get(pins.get(pin.id)!)!),
    };
    if (model === 'clock') {
      const frequency = requireRange(instance.values.frequency!, 0.01, 100000, instance.reference + ' frequency');
      clocks.push({ gate, half: 1 / (2 * frequency), transitions: 0 });
    }
    if (model === 'dff') latches.push({ gate, q: unknown, lastClock: unknown });
    return gate;
  });
  if (clocks.reduce((sum, clock) => sum + Math.floor(duration / clock.half), 0) > 8192) {
    throw new Error('Too many digital events. Shorten the duration or lower clock frequency.');
  }
  const latchByGate = new Map(latches.map(latch => [latch.gate, latch]));
  const clockByGate = new Map(clocks.map(clock => [clock.gate, clock]));
  let values: Logic[] = Array.from({ length: nets.length }, () => highImpedance);
  let index = 0;

  function settle() {
    for (let iteration = 0; iteration < 64; iteration++) {
      const next: Logic[] = Array.from({ length: values.length }, () => highImpedance);
      for (const gate of gates) {
        let driven: Logic;
        switch (gate.model) {
          case 'clock': driven = (clockByGate.get(gate)!.transitions % 2) as Logic; break;
          case 'ground':
          case 'low': driven = low; break;
          case 'high': driven = high; break;
          case 'dff': driven = latchByGate.get(gate)!.q; break;
          default: driven = gateValue(gate.model, ...gate.inputs.map(input => values[input]!) as [Logic, Logic?, Logic?]);
        }
        next[gate.output] = combine(next[gate.output]!, driven);
      }
      const stable = next.every((value, node) => value === values[node]);
      values = next;
      if (stable) return;
    }
    throw new Error('Digital logic did not settle after 64 zero-delay passes. Check for combinational feedback.');
  }

  function processEvent() {
    for (let depth = 0; depth < 24; depth++) {
      settle();
      let changed = false;
      for (const latch of latches) {
        const [d, clk] = latch.gate.inputs.map(input => values[input]!);
        if (latch.lastClock === low && clk === high) {
          const output = d === low || d === high ? d : unknown;
          changed ||= latch.q !== output;
          latch.q = output;
        }
        latch.lastClock = clk!;
      }
      if (!changed) return;
    }
    throw new Error('Sequential feedback did not settle within the event limit.');
  }

  return {
    axis: 'seconds', engine: 'Four-state event simulator v1',
    signals: probes.map(probe => ({ ...probe, unit: 'logic' })),
    notes: ['Clocks and simultaneous edges are processed in simulated time. Samples can miss transitions narrower than the display cadence.',
      'Propagation delay and setup/hold times are outside this ideal model. Unknown is X and high impedance is Z.'],
    total,
    next() {
      const time = index * duration / (total - 1);
      if (index++ === 0) processEvent();
      while (clocks.length) {
        const next = Math.min(...clocks.map(clock => (clock.transitions + 1) * clock.half));
        if (next > time + 1e-12) break;
        for (const clock of clocks) {
          if ((clock.transitions + 1) * clock.half <= next + 1e-12) clock.transitions++;
        }
        processEvent();
      }
      return { x: time, values: probes.map(probe => values[nodes.get(probe.id)!]!) };
    },
  };
}
