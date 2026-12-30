'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import type { ProjectDocument } from '@engineering-platform/project-schema';
import { api, message, projectLabels, type Listing, type Project, type Revision } from '../lib/api';
import { Sharing } from '../community/sharing';
import { useSession } from './shell';
import { editorHref, editorNames, supportsEditor, type EditorKind } from '../engineering-workspaces/editors';

export function ProjectSettings({ id }: { id: string }) {
  const router = useRouter();
  const { csrfToken } = useSession();
  const [project, setProject] = useState<Project>();
  const [history, setHistory] = useState<Listing<Revision>>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const path = '/projects/' + id;
  const revisions = path + '/revisions';

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    Promise.all([api<Project>(path, options), api<Listing<Revision>>(revisions, options)])
      .then(([project, versions]) => { setProject(project); setHistory(versions); })
      .catch(error => { if (!controller.signal.aborted) setError(message(error)); });
    return () => controller.abort();
  }, [path, revisions, attempt]);

  async function act(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try { await action(); } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }

  async function saveMetadata(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    await act(async () => {
      setProject(await api<Project>(path, { method: 'PATCH', csrf: csrfToken, body: fields }));
      setStatus('Project details saved.');
    });
  }
  async function download(revision: number) {
    const doc = await api<ProjectDocument>(revisions + '/' + revision);
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.download = 'project-' + id + '-r' + revision + '.json';
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (!project) return <div className="wrap page-body stack">
    {error ? <><Notice error>{error}</Notice><Button onClick={() => { setError(''); retry(value => value + 1); }}>Try again</Button>
      <Link href="/projects">My projects</Link></> : <Notice>Loading project…</Notice>}
  </div>;

  const owner = project.role === 'owner';
  const editor = owner || project.role === 'editor';
  return <div className="wrap page-body stack">
    <Link href="/projects">← My projects</Link>
    <header className="page-heading"><div><h1>{project.title}</h1>
      <p className="subtle">{projectLabels[project.projectType]} · Revision {project.currentRevision}{project.archivedAt ? ' · Archived' : ''}</p></div>
      {editor && <Button tone="secondary" disabled={busy} onClick={() => void act(() => download(project.currentRevision))}>Export project JSON</Button>}
    </header>
    {error && <Notice error>{error}</Notice>}{status && <Notice>{status}</Notice>}
    <div className="actions" aria-label="Project editors">
      {(Object.keys(editorNames) as EditorKind[]).filter(kind => supportsEditor(project.projectType, kind)).map(kind =>
        <Link key={kind} className="button" href={editorHref(project.id, kind)}>Open {editorNames[kind]}</Link>)}
    </div>
    <div className="project-details">
      <section className="card stack"><h2>Project details</h2>
        {owner ? <form className="stack" key={project.id} onSubmit={saveMetadata}>
          <label>Project name<input name="title" defaultValue={project.title} required maxLength={120} /></label>
          <label>Description<textarea name="description" rows={3} defaultValue={project.description} maxLength={2000} /></label>
          <Button type="submit" disabled={busy}>Save details</Button>
        </form> : <p>{project.description || 'No description.'}</p>}
        {editor && <div className="actions">
          <Button tone="secondary" disabled={busy} onClick={() => void act(async () => {
            const copy = await api<Project>(path + '/duplicate', { method: 'POST', csrf: csrfToken, key: crypto.randomUUID() });
            router.push('/projects/' + copy.id + '/settings');
          })}>Duplicate</Button>
          {owner && <Button tone="secondary" disabled={busy} onClick={() => void act(async () => {
            setProject(await api<Project>(path, { method: 'PATCH', csrf: csrfToken, body: { archived: !project.archivedAt } }));
            setStatus(project.archivedAt ? 'Project unarchived.' : 'Project archived.');
          })}>{project.archivedAt ? 'Unarchive' : 'Archive'}</Button>}
          {owner && !confirmDelete && <Button tone="danger" onClick={() => setConfirmDelete(true)} disabled={busy}>Move to trash</Button>}
        </div>}
        {confirmDelete && <div className="stack">
          <p>Move this project to trash? You can restore it from the Trash view.</p>
          <div className="actions"><Button tone="danger" disabled={busy} onClick={() => void act(async () => {
            await api(path, { method: 'DELETE', csrf: csrfToken }); router.push('/projects');
          })}>Confirm move</Button>
            <Button tone="secondary" onClick={() => setConfirmDelete(false)}>Cancel</Button></div>
        </div>}
      </section>
      <section className="card stack"><h2>Version history</h2>
        <ul>{history?.items.map(item => <li className="history" key={item.revision}>
          <div><strong>Revision {item.revision}</strong><p>{item.label ?? (item.isAutosave ? 'Autosave' : 'Saved')}</p></div>
          <div className="actions">{editor && <Button tone="secondary" disabled={busy} onClick={() => void act(() => download(item.revision))}>Export</Button>}
            {owner && !project.archivedAt && item.revision !== project.currentRevision &&
              <Button tone="secondary" disabled={busy} onClick={() => void act(async () => {
                await api(revisions + '/' + item.revision + '/restore',
                  { method: 'POST', csrf: csrfToken, body: { expectedRevision: project.currentRevision } });
                retry(value => value + 1);
                setStatus('An updated revision was created from revision ' + item.revision + '.');
              })}>Restore</Button>}
          </div>
        </li>)}</ul>
        {history?.nextCursor && <Button tone="secondary" disabled={busy} onClick={() => void act(async () => {
          const next = await api<Listing<Revision>>(revisions + '?cursor=' + history.nextCursor);
          setHistory({ items: [...history.items, ...next.items], nextCursor: next.nextCursor });
        })}>Load older revisions</Button>}
      </section>
    </div>
    {owner && <Sharing project={project} onRevisionConflict={() => retry(value => value + 1)} />}
  </div>;
}
