import { getPart } from '../component-library/catalogue';
import { getHoles } from './breadboard';
import { endpointKey, type Circuit, type Diagnostic, type Endpoint } from './types';

class Connectivity {
  private readonly parent = new Map<string, string>();
  private readonly ranks = new Map<string, number>();

  add(key: string) {
    this.parent.set(key, key);
    this.ranks.set(key, 0);
  }

  root(key: string): string {
    const parent = this.parent.get(key)!;
    if (parent === key) return key;
    const root = this.root(parent);
    this.parent.set(key, root);
    return root;
  }

  connect(left: string, right: string) {
    const a = this.root(left);
    const b = this.root(right);
    if (a === b) return;
    const aRank = this.ranks.get(a)!;
    const bRank = this.ranks.get(b)!;
    if (aRank < bRank) {
      this.parent.set(a, b);
    } else {
      this.parent.set(b, a);
      if (aRank === bRank) this.ranks.set(a, aRank + 1);
    }
  }
}

export type Net = { id: string; aliases: string[]; members: Endpoint[] };
export type CircuitAnalysis = {
  nets: Net[];
  netByEndpoint: Map<string, Net>;
  structural: Diagnostic[];
  electrical: Diagnostic[];
};

export function analyzeCircuit(circuit: Circuit): CircuitAnalysis {
  const graph = new Connectivity();
  const endpoints = new Map<string, Endpoint>();
  const active = new Set<string>();
  const ids = new Set<string>();
  const references = new Set<string>();
  const structural: Diagnostic[] = [];
  const electrical: Diagnostic[] = [];
  const holeUsers = new Map<string, string>();
  const attachedPins = new Set<string>();
  const pairs = new Set<string>();
  const aliases = new Map<string, string>();
  const addError = (code: string, message: string, entityIds: string[]) => {
    structural.push({ code, severity: 'error', message, entityIds });
  };
  const addId = (id: string) => {
    if (ids.has(id)) addError('DUPLICATE_ID', 'An entity ID occurs more than once.', [id]);
    ids.add(id);
  };
  const addEndpoint = (endpoint: Endpoint, used: boolean) => {
    const key = endpointKey(endpoint);
    if (!endpoints.has(key)) {
      graph.add(key);
      endpoints.set(key, endpoint);
    }
    if (used) active.add(key);
    return key;
  };
  const resolve = (endpoint: Endpoint, owner: string): string | undefined => {
    const key = endpointKey(endpoint);
    if (!endpoints.has(key)) {
      addError('INVALID_ENDPOINT', 'A connection, attachment or label refers to a missing endpoint.', [owner]);
      return;
    }
    active.add(key);
    return key;
  };
  const occupyHole = (endpoint: Endpoint, key: string, owner: string) => {
    if (endpoint.kind !== 'hole') return;
    const previous = holeUsers.get(key);
    if (previous) addError('HOLE_OCCUPIED', 'A breadboard hole accepts one lead or wire end.', [previous, owner]);
    else holeUsers.set(key, owner);
  };

  for (const component of circuit.components) {
    addId(component.id);
    if (references.has(component.reference)) {
      addError('DUPLICATE_REFERENCE', 'Reference designators must be unique.', [component.id]);
    }
    references.add(component.reference);
    const part = getPart(component.partId, component.partRevision);
    if (!part) {
      addError('UNKNOWN_PART', 'A referenced catalogue revision is unavailable.', [component.id]);
      continue;
    }
    const expected = Object.keys(part.parameters);
    if (Object.keys(component.values).length !== expected.length ||
        expected.some(key => !Object.hasOwn(component.values, key) ||
          !Number.isFinite(component.values[key]) || component.values[key]! <= 0)) {
      addError('INVALID_PARAMETER', 'Enter a positive finite value for each supported parameter.', [component.id]);
    }
    for (const pin of part.pins) {
      const key = addEndpoint({ kind: 'pin', instanceId: component.id, pinId: pin.id }, true);
      if (pin.role === 'ground') {
        const ground = aliases.get('@ground');
        if (ground) graph.connect(ground, key);
        else aliases.set('@ground', key);
      }
    }
  }

  for (const board of circuit.breadboards) {
    addId(board.id);
    const conductors = new Map<string, string>();
    for (const hole of getHoles(board)) {
      const key = addEndpoint({ kind: 'hole', boardId: board.id, holeId: hole.id }, false);
      const first = conductors.get(hole.group);
      if (first) graph.connect(first, key);
      else conductors.set(hole.group, key);
    }
  }

  for (const junction of circuit.junctions) {
    addId(junction.id);
    addEndpoint({ kind: 'junction', junctionId: junction.id }, true);
  }

  for (const { pin, hole } of circuit.attachments) {
    const pinKey = resolve(pin, pin.instanceId);
    const holeKey = resolve(hole, pin.instanceId);
    if (!pinKey || !holeKey) continue;
    if (attachedPins.has(pinKey)) {
      addError('PIN_ALREADY_SEATED', 'A component pin can occupy one breadboard hole.', [pin.instanceId]);
    }
    attachedPins.add(pinKey);
    occupyHole(hole, holeKey, pin.instanceId);
    graph.connect(pinKey, holeKey);
  }

  const connectionIds = new Set<string>();
  for (const connection of circuit.connections) {
    addId(connection.id);
    connectionIds.add(connection.id);
    const [a, b] = connection.ends;
    const left = resolve(a, connection.id);
    const right = resolve(b, connection.id);
    if (!left || !right) continue;
    if (left === right) {
      addError('SELF_CONNECTION', 'A wire needs two distinct endpoints.', [connection.id]);
      continue;
    }
    const pair = [left, right].sort().join('|');
    if (pairs.has(pair)) addError('DUPLICATE_CONNECTION', 'A wire already connects these endpoints.', [connection.id]);
    pairs.add(pair);
    occupyHole(a, left, connection.id);
    occupyHole(b, right, connection.id);
    graph.connect(left, right);
  }

  for (const label of circuit.netLabels) {
    addId(label.id);
    const key = resolve(label.endpoint, label.id);
    if (!key) continue;
    const upper = label.name.trim().toUpperCase();
    const name = upper === 'GND' ? '@ground' : upper;
    const first = aliases.get(name);
    if (first) graph.connect(first, key);
    else aliases.set(name, key);
  }

  for (const view of Object.values(circuit.views)) {
    const styled = new Set<string>();
    for (const route of view.routes) {
      if (!connectionIds.has(route.connectionId) || styled.has(route.connectionId)) {
        addError('INVALID_ROUTE', 'A route must refer to a unique wire in this view.', [route.connectionId]);
      }
      styled.add(route.connectionId);
    }
    for (const annotation of view.annotations) addId(annotation.id);
  }

  const activeRoots = new Set(Array.from(active, key => graph.root(key)));
  const members = new Map<string, string[]>();
  for (const key of endpoints.keys()) {
    const root = graph.root(key);
    if (!activeRoots.has(root)) continue;
    const group = members.get(root) ?? [];
    group.push(key);
    members.set(root, group);
  }
  const namesByRoot = new Map<string, string[]>();
  for (const [name, key] of aliases) {
    const root = graph.root(key);
    const names = namesByRoot.get(root) ?? [];
    names.push(name === '@ground' ? 'GND' : name);
    namesByRoot.set(root, names);
  }
  const netByEndpoint = new Map<string, Net>();
  const nets: Net[] = [];
  for (const [root, keys] of members) {
    keys.sort();
    const net: Net = {
      id: keys[0]!, aliases: [...new Set(namesByRoot.get(root))].sort(),
      members: keys.map(key => endpoints.get(key)!),
    };
    nets.push(net);
    for (const key of keys) netByEndpoint.set(key, net);
  }
  nets.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  const supplyPairs = new Map<Net, Map<Net, { voltage: number; id: string }>>();
  let hasSupply = false;
  for (const component of circuit.components) {
    const part = getPart(component.partId, component.partRevision);
    if (!part) continue;
    const pinNet = (pinId: string) => netByEndpoint.get(endpointKey({
      kind: 'pin', instanceId: component.id, pinId,
    }));
    for (const pin of part.pins) {
      if (pin.required && !pinNet(pin.id)?.members.some(member =>
        member.kind === 'pin' && member.instanceId !== component.id)) {
        electrical.push({
          code: 'FLOATING_PIN', severity: 'warning',
          message: component.reference + ' · ' + pin.name + ' has no connection to another component.',
          entityIds: [component.id],
        });
      }
    }
    if (part.simulation.model === 'low' || part.simulation.model === 'high' || part.simulation.model === 'clock') {
      hasSupply = true;
    }
    if (part.symbol !== 'source') continue;
    hasSupply = true;
    const positive = pinNet('plus');
    const negative = pinNet('minus');
    if (!positive || !negative) continue;
    if (positive === negative) {
      electrical.push({
        code: 'SHORTED_SUPPLY', severity: 'error',
        message: component.reference + ' has its positive and negative terminals on the same net.',
        entityIds: [component.id],
      });
      continue;
    }
    const [first, second] = positive.id < negative.id ? [positive, negative] : [negative, positive];
    const voltage = (positive === first ? 1 : -1) * component.values.voltage!;
    const otherSupplies = supplyPairs.get(first) ?? new Map();
    const previous = otherSupplies.get(second);
    if (previous && previous.voltage !== voltage) {
      electrical.push({
        code: 'CONFLICTING_SUPPLIES', severity: 'error',
        message: 'DC sources specify different voltages across the same two nets.',
        entityIds: [previous.id, component.id],
      });
    } else {
      otherSupplies.set(second, { voltage, id: component.id });
    }
    supplyPairs.set(first, otherSupplies);
  }
  if (circuit.components.length > 0 && !hasSupply) {
    electrical.push({
      code: 'MISSING_SUPPLY', severity: 'warning',
      message: 'No DC source is present. This may be intentional for an unpowered or partial circuit.',
      entityIds: [],
    });
  }
  return { nets, netByEndpoint, structural, electrical };
}

export function createNetlist(circuit: Circuit, analysis = analyzeCircuit(circuit)) {
  if (analysis.structural.length > 0) {
    throw new Error('Resolve invalid circuit references before exporting a netlist.');
  }
  return {
    netlistVersion: '1.0.0',
    components: circuit.components.map(({ id, partId, partRevision, reference, values }) =>
      ({ id, partId, partRevision, reference, values })),
    nets: analysis.nets.flatMap(({ id, aliases, members }) => {
      const pins = members.filter(member => member.kind === 'pin');
      return pins.length ? [{ id, aliases, pins }] : [];
    }),
    diagnostics: analysis.electrical,
  };
}
