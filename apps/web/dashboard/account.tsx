'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { api, message, type Account } from '../lib/api';
import { useSession } from './shell';

export function AccountSettings() {
  const { user, csrfToken, roles } = useSession();
  const router = useRouter();
  const [profile, setProfile] = useState(user);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  async function act(action: () => Promise<void>) {
    setBusy(true); setStatus(''); setError('');
    try { await action(); } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const displayName = fields.get('displayName');
    void act(async () => {
      setProfile(await api<Account>('/users/me', { method: 'PATCH', csrf: csrfToken, body: { displayName, ...(!profile.isMinorAccount ? { publicProfile: fields.has('publicProfile') } : {}) } }));
      setStatus('Profile saved.');
    });
  }
  return <div className="wrap page-body"><div className="flow stack">
    <h1>Account settings</h1>
    {error && <Notice error>{error}</Notice>}{status && <Notice>{status}</Notice>}
    <form className="card stack" onSubmit={save}>
      <h2>Profile</h2>
      <p>{profile.email} · @{profile.username}</p>
      <label>Display name<input name="displayName" required maxLength={80} defaultValue={profile.displayName} /></label>
      {!profile.isMinorAccount && <label className="check-field"><input type="checkbox" name="publicProfile"
        defaultChecked={profile.privacySettings.publicProfile} /> Make my creator profile public</label>}
      {profile.privacySettings.publicProfile && <Link href={'/community/creators/' + profile.username}>View creator profile</Link>}
      <p>Role: {roles.map(role => role.replaceAll('_', ' ')).join(', ')}</p>
      <Button type="submit" disabled={busy}>Save profile</Button>
    </form>
    <section className="card stack"><h2>Sessions</h2><p>Revoke every active session for this account, including this browser.</p>
      <Button tone="secondary" disabled={busy} onClick={() => void act(async () => {
        await api('/auth/logout-all', { method: 'POST', csrf: csrfToken });
        router.replace('/auth/sign-in');
        router.refresh();
      })}>Sign out everywhere</Button></section>
  </div></div>;
}
