'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { api, message, projectLabels, type Listing, type Project } from '../lib/api';
import { useSession } from './shell';

export function ProjectList({ dashboard = false }: { dashboard?: boolean }) {
  const { user } = useSession();
  const [query, setQuery] = useState('');
  const [bucket, setBucket] = useState('active');
  const [data, setData] = useState<Listing<Project>>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [attempt, retry] = useState(0);
  const [pending, setPending] = useState(false);
  const { csrfToken } = useSession();
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    setError('');
    api<Listing<Project>>('/projects?' + query, { signal: controller.signal }).then(setData).catch(error => {
      if (!controller.signal.aborted) setError(message(error));
    });
    return () => controller.abort();
  }, [query, attempt]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams();
    const view = String(form.get('view'));
    if (view === 'archived') params.set('archived', 'true');
    if (view === 'trash') params.set('deleted', 'true');
    if (form.get('type')) params.set('type', String(form.get('type')));
    if (form.get('search')) params.set('search', String(form.get('search')));
    setBucket(view);
    setQuery(params.toString());
    setStatus('');
  }
  async function restore(project: Project) {
    setPending(true);
    setError('');
    try {
      await api('/projects/' + project.id, { method: 'PATCH', csrf: csrfToken,
        body: bucket === 'trash' ? { restoreDeleted: true } : { archived: false } });
      setStatus('Project restored.');
      retry(value => value + 1);
    } catch (error) { setError(message(error)); } finally { setPending(false); }
  }
  async function more() {
    if (!data?.nextCursor) return;
    setPending(true);
    setError('');
    try {
      const params = new URLSearchParams(query);
      params.set('cursor', data.nextCursor);
      const page = await api<Listing<Project>>('/projects?' + params);
      setData({ items: [...data.items, ...page.items], nextCursor: page.nextCursor });
    } catch (error) { setError(message(error)); } finally { setPending(false); }
  }

  return <div className="wrap page-body stack">
    <header className="page-heading"><div><h1>{dashboard ? 'Dashboard' : 'My projects'}</h1>
      <p className="subtle">{dashboard ? 'Welcome, ' + user.displayName + '. Pick up where you left off.' : 'Search and manage your engineering projects.'}</p>
    </div><Link className="button" href="/projects/new">New project</Link></header>
    {dashboard ? <h2>Recent projects</h2> : <form className="filters card" onSubmit={apply}>
      <label>Search projects<input name="search" maxLength={120} type="search" /></label>
      <label>Project type<select name="type"><option value="">All types</option>
        {Object.entries(projectLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>View<select name="view"><option value="active">Active</option><option value="archived">Archived</option><option value="trash">Trash</option></select></label>
      <Button type="submit" disabled={pending}>Apply filters</Button>
    </form>}
    {error && <Notice error>{error}</Notice>}{status && <Notice>{status}</Notice>}
    {!data && (error ? <Button onClick={() => retry(value => value + 1)}>Try again</Button> : <Notice>Loading projects…</Notice>)}
    {data?.items.length === 0 && <section className="card"><h2>No projects here</h2>
      <p>{dashboard ? 'Create a project or import an existing project document.' : 'Try a different view or search.'}</p>
      {dashboard && <Link href="/templates">Browse project starting points</Link>}</section>}
    {data && <ul className="grid">{(dashboard ? data.items.slice(0, 6) : data.items).map(project => <li className="card project-card" key={project.id}>
      <span className="project-kind" data-kind={project.projectType}>{projectLabels[project.projectType]}</span>
      <div>{project.deletedAt ? <strong className="project-link">{project.title}</strong> :
        <Link className="project-link" href={'/projects/' + project.id + '/settings'}>{project.title}</Link>}
        <div className="project-card-meta">
          <span>Revision {project.currentRevision}</span>
          <span>{project.role === 'owner' ? 'Owned' : 'Shared with you'}</span>
        </div>
      </div>
      {project.role === 'owner' && bucket !== 'active' && <Button tone="secondary" disabled={pending} onClick={() => void restore(project)}>Restore</Button>}
    </li>)}</ul>}
    {!dashboard && data?.nextCursor && <Button tone="secondary" disabled={pending} onClick={() => void more()}>Load more</Button>}
    {dashboard && !!data?.items.length && <Link href="/projects">View all projects</Link>}
  </div>;
}
