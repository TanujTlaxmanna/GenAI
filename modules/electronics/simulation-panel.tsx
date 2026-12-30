'use client';

import { useMemo, useState } from 'react';
import type { CircuitAnalysis } from '../circuit-engine/connectivity';
import type { Circuit } from '../circuit-engine/types';
import { maximumProbes, type CircuitAnalysisRequest, type Signal } from '../circuit-simulation/session';
import type { Pace } from '../circuit-simulation/protocol';
import { download } from './download';
import { useSimulation } from './simulation-use';
import styles from './checkpoint-two.module.css';

const states = {
  idle: 'Ready', running: 'Running', paused: 'Paused', completed: 'Completed',
  stopped: 'Stopped · partial trace', failed: 'Failed',
};
const paceOptions: Pace[] = ['slow', 'normal', 'fast'];

export function SimulationControls({ controller, onStart, canStart, canExport }: {
  controller: ReturnType<typeof useSimulation>; onStart: () => void; canStart: boolean; canExport: boolean;
}) {
  const { run, pace, changePace, reset, control, stop } = controller;
  const active = run.state === 'running' || run.state === 'paused';
  const data = useMemo(() => run.chunks.flatMap(chunk => Array.from(chunk)), [run.chunks]);
  const stride = (run.info?.signals.length ?? 0) + 1;
  const count = data.length / stride;
  const axisName = run.info?.axis === 'hertz' ? 'Frequency (Hz)' : run.info?.axis === 'seconds' ? 'Time (s)' : 'Operating point';

  function exportCsv() {
    const info = run.info;
    if (!info) return;
    const quote = (value: string) => {
      const safe = /^[=+@-]/.test(value) ? "'" + value : value;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const heading = [axisName, ...info.signals.map(signal => signal.name + ' (' + signal.unit + ')')];
    const rows = Array.from({ length: count }, (_, index) => {
      const offset = index * stride;
      return [String(data[offset]), ...info.signals.map((signal, column) =>
        signal.unit === 'logic' ? logicText(data[offset + column + 1]!) : String(data[offset + column + 1]))].join(',');
    });
    download('simulation-' + run.state + '.csv', [heading.map(quote).join(','), ...rows].join('\n') + '\n', 'text/csv');
  }

  return <div className={styles.stack}>
    <div className={styles.actions} aria-label="Simulation controls">
      <button type="button" disabled={!canStart || active} onClick={onStart}>Start</button>
      {run.state === 'paused' ? <button type="button" onClick={() => control('resume')}>Resume</button>
        : <button type="button" disabled={run.state !== 'running'} onClick={() => control('pause')}>Pause</button>}
      <button type="button" disabled={!active} onClick={stop}>Stop</button>
      <button type="button" disabled={run.state === 'idle'} onClick={reset}>Reset</button>
      <label>Playback speed
        <select value={pace} onChange={event => changePace(event.currentTarget.value as Pace)}>
          {paceOptions.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      {canExport && <button type="button" disabled={!count} onClick={exportCsv}>Download CSV</button>}
    </div>
    <p role="status">{states[run.state]}{run.info ? ' · ' + count + ' / ' + run.info.total + ' samples' : ''}</p>
    {run.error && <p className={styles.error} role="alert">{run.error}</p>}
    {run.info && <div className={styles.stack}>
      <p className={styles.help}>{run.info.engine} · {axisName}</p>
      {run.info.notes.map(note => <p key={note} className={styles.help}>{note}</p>)}
      {count > 0 && <div className={styles.traces}>
        {run.info.signals.map((signal, index) => <Trace key={signal.id} signal={signal} data={data}
          stride={stride} column={index + 1} axis={run.info!.axis} />)}
      </div>}
    </div>}
  </div>;
}

function logicText(value: number): string { return ['0', '1', 'X', 'Z'][value] ?? 'X'; }

function Trace({ signal, data, stride, column, axis }: {
  signal: Signal; data: number[]; stride: number; column: number; axis: 'point' | 'seconds' | 'hertz';
}) {
  const points = Array.from({ length: data.length / stride }, (_, index) =>
    [data[index * stride]!, data[index * stride + column]!] as const);
  const isLogic = signal.unit === 'logic';
  const displayY = (value: number) => isLogic && value > 1 ? 0.5 : value;
  const xAxis = (value: number) => axis === 'hertz' ? Math.log10(value) : value;
  const minimum = isLogic ? 0 : Math.min(...points.map(([, value]) => value));
  const maximum = isLogic ? 1 : Math.max(...points.map(([, value]) => value));
  const first = xAxis(points[0]![0]);
  const last = xAxis(points.at(-1)![0]);
  const positions = points.map(([x, y]) => [
    last === first ? 10 : 10 + 620 * (xAxis(x) - first) / (last - first),
    maximum === minimum ? 39 : 66 - 54 * (displayY(y) - minimum) / (maximum - minimum),
  ]);
  const path = positions.map(([x, y], index) => index === 0 ? 'M ' + x + ' ' + y
    : isLogic ? 'H ' + x + ' V ' + y : 'L ' + x + ' ' + y).join(' ');
  const latest = points.at(-1)![1];

  return <figure className={styles.trace}>
    <figcaption>{signal.name} <output>{isLogic ? logicText(latest) : latest.toPrecision(5) + ' ' + signal.unit}</output></figcaption>
    {axis !== 'point' && <svg viewBox="0 0 640 78" preserveAspectRatio="none" role="img" aria-label={signal.name + ' waveform'}>
      <path className={styles.gridLines} d="M 10 12 H 630 M 10 39 H 630 M 10 66 H 630" />
      <path className={styles.traceLine} d={path} />
      {isLogic && positions.map(([x, y], index) => points[index]![1] > 1 &&
        <circle key={index} cx={x} cy={y} r="2.5"><title>{logicText(points[index]![1])}</title></circle>)}
    </svg>}
  </figure>;
}

export function CircuitSimulationPanel({ circuit, revision, analysis, canSimulate, canExport }: {
  circuit: Circuit; revision: number; analysis: CircuitAnalysis; canSimulate: boolean; canExport: boolean;
}) {
  const controller = useSimulation(circuit, revision);
  const [kind, setKind] = useState<CircuitAnalysisRequest['analysis']>('dc');
  const [duration, setDuration] = useState(0.05);
  const [steps, setSteps] = useState(201);
  const [startHz, setStartHz] = useState(10);
  const [endHz, setEndHz] = useState(100000);
  const [sourceId, setSource] = useState('');
  const [probeIds, setProbes] = useState<string[]>([]);
  const netList = analysis.nets.filter(net => net.members.some(member => member.kind === 'pin'));
  const sources = circuit.components.filter(component => component.partId === 'ideal-dc-source');
  const probes = probeIds.filter(id => netList.some(net => net.id === id));
  const active = controller.run.state === 'running' || controller.run.state === 'paused';

  if (!canSimulate) return <p className={styles.panel}>Simulation is disabled by this workspace host.</p>;
  return <section className={styles.panel} aria-label="Circuit simulation">
    <h2>Circuit simulation</h2>
    <div className={styles.fields}>
      <label>Analysis
        <select value={kind} disabled={active} onChange={event => {
          setKind(event.currentTarget.value as CircuitAnalysisRequest['analysis']);
          controller.reset();
        }}>
          <option value="dc">DC operating point</option><option value="transient">Transient step</option>
          <option value="ac">AC frequency response</option><option value="digital">Digital logic</option>
        </select>
      </label>
      {(kind === 'transient' || kind === 'digital') && <label>Duration (s)
        <input type="number" step="any" value={duration} disabled={active} onChange={event => setDuration(Number(event.currentTarget.value))} />
      </label>}
      {kind !== 'dc' && <label>Samples<input type="number" value={steps} min="2" max="601"
        disabled={active} onChange={event => setSteps(Number(event.currentTarget.value))} /></label>}
      {kind === 'ac' && <>
        <label>Start frequency (Hz)<input type="number" step="any" value={startHz}
          disabled={active} onChange={event => setStartHz(Number(event.currentTarget.value))} /></label>
        <label>End frequency (Hz)<input type="number" step="any" value={endHz}
          disabled={active} onChange={event => setEndHz(Number(event.currentTarget.value))} /></label>
        <label>AC excitation<select value={sourceId} disabled={active} onChange={event => setSource(event.currentTarget.value)}>
          <option value="">First voltage source</option>
          {sources.map(source => <option value={source.id} key={source.id}>{source.reference}</option>)}
        </select></label>
      </>}
    </div>
    {!!netList.length && <details><summary>Probes · {probes.length ? probes.length + ' selected' : 'first three nets'}</summary>
      <div className={styles.probes}>
        {netList.map((net, index) => <label key={net.id}>
          <input type="checkbox" checked={probes.includes(net.id)} disabled={active ||
            (probes.length >= maximumProbes && !probes.includes(net.id))}
          onChange={event => setProbes(event.currentTarget.checked ? [...probes, net.id] : probes.filter(id => id !== net.id))} />
          {net.aliases.join(' / ') || 'N' + (index + 1)}
          {' · ' + net.members.flatMap(member => {
            if (member.kind !== 'pin') return [];
            const component = circuit.components.find(component => component.id === member.instanceId);
            return component ? [component.reference + '.' + member.pinId] : [];
          }).slice(0, 3).join(', ')}
        </label>)}
      </div>
    </details>}
    <SimulationControls controller={controller} canStart={circuit.components.length > 0} canExport={canExport}
      onStart={() => controller.start({ analysis: kind, circuit, probeIds: probes, samples: steps, duration, startHz, endHz,
        sourceId: sources.some(source => source.id === sourceId) ? sourceId : undefined })} />
  </section>;
}
