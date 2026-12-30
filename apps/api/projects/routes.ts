import { and, desc, eq, ilike, isNotNull, isNull, lt, or } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { createProject, patchProject, restoreRevision, revisionNumber, saveRevision, uuid } from '@engineering-platform/api-contracts';
import { projectType } from '@engineering-platform/project-schema';
import { projectMembers, projectRevisions, projects } from '@engineering-platform/database';
import type { Sessions } from '../auth/session';
import { ApiError, parse, result, type Database } from '../http';
import { projectAccess } from './access';
import { writeOnce } from './idempotency';
import { advance, assertRevision, checkAssets, snapshot, startProject, supported } from './revisions';

const path = '/api/v1/projects';
const params = z.object({ projectId: uuid });
const revisionParams = params.extend({ rev: z.coerce.number().pipe(revisionNumber) });
const listQuery = z.object({
  search: z.string().trim().max(120).optional(), type: projectType.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  cursor: z.string().max(150).optional(), archived: z.enum(['true', 'false']).optional(),
  deleted: z.enum(['true', 'false']).optional(),
});
const projectCursor = z.object({ updatedAt: z.iso.datetime(), id: uuid });
const revisionList = z.object({ cursor: z.coerce.number().pipe(revisionNumber).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24) });

function getCursor(value: string) {
  try { return projectCursor.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))); }
  catch { throw new ApiError(400, 'INVALID_PARAMETERS', 'The project cursor is invalid.'); }
}
function revisionInput(request: FastifyRequest) {
  const header = request.headers['if-match'];
  const body = request.body && typeof request.body === 'object' ? request.body as Record<string, unknown> : {};
  if (header === undefined) return request.body;
  const match = typeof header === 'string' ? /^"rev-(\d+)"$/.exec(header) : null;
  if (!match || (body.expectedRevision !== undefined && body.expectedRevision !== Number(match[1]))) {
    throw new ApiError(400, 'INVALID_PARAMETERS', 'If-Match must agree with the supplied project revision.');
  }
  return { ...body, expectedRevision: Number(match[1]) };
}

export function projectRoutes(app: FastifyInstance, db: Database, sessions: Sessions) {
  app.get(path, async (request, reply) => {
    const { user } = await sessions.actor(request);
    const query = parse(listQuery, request.query);
    const cursor = query.cursor ? getCursor(query.cursor) : undefined;
    const date = cursor && new Date(cursor.updatedAt);
    const filter = query.search?.replace(/[\\%_]/g, value => '\\' + value);
    const rows = await db.select({ project: projects, membership: projectMembers.role }).from(projects)
      .leftJoin(projectMembers, and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, user.id)))
      .where(and(
        query.deleted === 'true' ? eq(projects.ownerId, user.id) : or(eq(projects.ownerId, user.id), isNotNull(projectMembers.role)),
        query.deleted === 'true' ? isNotNull(projects.deletedAt) : isNull(projects.deletedAt),
        query.deleted === 'true' ? undefined : (query.archived === 'true' ? isNotNull(projects.archivedAt) : isNull(projects.archivedAt)),
        query.type && eq(projects.projectType, query.type),
        filter ? ilike(projects.title, '%' + filter + '%') : undefined,
        cursor && date && or(lt(projects.updatedAt, date), and(eq(projects.updatedAt, date), lt(projects.id, cursor.id))),
      )).orderBy(desc(projects.updatedAt), desc(projects.id)).limit(query.limit + 1);
    const items = rows.slice(0, query.limit).map(({ project, membership }) => ({
      ...project, role: project.ownerId === user.id ? 'owner' : membership === 'editor' ? 'editor' : 'viewer',
    }));
    const last = items.at(-1);
    const nextCursor = rows.length > query.limit && last
      ? Buffer.from(JSON.stringify({ updatedAt: last.updatedAt.toISOString(), id: last.id })).toString('base64url') : null;
    return result(reply, { items, nextCursor });
  });
  app.post(path, async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const input = parse(createProject, request.body);
    if (input.document && input.document.projectType !== input.projectType) {
      throw new ApiError(422, 'INVALID_PARAMETERS', 'The imported project type does not match.');
    }
    const project = await writeOnce(db, request, user.id, 'create-project', input,
      tx => startProject(tx, { ...input, userId: user.id }));
    return result(reply, project, 201);
  });
  app.get(path + '/:projectId', async (request, reply) => {
    const { projectId } = parse(params, request.params);
    const { user } = await sessions.actor(request);
    const { project, role } = await projectAccess(db, projectId, user.id);
    return result(reply, { ...project, role });
  });
  app.patch(path + '/:projectId', async (request, reply) => {
    const { projectId } = parse(params, request.params);
    const { user } = await sessions.actor(request, true);
    const { archived, restoreDeleted, ...metadata } = parse(patchProject, request.body);
    const updated = await db.transaction(async tx => {
      await projectAccess(tx, projectId, user.id, 'owner', !!restoreDeleted, true);
      const [project] = await tx.update(projects).set({ ...metadata, updatedAt: new Date(),
        ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}),
        ...(restoreDeleted ? { deletedAt: null } : {}),
      }).where(eq(projects.id, projectId)).returning();
      return project;
    });
    return result(reply, { ...updated, role: 'owner' });
  });
  app.delete(path + '/:projectId', async (request, reply) => {
    const { projectId } = parse(params, request.params);
    const { user } = await sessions.actor(request, true);
    await db.transaction(async tx => {
      await projectAccess(tx, projectId, user.id, 'owner', false, true);
      await tx.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, projectId));
    });
    return result(reply, { deleted: true });
  });
  app.post(path + '/:projectId/duplicate', async (request, reply) => {
    const { projectId } = parse(params, request.params);
    const { user } = await sessions.actor(request, true);
    const created = await writeOnce(db, request, user.id, 'duplicate-project', { projectId }, async tx => {
      const { project } = await projectAccess(tx, projectId, user.id, 'editor', false, true);
      const document = await snapshot(tx, projectId, project.currentRevision);
      return startProject(tx, { title: project.title.slice(0, 113) + ' (copy)', description: project.description,
        projectType: project.projectType, userId: user.id, document });
    });
    return result(reply, created, 201);
  });
  app.get(path + '/:projectId/revisions', async (request, reply) => {
    const { projectId } = parse(params, request.params);
    const { user } = await sessions.actor(request);
    await projectAccess(db, projectId, user.id);
    const { limit, cursor } = parse(revisionList, request.query);
    const rows = await db.select({ revision: projectRevisions.revision, label: projectRevisions.label,
      isAutosave: projectRevisions.isAutosave, createdAt: projectRevisions.createdAt }).from(projectRevisions)
      .where(and(eq(projectRevisions.projectId, projectId), cursor ? lt(projectRevisions.revision, cursor) : undefined))
      .orderBy(desc(projectRevisions.revision)).limit(limit + 1);
    const items = rows.slice(0, limit);
    return result(reply, { items, nextCursor: rows.length > limit ? String(items.at(-1)!.revision) : null });
  });
  app.get(path + '/:projectId/revisions/:rev', async (request, reply) => {
    const { projectId, rev } = parse(revisionParams, request.params);
    const { user } = await sessions.actor(request);
    await projectAccess(db, projectId, user.id);
    return result(reply, await snapshot(db, projectId, rev));
  });
  app.post(path + '/:projectId/revisions', async (request, reply) => {
    const { projectId } = parse(params, request.params);
    const { user } = await sessions.actor(request, true);
    const patch = parse(saveRevision, revisionInput(request));
    const saved = await db.transaction(async tx => {
      const { project } = await projectAccess(tx, projectId, user.id, 'editor', false, true);
      assertRevision(project, patch.expectedRevision);
      const base = await snapshot(tx, projectId, project.currentRevision);
      for (const [name, section] of Object.entries(patch.sections ?? {})) {
        if (base.sections[name] && base.sections[name].schemaVersion !== section.schemaVersion) {
          throw new ApiError(422, 'VERSION_MISMATCH', 'The edited section has a different stored schema version.');
        }
      }
      const document = { ...base, sections: { ...base.sections, ...patch.sections }, assetRefs: patch.assetRefs ?? base.assetRefs };
      supported(document, patch.sections ?? {});
      if (patch.assetRefs) await checkAssets(tx, projectId, patch.assetRefs);
      return advance(tx, document, project.currentRevision + 1, user.id, { label: patch.label, isAutosave: patch.isAutosave });
    });
    return result(reply, saved, 201);
  });
  app.post(path + '/:projectId/revisions/:rev/restore', async (request, reply) => {
    const { projectId, rev } = parse(revisionParams, request.params);
    const { user } = await sessions.actor(request, true);
    const { expectedRevision } = parse(restoreRevision, revisionInput(request));
    const saved = await db.transaction(async tx => {
      const { project } = await projectAccess(tx, projectId, user.id, 'owner', false, true);
      assertRevision(project, expectedRevision);
      const document = await snapshot(tx, projectId, rev);
      supported(document, {});
      await checkAssets(tx, projectId, document.assetRefs);
      return advance(tx, document, project.currentRevision + 1, user.id, { label: 'Restored revision ' + rev });
    });
    return result(reply, saved, 201);
  });
}
