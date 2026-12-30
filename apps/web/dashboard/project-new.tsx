'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import { documentEnvelope, projectType, type ProjectDocument } from '@engineering-platform/project-schema';
import { api, message, projectLabels, type Project } from '../lib/api';
import { useSession } from './shell';

export function NewProject({ initialType }: { initialType: string | undefined }) {
  const router = useRouter();
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState(projectType.safeParse(initialType).data ?? '3d');
  const request = useRef<{ input: string; key: string }>(undefined);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      let document: ProjectDocument | undefined;
      const file = form.get('document');
      if (file instanceof File && file.size) {
        if (file.size > 1_950_000) throw new Error('Choose a project JSON file under 1.95 MB.');
        document = documentEnvelope.parse(JSON.parse(await file.text()));
      }
      const body = { title: form.get('title'), description: form.get('description'),
        projectType: document?.projectType ?? form.get('type'), document };
      const input = JSON.stringify(body);
      if (request.current?.input !== input) request.current = { input, key: crypto.randomUUID() };
      const project = await api<Project>('/projects', { method: 'POST', csrf: session.csrfToken, body, key: request.current.key });
      router.replace('/projects/' + project.id + '/settings');
    } catch (error) { setError(message(error)); } finally { setBusy(false); }
  }
  return <div className="wrap page-body"><div className="flow stack">
    <h1>New project</h1><p className="lede">Start blank or import a saved GenAI project document.</p>
    {error && <Notice error>{error}</Notice>}
    <form className="card stack" onSubmit={submit}>
      <label>Project name<input name="title" required maxLength={120} /></label>
      <label>Project type<select name="type" value={kind} onChange={event => setKind(projectType.parse(event.target.value))}>
        {Object.entries(projectLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
        <span className="field-help">{kind === 'embedded' ? 'Embedded projects can be saved now. Their editor is planned for a later checkpoint.'
          : kind === 'combined' ? 'Open both CAD and Circuits from the same project settings.' : 'Open the editor from Project settings after creation.'}</span>
      </label>
      <label>Description<textarea name="description" rows={3} maxLength={2000} /></label>
      <label>Import project JSON (optional)<input name="document" type="file" accept=".json,application/json" /></label>
      <div className="actions"><Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create project'}</Button><Link href="/projects">Cancel</Link></div>
    </form>
  </div></div>;
}
