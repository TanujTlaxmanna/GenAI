import { z } from 'zod';
import {
  assetIntent, createProject, loginBody, patchProject, profilePatch, registerBody, restoreRevision, saveRevision,
} from '@engineering-platform/api-contracts';

type Operation = [string, 'get' | 'post' | 'patch' | 'delete', string, z.ZodType?, boolean?];
const operations: Operation[] = [
  ['/auth/register', 'post', 'Register a private account', registerBody, false],
  ['/auth/login', 'post', 'Start a session', loginBody, false],
  ['/auth/me', 'get', 'Read the signed-in user and CSRF token'],
  ['/auth/logout', 'post', 'Revoke the current session'],
  ['/auth/logout-all', 'post', 'Revoke all sessions'],
  ['/users/me', 'get', 'Read your profile'],
  ['/users/me', 'patch', 'Update your display name', profilePatch],
  ['/projects', 'get', 'List projects by access and project state'],
  ['/projects', 'post', 'Create or import a project', createProject],
  ['/projects/{projectId}', 'get', 'Read project metadata'],
  ['/projects/{projectId}', 'patch', 'Update metadata or project state', patchProject],
  ['/projects/{projectId}', 'delete', 'Move an owned project to trash'],
  ['/projects/{projectId}/duplicate', 'post', 'Duplicate an eligible project'],
  ['/projects/{projectId}/revisions', 'get', 'List a project’s immutable revisions'],
  ['/projects/{projectId}/revisions', 'post', 'Save changed sections against the current revision', saveRevision],
  ['/projects/{projectId}/revisions/{rev}', 'get', 'Read a saved document'],
  ['/projects/{projectId}/revisions/{rev}/restore', 'post', 'Create a revision from an earlier document', restoreRevision],
  ['/assets/upload-intent', 'post', 'Sign a JSON asset upload', assetIntent],
  ['/assets/{assetId}/complete', 'post', 'Verify and seal an uploaded object'],
  ['/assets/{assetId}/download-url', 'get', 'Sign a download for an authorized member'],
  ['/assets/{assetId}', 'delete', 'Tombstone an unreferenced asset'],
];

export function platformOpenApi(secure: boolean) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [path, verb, summary, request, authenticated = true] of operations) {
    const parameters: unknown[] = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
      name, in: 'path', required: true, schema: name === 'rev' ? { type: 'integer', minimum: 1 } : { type: 'string', format: 'uuid' },
    }));
    if (verb !== 'get' && authenticated) parameters.push({ in: 'header', name: 'X-CSRF-Token', required: true, schema: { type: 'string' } });
    if (verb === 'get' && (path === '/projects' || path.endsWith('/revisions'))) {
      for (const name of path === '/projects' ? ['search', 'type', 'archived', 'deleted', 'cursor', 'limit'] : ['cursor', 'limit']) {
        parameters.push({ name, in: 'query', schema: { type: name === 'limit' ? 'integer' : 'string' } });
      }
    }
    const creates = verb === 'post' && ['/auth/register', '/projects', '/assets/upload-intent'].includes(path) ||
      verb === 'post' && /\/(duplicate|revisions|restore)$/.test(path);
    if (verb === 'post' && ['/projects', '/assets/upload-intent'].includes(path) || path.endsWith('/duplicate')) {
      parameters.push({ in: 'header', name: 'Idempotency-Key', schema: { type: 'string' } });
    }
    (paths[path] ??= {})[verb] = {
      summary, parameters, security: authenticated ? [{ session: [] }] : [],
      ...(request ? { requestBody: { required: true, content: { 'application/json': {
        schema: z.toJSONSchema(request, { io: 'input' }),
      } } } } : {}),
      responses: { [creates ? '201' : '200']: { description: 'Platform success envelope' },
        default: { description: 'Platform error envelope with a machine code and request ID' } },
    };
  }
  return { openapi: '3.1.0', info: { title: 'GenAI platform foundation', version: '1.0.0' },
    servers: [{ url: '/api/v1' }], paths, components: { securitySchemes: {
      session: { in: 'cookie', type: 'apiKey', name: secure ? '__Host-engineering_session' : 'engineering_session' },
    } } };
}
