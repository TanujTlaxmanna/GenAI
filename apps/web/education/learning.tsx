'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { ProjectType } from '@engineering-platform/project-schema';
import { Button, Notice } from '@engineering-platform/design-system';
import { api, message, type Session } from '../lib/api';
import { useResource } from '../lib/use-resource';

type Lesson = { id: string; subject: string; title: string; projectType: ProjectType; steps: string[] };
export function Learning() {
  const paths = useResource<{ items: Lesson[] }>('/learning-paths');
  const session = useResource<Session>('/auth/me');
  return <div className="wrap page-body stack">
    <header className="page-heading"><div><h1>Learn</h1><p className="lede">Try a short exercise in a real workspace.</p></div>
      <Link className="button button-secondary" href="/edu/classrooms">Classrooms</Link></header>
    {paths.error && <Notice error>{paths.error}</Notice>}
    {!paths.data && !paths.error && <Notice>Loading exercises…</Notice>}
    {paths.data && (session.data ? <Progress lessons={paths.data.items} session={session.data} /> :
      <div className="grid">{paths.data.items.map(lesson => <LessonCard key={lesson.id} lesson={lesson}>
        <Link href="/auth/sign-in">Sign in to track progress</Link>
      </LessonCard>)}</div>)}
  </div>;
}
function LessonCard({ lesson, children }: { lesson: Lesson; children: React.ReactNode }) {
  return <article className="card stack"><p>{lesson.subject}</p><h2>{lesson.title}</h2>
    <ol className="lesson-steps">{lesson.steps.map(step => <li key={step}>{step}</li>)}</ol>{children}
  </article>;
}
function Progress({ lessons, session }: { lessons: Lesson[]; session: Session }) {
  const progress = useResource<{ items: { lessonId: string }[] }>('/lessons/progress');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function complete(id: string) {
    setError(''); setBusy(id);
    try {
      await api('/lessons/' + id + '/progress', { method: 'PUT', csrf: session.csrfToken });
      progress.refresh();
    } catch (error) { setError(message(error)); } finally { setBusy(''); }
  }
  return <>
    {(error || progress.error) && <Notice error>{error || progress.error}</Notice>}
    {progress.data && <p aria-live="polite">{progress.data.items.length} of {lessons.length} exercises completed</p>}
    <div className="grid">{lessons.map(lesson => {
      const completed = progress.data?.items.some(item => item.lessonId === lesson.id);
      return <LessonCard key={lesson.id} lesson={lesson}><div className="actions">
        <Link className="button button-secondary" href={'/projects/new?type=' + lesson.projectType}>Start a practice project</Link>
        {completed ? <span>Completed</span> : <Button disabled={!!busy || !progress.data}
          onClick={() => void complete(lesson.id)}>Mark complete</Button>}
      </div></LessonCard>;
    })}</div>
  </>;
}
