import { createAnalogSession } from './analog';
import { createDigitalSession } from './digital';
import type { Command, Pace, Reply, RunKey, RunState } from './protocol';
import type { Session } from './session';

const port = self as unknown as {
  onmessage: (event: MessageEvent<Command>) => void;
  postMessage: (reply: Reply, transfer?: Transferable[]) => void;
};

type Run = RunKey & {
  sequence: number;
  pace: Pace;
  state: RunState;
  session?: Session;
  count: number;
  timer?: ReturnType<typeof setTimeout>;
};
type Payload<T> = T extends Reply ? Omit<T, keyof RunKey | 'sequence'> : never;
const batchSize = { slow: 4, normal: 16, fast: 48 };
let current: Run | undefined;

function send(run: Run, payload: Payload<Reply>, transfer?: Transferable[]) {
  port.postMessage({ ...payload, runId: run.runId, sourceRevision: run.sourceRevision, sequence: run.sequence++ }, transfer);
}

function setState(run: Run, state: RunState) {
  run.state = state;
  clearTimeout(run.timer);
  run.timer = undefined;
  send(run, { kind: 'state', state });
}

function schedule(run: Run) {
  if (run.timer !== undefined || !run.session || run.state !== 'running') return;
  run.timer = setTimeout(() => {
    run.timer = undefined;
    if (run !== current || run.state !== 'running' || !run.session) return;
    try {
      const { session } = run;
      const values: number[] = [];
      const deadline = performance.now() + 12;
      for (let sample = 0; sample < batchSize[run.pace] && run.count < session.total; sample++) {
        const point = session.next();
        values.push(point.x, ...point.values);
        run.count++;
        if (performance.now() > deadline) break;
      }
      if (values.length) {
        const data = new Float64Array(values);
        send(run, { kind: 'samples', data }, [data.buffer]);
      }
      if (run.count === session.total) setState(run, 'completed');
      else schedule(run);
    } catch (error) {
      fail(run, error);
    }
  }, run.pace === 'fast' ? 4 : 28);
}

function fail(run: Run, error: unknown) {
  if (run !== current || run.state === 'stopped') return;
  send(run, { kind: 'error', message: error instanceof Error ? error.message : 'Simulation failed.' });
  setState(run, 'failed');
}

async function start(command: Extract<Command, { kind: 'start' }>) {
  if (current) clearTimeout(current.timer);
  const run: Run = {
    runId: command.runId, sourceRevision: command.sourceRevision,
    sequence: 0, pace: command.pace, state: 'running', count: 0,
  };
  current = run;
  try {
    const request = command.request;
    const session = request.analysis === 'firmware'
      ? (await import('./avr')).createFirmwareSession(request)
      : request.analysis === 'digital' ? createDigitalSession(request) : createAnalogSession(request);
    if (run !== current || (run.state as RunState) === 'stopped') return;
    run.session = session;
    send(run, { kind: 'started', info: {
      axis: session.axis, engine: session.engine, signals: session.signals, notes: session.notes, total: session.total,
    } });
    schedule(run);
  } catch (error) { fail(run, error); }
}

port.onmessage = ({ data }) => {
  if (data.kind === 'start') { void start(data); return; }
  const run = current;
  if (!run || run.runId !== data.runId || run.sourceRevision !== data.sourceRevision) return;
  if (data.kind === 'pace') run.pace = data.pace;
  if (data.kind === 'pause' && run.state === 'running') setState(run, 'paused');
  if (data.kind === 'resume' && run.state === 'paused') { setState(run, 'running'); schedule(run); }
  if (data.kind === 'stop' && (run.state === 'running' || run.state === 'paused')) setState(run, 'stopped');
};
