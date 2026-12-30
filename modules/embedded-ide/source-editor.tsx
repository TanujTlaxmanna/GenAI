/// <reference path="./monaco-types.d.ts" />
'use client';

import { useEffect, useRef, useState } from 'react';
import { editor } from 'monaco-editor/esm/vs/editor/editor.api.js';
import 'monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution.js';

const scope = globalThis as typeof globalThis & { MonacoEnvironment?: { getWorker: () => Worker } };

export default function SourceEditor({ value, onChange, readOnly }: {
  value: string; onChange: (source: string) => void; readOnly: boolean;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const callback = useRef(onChange);
  const instance = useRef<editor.IStandaloneCodeEditor | null>(null);
  const initial = useRef(value);
  const [failed, setFailed] = useState(false);
  useEffect(() => { callback.current = onChange; }, [onChange]);

  useEffect(() => {
    scope.MonacoEnvironment ??= {
      getWorker: () => new Worker(new URL('./monaco.worker.ts', import.meta.url), { type: 'module' }),
    };
    const model = editor.createModel(initial.current, 'cpp');
    try {
      const control = editor.create(mount.current!, {
        model, language: 'cpp', ariaLabel: 'Sketch source', automaticLayout: true, theme: 'vs-dark',
        minimap: { enabled: false }, scrollBeyondLastLine: false, fontSize: 14, tabSize: 2,
      });
      instance.current = control;
      const changes = model.onDidChangeContent(() => callback.current(model.getValue()));
      return () => {
        changes.dispose();
        instance.current = null;
        control.dispose();
        model.dispose();
      };
    } catch {
      model.dispose();
      setFailed(true);
    }
  }, []);
  useEffect(() => { instance.current?.updateOptions({ readOnly }); }, [readOnly]);
  useEffect(() => {
    const model = instance.current?.getModel();
    if (model && model.getValue() !== value) model.setValue(value);
  }, [value]);

  return failed ? <textarea aria-label="Sketch source" value={value} readOnly={readOnly}
    onChange={event => onChange(event.currentTarget.value)} /> : <div ref={mount} style={{ height: 330 }} />;
}
