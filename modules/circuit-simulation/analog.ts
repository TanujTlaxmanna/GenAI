import { circuitPlan, requireRange, unsupported, validateSamples, type CircuitAnalysisRequest, type Session } from './session';

type Branch = { a: number; b: number };
type Resistor = Branch & { conductance: number };
type Capacitor = Branch & { farads: number; oldVoltage: number };
type Diode = Branch & { threshold: number; on: number; conducting: boolean };
type Source = Branch & { id: string; volts: number };

function solve(matrix: Float64Array[], rhs: Float64Array): Float64Array {
  const n = rhs.length;
  for (let k = 0; k < n; k++) {
    let pivot = k;
    for (let row = k + 1; row < n; row++) {
      if (Math.abs(matrix[row]![k]!) > Math.abs(matrix[pivot]![k]!)) pivot = row;
    }
    if (Math.abs(matrix[pivot]![k]!) < 1e-14) {
      throw new Error('The analog matrix is singular. Check floating nodes and loops of ideal sources.');
    }
    [matrix[k], matrix[pivot]] = [matrix[pivot]!, matrix[k]!];
    [rhs[k], rhs[pivot]] = [rhs[pivot]!, rhs[k]!];
    for (let row = k + 1; row < n; row++) {
      const factor = matrix[row]![k]! / matrix[k]![k]!;
      if (!factor) continue;
      for (let col = k + 1; col < n; col++) matrix[row]![col] = matrix[row]![col]! - factor * matrix[k]![col]!;
      rhs[row] = rhs[row]! - factor * rhs[k]!;
    }
  }
  const result = new Float64Array(n);
  for (let row = n - 1; row >= 0; row--) {
    let value = rhs[row]!;
    for (let col = row + 1; col < n; col++) value -= matrix[row]![col]! * result[col]!;
    result[row] = value / matrix[row]![row]!;
    if (!Number.isFinite(result[row])) throw new Error('The analog solver produced a non-finite value.');
  }
  return result;
}

function stampConductance(matrix: Float64Array[], branch: Branch, conductance: number, rowOffset = 0, columnOffset = 0) {
  const stamp = (row: number, column: number, value: number) => {
    if (row < 0 || column < 0) return;
    const cells = matrix[row + rowOffset]!;
    cells[column + columnOffset] = cells[column + columnOffset]! + value;
  };
  const { a, b } = branch;
  stamp(a, a, conductance);
  stamp(b, b, conductance);
  stamp(a, b, -conductance);
  stamp(b, a, -conductance);
}

function voltage(values: Float64Array, node: number, offset = 0) {
  return node < 0 ? 0 : values[node + offset]!;
}

export function createAnalogSession(request: CircuitAnalysisRequest): Session {
  const { analysis, components, nets, probes } = circuitPlan(request.circuit, request.probeIds);
  const fault = analysis.electrical.find(problem => problem.severity === 'error');
  if (fault) throw new Error(fault.message);
  const reference = nets.find(net => net.aliases.includes('GND'));
  if (!reference) throw new Error('Connect a ground symbol or GND net label to define the 0 V reference.');
  const nodes = new Map(nets.filter(net => net !== reference).map((net, index) => [net.id, index]));
  nodes.set(reference.id, -1);
  const resistors: Resistor[] = [];
  const capacitors: Capacitor[] = [];
  const diodes: Diode[] = [];
  const sources: Source[] = [];

  for (const { instance, part, pins } of components) {
    const branch = (first: string, second: string): Branch => ({
      a: nodes.get(pins.get(first)!)!, b: nodes.get(pins.get(second)!)!,
    });
    switch (part.simulation.model) {
      case 'ground': break;
      case 'resistor':
        resistors.push({ ...branch('1', '2'), conductance: 1 / requireRange(instance.values.resistance!, 0.001, 1e12, instance.reference) });
        break;
      case 'capacitor':
        capacitors.push({ ...branch('1', '2'), farads: 1e-6 * requireRange(instance.values.capacitance!, 1e-6, 1e9, instance.reference), oldVoltage: 0 });
        break;
      case 'voltage':
        sources.push({ ...branch('plus', 'minus'), id: instance.id, volts: requireRange(instance.values.voltage!, 1e-6, 1e6, instance.reference) });
        break;
      case 'signal-diode':
      case 'red-led': {
        const led = part.simulation.model === 'red-led';
        diodes.push({ ...branch('a', 'k'), threshold: led ? 1.8 : 0.7, on: led ? 0.1 : 0.5, conducting: false });
        break;
      }
      default: unsupported(part, instance.reference, 'analog');
    }
  }
  if (!sources.length) throw new Error('Add a DC voltage source to drive the analog network.');
  const size = nodes.size - 1 + sources.length;
  if (size > 48) throw new Error('This analog solver supports up to 48 node and source unknowns.');
  const ac = request.analysis === 'ac';
  const transient = request.analysis === 'transient';
  const total = request.analysis === 'dc' ? 1 : validateSamples(request.samples);
  const dt = transient ? requireRange(request.duration, 1e-7, 60, 'Transient duration') / (total - 1) : 0;
  const low = ac ? requireRange(request.startHz, 0.001, 1e9, 'Start frequency') : 0;
  const high = ac ? requireRange(request.endHz, low, 1e9, 'End frequency') : 0;
  const acSource = request.sourceId ?? sources[0]!.id;
  if (ac && !sources.some(source => source.id === acSource)) throw new Error('Choose an AC excitation source.');

  function run(frequency: number | null, timestep: number) {
    const dim = frequency === null ? size : size * 2;
    const matrix = Array.from({ length: dim }, () => new Float64Array(dim));
    const rhs = new Float64Array(dim);
    const inject = ({ a, b }: Branch, value: number) => {
      if (a >= 0) rhs[a] = rhs[a]! + value;
      if (b >= 0) rhs[b] = rhs[b]! - value;
    };
    for (const part of resistors) {
      stampConductance(matrix, part, part.conductance);
      if (frequency !== null) stampConductance(matrix, part, part.conductance, size, size);
    }
    for (const diode of diodes) {
      const g = diode.conducting ? diode.on : 1e-10;
      stampConductance(matrix, diode, g);
      if (frequency !== null) stampConductance(matrix, diode, g, size, size);
      else if (diode.conducting) inject(diode, g * diode.threshold);
    }
    for (const part of capacitors) {
      if (frequency !== null) {
        const susceptance = 2 * Math.PI * frequency * part.farads;
        stampConductance(matrix, part, -susceptance, 0, size);
        stampConductance(matrix, part, susceptance, size, 0);
      } else if (timestep > 0) {
        const g = part.farads / timestep;
        stampConductance(matrix, part, g);
        inject(part, g * part.oldVoltage);
      }
    }
    sources.forEach((source, index) => {
      const branchRow = nodes.size - 1 + index;
      for (const offset of frequency === null ? [0] : [0, size]) {
        if (source.a >= 0) {
          matrix[source.a + offset]![branchRow + offset] = 1;
          matrix[branchRow + offset]![source.a + offset] = 1;
        }
        if (source.b >= 0) {
          matrix[source.b + offset]![branchRow + offset] = -1;
          matrix[branchRow + offset]![source.b + offset] = -1;
        }
      }
      rhs[branchRow] = frequency === null ? source.volts : Number(acSource === source.id);
    });
    return solve(matrix, rhs);
  }

  function bias(timestep: number) {
    for (let iteration = 0; iteration <= 24; iteration++) {
      const result = run(null, timestep);
      let changed = false;
      for (const diode of diodes) {
        const across = voltage(result, diode.a) - voltage(result, diode.b);
        const difference = across - diode.threshold;
        if (Math.abs(difference) <= 1e-9) continue;
        const conducting = difference > 0;
        changed ||= diode.conducting !== conducting;
        diode.conducting = conducting;
      }
      if (!changed) return result;
    }
    throw new Error('The simplified diode model did not converge for this network.');
  }

  let index = 0;
  return {
    axis: ac ? 'hertz' : transient ? 'seconds' : 'point',
    engine: 'Modified nodal analysis v1',
    signals: probes.flatMap(probe => ac ? [
      { ...probe, name: probe.name + ' magnitude', unit: 'V' },
      { id: probe.id + '-phase', name: probe.name + ' phase', unit: 'degrees' },
    ] : [{ ...probe, unit: 'V' }]),
    notes: [
      ...(transient ? ['Discharged capacitors, ideal DC step at t=0 and fixed-step backward Euler.'] : []),
      ...(ac ? ['Small-signal response with 1 V excitation at the selected source. Other ideal sources are AC shorts.'] : []),
      ...(diodes.length ? ['Generic piecewise-linear diode models. Results are illustrative and do not predict a specific device.'] : []),
    ],
    total,
    next() {
      const point = index++;
      if (ac) {
        if (point === 0 && diodes.length) bias(0);
        const frequency = low * Math.pow(high / low, point / (total - 1));
        const result = run(frequency, 0);
        return { x: frequency, values: probes.flatMap(({ id }) => {
          const node = nodes.get(id)!;
          const real = voltage(result, node);
          const imaginary = voltage(result, node, size);
          return [Math.hypot(real, imaginary), Math.atan2(imaginary, real) * 180 / Math.PI];
        }) };
      }
      if (transient && point === 0) return { x: 0, values: probes.map(() => 0) };
      const result = bias(dt);
      if (transient) {
        for (const capacitor of capacitors) capacitor.oldVoltage = voltage(result, capacitor.a) - voltage(result, capacitor.b);
      }
      return { x: point * dt, values: probes.map(({ id }) => voltage(result, nodes.get(id)!)) };
    },
  };
}
