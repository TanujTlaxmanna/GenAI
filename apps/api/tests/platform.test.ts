import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { projectMembers, userRoles, users } from '@engineering-platform/database';
import type { FastifyInstance } from 'fastify';
import { openAIProvider } from '../../../modules/ai-orchestration/provider.mjs';
import { createApp } from '../app';
import { testDatabase } from './database';

const origin = 'http://127.0.0.1:3100';
type Actor = { cookie: string; csrf: string; id: string };
let app: FastifyInstance;
let database: Awaited<ReturnType<typeof testDatabase>>;
let owner: Actor;
let stranger: Actor;
let verified = false;
const project = () => '/api/v1/projects';

async function createActor(prefix: string, ageBand = '18plus') {
  const username = prefix + randomUUID().replaceAll('-', '').slice(0, 12);
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/register', headers: { origin }, payload: {
    email: username + '@example.test', username, displayName: prefix, ageBand, password: 'Development fixture 42!',
  } });
  expect(response.statusCode, response.body).toBe(201);
  expect(response.headers['set-cookie']).toMatch(/HttpOnly/i);
  const { user, csrfToken } = response.json().data;
  return { cookie: response.cookies[0].name + '=' + response.cookies[0].value, csrf: csrfToken, id: user.id, username };
}
function request(actor: Actor, method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string,
  payload?: Record<string, unknown>, headers: Record<string, string> = {}) {
  return app.inject({ method, url, payload, headers: { origin, cookie: actor.cookie, 'x-csrf-token': actor.csrf, ...headers } });
}
async function createProject() {
  const response = await request(owner, 'POST', project(), { title: 'Bench fixture', projectType: 'combined' });
  expect(response.statusCode, response.body).toBe(201);
  return project() + '/' + response.json().data.id;
}
beforeAll(async () => {
  database = await testDatabase();
  // The transport boundary is injected; real S3 URL generation is tested separately.
  app = await createApp({ db: database.db, origin, store: {
    async health() {},
    async upload() { return { uploadUrl: 'https://storage.example.test/upload', headers: {}, expiresIn: 180 }; },
    async verifyAndSeal() { return verified; },
    async download() { return { downloadUrl: 'https://storage.example.test/download', expiresIn: 60 }; },
  } });
  owner = await createActor('owner');
  stranger = await createActor('viewer');
});
afterAll(async () => { await app?.close(); await database?.close(); });

describe('Platform foundation', () => {
  it('exposes the implemented API contract and health endpoints', async () => {
    const response = await app.inject({ url: '/api/v1/openapi.json' });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().paths['/projects/{projectId}/revisions'].post.requestBody).toBeTruthy();
    expect((await app.inject({ url: '/health/ready' })).statusCode).toBe(200);
  });
  it('requires sign-in, exact origin and CSRF, and stores an Argon2id password', async () => {
    const [record] = await database.db.select({ hash: users.passwordHash }).from(users).where(eq(users.id, owner.id));
    expect(record.hash).toMatch(/^\$argon2id\$/);
    expect((await app.inject({ url: project() })).statusCode).toBe(401);
    const body = { title: 'No cross-site', projectType: '3d' };
    expect((await request(owner, 'POST', project(), body, { origin: 'https://other.example' })).statusCode).toBe(403);
    expect((await request(owner, 'POST', project(), body, { 'x-csrf-token': 'wrong' })).statusCode).toBe(403);
  });

  it('revokes a real session and enforces private project ACLs', async () => {
    const url = await createProject();
    expect((await request(stranger, 'GET', url)).statusCode).toBe(404);
    const id = url.split('/').at(-1)!;
    await database.db.insert(projectMembers).values({ projectId: id, userId: stranger.id, role: 'viewer' });
    expect((await request(stranger, 'GET', url)).json().data.role).toBe('viewer');
    expect((await request(stranger, 'POST', url + '/revisions', { expectedRevision: 1, sections: {} })).statusCode).toBe(403);
    const other = await createActor('logout');
    expect((await request(other, 'POST', '/api/v1/auth/logout-all')).statusCode).toBe(200);
    expect((await request(other, 'GET', '/api/v1/auth/me')).statusCode).toBe(401);
  });

  it('applies idempotent creation, updates a profile and lists projects with pagination', async () => {
    const key = randomUUID();
    const payload = { title: 'Filter fixture ' + key, projectType: '3d' };
    const first = await request(owner, 'POST', project(), payload, { 'Idempotency-Key': key });
    const second = await request(owner, 'POST', project(), payload, { 'Idempotency-Key': key });
    expect(first.json().data.id).toBe(second.json().data.id);
    expect((await request(owner, 'POST', project(), { ...payload, title: 'Other' }, { 'Idempotency-Key': key })).statusCode).toBe(409);
    expect((await request(owner, 'PATCH', '/api/v1/users/me', { displayName: 'Updated' })).json().data.displayName).toBe('Updated');
    const list = await request(owner, 'GET', project() + '?limit=1');
    const next = await request(owner, 'GET', project() + '?limit=1&cursor=' + list.json().data.nextCursor);
    expect(list.json().data.items[0].id).not.toBe(next.json().data.items[0].id);
    const filtered = await request(owner, 'GET', project() + '?search=' + key);
    expect(filtered.json().data.items).toHaveLength(1);
  });

  it('saves compatible CAD and electronics sections, prevents stale writes and restores immutable history', async () => {
    const url = await createProject();
    const cad = { schemaVersion: '1.0.0', data: { units: 'mm', features: [] } };
    const electronics = { schemaVersion: '1.0.0', data: { marker: 'preserved' } };
    const future = { schemaVersion: '1.0.0', data: ['unknown to platform'] };
    const payload = { expectedRevision: 1, sections: { cad, electronics, future } };
    const concurrent = await Promise.all([request(owner, 'POST', url + '/revisions', payload), request(owner, 'POST', url + '/revisions', payload)]);
    expect(concurrent.map(response => response.statusCode).sort()).toEqual([201, 409]);
    const updatedCad = { ...cad, data: { units: 'mm', features: [{ id: 'example' }] } };
    const save = await request(owner, 'POST', url + '/revisions', { isAutosave: true, sections: { cad: updatedCad } }, { 'If-Match': '"rev-2"' });
    expect(save.statusCode, save.body).toBe(201);
    const stored = await request(owner, 'GET', url + '/revisions/3');
    expect(stored.json().data.sections).toEqual({ cad: updatedCad, electronics, future });
    expect((await request(owner, 'POST', url + '/revisions', { expectedRevision: 3, sections: { cad: { ...cad, schemaVersion: '2.0.0' } } })).statusCode).toBe(422);
    expect((await request(owner, 'POST', url + '/revisions/2/restore', { expectedRevision: 3 })).statusCode).toBe(201);
    expect((await request(owner, 'GET', url + '/revisions/4')).json().data.sections).toEqual({ cad, electronics, future });
    const archive = await request(owner, 'PATCH', url, { archived: true });
    expect(archive.json().data.archivedAt).toBeTruthy();
    expect((await request(owner, 'POST', url + '/revisions', { ...payload, expectedRevision: 4 })).statusCode).toBe(422);
    expect((await request(owner, 'POST', url + '/duplicate')).statusCode).toBe(201);
    expect((await request(owner, 'DELETE', url)).statusCode).toBe(200);
    expect((await request(owner, 'GET', url)).statusCode).toBe(404);
    expect((await request(owner, 'PATCH', url, { restoreDeleted: true })).statusCode).toBe(200);
  });

  it('requires a verified upload and prevents removal of an asset referenced by history', async () => {
    const url = await createProject();
    const projectId = url.split('/').at(-1)!;
    const byteLength = 2;
    const mediaType = 'application/json';
    const sha256 = createHash('sha256').update('{}').digest('hex');
    const asset = await request(owner, 'POST', '/api/v1/assets/upload-intent', { projectId, filename: 'part.json', mediaType, byteLength, sha256 });
    expect(asset.statusCode, asset.body).toBe(201);
    const assetId = asset.json().data.assetId;
    const assetUrl = '/api/v1/assets/' + assetId;
    expect((await request(owner, 'POST', assetUrl + '/complete')).statusCode).toBe(422);
    expect((await request(owner, 'GET', assetUrl + '/download-url')).statusCode).toBe(404);
    verified = true;
    expect((await request(owner, 'POST', assetUrl + '/complete')).statusCode).toBe(200);
    expect((await request(stranger, 'GET', assetUrl + '/download-url')).statusCode).toBe(404);
    const saved = await request(owner, 'POST', url + '/revisions', {
      expectedRevision: 1, assetRefs: [{ assetId, role: 'export', mediaType, byteLength, sha256 }],
    });
    expect(saved.statusCode, saved.body).toBe(201);
    expect((await request(owner, 'DELETE', assetUrl)).statusCode).toBe(422);
  });
});


describe('Checkpoint 2 platform', () => {
  it('publishes pinned metadata, enforces privacy, and verifies unlisted token rotation', async () => {
    const creator = await createActor('creator');
    const created = await request(creator, 'POST', project(), {
      title: 'Published enclosure', description: 'Gallery fixture', projectType: 'combined',
    });
    const { id } = created.json().data;
    const root = project() + '/' + id;
    const detail = '/api/v1/gallery/' + id;
    expect((await app.inject({ url: detail })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/v1/creators/' + creator.username })).statusCode).toBe(404);
    expect((await request(creator, 'PATCH', '/api/v1/users/me', { displayName: 'Fixture creator', publicProfile: true })).statusCode).toBe(200);
    expect((await app.inject({ url: '/api/v1/creators/' + creator.username })).json().data).toMatchObject({
      username: creator.username, displayName: 'Fixture creator',
    });
    expect((await request(stranger, 'PUT', root + '/publication', { visibility: 'public', expectedRevision: 1 })).statusCode).toBe(404);
    const published = await request(creator, 'PUT', root + '/publication', { visibility: 'public', expectedRevision: 1, tags: ['cad'] });
    expect(published.statusCode, published.body).toBe(200);
    expect((await request(creator, 'PATCH', root, { title: 'Private working title' })).statusCode).toBe(200);
    expect((await request(creator, 'POST', root + '/revisions', { expectedRevision: 1,
      sections: { cad: { schemaVersion: '1.0.0', data: { units: 'mm', features: [] } } } })).statusCode).toBe(201);
    const gallery = await app.inject({ url: '/api/v1/gallery?q=Published&tag=cad&type=combined&sort=popular' });
    expect(gallery.statusCode, gallery.body).toBe(200);
    expect(gallery.json().data.items).toEqual(expect.arrayContaining([expect.objectContaining({ id, likes: 0 })]));
    expect((await request(stranger, 'PUT', root + '/reactions', { liked: true })).statusCode).toBe(200);
    expect((await request(stranger, 'PUT', root + '/reactions', { liked: true })).statusCode).toBe(200);
    const pinned = await app.inject({ url: detail });
    expect(pinned.json().data).toMatchObject({ title: 'Published enclosure', revision: 1, sections: [], likes: 1 });
    expect(pinned.json().data).not.toHaveProperty('document');
    expect(pinned.body).not.toContain('@example.test');
    expect((await request(creator, 'PUT', root + '/publication', { visibility: 'public', expectedRevision: 1 })).statusCode).toBe(409);
    const first = await request(creator, 'POST', root + '/share-links', { expectedRevision: 2 });
    expect(first.statusCode, first.body).toBe(201);
    const token = first.json().data.token;
    expect((await app.inject({ url: detail })).statusCode).toBe(404);
    const openLink = (token: string) => app.inject({ method: 'POST', url: detail + '/link',
      payload: { token }, headers: { origin } });
    expect((await openLink(token)).json().data).toMatchObject({ revision: 2, sections: ['cad'] });
    const second = await request(creator, 'POST', root + '/share-links', { expectedRevision: 2 });
    expect((await openLink(token)).statusCode).toBe(404);
    const replacement = second.json().data.token;
    expect((await openLink(replacement)).statusCode).toBe(200);
    expect((await request(creator, 'DELETE', root + '/share-links/active')).statusCode).toBe(200);
    expect((await openLink(replacement)).statusCode).toBe(404);
    const minor = await createActor('minor', 'under18');
    expect((await request(minor, 'PATCH', '/api/v1/users/me', { displayName: 'Private', publicProfile: true })).statusCode).toBe(403);
  });

  it('grants and revokes real project access and isolates inbox records', async () => {
    const invited = await createActor('collab');
    const url = await createProject();
    const payload = { username: invited.username, role: 'viewer' };
    expect((await request(owner, 'POST', url + '/members', payload)).statusCode).toBe(200);
    expect((await request(owner, 'POST', url + '/members', payload)).statusCode).toBe(200);
    expect((await request(invited, 'GET', url)).json().data.role).toBe('viewer');
    expect((await request(invited, 'GET', url + '/members')).statusCode).toBe(403);
    expect((await request(invited, 'POST', url + '/revisions', { expectedRevision: 1, sections: {} })).statusCode).toBe(403);
    const inbox = '/api/v1/notifications';
    const received = (await request(invited, 'GET', inbox)).json().data;
    expect(received.unread).toBe(1);
    expect(received.items).toHaveLength(1);
    const notification = inbox + '/' + received.items[0].id + '/read';
    expect((await request(stranger, 'POST', notification)).statusCode).toBe(404);
    expect((await request(invited, 'POST', notification)).statusCode).toBe(200);
    expect((await request(invited, 'GET', inbox)).json().data.unread).toBe(0);
    expect((await request(owner, 'POST', url + '/members', { ...payload, role: 'editor' })).statusCode).toBe(200);
    expect((await request(invited, 'GET', url)).json().data.role).toBe('editor');
    expect((await request(owner, 'DELETE', url + '/members/' + invited.id)).statusCode).toBe(200);
    expect((await request(invited, 'GET', url)).statusCode).toBe(404);
  });

  it('limits classroom visibility and shares the submitted revision only with the assigned staff', async () => {
    const teacher = await createActor('teacher');
    const student = await createActor('student');
    const classPath = '/api/v1/classrooms';
    expect((await request(student, 'POST', classPath, { name: 'Denied' })).statusCode).toBe(403);
    await database.db.insert(userRoles).values({ userId: teacher.id, role: 'teacher' });
    const created = await request(teacher, 'POST', classPath, { name: 'Workshop' });
    expect(created.statusCode, created.body).toBe(201);
    const root = classPath + '/' + created.json().data.id;
    expect((await request(stranger, 'GET', root)).statusCode).toBe(404);
    const original = await request(teacher, 'POST', root + '/join-code');
    const rotated = await request(teacher, 'POST', root + '/join-code');
    expect(rotated.statusCode, rotated.body).toBe(200);
    expect((await request(student, 'POST', classPath + '/join', { joinCode: original.json().data.joinCode })).statusCode).toBe(404);
    expect((await request(student, 'PATCH', '/api/v1/users/me', { displayName: 'Student', publicProfile: true })).statusCode).toBe(200);
    const join = await request(student, 'POST', classPath + '/join', { joinCode: rotated.json().data.joinCode });
    expect(join.statusCode, join.body).toBe(200);
    expect((await app.inject({ url: '/api/v1/creators/' + student.username })).statusCode).toBe(404);
    expect((await request(student, 'GET', root + '/members')).statusCode).toBe(403);
    expect((await request(teacher, 'GET', root + '/members')).json().data.items[0].username).toBe(student.username);
    expect((await request(student, 'POST', '/api/v1/ai/proposals', { capability: 'assistant', userPrompt: 'Hi' })).statusCode).toBe(403);
    const assignment = await request(teacher, 'POST', root + '/assignments', {
      title: 'Design a housing', instructions: 'Save a CAD revision.', projectType: '3d',
    });
    expect(assignment.statusCode, assignment.body).toBe(201);
    const assignmentPath = '/api/v1/assignments/' + assignment.json().data.id + '/submissions';
    const studentProject = await request(student, 'POST', project(), { title: 'Student housing', projectType: '3d' });
    const projectId = studentProject.json().data.id;
    expect((await request(student, 'PUT', project() + '/' + projectId + '/publication', {
      visibility: 'public', expectedRevision: 1,
    })).statusCode).toBe(403);
    const posted = await request(student, 'POST', assignmentPath, { projectId, revision: 1 });
    expect(posted.statusCode, posted.body).toBe(201);
    const submission = '/api/v1/submissions/' + posted.json().data.id;
    expect((await request(stranger, 'GET', submission)).statusCode).toBe(404);
    expect((await request(teacher, 'GET', project() + '/' + projectId)).statusCode).toBe(404);
    const supplied = await request(teacher, 'GET', submission);
    expect(supplied.statusCode, supplied.body).toBe(200);
    expect(supplied.json().data.document).toMatchObject({ revision: 1, assetRefs: [] });
    expect((await request(student, 'POST', submission + '/review', { feedback: 'Self review' })).statusCode).toBe(403);
    expect((await request(teacher, 'POST', submission + '/review', { feedback: 'Good starting revision.' })).statusCode).toBe(200);
    expect((await request(student, 'GET', submission)).json().data.feedback).toBe('Good starting revision.');
    expect((await request(student, 'GET', '/api/v1/notifications')).json().data.unread).toBe(2);
    expect((await request(student, 'POST', '/api/v1/notifications/read-all')).statusCode).toBe(200);
    expect((await request(student, 'GET', '/api/v1/notifications')).json().data.unread).toBe(0);
    expect((await request(student, 'PUT', '/api/v1/lessons/cad-basics/progress')).statusCode).toBe(200);
    expect((await request(student, 'PUT', '/api/v1/lessons/cad-basics/progress')).statusCode).toBe(200);
    expect((await request(student, 'GET', '/api/v1/lessons/progress')).json().data.items).toHaveLength(1);
    expect((await request(stranger, 'GET', '/api/v1/lessons/progress')).json().data.items).toHaveLength(0);
  });

  it('validates configured provider advice, redacts input and meters attempts without project writes', async () => {
    const actor = await createActor('aiuser');
    const prompt = { capability: 'assistant', userPrompt: 'Explain friction. Contact person@example.test token=SecretToken' };
    const aiPath = '/api/v1/ai/proposals';
    expect((await request(actor, 'POST', aiPath, prompt)).statusCode).toBe(503);
    const created = await request(actor, 'POST', project(), { title: 'No AI mutation', projectType: '3d' });
    const projectId = created.json().data.id;
    let calls = 0;
    let sent = '';
    const transport: typeof fetch = async (_url, init) => {
      calls++;
      sent = JSON.parse(String(init?.body)).input;
      expect(JSON.parse(String(init?.body))).toMatchObject({ store: false, model: 'test-only-model' });
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text',
        text: JSON.stringify(calls === 1 ? { answer: 'Consider the surface material.', warnings: ['Verify assumptions.'] }
          : { answer: 23, warnings: [] }),
      }] }] });
    };
    const configured = await createApp({ db: database.db, origin, aiProvider: openAIProvider('test-only-key', 'test-only-model', transport) });
    const ask = (payload: Record<string, unknown>) => configured.inject({ method: 'POST', url: aiPath, payload,
      headers: { origin, cookie: actor.cookie, 'x-csrf-token': actor.csrf } });
    try {
      expect((await ask({ ...prompt, projectId, revision: 2 })).statusCode).toBe(409);
      expect((await ask({ ...prompt, capability: 'cad_design' })).statusCode).toBe(503);
      const valid = await ask({ ...prompt, projectId, revision: 1, contextSlice: { secret: 'never forward' } });
      expect(valid.statusCode, valid.body).toBe(200);
      expect(valid.json().data).toMatchObject({ schemaValid: true, domainValidationStatus: 'not_required', contextRevision: 1 });
      expect(sent).toContain('[email removed]');
      expect(sent).not.toMatch(/person@example|SecretToken|never forward|No AI mutation/);
      const invalid = await ask(prompt);
      expect(invalid.statusCode, invalid.body).toBe(502);
      expect(invalid.json().error.code).toBe('SCHEMA_VALIDATION_FAILED');
      expect(calls).toBe(2);
      expect((await request(actor, 'GET', '/api/v1/ai/usage')).json().data.requests).toBe(2);
      expect((await request(actor, 'GET', project() + '/' + projectId)).json().data.currentRevision).toBe(1);
    } finally { await configured.close(); }
  });
});
