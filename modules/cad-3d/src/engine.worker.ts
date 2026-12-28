import { evaluateGeometry } from '@engineering-platform/geometry-engine';
import { createSimulation } from '@engineering-platform/physics-engine';
import { CadDocumentError, readSection, roots } from './document';
import type { EngineRequest, EngineResponse } from './engine';

let simulation: Awaited<ReturnType<typeof createSimulation>> | undefined;
let queue = Promise.resolve();
const scope = self as unknown as {
  onmessage: (event: MessageEvent<EngineRequest>) => void;
  postMessage: (reply: EngineResponse, transfer?: Transferable[]) => void;
};

async function handle(request: EngineRequest) {
  const { requestId } = request;
  try {
    if (request.kind === 'reset') {
      simulation?.dispose();
      simulation = undefined;
      scope.postMessage({ requestId, kind: 'reset' });
    } else if (request.kind === 'step') {
      if (!simulation) throw new Error('Initialize the simulation first.');
      simulation.step(request.count);
      scope.postMessage({ requestId, kind: 'frame', frame: simulation.snapshot() });
    } else {
      const { data } = readSection(request.section);
      if (request.kind === 'geometry') {
        const meshes = await evaluateGeometry(data.features);
        const buffers = meshes.flatMap(mesh => [mesh.vertices.buffer, mesh.triangles.buffer]);
        scope.postMessage({ requestId, kind: 'geometry', meshes }, buffers);
        return;
      }
      const solids = roots(data);
      if (solids.some(solid => solid.kind === 'boolean')) {
        scope.postMessage({ requestId, kind: 'error', code: 'UNSUPPORTED_OPERATION',
          message: 'The initial solver supports primitive bodies only. Remove Boolean results before a simulation.' });
        return;
      }
      const meshes = await evaluateGeometry(solids);
      const bodies = solids.map(({ id, body, transform }, index) => ({
        id, ...body, ...transform, vertices: meshes[index].vertices,
      }));
      const next = await createSimulation(bodies);
      simulation?.dispose();
      simulation = next;
      scope.postMessage({ requestId, kind: 'frame', frame: simulation.snapshot() });
    }
  } catch (error) {
    scope.postMessage({
      requestId, kind: 'error',
      code: error instanceof CadDocumentError ? error.code : 'EVALUATION_FAILURE',
      message: error instanceof Error ? error.message : 'CAD worker error.',
    });
  }
}

scope.onmessage = ({ data }) => { queue = queue.then(() => handle(data)); };
