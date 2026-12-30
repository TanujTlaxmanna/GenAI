import type { AnalysisRequest, Axis, Signal } from './session';

export type Pace = 'slow' | 'normal' | 'fast';
export type RunState = 'running' | 'paused' | 'completed' | 'stopped' | 'failed';
export type RunKey = { runId: string; sourceRevision: number };

export type Command = RunKey & (
  { kind: 'start'; request: AnalysisRequest; pace: Pace } |
  { kind: 'pause' | 'resume' | 'stop' } |
  { kind: 'pace'; pace: Pace }
);

export type RunInfo = { axis: Axis; engine: string; signals: Signal[]; notes: string[]; total: number };
export type Reply = RunKey & { sequence: number } & (
  { kind: 'started'; info: RunInfo } |
  { kind: 'samples'; data: Float64Array } |
  { kind: 'state'; state: RunState } |
  { kind: 'error'; message: string }
);
