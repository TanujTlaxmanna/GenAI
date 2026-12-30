import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { projectMembers, users } from '@engineering-platform/database';
import type { FastifyInstance } from 'fastify';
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

async function createActor(prefix: string) {
  const username = prefix + randomUUID().replaceAll('-', '').slice(0, 12);
  const response = await app.inject({ method: 'POST', url: '/api/v1/auth/register', headers: { origin }, payload: {
    email: username + '@example.test', username, displayName: prefix, ageBand: '18plus', password: 'Development fixture 42!',
  } });
  expect(response.statusCode, response.body).toBe(201);
  expect(response.headers['set-cookie']).toMatch(/HttpOnly/i);
  const { user, csrfToken } = response.json().data;
  return { cookie: response.cookies[0].name + '=' + response.cookies[0].value, csrf: csrfToken, id: user.id };
}
function request(actor: Actor, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string,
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
