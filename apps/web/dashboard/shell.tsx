'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { api, message, RequestError, type Session } from '../lib/api';

const SessionContext = createContext<Session | undefined>(undefined);
export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Mount this page inside the studio shell.');
  return session;
}

export function StudioShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<Session>('/auth/me', { signal: controller.signal }).then(setSession).catch(error => {
      if (controller.signal.aborted) return;
      if (error instanceof RequestError && error.status === 401) { router.replace('/auth/sign-in'); return; }
      setError(message(error));
    });
    return () => controller.abort();
  }, [attempt, router]);

  async function signOut() {
    if (!session || signingOut) return;
    setSigningOut(true);
    setError('');
    try {
      await api('/auth/logout', { method: 'POST', csrf: session.csrfToken });
      setSession(undefined);
      router.replace('/auth/sign-in');
    } catch (error) { setError(message(error)); } finally { setSigningOut(false); }
  }
  if (!session) return <div className="wrap page-body stack">
    {error ? <><Notice error>{error}</Notice><Button onClick={() => { setError(''); setAttempt(attempt + 1); }}>Try again</Button></>
      : <Notice>Checking your session…</Notice>}
  </div>;
  return <SessionContext.Provider value={session}>
    <div className="studio-strip"><div className="wrap studio-nav">
      <nav className="row" aria-label="Workspace">
        <Link href="/dashboard" aria-current={path === '/dashboard' ? 'page' : undefined}>Dashboard</Link>
        <Link href="/projects" aria-current={path.startsWith('/projects') || path.startsWith('/workspace/') ? 'page' : undefined}>Projects</Link>
        <Link href="/edu/classrooms" aria-current={path.startsWith('/edu/') ? 'page' : undefined}>Classrooms</Link>
        <Link href="/ai" aria-current={path === '/ai' ? 'page' : undefined}>AI assistant</Link>
        <Link href="/notifications" aria-current={path === '/notifications' ? 'page' : undefined}>Notifications</Link>
        <Link href="/settings/account" aria-current={path === '/settings/account' ? 'page' : undefined}>Account</Link>
      </nav>
      <Button tone="secondary" onClick={signOut} disabled={signingOut}>{signingOut ? 'Signing out…' : 'Sign out'}</Button>
    </div></div>
    {error && <div className="wrap"><Notice error>{error}</Notice></div>}
    {children}
  </SessionContext.Provider>;
}
