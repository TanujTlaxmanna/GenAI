'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { api, message } from '../lib/api';
import { useSession } from './shell';

type Entry = { id: string; payload: { title: string; href: string }; readAt: string | null; createdAt: string };
type InboxPage = { items: Entry[]; unread: number; next: { before: string; id: string } | null };
export function Inbox() {
  const { csrfToken } = useSession();
  const [page, setPage] = useState<InboxPage>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<InboxPage>('/notifications', { signal: controller.signal }).then(setPage).catch(error => {
      if (!controller.signal.aborted) setError(message(error));
    });
    return () => controller.abort();
  }, []);
  async function update(id?: string) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await api('/notifications/' + (id ? id + '/read' : 'read-all'), { method: 'POST', csrf: csrfToken });
      setPage(await api<InboxPage>('/notifications'));
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  async function more() {
    if (!page?.next || busy) return;
    setBusy(true); setError('');
    try {
      const next = await api<InboxPage>('/notifications?' + new URLSearchParams(page.next));
      setPage({ ...next, items: [...page.items, ...next.items] });
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return <div className="wrap page-body stack">
    <header className="page-heading"><div><h1>Notifications</h1>
      {page && <p className="lede" aria-live="polite">{page.unread} unread</p>}</div>
      {!!page?.unread && <Button tone="secondary" disabled={busy} onClick={() => void update()}>Mark all read</Button>}
    </header>
    {error && <Notice error>{error}</Notice>}
    {!page && !error && <Notice>Loading notifications…</Notice>}
    {page?.items.length === 0 && <Notice>No notifications yet.</Notice>}
    {!!page?.items.length && <ul className="card">{page.items.map(item => <li className="history" key={item.id}>
      <div><Link href={item.payload.href}>{item.payload.title}</Link><p>{new Date(item.createdAt).toLocaleString()}</p></div>
      {!item.readAt && <Button tone="secondary" disabled={busy} onClick={() => void update(item.id)}>Mark read</Button>}
    </li>)}</ul>}
    {page?.next && <Button tone="secondary" disabled={busy} onClick={() => void more()}>Load older notifications</Button>}
  </div>;
}
