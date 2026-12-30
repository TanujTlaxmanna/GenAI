'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { api, message, type Project } from '../lib/api';
import { useResource } from '../lib/use-resource';
import { useSession } from '../dashboard/shell';

type Publication = { visibility: 'public' | 'private' | 'unlisted'; revision: number | null; tags: string[] };
type Member = { userId: string; username: string; role: 'editor' | 'viewer' };
export function Sharing({ project, onRevisionConflict }: { project: Project; onRevisionConflict: () => void }) {
  const { csrfToken, user } = useSession();
  const root = '/projects/' + project.id;
  const publication = useResource<Publication>(root + '/publication');
  const members = useResource<{ items: Member[] }>(root + '/members');
  const [pending, setPending] = useState<'public' | 'unlisted'>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState('');
  const [status, setStatus] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  async function act(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setIssue(''); setStatus('');
    try { await action(); } catch (error) { setIssue(message(error)); } finally { setBusy(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending) return;
    const tags = String(new FormData(event.currentTarget).get('tags') ?? '').split(',').map(tag => tag.trim()).filter(Boolean);
    void act(async () => {
      const response = await api<{ token?: string }>(root + (pending === 'public' ? '/publication' : '/share-links'), {
        method: pending === 'public' ? 'PUT' : 'POST', csrf: csrfToken,
        body: { ...(pending === 'public' ? { visibility: 'public' } : {}), expectedRevision: project.currentRevision, tags },
      }).catch(error => { onRevisionConflict(); throw error; });
      setShareUrl(response.token ? location.origin + '/gallery/link/' + project.id + '#' + response.token : '');
      setPending(undefined); publication.refresh();
      setStatus(response.token ? 'Share link created. Copy it now to keep it.' : 'Revision published.');
    });
  }
  function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void act(async () => {
      await api(root + '/members', { method: 'POST', csrf: csrfToken, body: Object.fromEntries(new FormData(form)) });
      form.reset(); members.refresh(); setStatus('Collaborator access saved.');
    });
  }
  return <section className="card stack">
    <h2>Sharing and publishing</h2>
    {issue && <Notice error>{issue}</Notice>}{status && <Notice>{status}</Notice>}
    {publication.error && <Notice error>{publication.error}</Notice>}
    {publication.data && <p>Visibility: <strong>{publication.data.visibility}</strong>
      {publication.data.revision ? ' · Published revision ' + publication.data.revision : ''}</p>}
    {publication.data?.visibility === 'public' && <Link href={'/gallery/' + project.id}>View published project</Link>}
    {shareUrl && <label>Unlisted link<input readOnly value={shareUrl} onFocus={event => event.currentTarget.select()} /></label>}
    {!project.archivedAt && !user.isMinorAccount && <div className="actions">
      <Button tone="secondary" disabled={busy} onClick={() => setPending('public')}>
        {publication.data?.visibility === 'public' ? 'Publish update' : 'Publish publicly'}</Button>
      <Button tone="secondary" disabled={busy} onClick={() => setPending('unlisted')}>
        {publication.data?.visibility === 'unlisted' ? 'Rotate unlisted link' : 'Create unlisted link'}</Button>
      {publication.data?.visibility !== undefined && publication.data.visibility !== 'private' &&
        <Button tone="secondary" disabled={busy} onClick={() => void act(async () => {
          await api(root + '/publication', { method: 'PUT', csrf: csrfToken, body: { visibility: 'private' } });
          setShareUrl(''); setPending(undefined); publication.refresh(); setStatus('Project is private.');
        })}>Make private</Button>}
    </div>}
    {pending && <form className="stack share-confirm" onSubmit={submit}>
      <p>{pending === 'public' ? 'Anyone can view this gallery page.' : 'Anyone who has the link can view this page.'}
        {' '}The page includes the title, description, your username, and section names from revision {project.currentRevision}.
        Any earlier share link stops working.</p>
      <label>Tags (comma separated)<input name="tags" maxLength={200} defaultValue={publication.data?.tags.join(', ')} /></label>
      <div className="actions"><Button type="submit" disabled={busy}>Confirm {pending === 'public' ? 'publishing' : 'share link'}</Button>
        <Button tone="secondary" disabled={busy} onClick={() => setPending(undefined)}>Cancel</Button></div>
    </form>}
    <h3>Collaborators</h3>
    {members.error && <Notice error>{members.error}</Notice>}
    {!project.archivedAt && !user.isMinorAccount && <form className="stack" onSubmit={grant}>
      <p>Share the working project with someone by username. Submitting this form grants access immediately.</p>
      <label>Collaborator username<input name="username" required maxLength={24} /></label>
      <label>Permission<select name="role"><option value="viewer">Can view</option><option value="editor">Can edit</option></select></label>
      <Button type="submit" disabled={busy}>Save access</Button>
    </form>}
    {members.data?.items.map(member => <div className="history" key={member.userId}>
      <span>@{member.username} · {member.role}</span>
      <Button tone="secondary" disabled={busy} onClick={() => void act(async () => {
        await api(root + '/members/' + member.userId, { method: 'DELETE', csrf: csrfToken });
        members.refresh(); setStatus('Collaborator access removed.');
      })}>Remove @{member.username}</Button>
    </div>)}
  </section>;
}
