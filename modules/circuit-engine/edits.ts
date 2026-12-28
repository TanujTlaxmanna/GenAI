import { getPart, type Part } from '../component-library/catalogue';
import { breadboardHeight, schematicHeight } from './breadboard';
import { analyzeCircuit } from './connectivity';
import { endpointKey, type Circuit, type Endpoint, type Id, type Point, type Pose, type View } from './types';

export const gridSize = 16;
export const canvasWidth = 800;
export const maximumDiagramY = 4000;
export const maximumBoards = 8;
export const maximumParts = 250;

export function diagramHeight(circuit: Circuit, view: View): number {
  const baseline = view === 'breadboard' ? breadboardHeight(circuit.breadboards.length) : schematicHeight;
  const layout = circuit.views[view];
  return Math.max(baseline,
    ...circuit.components.map(component => component.poses[view].y + 48),
    ...circuit.junctions.map(junction => junction.positions[view].y + 48),
    ...layout.annotations.map(note => note.position.y + 48),
    ...layout.routes.flatMap(route => route.points.map(point => point.y + 48)));
}

export function snap(point: Point, height = schematicHeight): Point {
  return {
    x: Math.max(32, Math.min(canvasWidth - 32, Math.round(point.x / gridSize) * gridSize)),
    y: Math.max(32, Math.min(height - 32, maximumDiagramY, Math.round(point.y / gridSize) * gridSize)),
  };
}

export function nextReference(circuit: Circuit, prefix: string): string {
  const used = new Set(circuit.components.map(component => component.reference));
  let index = 1;
  while (used.has(prefix + index)) index++;
  return prefix + index;
}

export function stageComponent(circuit: Circuit, part: Part, id: Id, view: View, at?: Point): Circuit {
  if (circuit.components.length >= maximumParts) throw new Error('This circuit has reached its component limit.');
  const offset = circuit.components.length;
  const poses: Record<View, Pose> = {
    schematic: { x: 128 + (offset % 6) * 112, y: 128 + (Math.floor(offset / 6) % 4) * 112, quarterTurns: 0 },
    breadboard: { x: 112 + (offset % 7) * 96, y: 76 + (Math.floor(offset / 7) % 2) * 60, quarterTurns: 0 },
  };
  if (at) poses[view] = {
    ...snap(at, diagramHeight(circuit, view)), quarterTurns: 0,
  };
  const values = Object.fromEntries(Object.entries(part.parameters).map(([key, parameter]) => [key, parameter.defaultValue]));
  return {
    ...circuit, components: [...circuit.components, {
      id, partId: part.id, partRevision: part.revision, reference: nextReference(circuit, part.prefix), poses, values,
    }],
  };
}

export function editPose(circuit: Circuit, id: Id, view: View, next: Pose): Circuit {
  const previous = circuit.components.find(component => component.id === id)?.poses[view];
  if (!previous || (previous.x === next.x && previous.y === next.y && previous.quarterTurns === next.quarterTurns)) {
    return circuit;
  }
  return {
    ...circuit,
    components: circuit.components.map(component => component.id === id
      ? { ...component, poses: { ...component.poses, [view]: next } } : component),
    attachments: view === 'breadboard'
      ? circuit.attachments.filter(attachment => attachment.pin.instanceId !== id) : circuit.attachments,
  };
}

export function copyComponent(circuit: Circuit, id: Id, newId: Id, view: View): Circuit {
  const original = circuit.components.find(component => component.id === id);
  const part = original && getPart(original.partId, original.partRevision);
  if (!original || !part) return circuit;
  const next = stageComponent(circuit, part, newId, view, {
    x: original.poses[view].x + gridSize * 2, y: original.poses[view].y + gridSize * 2,
  });
  const copy = next.components.at(-1)!;
  return {
    ...next, components: [...next.components.slice(0, -1), {
      ...copy,
      values: { ...original.values },
      poses: { ...copy.poses, [view]: { ...copy.poses[view], quarterTurns: original.poses[view].quarterTurns } },
    }],
  };
}

export function removeEntity(circuit: Circuit, id: Id): Circuit {
  const remaining = (endpoint: Endpoint) => {
    switch (endpoint.kind) {
      case 'pin': return endpoint.instanceId !== id;
      case 'hole': return endpoint.boardId !== id;
      case 'junction': return endpoint.junctionId !== id;
    }
  };
  const connections = circuit.connections.filter(connection => connection.id !== id && connection.ends.every(remaining));
  const connectionIds = new Set(connections.map(connection => connection.id));
  const cleanView = (view: Circuit['views'][View]) => ({
    routes: view.routes.filter(route => connectionIds.has(route.connectionId)),
    annotations: view.annotations.filter(annotation => annotation.id !== id),
  });
  return {
    components: circuit.components.filter(component => component.id !== id),
    breadboards: circuit.breadboards.filter(board => board.id !== id),
    junctions: circuit.junctions.filter(junction => junction.id !== id),
    attachments: circuit.attachments.filter(({ pin, hole }) => remaining(pin) && remaining(hole)),
    connections,
    netLabels: circuit.netLabels.filter(label => label.id !== id && remaining(label.endpoint)),
    views: { schematic: cleanView(circuit.views.schematic), breadboard: cleanView(circuit.views.breadboard) },
  };
}

export function connectEndpoints(circuit: Circuit, id: Id, first: Endpoint, second: Endpoint): Circuit {
  const next = { ...circuit, connections: [...circuit.connections, { id, ends: [first, second] as [Endpoint, Endpoint] }] };
  const problem = analyzeCircuit(next).structural[0];
  if (problem) throw new Error(problem.message);
  return next;
}

export function seatPin(circuit: Circuit, a: Endpoint, b: Endpoint): Circuit {
  const pin = a.kind === 'pin' ? a : b.kind === 'pin' ? b : null;
  const hole = a.kind === 'hole' ? a : b.kind === 'hole' ? b : null;
  if (!pin || !hole) throw new Error('Choose a component pin and a breadboard hole.');
  const next = {
    ...circuit, attachments: [
      ...circuit.attachments.filter(attachment => endpointKey(attachment.pin) !== endpointKey(pin)),
      { pin, hole },
    ],
  };
  const problem = analyzeCircuit(next).structural[0];
  if (problem) throw new Error(problem.message);
  return next;
}
