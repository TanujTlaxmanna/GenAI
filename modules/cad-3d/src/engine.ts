import type { MeshData } from '@engineering-platform/geometry-engine';
import type { Pose } from '@engineering-platform/physics-engine';
import type { CadSection } from './document';

type SimulationFrame = { tick: number; poses: Pose[] };
export type EngineRequest = { requestId: number } & (
  | { kind: 'geometry' | 'initialize'; section: CadSection }
  | { kind: 'step'; count: number }
  | { kind: 'reset' }
);
export type EngineResponse = { requestId: number } & (
  | { kind: 'geometry'; meshes: MeshData[] }
  | { kind: 'frame'; frame: SimulationFrame }
  | { kind: 'reset' }
  | { kind: 'error'; code: string; message: string }
);

export function connectEngine() {
  const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<number, { resolve: (reply: EngineResponse) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  let requestId = 0;
  let closed = false;
  function dispose(error = new Error('The CAD worker was closed.')) {
    closed = true;
    worker.terminate();
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    pending.clear();
  }
  worker.onmessage = ({ data }: MessageEvent<EngineResponse>) => {
    const request = pending.get(data.requestId);
    if (!request) return;
    pending.delete(data.requestId);
    clearTimeout(request.timer);
    if (data.kind === 'error') request.reject(new Error(`${data.code}: ${data.message}`));
    else request.resolve(data);
  };
  worker.onerror = () => dispose(new Error('The CAD worker failed to load or stopped responding.'));
  return {
    send(command: EngineRequest extends infer T ? T extends EngineRequest ? Omit<T, 'requestId'> : never : never) {
      return new Promise<EngineResponse>((resolve, reject) => {
        if (closed) { reject(new Error('The CAD worker is unavailable.')); return; }
        const id = ++requestId;
        const timer = setTimeout(() => dispose(new Error('The CAD worker exceeded its time limit.')), 15_000);
        pending.set(id, { resolve, reject, timer });
        worker.postMessage({ ...command, requestId: id });
      });
    },
    dispose,
  };
}
