import { evaluateGeometry } from '@engineering-platform/geometry-engine';
import { createSimulation } from '@engineering-platform/physics-engine';
import { runProgram } from '../../codeblocks-3d/src/program';
import { CadDocumentError, newBoolean, readSection, roots } from './document';
import type { EngineRequest, EngineResponse } from './engine';
import { exportModel, importModel, inspectMesh, worldSurface } from './mesh-files';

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
      return;
    }
    if (request.kind === 'step') {
      if (!simulation) throw new Error('Initialize the simulation first.');
      simulation.step(request.count);
      scope.postMessage({ requestId, kind: 'frame', frame: simulation.snapshot() });
      return;
    }
    if (request.kind === 'program') {
      scope.postMessage({ requestId, kind: 'program', instructions: runProgram(request.program, request.limit) });
      return;
    }
    if (request.kind === 'import') {
      const feature = await importModel(request.bytes, request.format, request.units, request.name);
      scope.postMessage({ requestId, kind: 'import', feature });
      return;
    }
    const { data } = readSection(request.section);
    if (request.kind === 'geometry' || request.kind === 'manufacturing') {
      const features = [...data.features];
      if (request.kind === 'manufacturing' && ['inspect', 'stl', '3mf'].includes(request.format)) {
        const [first, ...rest] = roots(data);
        let previous = first?.id;
        for (const feature of rest) {
          if (!previous) break;
          const union = newBoolean('union', [previous, feature.id]);
          features.push(union);
          previous = union.id;
        }
      }
      const meshes = await evaluateGeometry(features);
      if (request.kind === 'manufacturing') {
        const surface = worldSurface(roots({ ...data, features }), meshes);
        if (request.format === 'inspect') {
          scope.postMessage({ requestId, kind: 'inspection', report: inspectMesh(surface) });
        } else {
          const file = exportModel(surface, request.format);
          scope.postMessage({ requestId, kind: 'export', file }, file instanceof ArrayBuffer ? [file] : []);
        }
      } else {
        const buffers = meshes.flatMap(mesh => [mesh.vertices.buffer, mesh.triangles.buffer]);
        scope.postMessage({ requestId, kind: 'geometry', meshes }, buffers);
      }
      return;
    }
    const solids = roots(data);
    if (solids.some(solid => solid.kind !== 'primitive' || solid.shape === 'torus')) {
      scope.postMessage({ requestId, kind: 'error', code: 'UNSUPPORTED_OPERATION',
        message: 'Simulation requires convex primitive bodies. Imported meshes, profiles, toruses and derived features are excluded.' });
      return;
    }
    const meshes = await evaluateGeometry(solids);
    const bodies = solids.map(({ id, body, transform }, index) => ({
      id, ...body, ...transform, vertices: meshes[index].vertices,
    }));
    const next = await createSimulation(bodies, data.joints);
    simulation?.dispose();
    simulation = next;
    scope.postMessage({ requestId, kind: 'frame', frame: simulation.snapshot() });
  } catch (error) {
    scope.postMessage({
      requestId, kind: 'error',
      code: error instanceof CadDocumentError ? error.code : 'EVALUATION_FAILURE',
      message: error instanceof Error ? error.message : 'CAD worker error.',
    });
  }
}

scope.onmessage = ({ data }) => { queue = queue.then(() => handle(data)); };
