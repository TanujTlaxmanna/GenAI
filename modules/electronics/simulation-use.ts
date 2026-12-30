'use client';

import { useEffect, useRef, useState } from 'react';
import type { Command, Pace, Reply, RunInfo, RunKey, RunState } from '../circuit-simulation/protocol';
import type { AnalysisRequest } from '../circuit-simulation/session';

type Active = RunKey & { worker: Worker; sequence: number };
export type Snapshot = {
  info?: RunInfo;
  state: RunState | 'idle';
  chunks: Float64Array[];
  error?: string;
};

export function useSimulation(source: unknown, sourceRevision: number) {
  const active = useRef<Active | null>(null);
  const [pace, setPace] = useState<Pace>('normal');
  const [run, setRun] = useState<Snapshot>({ state: 'idle', chunks: [] });

  useEffect(() => {
    setRun({ state: 'idle', chunks: [] });
    return () => {
      active.current?.worker.terminate();
      active.current = null;
    };
  }, [source, sourceRevision]);

  function reset() {
    active.current?.worker.terminate();
    active.current = null;
    setRun({ state: 'idle', chunks: [] });
  }

  function start(request: AnalysisRequest) {
    reset();
    let worker: Worker;
    try {
      worker = new Worker(new URL('../circuit-simulation/simulation.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      setRun({ state: 'failed', chunks: [], error: 'This browser could not start a simulation worker.' });
      return;
    }
    const handle: Active = { worker, runId: crypto.randomUUID(), sourceRevision, sequence: -1 };
    active.current = handle;
    setRun({ state: 'running', chunks: [] });
    worker.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (active.current !== handle || data.runId !== handle.runId || data.sourceRevision !== handle.sourceRevision ||
          data.sequence <= handle.sequence) return;
      handle.sequence = data.sequence;
      switch (data.kind) {
        case 'started': setRun(previous => ({ ...previous, info: data.info })); break;
        case 'samples': setRun(previous => ({ ...previous, chunks: [...previous.chunks, data.data] })); break;
        case 'error': setRun(previous => ({ ...previous, error: data.message })); break;
        case 'state':
          setRun(previous => ({ ...previous, state: data.state }));
          if (data.state === 'completed' || data.state === 'failed' || data.state === 'stopped') {
            worker.terminate();
            active.current = null;
          }
          break;
      }
    };
    worker.onerror = () => {
      if (active.current !== handle) return;
      worker.terminate();
      active.current = null;
      setRun(previous => ({ ...previous, state: 'failed', error: 'The simulation worker ended unexpectedly.' }));
    };
    const message: Command = { kind: 'start', request, pace, runId: handle.runId, sourceRevision };
    worker.postMessage(message);
  }

  function control(kind: 'pause' | 'resume') {
    const handle = active.current;
    if (handle) handle.worker.postMessage({ kind, runId: handle.runId, sourceRevision: handle.sourceRevision } satisfies Command);
  }

  function stop() {
    active.current?.worker.terminate();
    active.current = null;
    setRun(previous => ({ ...previous, state: 'stopped' }));
  }

  function changePace(next: Pace) {
    setPace(next);
    const handle = active.current;
    if (handle) handle.worker.postMessage({
      kind: 'pace', pace: next, runId: handle.runId, sourceRevision: handle.sourceRevision,
    } satisfies Command);
  }

  return { run, pace, start, stop, reset, changePace, control };
}
