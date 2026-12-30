'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState, type MouseEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { documentEnvelope, sections } from '@engineering-platform/project-schema';
import type { ProjectDocument } from '@engineering-platform/project-schema';
import type { DeviceTier } from '@engineering-platform/shared-types';
import { useSession } from '../dashboard/shell';
import { api, message, RequestError, type Project } from '../lib/api';
import { editorHref, editorNames, supportsEditor, type EditorKind } from './editors';

const Cad = dynamic(() => import('@engineering-platform/cad-3d').then(module => module.CadWorkspace), {
  ssr: false, loading: () => <Notice>Loading the CAD editor…</Notice>,
});
const Electronics = dynamic(() => import('@engineering-platform/electronics/workspace').then(module => module.ElectronicsWorkspace), {
  ssr: false, loading: () => <Notice>Loading the circuit editor…</Notice>,
});

type Hardware = { deviceTier: DeviceTier; hasWebGL2: boolean; hasWebGPU: boolean; hasWebSerial: boolean };
function useHardware(editor: EditorKind) {
  const [hardware, setHardware] = useState<Hardware>();
  useEffect(() => {
    const phone = matchMedia('(max-width: 680px)');
    const tablet = matchMedia('(max-width: 1024px)');
    const context = editor === '3d' ? document.createElement('canvas').getContext('webgl2') : null;
    const hasWebGL2 = !!context;
    context?.getExtension('WEBGL_lose_context')?.loseContext();
    function update() {
      setHardware({ deviceTier: phone.matches ? 'phone' : tablet.matches ? 'tablet' : 'desktop',
        hasWebGL2, hasWebGPU: 'gpu' in navigator, hasWebSerial: 'serial' in navigator });
    }
    update();
    phone.addEventListener('change', update);
    tablet.addEventListener('change', update);
    return () => {
      phone.removeEventListener('change', update);
      tablet.removeEventListener('change', update);
    };
  }, [editor]);
  return hardware;
}

export function WorkspaceHost({ projectId, editor }: { projectId: string; editor: EditorKind }) {
  const { csrfToken } = useSession();
  const hardware = useHardware(editor);
  const [loaded, setLoaded] = useState<{ project: Project; document: ProjectDocument }>();
  const [error, setError] = useState('');
  const [latest, setLatest] = useState<number>();
  const [attempt, retry] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [dirty, setDirty] = useState(false);
  const path = `/projects/${projectId}`;
  const sectionKey = editor === '3d' ? 'cad' : 'electronics';
  const other: EditorKind = editor === '3d' ? 'circuits' : '3d';

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const project = await api<Project>(path, { signal: controller.signal });
      if (!supportsEditor(project.projectType, editor)) throw new Error('This editor is unavailable for the selected project type.');
      const document = documentEnvelope.parse(await api<unknown>(path + '/revisions/' + project.currentRevision,
        { signal: controller.signal }));
      if (controller.signal.aborted) return;
      setLoaded({ project, document });
      setLatest(document.revision);
    }
    void load().catch(error => { if (!controller.signal.aborted) setError(message(error)); });
    return () => controller.abort();
  }, [path, editor, attempt]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) { event.preventDefault(); }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function confirmDiscard() {
    return !dirty || window.confirm('Discard unsaved changes and leave this revision?');
  }
  function guardLink(event: MouseEvent<HTMLAnchorElement>) {
    if (!confirmDiscard()) event.preventDefault();
  }
  function reload() {
    if (!confirmDiscard()) return;
    setLoaded(undefined);
    setError('');
    setConflict(false);
    setDirty(false);
    retry(value => value + 1);
  }

  if (!loaded || !hardware) return <div className="wrap page-body stack">
    <Link href={path + '/settings'}>Back to project settings</Link>
    {error ? <><Notice error>{error}</Notice><Button onClick={reload}>Try again</Button></> : <Notice>Loading the saved project…</Notice>}
  </div>;

  const { project, document } = loaded;
  const canEdit = project.role !== 'viewer' && !project.archivedAt;
  const capabilities = { ...hardware, canEdit, canExport: canEdit, canSimulate: editor === '3d', canUseAI: false };
  const saveAdapter = {
    async saveRevision(patch: unknown, expectedRevision: number) {
      if (!canEdit) throw new Error('This workspace is read-only.');
      const changed = patch && typeof patch === 'object' && 'sections' in patch
        ? sections.parse(patch.sections) : {};
      const changedSection = changed[sectionKey];
      if (Object.keys(changed).length !== 1 || !changedSection) throw new Error('The save must contain exactly the active editor’s section.');
      try {
        const result = await api<{ revision: number }>(path + '/revisions', {
          method: 'POST', csrf: csrfToken,
          body: { sections: { [sectionKey]: changedSection }, expectedRevision },
        });
        setLatest(result.revision);
        setConflict(false);
        return result;
      } catch (error) {
        if (error instanceof RequestError && error.status === 409) setConflict(true);
        throw error;
      }
    },
  };
  const shared = {
    revision: document.revision, initialSectionData: document.sections[sectionKey],
    accessRole: project.role, capabilities, saveAdapter, onDirtyChange: setDirty,
  };
  return <section className="editor-page" aria-label={editorNames[editor] + ' project workspace'}>
    <div className="wrap editor-heading">
      <div><p className="editor-active">{editorNames[editor]}</p><h1>{project.title}</h1><p className="subtle" role="status">
        Saved revision {latest}{dirty ? ' · Unsaved changes' : ''}{canEdit ? '' : ' · Read-only'}
      </p></div>
      <div className="actions">
        <Link className="button button-secondary" onClick={guardLink} href={path + '/settings'}>Project settings</Link>
        {supportsEditor(project.projectType, other) &&
          <Link className="button button-secondary" onClick={guardLink} href={editorHref(projectId, other)}>Open {editorNames[other]}</Link>}
      </div>
    </div>
    {conflict && <div className="wrap stack">
      <Notice error>A newer revision was saved elsewhere. Your changes are still in this editor.</Notice>
      <Button tone="secondary" onClick={reload}>Reload saved revision</Button>
    </div>}
    <div className="editor-mount">
      {editor === '3d' ? <Cad {...shared} /> :
        <Electronics {...shared} projectId={projectId} deviceTier={hardware.deviceTier} />}
    </div>
  </section>;
}
