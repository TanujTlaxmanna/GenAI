'use client';

import { useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { api, message, type Listing, type Project } from '../lib/api';
import { useResource } from '../lib/use-resource';
import { useSession } from './shell';

type Provider = { available: boolean; provider: string | null; capabilities: string[] };
type Usage = { requests: number; limit: number };
type Proposal = { payload: { answer: string }; warnings: string[]; disclaimer: string };
const labels: Record<string, string> = { assistant: 'Engineering question', documentation: 'Draft documentation', explanation: 'Explain a concept' };

export function Assistant() {
  const { csrfToken } = useSession();
  const providers = useResource<Provider>('/ai/providers/status');
  const usage = useResource<Usage>('/ai/usage');
  const projects = useResource<Listing<Project>>('/projects?limit=100');
  const [proposal, setProposal] = useState<Proposal>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = new FormData(event.currentTarget);
    const project = projects.data?.items.find(item => item.id === input.get('project'));
    setError(''); setBusy(true); setProposal(undefined);
    try {
      const body = { userPrompt: input.get('prompt'), capability: input.get('capability'),
        ...(project ? { projectId: project.id, revision: project.currentRevision } : {}) };
      setProposal(await api<Proposal>('/ai/proposals', { method: 'POST', csrf: csrfToken, body }));
    } catch (error) { setError(message(error)); projects.refresh(); }
    finally { setBusy(false); usage.refresh(); }
  }
  return <div className="wrap page-body stack">
    <header className="page-heading"><div><h1>Engineering assistant</h1>
      <p className="lede">Ask a question, explore a concept, or draft project documentation.</p></div></header>
    {providers.error && <Notice error>{providers.error}</Notice>}
    {!providers.data && !providers.error && <Notice>Checking AI availability…</Notice>}
    {providers.data && !providers.data.available && <Notice>AI is unavailable for this account or environment.</Notice>}
    {providers.data?.available && <form className="card stack flow" onSubmit={ask}>
      <p>Your prompt is sent to {providers.data.provider}. Keep confidential information and credentials out of your request.</p>
      {usage.data && <p>{usage.data.requests} of {usage.data.limit} requests used today (UTC).</p>}
      <label>Task<select name="capability">{providers.data.capabilities.map(id => <option value={id} key={id}>{labels[id]}</option>)}</select></label>
      <label>Project context (optional)<select name="project"><option value="">No project</option>
        {projects.data?.items.map(item => <option value={item.id} key={item.id}>{item.title} · revision {item.currentRevision}</option>)}</select></label>
      <label>Your question<textarea name="prompt" rows={5} maxLength={2500} required /></label>
      <Button type="submit" disabled={busy || Boolean(usage.data && usage.data.requests >= usage.data.limit)}>
        {busy ? 'Preparing answer…' : 'Ask assistant'}</Button>
    </form>}
    {error && <Notice error>{error}</Notice>}
    {proposal && <article className="card stack flow" aria-live="polite">
      <h2>AI-generated advice</h2><p className="preserve-lines">{proposal.payload.answer}</p>
      {proposal.warnings.length > 0 && <ul className="lesson-steps">{proposal.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>}
      <p>{proposal.disclaimer}</p>
    </article>}
  </div>;
}
