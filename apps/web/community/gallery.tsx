'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import type { ProjectType } from '@engineering-platform/project-schema';
import { api, message, projectLabels, RequestError, type Listing, type Session } from '../lib/api';
import { useResource } from '../lib/use-resource';

export type PublicationCard = {
  id: string; title: string; description: string; projectType: ProjectType; revision: number; publishedAt: string;
  tags: string[]; username: string; displayName: string; profilePublic: boolean; likes?: number;
};
type Publication = PublicationCard & { sections: string[] };
const date = (value: string) => new Date(value).toLocaleDateString(undefined, { dateStyle: 'medium' });

export function ProjectCards({ items }: { items: PublicationCard[] }) {
  return <div className="grid">{items.map(item => <article className="card project-card" key={item.id}>
    <span className="project-kind" data-kind={item.projectType}>{projectLabels[item.projectType]}</span>
    <h2><Link className="project-link" href={'/gallery/' + item.id}>{item.title}</Link></h2>
    <p className="preview-text">{item.description || 'No description provided.'}</p>
    <div className="project-card-meta"><span>@{item.username}</span><span>{date(item.publishedAt)}</span>
      {item.likes !== undefined && <span>{item.likes} {item.likes === 1 ? 'like' : 'likes'}</span>}</div>
    {item.tags.length > 0 && <div className="row">{item.tags.map(tag => <span className="tag" key={tag}>{tag}</span>)}</div>}
  </article>)}</div>;
}

export function Gallery({ community = false }: { community?: boolean }) {
  const [query, setQuery] = useState('');
  const [listing, setListing] = useState<Listing<PublicationCard>>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    api<Listing<PublicationCard>>('/gallery?' + query, { signal: controller.signal }).then(listing => {
      if (!controller.signal.aborted) setListing(listing);
    }).catch(error => { if (!controller.signal.aborted) setError(message(error)); });
    return () => controller.abort();
  }, [query, attempt]);
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const filters = new URLSearchParams();
    new FormData(event.currentTarget).forEach((value, key) => {
      if (typeof value === 'string' && value.trim()) filters.set(key, value.trim());
    });
    setError(''); setListing(undefined); setQuery(filters.toString()); setAttempt(value => value + 1);
  }
  async function more() {
    if (!listing?.nextCursor || busy) return;
    setBusy(true); setError('');
    try {
      const filters = new URLSearchParams(query);
      filters.set('cursor', listing.nextCursor);
      const next = await api<Listing<PublicationCard>>('/gallery?' + filters);
      setListing(current => current === listing ? { items: [...new Map([...listing.items, ...next.items]
        .map(item => [item.id, item])).values()], nextCursor: next.nextCursor } : current);
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return <div className="wrap page-body stack">
    <header className="page-heading"><div><h1>{community ? 'Community' : 'Project gallery'}</h1>
      <p className="lede">Discover designs published by their creators.</p></div>
      <Link className="button button-secondary" href={community ? '/gallery' : '/community'}>{community ? 'Open gallery' : 'Community home'}</Link>
    </header>
    <form className="card gallery-filters" onSubmit={search} aria-label="Filter gallery">
      <label>Search projects<input name="q" type="search" maxLength={100} /></label>
      <label>Project type<select name="type"><option value="">All types</option>
        {Object.entries(projectLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Tag<input name="tag" maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9\-]*" /></label>
      <label>Sort<select name="sort"><option value="recent">Most recent</option>
        <option value="popular">Most liked</option><option value="oldest">Oldest</option></select></label>
      <Button type="submit" disabled={busy}>Apply filters</Button>
    </form>
    {error && <Notice error>{error}</Notice>}
    {!listing && !error && <Notice>Loading published projects…</Notice>}
    {listing && (listing.items.length ? <ProjectCards items={listing.items} /> : <Notice>No published projects match these filters.</Notice>)}
    {listing?.nextCursor && <Button tone="secondary" onClick={() => void more()} disabled={busy}>Load more</Button>}
  </div>;
}

export function Creator({ username }: { username: string }) {
  const { data, error } = useResource<{ displayName: string; username: string; items: PublicationCard[] }>(
    '/creators/' + encodeURIComponent(username));
  return <div className="wrap page-body stack">
    <Link href="/gallery">← Project gallery</Link>
    {error ? <Notice error>{error}</Notice> : data ? <>
      <header className="page-heading"><div><h1>{data.displayName}</h1><p className="lede">@{data.username}</p></div></header>
      {data.items.length ? <ProjectCards items={data.items} /> : <Notice>This creator has no public projects.</Notice>}
    </> : <Notice>Loading creator…</Notice>}
  </div>;
}

export function PublishedProject({ id, linkOnly = false }: { id: string; linkOnly?: boolean }) {
  const [item, setItem] = useState<Publication>();
  const [session, setSession] = useState<Session>();
  const [liked, setLiked] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const token = linkOnly ? window.location.hash.slice(1) : '';
    if (linkOnly && !/^[A-Za-z0-9_-]{32}$/.test(token)) {
      setError('This share link is missing its access code.');
      return () => controller.abort();
    }
    const publication = api<Publication>('/gallery/' + id + (linkOnly ? '/link' : ''),
      linkOnly ? { ...options, method: 'POST', body: { token } } : options);
    publication.then(async value => {
      if (controller.signal.aborted) return;
      setItem(value);
      if (linkOnly) return;
      const viewer = await api<Session>('/auth/me', options).catch(error => {
        if (!(error instanceof RequestError) || error.status !== 401) throw error;
      });
      if (!viewer || controller.signal.aborted) return;
      const reaction = await api<{ liked: boolean }>('/projects/' + id + '/reactions', options);
      if (!controller.signal.aborted) { setLiked(reaction.liked); setSession(viewer); }
    }).catch(error => { if (!controller.signal.aborted) setError(message(error)); });
    return () => controller.abort();
  }, [id, linkOnly]);
  async function toggle() {
    if (!session || busy) return;
    setBusy(true); setError('');
    try {
      const next = await api<{ liked: boolean }>('/projects/' + id + '/reactions',
        { method: 'PUT', csrf: session.csrfToken, body: { liked: !liked } });
      setItem(current => current && ({ ...current, likes: Math.max(0, (current.likes ?? 0) + (next.liked ? 1 : -1)) }));
      setLiked(next.liked);
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return <div className="wrap page-body stack">
    <Link href="/gallery">← Project gallery</Link>
    {error && <Notice error>{error}</Notice>}
    {!item && !error && <Notice>Loading published project…</Notice>}
    {item && <>
      <header className="page-heading"><div>
        <span className="project-kind" data-kind={item.projectType}>{projectLabels[item.projectType]}</span>
        <h1>{item.title}</h1><p className="lede">Published revision {item.revision} · {date(item.publishedAt)}</p>
      </div></header>
      <article className="card stack flow">
        <h2>About this project</h2>
        <p className="preserve-lines">{item.description || 'No description provided.'}</p>
        <p>Shared by {item.profilePublic ? <Link href={'/community/creators/' + item.username}>@{item.username}</Link> : '@' + item.username}</p>
        {item.tags.length > 0 && <div className="row">{item.tags.map(tag => <span className="tag" key={tag}>{tag}</span>)}</div>}
        <p>{item.sections.length ? 'Included sections: ' + item.sections.join(', ') : 'This revision has no saved editor sections.'}</p>
        {!linkOnly && <div className="actions"><span aria-live="polite">{item.likes} {item.likes === 1 ? 'like' : 'likes'}</span>
          {session && !session.user.isMinorAccount && <Button tone="secondary" aria-pressed={liked}
            onClick={() => void toggle()} disabled={busy}>{liked ? 'Remove like' : 'Like project'}</Button>}</div>}
      </article>
    </>}
  </div>;
}
