'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Notice } from '@engineering-platform/design-system';
import type { ProjectDocument, ProjectType } from '@engineering-platform/project-schema';
import { api, message, projectLabels, type Listing, type Project } from '../lib/api';
import { useResource } from '../lib/use-resource';
import { useSession } from '../dashboard/shell';

const root = '/classrooms';
type Classroom = {
  id: string; name: string; description: string; role: 'teacher' | 'student' | 'co_teacher';
  archivedAt: string | null; aiEnabled: boolean; joinCodeExpiresAt?: string;
};
type Member = { userId: string; username: string; displayName: string; role: string };
type Assignment = { id: string; title: string; instructions: string; projectType: ProjectType; dueAt: string | null };
type Submission = {
  id: string; username: string; revision: number; feedback: string | null; reviewedAt: string | null; submittedAt: string;
};
const classLink = (id: string) => '/edu/classrooms/' + id;
const formatDate = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function useClassAction() {
  const { csrfToken } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  async function act(action: () => Promise<void>, success?: string) {
    if (busy) return;
    setBusy(true); setError(''); setStatus('');
    try { await action(); if (success) setStatus(success); } catch (error) { setError(message(error)); }
    finally { setBusy(false); }
  }
  const mutate = <T,>(route: string, method: string, body?: unknown) => api<T>(route, { method, body, csrf: csrfToken });
  return { act, mutate, busy, feedback: <>{error && <Notice error>{error}</Notice>}{status && <Notice>{status}</Notice>}</> };
}

export function Classrooms({ create = false }: { create?: boolean }) {
  const session = useSession();
  const canCreate = !session.user.isMinorAccount && session.roles.some(role => role === 'teacher' || role === 'admin');
  const list = useResource<{ items: Classroom[] }>(root);
  const action = useClassAction();
  const router = useRouter();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    void action.act(async () => {
      const result = await action.mutate<{ id: string }>(create ? root : root + '/join', 'POST', body);
      router.push(classLink(result.id));
    });
  }
  return <div className="wrap page-body stack">
    {create && <Link href="/edu/classrooms">← Classrooms</Link>}
    <header className="page-heading"><div><h1>{create ? 'New classroom' : 'Classrooms'}</h1>
      <p className="lede">{create ? 'Create a private space for your class.' : 'Join a class, find assignments, and share work with your teacher.'}</p></div>
      {!create && canCreate && <Link className="button" href="/edu/classrooms/new">Create classroom</Link>}
    </header>
    {action.feedback}
    {create ? canCreate ? <form className="card stack flow" onSubmit={submit}>
      <label>Classroom name<input name="name" maxLength={120} required /></label>
      <label>Description<textarea name="description" maxLength={2000} /></label>
      <Button type="submit" disabled={action.busy}>Create classroom</Button>
    </form> : <Notice error>A teacher or administrator account is required.</Notice> : <>
      <form className="card stack flow" onSubmit={submit}>
        <h2>Join a classroom</h2>
        <label>Join code<input name="joinCode" maxLength={16} minLength={16} autoComplete="off" required /></label>
        <Button type="submit" disabled={action.busy}>Join classroom</Button>
      </form>
      <h2>My classrooms</h2>
      {list.error && <Notice error>{list.error}</Notice>}
      {!list.data && !list.error && <Notice>Loading classrooms…</Notice>}
      {list.data && (list.data.items.length ? <div className="grid">{list.data.items.map(item => <article className="card stack" key={item.id}>
        <h3><Link className="project-link" href={classLink(item.id)}>{item.name}</Link></h3>
        <p>{item.description}</p><p>{item.role.replace('_', '-')} {item.archivedAt ? '· Archived' : ''}</p>
      </article>)}</div> : <Notice>No classrooms yet.</Notice>)}
    </>}
  </div>;
}

export function ClassroomDetail({ id }: { id: string }) {
  const path = root + '/' + id;
  const details = useResource<Classroom>(path);
  const assignments = useResource<{ items: Assignment[] }>(path + '/assignments');
  const action = useClassAction();
  const [code, setCode] = useState('');
  function addAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    const dueAt = fields.dueAt ? new Date(String(fields.dueAt)).toISOString() : null;
    void action.act(async () => {
      await action.mutate(path + '/assignments', 'POST', { ...fields, dueAt });
      form.reset(); assignments.refresh();
    }, 'Assignment posted.');
  }
  const room = details.data;
  return <div className="wrap page-body stack">
    <Link href="/edu/classrooms">← Classrooms</Link>
    {details.error && <Notice error>{details.error}</Notice>}
    {!room && !details.error && <Notice>Loading classroom…</Notice>}
    {room && <>
      <header className="page-heading"><div><h1>{room.name}</h1>{room.description && <p className="lede preserve-lines">{room.description}</p>}
        {room.archivedAt && <p>Archived classroom</p>}</div></header>
      {action.feedback}
      {room.role !== 'student' && <div className="project-details">
        <section className="card stack"><h2>Classroom settings</h2>
          {!room.archivedAt && <div className="actions">
            <Button tone="secondary" disabled={action.busy} onClick={() => void action.act(async () => {
              const response = await action.mutate<{ joinCode: string }>(path + '/join-code', 'POST');
              setCode(response.joinCode); details.refresh();
            }, 'New join code generated.')}>{room.joinCodeExpiresAt ? 'Rotate join code' : 'Generate join code'}</Button>
            {room.joinCodeExpiresAt && <Button tone="secondary" disabled={action.busy} onClick={() => void action.act(async () => {
              await action.mutate(path + '/join-code', 'DELETE'); setCode(''); details.refresh();
            }, 'Join code revoked.')}>Revoke code</Button>}
          </div>}
          {code && <label>Classroom join code<input value={code} readOnly onFocus={event => event.currentTarget.select()} /></label>}
          {room.joinCodeExpiresAt && <p>Code expires {formatDate(room.joinCodeExpiresAt)}</p>}
          <p>AI assistance policy: {room.aiEnabled ? 'Allowed for eligible accounts' : 'Disabled'}</p>
          {room.role === 'teacher' && <div className="actions">
            <Button tone="secondary" disabled={action.busy || Boolean(room.archivedAt)} onClick={() => void action.act(async () => {
              await action.mutate(path, 'PATCH', { aiEnabled: !room.aiEnabled }); details.refresh();
            })}>{room.aiEnabled ? 'Disable AI in class' : 'Allow AI in class'}</Button>
            <Button tone="secondary" disabled={action.busy} onClick={() => void action.act(async () => {
              await action.mutate(path, 'PATCH', { archived: !room.archivedAt }); setCode(''); details.refresh();
            })}>{room.archivedAt ? 'Reopen classroom' : 'Archive classroom'}</Button>
          </div>}
        </section>
        <Roster room={room} />
      </div>}
      <section className="stack"><h2>Assignments</h2>
        {assignments.error && <Notice error>{assignments.error}</Notice>}
        {assignments.data?.items.length === 0 && <Notice>No assignments have been posted.</Notice>}
        {assignments.data?.items.map(assignment => <AssignmentCard key={assignment.id} assignment={assignment} room={room} />)}
        {room.role !== 'student' && !room.archivedAt && <form className="card stack flow" onSubmit={addAssignment}>
          <h3>Post an assignment</h3>
          <label>Assignment title<input name="title" maxLength={120} required /></label>
          <label>Instructions<textarea name="instructions" maxLength={4000} required /></label>
          <label>Project type<select name="projectType">{Object.entries(projectLabels).map(([key, label]) =>
            <option value={key} key={key}>{label}</option>)}</select></label>
          <label>Due date (optional, local time)<input type="datetime-local" name="dueAt" /></label>
          <Button type="submit" disabled={action.busy}>Post assignment</Button>
        </form>}
      </section>
    </>}
  </div>;
}

function Roster({ room }: { room: Classroom }) {
  const path = root + '/' + room.id + '/members';
  const roster = useResource<{ items: Member[] }>(path);
  const action = useClassAction();
  return <section className="card stack"><h2>Roster</h2>
    {action.feedback}{roster.error && <Notice error>{roster.error}</Notice>}
    {roster.data?.items.length === 0 && <p>No students or co-teachers have joined.</p>}
    {roster.data?.items.map(member => <div className="history" key={member.userId}>
      <span>{member.displayName} · @{member.username} · {member.role.replace('_', '-')}</span>
      {(room.role === 'teacher' || member.role === 'student') && <Button tone="secondary" disabled={action.busy} onClick={() => void action.act(async () => {
        await action.mutate(path + '/' + member.userId, 'DELETE'); roster.refresh();
      }, 'Member removed.')}>Remove @{member.username}</Button>}
    </div>)}
    {room.role === 'teacher' && !room.archivedAt && <form className="stack" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      void action.act(async () => {
        await action.mutate(path, 'POST', Object.fromEntries(new FormData(form))); form.reset(); roster.refresh();
      }, 'Co-teacher added.');
    }}>
      <label>Co-teacher username<input name="username" maxLength={24} required /></label>
      <Button type="submit" tone="secondary" disabled={action.busy}>Add co-teacher</Button>
    </form>}
  </section>;
}

function AssignmentCard({ assignment, room }: { assignment: Assignment; room: Classroom }) {
  const path = '/assignments/' + assignment.id + '/submissions';
  const list = useResource<{ items: Submission[] }>(path);
  const action = useClassAction();
  const [details, setDetails] = useState(false);
  return <article className="card stack">
    <h3>{assignment.title}</h3>
    <p>{projectLabels[assignment.projectType]} · {assignment.dueAt ? 'Due ' + formatDate(assignment.dueAt) : 'No deadline'}</p>
    <p className="preserve-lines">{assignment.instructions}</p>
    {action.feedback}{list.error && <Notice error>{list.error}</Notice>}
    {room.role === 'student' && !room.archivedAt && (!assignment.dueAt || new Date(assignment.dueAt) > new Date()) &&
      <SubmitProject projectType={assignment.projectType} onSubmit={(projectId, revision) => void action.act(async () => {
        await action.mutate(path, 'POST', { projectId, revision }); list.refresh();
      }, 'A copy of this revision is now available to your teacher.')} busy={action.busy} />}
    <Button tone="secondary" onClick={() => setDetails(value => !value)} aria-expanded={details}>
      {details ? 'Hide' : 'Show'} submissions {list.data && '(' + list.data.items.length + ')'}
    </Button>
    {details && list.data?.items.map(item => <SubmissionCard item={item} key={item.id}
      canReview={room.role !== 'student' && !room.archivedAt} refresh={list.refresh} />)}
  </article>;
}

function SubmitProject({ projectType, onSubmit, busy }: {
  projectType: ProjectType; onSubmit: (id: string, revision: number) => void; busy: boolean;
}) {
  const projects = useResource<Listing<Project>>('/projects?limit=100&type=' + projectType);
  const owned = projects.data?.items.filter(project => project.role === 'owner');
  return <form className="stack" onSubmit={event => {
    event.preventDefault();
    const id = new FormData(event.currentTarget).get('project');
    const selected = owned?.find(project => project.id === id);
    if (selected) onSubmit(selected.id, selected.currentRevision);
  }}>
    {projects.error && <Notice error>{projects.error}</Notice>}
    <label>Project to submit<select required name="project" defaultValue=""><option value="">Choose a saved project</option>
      {owned?.map(project => <option key={project.id} value={project.id}>{project.title} · revision {project.currentRevision}</option>)}
    </select></label>
    <p>Your teacher and assigned co-teachers can inspect the selected revision. Your classmates cannot see it.</p>
    <div className="actions"><Button type="submit" disabled={busy || !owned?.length}>Submit revision</Button>
      <Link href={'/projects/new?type=' + projectType}>Create a project</Link></div>
  </form>;
}

function SubmissionCard({ item, canReview, refresh }: { item: Submission; canReview: boolean; refresh: () => void }) {
  const action = useClassAction();
  const [document, setDocument] = useState<ProjectDocument>();
  return <section className="submission stack">
    <h4>@{item.username} · revision {item.revision}</h4>
    <p>{formatDate(item.submittedAt)} · {item.reviewedAt ? 'Reviewed' : 'Awaiting feedback'}</p>
    {item.feedback && <p className="preserve-lines">{item.feedback}</p>}
    {action.feedback}
    <Button tone="secondary" disabled={action.busy} onClick={() => document ? setDocument(undefined) : void action.act(async () => {
      const data = await api<{ document: ProjectDocument }>('/submissions/' + item.id); setDocument(data.document);
    })}>{document ? 'Hide saved revision' : 'Inspect saved revision'}</Button>
    {document && <pre className="snapshot-preview" tabIndex={0}>{JSON.stringify(document, null, 2)}</pre>}
    {canReview && <form className="stack" onSubmit={event => {
      event.preventDefault(); const form = event.currentTarget;
      void action.act(async () => {
        await action.mutate('/submissions/' + item.id + '/review', 'POST', Object.fromEntries(new FormData(form))); refresh();
      }, 'Feedback saved.');
    }}>
      <label>Feedback<textarea name="feedback" defaultValue={item.feedback ?? ''} maxLength={4000} required /></label>
      <Button type="submit" disabled={action.busy}>Save feedback</Button>
    </form>}
  </section>;
}
