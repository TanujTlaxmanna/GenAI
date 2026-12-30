'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { defaultFirmwareProbes, maximumProbes } from '../circuit-simulation/session';
import { boardProfiles, uno, unoExamples } from '../embedded-ide/boards';
import { parseIntelHex } from '../embedded-ide/intel-hex';
import { bundleVersion, maximumBundleSize, parseBundle, type SourceFile } from '../firmware-compiler/bundle';
import type { CompileAdapter } from '../firmware-compiler/jobs';
import { download } from './download';
import { SimulationControls } from './simulation-panel';
import { useSimulation } from './simulation-use';
import styles from './checkpoint-two.module.css';

const SourceEditor = dynamic(() => import('../embedded-ide/source-editor'), {
  ssr: false, loading: () => <p role="status">Loading the code editor…</p>,
});

export function FirmwarePanel({ projectId, revision, deviceTier, canEdit, canExport, canSimulate, compileAdapter }: {
  projectId: string; revision: number; deviceTier: 'phone' | 'tablet' | 'desktop'; canEdit: boolean;
  canExport: boolean; canSimulate: boolean; compileAdapter?: CompileAdapter;
}) {
  const [files, setFiles] = useState<SourceFile[]>([{ path: 'sketch.ino', content: unoExamples.blink }]);
  const [boardId, selectBoard] = useState<string>(uno.id);
  const [filename, selectFile] = useState('sketch.ino');
  const [newFile, setNewFile] = useState('');
  const [hex, setHex] = useState('');
  const [artifact, setArtifact] = useState('');
  const [duration, setDuration] = useState(0.16);
  const [pinIds, setPins] = useState(defaultFirmwareProbes);
  const [error, setError] = useState('');
  const [log, setLog] = useState('');
  const [busy, setBusy] = useState(false);
  const build = useRef<AbortController | null>(null);
  const controller = useSimulation(hex, revision);
  const selected = files.find(file => file.path === filename) ?? files[0]!;
  const editable = canEdit && !busy;
  const active = controller.run.state === 'running' || controller.run.state === 'paused';

  useEffect(() => () => build.current?.abort(), []);

  function bundle(next = files) {
    return parseBundle({ schemaVersion: bundleVersion, boardId, files: next });
  }

  function setSource(next: SourceFile[]) {
    setFiles(next);
    setError('');
    if (artifact === 'Compiled from this sketch') { setHex(''); setArtifact(''); }
  }

  const report = (reason: unknown) => setError(reason instanceof Error ? reason.message : 'The firmware operation failed.');
  const updateText = (content: string) => setSource(files.map(file => file.path === selected.path ? { ...file, content } : file));

  async function compile() {
    if (!compileAdapter || build.current || !canEdit) return;
    const request = new AbortController();
    build.current = request;
    setBusy(true);
    setLog('');
    setError('');
    try {
      const result = await compileAdapter(bundle(), { projectId, revision, signal: request.signal });
      if (request.signal.aborted) return;
      parseIntelHex(result.hex, uno.flashBytes);
      setHex(result.hex);
      setArtifact('Compiled from this sketch');
      setLog(result.log ?? 'Compile job produced a validated Uno R3 HEX artifact.');
    } catch (cause) {
      if (request.signal.aborted) setLog('Compile cancellation requested.');
      else report(cause);
    } finally {
      build.current = null;
      setBusy(false);
    }
  }

  return <section className={styles.panel} aria-label="Firmware workspace">
    <h2>Firmware</h2>
    <p className={styles.help}>Sketch changes stay in this editor until you download the source bundle.</p>
    <div className={styles.fields}>
      <label>Target board<select value={boardId} disabled={!editable || active}
        onChange={event => { selectBoard(event.currentTarget.value); setHex(''); setArtifact(''); }}>
        <option value="">Choose the target</option>
        {boardProfiles.map(board => <option key={board.id} value={board.id}>{board.label}</option>)}
      </select></label>
      <label>Sketch file<select value={filename} onChange={event => selectFile(event.currentTarget.value)}>
        {files.map(file => <option key={file.path}>{file.path}</option>)}
      </select></label>
    </div>
    <div className={styles.editor}>
      {deviceTier === 'desktop' ? <SourceEditor key={selected.path} value={selected.content} readOnly={!editable}
        onChange={updateText} /> : <textarea aria-label="Sketch source" value={selected.content} readOnly={!editable}
        onChange={event => updateText(event.currentTarget.value)} />}
    </div>
    {canEdit && <div className={styles.actions}>
      <form onSubmit={event => {
        event.preventDefault();
        try {
          const next = bundle([...files, { path: newFile.trim(), content: '' }]);
          setSource(next.files); selectFile(newFile.trim()); setNewFile('');
        } catch (reason) { report(reason); }
      }}>
        <label>New source file<input placeholder="helpers.h" value={newFile} disabled={!editable}
          onChange={event => setNewFile(event.currentTarget.value)} /></label>
        <button type="submit" disabled={!editable || !newFile.trim()}>Add file</button>
      </form>
      {filename !== 'sketch.ino' && <button type="button" disabled={!editable} onClick={() => {
        selectFile('sketch.ino'); setSource(files.filter(file => file.path !== filename));
      }}>Remove file</button>}
      <label>Open sketch bundle<input type="file" className={styles.fileInput} accept=".json,application/json"
        disabled={!editable} onChange={async event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          try {
            if (file.size > maximumBundleSize) throw new Error('The sketch bundle exceeds 512 KiB.');
            const opened = parseBundle(JSON.parse(await file.text()));
            selectBoard(opened.boardId); setSource(opened.files); selectFile('sketch.ino');
          } catch (reason) { report(reason); }
        }} /></label>
      {canExport && <button type="button" onClick={() => {
        try { download('uno-sketch.json', JSON.stringify(bundle(), null, 2) + '\n'); setError(''); }
        catch (reason) { report(reason); }
      }}>Download sketch bundle</button>}
      {compileAdapter && <button type="button" disabled={busy || !boardId} onClick={() => void compile()}>
        {busy ? 'Compiling…' : 'Compile firmware'}
      </button>}
      {busy && <button type="button" onClick={() => build.current?.abort()}>Cancel build</button>}
    </div>}
    {!compileAdapter && canEdit && <div className={styles.stack}><p className={styles.help}>
      Compile a trusted sketch locally from the repository root, then open the resulting HEX file below.
    </p><pre className={styles.log}>node modules/firmware-compiler/build.mjs --trusted-local-source uno-sketch.json firmware.hex</pre>
      <p className={styles.help}>Requires Arduino CLI 1.3.1 with the arduino:avr 1.8.6 core.</p>
    </div>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {log && <pre className={styles.log} aria-label="Compiler output">{log}</pre>}
    {canSimulate && <div className={styles.stack}>
      <h2>Uno R3 emulator</h2>
      <div className={styles.actions}>
        {canEdit && <label>Open Uno HEX<input className={styles.fileInput} type="file" accept=".hex"
          disabled={!boardId || active || busy} onChange={async event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            try {
              if (file.size > 192 * 1024) throw new Error('Firmware file exceeds 192 KiB.');
              const text = await file.text();
              parseIntelHex(text, uno.flashBytes);
              controller.reset();
              setHex(text); setArtifact(file.name); setError('');
            } catch (reason) { report(reason); }
          }} /></label>}
        <label>Duration (s)<input type="number" step="any" min="0.001" max="2" value={duration}
          disabled={active} onChange={event => setDuration(Number(event.currentTarget.value))} /></label>
        {hex && canExport && <button type="button" onClick={() => download('uno-firmware.hex', hex, 'text/plain')}>
          Download firmware
        </button>}
      </div>
      {artifact && <p className={styles.help}>{artifact}</p>}
      <details><summary>GPIO probes · {pinIds.length} selected</summary>
        <div className={styles.probes}>{uno.pins.map(([pin, port, bit]) => <label key={pin}>
          <input type="checkbox" checked={pinIds.includes(pin)} disabled={active ||
            (pinIds.length >= maximumProbes && !pinIds.includes(pin))} onChange={event => {
            setPins(event.currentTarget.checked ? [...pinIds, pin] : pinIds.filter(id => id !== pin));
          }} />{pin} · P{port}{bit}
        </label>)}</div>
      </details>
      <SimulationControls controller={controller} canStart={!!hex && !!boardId && !!pinIds.length} canExport={canExport}
        onStart={() => controller.start({ analysis: 'firmware', boardId, hex, duration, samples: 321, pinIds })} />
    </div>}
  </section>;
}
