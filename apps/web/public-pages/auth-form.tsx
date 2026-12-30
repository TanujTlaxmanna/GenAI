'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { api, message } from '../lib/api';

export function AuthForm({ register = false }: { register?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      await api(register ? '/auth/register' : '/auth/login', { method: 'POST', body });
      router.replace('/dashboard');
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return <div className="wrap page-body"><div className="flow stack">
    <h1>{register ? 'Create an account' : 'Sign in'}</h1>
    {error && <Notice error>{error}</Notice>}
    <form className="card stack" onSubmit={submit}>
      {register && <>
        <label>Display name<input name="displayName" autoComplete="name" required maxLength={80} /></label>
        <label>Username<input name="username" autoComplete="username" required pattern="[A-Za-z0-9_]{3,24}" /></label>
      </>}
      <label>Email<input name="email" type="email" autoComplete={register ? 'email' : 'username'} required maxLength={254} /></label>
      <label>Password<input type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'} required
        minLength={register ? 12 : undefined} maxLength={128} /></label>
      {register && <label>Age group<select name="ageBand" required defaultValue="">
        <option value="" disabled>Select age group</option><option value="18plus">18 or older</option><option value="under18">Under 18</option>
      </select></label>}
      <Button type="submit" disabled={busy}>{busy ? 'Submitting…' : register ? 'Create account' : 'Sign in'}</Button>
    </form>
    {register ? <Link href="/auth/sign-in">Already have an account? Sign in</Link> : <Link href="/auth/sign-up">Create an account</Link>}
  </div></div>;
}
