export type Id = string;
export type Point = { x: number; y: number };
export type View = 'breadboard' | 'schematic';
export type Pose = Point & { quarterTurns: 0 | 1 | 2 | 3 };

export type PinEndpoint = { kind: 'pin'; instanceId: Id; pinId: string };
export type HoleEndpoint = { kind: 'hole'; boardId: Id; holeId: string };
export type Endpoint = PinEndpoint | HoleEndpoint | { kind: 'junction'; junctionId: Id };

export type Component = {
  id: Id;
  partId: string;
  partRevision: string;
  reference: string;
  values: Record<string, number>;
  poses: Record<View, Pose>;
};

export type Board = { id: Id; topology: 'continuous' | 'split'; topologyRevision: '1.0.0' };
export type Connection = { id: Id; ends: [Endpoint, Endpoint] };
export type Label = { id: Id; endpoint: Endpoint; name: string };
export type Diagnostic = {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  entityIds: readonly Id[];
};

export type Circuit = {
  components: Component[];
  breadboards: Board[];
  attachments: { pin: PinEndpoint; hole: HoleEndpoint }[];
  junctions: { id: Id; positions: Record<View, Point> }[];
  connections: Connection[];
  netLabels: Label[];
  views: Record<View, {
    routes: { connectionId: Id; points: Point[]; color: string }[];
    annotations: { id: Id; text: string; position: Point }[];
  }>;
};

export function newCircuit(): Circuit {
  return {
    components: [], breadboards: [{ id: 'board-1', topology: 'split', topologyRevision: '1.0.0' }],
    attachments: [], junctions: [], connections: [], netLabels: [],
    views: { breadboard: { routes: [], annotations: [] }, schematic: { routes: [], annotations: [] } },
  };
}

export function endpointKey(endpoint: Endpoint): string {
  switch (endpoint.kind) {
    case 'pin': return 'pin:' + endpoint.instanceId + ':' + endpoint.pinId;
    case 'hole': return 'hole:' + endpoint.boardId + ':' + endpoint.holeId;
    case 'junction': return 'junction:' + endpoint.junctionId;
  }
}
