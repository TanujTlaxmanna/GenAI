import { uno } from '../embedded-ide/boards';
import { parseIntelHex } from '../embedded-ide/intel-hex';
import { parseBundle, type SketchBundle } from './bundle';

export type FirmwareResult = { hex: string; log?: string };
export type BuildContext = { projectId: string; revision: number; signal: AbortSignal };
export type CompileAdapter = (source: SketchBundle, context: BuildContext) => Promise<FirmwareResult>;

type Request = <Result>(path: string, options: {
  method: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string; signal?: AbortSignal;
}) => Promise<Result>;

type Job = {
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' | 'timeout';
  diagnostics?: { message: string }[];
  artifactAssetIds?: string[];
};

function wait(delay: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, delay);
    function abort() { clearTimeout(timer); reject(signal.reason); }
    signal.addEventListener('abort', abort, { once: true });
  });
}

export function createCompileAdapter(
  request: Request, readHexArtifact: (assetIds: string[], signal: AbortSignal) => Promise<string>,
  pollMilliseconds = 800,
): CompileAdapter {
  return async (source, { projectId, revision, signal }) => {
    const bundle = parseBundle(source);
    const jobSignal = AbortSignal.any([signal, AbortSignal.timeout(120000)]);
    const queued = await request<{ jobId: string }>('/projects/' + encodeURIComponent(projectId) + '/compile-jobs', {
      method: 'POST', idempotencyKey: crypto.randomUUID(), signal: jobSignal,
      body: { revision, boardTarget: uno.fqbn, toolchain: 'arduino-cli', sourceFiles: bundle.files },
    });
    const path = '/compile-jobs/' + encodeURIComponent(queued.jobId);
    try {
      while (true) {
        jobSignal.throwIfAborted();
        const job = await request<Job>(path, { method: 'GET', signal: jobSignal });
        const log = job.diagnostics?.map(item => item.message).join('\n');
        if (job.status === 'succeeded') {
          const hex = await readHexArtifact(job.artifactAssetIds ?? [], jobSignal);
          parseIntelHex(hex, uno.flashBytes);
          return { hex, log };
        }
        if (job.status !== 'queued' && job.status !== 'running') {
          throw new Error(log || 'Firmware compilation ended with status ' + job.status + '.');
        }
        await wait(pollMilliseconds, jobSignal);
      }
    } catch (error) {
      if (jobSignal.aborted) {
        await request(path + '/cancel', { method: 'POST', signal: AbortSignal.timeout(3000) }).catch(() => {});
      }
      throw error;
    }
  };
}
