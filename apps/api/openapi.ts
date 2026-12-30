import { z } from 'zod';
import {
  assetIntent, createProject, loginBody, patchProject, profilePatch, registerBody, restoreRevision, saveRevision,
} from '@engineering-platform/api-contracts';

import { aiProposalInput } from './ai/routes';
import { grantSchema, publishSchema, rotateSchema } from './community/routes';
import { assignmentInput, classroomInput, classroomPatch, joinInput, reviewInput, submissionInput } from './education/routes';

type Operation = [string, 'get' | 'post' | 'patch' | 'delete' | 'put', string, z.ZodType?, boolean?];
const operations: Operation[] = [
  ['/auth/register', 'post', 'Register a private account', registerBody, false],
  ['/auth/login', 'post', 'Start a session', loginBody, false],
  ['/auth/me', 'get', 'Read the signed-in user and CSRF token'],
  ['/auth/logout', 'post', 'Revoke the current session'],
  ['/auth/logout-all', 'post', 'Revoke all sessions'],
  ['/users/me', 'get', 'Read your profile'],
  ['/users/me', 'patch', 'Update your display name and creator profile visibility', profilePatch],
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
  ['/gallery', 'get', 'Search public projects', undefined, false],
  ['/gallery/{id}', 'get', 'Read a pinned public project description', undefined, false],
  ['/gallery/{id}/link', 'post', 'Read a pinned unlisted project with its token',
    z.strictObject({ token: z.string().length(32) }), false],
  ['/creators/{username}', 'get', 'Read an opted-in creator profile', undefined, false],
  ['/projects/{projectId}/publication', 'get', 'Read publication settings as project owner'],
  ['/projects/{projectId}/publication', 'put', 'Pin a public revision or make the project private', publishSchema],
  ['/projects/{projectId}/share-links', 'post', 'Pin a revision and rotate its unlisted token', rotateSchema],
  ['/projects/{projectId}/share-links/{linkId}', 'delete', 'Revoke the active unlisted link'],
  ['/projects/{projectId}/members', 'get', 'List collaborators as project owner'],
  ['/projects/{projectId}/members', 'post', 'Grant or update collaborator access by username', grantSchema],
  ['/projects/{projectId}/members/{userId}', 'delete', 'Revoke collaborator access'],
  ['/projects/{projectId}/reactions', 'get', 'Read your like on a public project'],
  ['/projects/{projectId}/reactions', 'put', 'Like or unlike a public project', z.strictObject({ liked: z.boolean() })],
  ['/classrooms', 'get', 'List classrooms you teach or attend'],
  ['/classrooms', 'post', 'Create a private classroom', classroomInput],
  ['/classrooms/join', 'post', 'Join a classroom with an active code', joinInput],
  ['/classrooms/{id}', 'get', 'Read an authorized classroom'],
  ['/classrooms/{id}', 'patch', 'Set archive or AI policy', classroomPatch],
  ['/classrooms/{id}/join-code', 'post', 'Rotate the classroom join code'],
  ['/classrooms/{id}/join-code', 'delete', 'Revoke the classroom join code'],
  ['/classrooms/{id}/members', 'get', 'Read the roster as classroom staff'],
  ['/classrooms/{id}/members', 'post', 'Assign an eligible co-teacher',
    z.strictObject({ username: z.string().min(3).max(24) })],
  ['/classrooms/{id}/members/{userId}', 'delete', 'Remove a classroom member'],
  ['/classrooms/{id}/assignments', 'get', 'List classroom assignments'],
  ['/classrooms/{id}/assignments', 'post', 'Post an assignment', assignmentInput],
  ['/assignments/{id}/submissions', 'get', 'List submissions accessible to the caller'],
  ['/assignments/{id}/submissions', 'post', 'Submit a saved project revision', submissionInput],
  ['/submissions/{id}', 'get', 'Inspect an authorized submission snapshot'],
  ['/submissions/{id}/review', 'post', 'Save staff feedback', reviewInput],
  ['/learning-paths', 'get', 'List introductory exercises', undefined, false],
  ['/lessons/progress', 'get', 'List your completed exercises'],
  ['/lessons/{lessonId}/progress', 'put', 'Record completion for an exercise'],
  ['/notifications', 'get', 'Read your inbox, unread count and pagination cursor'],
  ['/notifications/{id}/read', 'post', 'Mark one notification as read'],
  ['/notifications/read-all', 'post', 'Mark your entire inbox as read'],
  ['/ai/providers/status', 'get', 'Read account-scoped provider availability'],
  ['/ai/usage', 'get', 'Read the current UTC day request budget'],
  ['/ai/proposals', 'post', 'Request structured engineering advice', aiProposalInput],
];

export function platformOpenApi(secure: boolean) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [path, verb, summary, request, authenticated = true] of operations) {
    const parameters: unknown[] = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
      name, in: 'path', required: true, schema: name === 'rev' ? { type: 'integer', minimum: 1 }
        : name === 'linkId' ? { type: 'string', enum: ['active'] }
          : ['username', 'lessonId'].includes(name) ? { type: 'string' } : { type: 'string', format: 'uuid' },
    }));
    if (verb !== 'get' && authenticated) parameters.push({ in: 'header', name: 'X-CSRF-Token', required: true, schema: { type: 'string' } });
    if (verb === 'get' && (path === '/projects' || path.endsWith('/revisions'))) {
      for (const name of path === '/projects' ? ['search', 'type', 'archived', 'deleted', 'cursor', 'limit'] : ['cursor', 'limit']) {
        parameters.push({ name, in: 'query', schema: { type: name === 'limit' ? 'integer' : 'string' } });
      }
    }
    if (path === '/gallery' || path === '/notifications') {
      for (const name of path === '/gallery' ? ['q', 'type', 'tag', 'sort', 'cursor'] : ['before', 'id']) {
        parameters.push({ name, in: 'query', schema: { type: 'string' } });
      }
    }
    const creates = verb === 'post' && ['/auth/register', '/projects', '/assets/upload-intent', '/classrooms'].includes(path) ||
      verb === 'post' && /\/(duplicate|revisions|restore|assignments|submissions|share-links)$/.test(path);
    if (verb === 'post' && ['/projects', '/assets/upload-intent', '/classrooms'].includes(path) || path.endsWith('/duplicate')) {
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
  return { openapi: '3.1.0', info: { title: 'GenAI Engineering Platform', version: '1.1.0' },
    servers: [{ url: '/api/v1' }], paths, components: { securitySchemes: {
      session: { in: 'cookie', type: 'apiKey', name: secure ? '__Host-engineering_session' : 'engineering_session' },
    } } };
}
