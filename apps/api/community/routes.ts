import { createHash, randomBytes } from 'node:crypto';
import { and, asc, count, desc, eq, gt, ilike, isNull, lt, notExists, or, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { uuid, revisionNumber } from '@engineering-platform/api-contracts';
import { projectType } from '@engineering-platform/project-schema';
import { projectMembers, projectPublications, projectReactions, projects, users } from '@engineering-platform/database';
import type { Sessions } from '../auth/session';
import { ApiError, missing, parse, result, type Database } from '../http';
import { notify } from '../notifications/routes';
import { projectAccess } from '../projects/access';
import { assertRevision, snapshot } from '../projects/revisions';
import { studentEnrollment } from './policy';

const gallery = '/api/v1/gallery';
const projectRoot = '/api/v1/projects/:id';
const idSchema = z.object({ id: uuid });
const usernameSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,24}$/);
const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32}$/);
const tagSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,23}$/);
export const publishSchema = z.discriminatedUnion('visibility', [
  z.strictObject({ visibility: z.literal('private') }),
  z.strictObject({ visibility: z.literal('public'), expectedRevision: revisionNumber,
    tags: z.array(tagSchema).max(8).default([]) }),
]);
export const grantSchema = z.strictObject({ username: usernameSchema, role: z.enum(['editor', 'viewer']) });
export const rotateSchema = z.strictObject({ expectedRevision: revisionNumber, tags: z.array(tagSchema).max(8).default([]) });
export const galleryQuery = z.object({
  type: projectType.optional(), tag: tagSchema.optional(), q: z.string().trim().max(100).optional(),
  sort: z.enum(['recent', 'oldest', 'popular']).default('recent'), cursor: z.string().max(220).optional(),
});
const cursorSchema = z.object({ time: z.iso.datetime(), id: uuid, likes: z.number().int().min(0) });
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const publicationFields = {
  id: projects.id, title: projectPublications.title, description: projectPublications.description,
  projectType: projects.projectType, revision: projectPublications.revision, tags: projectPublications.tags,
  publishedAt: projectPublications.publishedAt, username: users.username, displayName: users.displayName,
  profilePublic: sql<boolean>`coalesce(${users.privacySettings}->>'publicProfile' = 'true', false)`,
};
const activeProject = and(isNull(projects.deletedAt), isNull(projects.archivedAt));
const eligibleOwner = (db: Database) => and(eq(users.status, 'active'), eq(users.isMinorAccount, false),
  notExists(studentEnrollment(db, users.id)));

function published(db: Database) {
  return db.select(publicationFields).from(projectPublications)
    .innerJoin(projects, eq(projects.id, projectPublications.projectId))
    .innerJoin(users, eq(users.id, projects.ownerId));
}

function decodeCursor(value: string) {
  try { return cursorSchema.parse(JSON.parse(Buffer.from(value, 'base64url').toString('utf8'))); }
  catch { throw new ApiError(400, 'INVALID_PARAMETERS', 'The gallery cursor is invalid.'); }
}

export function communityRoutes(app: FastifyInstance, db: Database, sessions: Sessions) {
  const detail = async (id: string, token?: string) => {
    const [project] = await published(db).where(and(eq(projects.id, id), activeProject, eligibleOwner(db),
      token ? and(eq(projects.visibility, 'unlisted'), eq(projectPublications.shareTokenHash, digest(token)))
        : eq(projects.visibility, 'public')));
    if (!project) missing('Published project not found.');
    const source = await snapshot(db, id, project.revision);
    const [reaction] = await db.select({ likes: count() }).from(projectReactions)
      .where(eq(projectReactions.projectId, id));
    return { ...project, likes: token ? 0 : reaction.likes,
      sections: Object.keys(source.sections).filter(section => ['cad', 'electronics', 'firmware', 'codeblocks', 'physics'].includes(section)),
    };
  };

  app.get(gallery, async (request, reply) => {
    const query = parse(galleryQuery, request.query);
    const cursor = query.cursor ? decodeCursor(query.cursor) : undefined;
    const time = cursor && new Date(cursor.time);
    const oldest = query.sort === 'oldest';
    const order = oldest ? asc : desc;
    const compare = oldest ? gt : lt;
    const likes = sql<number>`(select count(*)::int from ${projectReactions}
      where ${projectReactions.projectId} = ${projects.id})`;
    const dateBoundary = cursor && time && or(compare(projectPublications.publishedAt, time),
      and(eq(projectPublications.publishedAt, time), compare(projects.id, cursor.id)));
    const boundary = cursor && query.sort === 'popular'
      ? or(lt(likes, cursor.likes), and(eq(likes, cursor.likes), dateBoundary))
      : dateBoundary;
    const search = query.q?.replace(/[\\%_]/g, value => '\\' + value);
    const rows = await db.select({ ...publicationFields, likes }).from(projectPublications)
      .innerJoin(projects, eq(projects.id, projectPublications.projectId))
      .innerJoin(users, eq(users.id, projects.ownerId))
      .where(and(activeProject, eligibleOwner(db), eq(projects.visibility, 'public'), boundary,
        query.type ? eq(projects.projectType, query.type) : undefined,
        query.tag ? sql`${projectPublications.tags} @> ${JSON.stringify([query.tag])}::jsonb` : undefined,
        search ? or(ilike(projectPublications.title, '%' + search + '%'),
          ilike(projectPublications.description, '%' + search + '%')) : undefined))
      .orderBy(...(query.sort === 'popular' ? [desc(likes)] : []),
        order(projectPublications.publishedAt), order(projects.id)).limit(25);
    const items = rows.slice(0, 24);
    const last = items.at(-1);
    return result(reply, { items, nextCursor: rows.length > 24 && last
      ? Buffer.from(JSON.stringify({ time: last.publishedAt.toISOString(), id: last.id, likes: last.likes })).toString('base64url')
      : null });
  });
  app.get(gallery + '/:id', async (request, reply) => {
    const { id } = parse(idSchema, request.params);
    return result(reply, await detail(id));
  });
  app.post(gallery + '/:id/link', async (request, reply) => {
    const { id } = parse(idSchema, request.params);
    const { token } = parse(z.strictObject({ token: tokenSchema }), request.body);
    return result(reply, await detail(id, token));
  });
  app.get('/api/v1/creators/:username', async (request, reply) => {
    const { username } = parse(z.object({ username: usernameSchema }), request.params);
    const [profile] = await db.select({ username: users.username, displayName: users.displayName })
      .from(users).where(and(eq(users.username, username), eligibleOwner(db),
        sql`${users.privacySettings}->>'publicProfile' = 'true'`));
    if (!profile) missing('Creator profile not found.');
    const items = await published(db).where(and(eq(users.username, username), activeProject,
      eligibleOwner(db), eq(projects.visibility, 'public')))
      .orderBy(desc(projectPublications.publishedAt)).limit(24);
    return result(reply, { ...profile, items });
  });

  async function publish(id: string, userId: string, input: {
    visibility: 'private' | 'public' | 'unlisted'; expectedRevision?: number; tags?: string[];
  }) {
    return db.transaction(async tx => {
      const { project } = await projectAccess(tx, id, userId, 'owner', false, true);
      if (input.visibility === 'private') {
        await tx.delete(projectPublications).where(eq(projectPublications.projectId, id));
      } else {
        if (project.archivedAt) throw new ApiError(403, 'FORBIDDEN', 'Unarchive the project before publishing it.');
        const [eligible] = await tx.select({ id: users.id }).from(users)
          .where(and(eq(users.id, userId), eligibleOwner(tx)));
        if (!eligible) throw new ApiError(403, 'FORBIDDEN', 'This account cannot publish projects outside the classroom.');
        assertRevision(project, input.expectedRevision!);
        await snapshot(tx, id, project.currentRevision);
        const token = input.visibility === 'unlisted' ? randomBytes(24).toString('base64url') : null;
        const fields = { revision: project.currentRevision, title: project.title, description: project.description,
          tags: [...new Set(input.tags)], shareTokenHash: token ? digest(token) : null, publishedAt: new Date() };
        await tx.insert(projectPublications).values({ projectId: id, ...fields })
          .onConflictDoUpdate({ target: projectPublications.projectId, set: fields });
        await tx.update(projects).set({ visibility: input.visibility }).where(eq(projects.id, id));
        return { visibility: input.visibility, revision: fields.revision, token };
      }
      await tx.update(projects).set({ visibility: 'private' }).where(eq(projects.id, id));
      return { visibility: 'private' as const, revision: null, token: null };
    });
  }

  app.get(projectRoot + '/publication', async (request, reply) => {
    const { id } = parse(idSchema, request.params);
    const { user } = await sessions.actor(request);
    const { project } = await projectAccess(db, id, user.id, 'owner');
    const [publication] = await db.select({ revision: projectPublications.revision, tags: projectPublications.tags })
      .from(projectPublications).where(eq(projectPublications.projectId, id));
    return result(reply, { visibility: project.visibility, revision: publication?.revision ?? null,
      tags: publication?.tags ?? [] });
  });
  app.put(projectRoot + '/publication', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    return result(reply, await publish(id, user.id, parse(publishSchema, request.body)));
  });
  app.post(projectRoot + '/share-links', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    return result(reply, await publish(id, user.id, { ...parse(rotateSchema, request.body), visibility: 'unlisted' }), 201);
  });
  app.delete(projectRoot + '/share-links/:linkId', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema.extend({ linkId: z.literal('active') }), request.params);
    const value = await db.transaction(async tx => {
      const { project } = await projectAccess(tx, id, user.id, 'owner', false, true);
      if (project.visibility !== 'unlisted') missing('Share link not found.');
      await tx.delete(projectPublications).where(eq(projectPublications.projectId, id));
      await tx.update(projects).set({ visibility: 'private' }).where(eq(projects.id, id));
      return { revoked: true };
    });
    return result(reply, value);
  });

  app.get(projectRoot + '/members', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { id } = parse(idSchema, request.params);
    await projectAccess(db, id, user.id, 'owner');
    const items = await db.select({ userId: users.id, username: users.username, role: projectMembers.role })
      .from(projectMembers).innerJoin(users, eq(users.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, id)).orderBy(asc(users.username));
    return result(reply, { items });
  });
  app.post(projectRoot + '/members', { config: { rateLimit: { max: 15, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const { user } = await sessions.actor(request, true);
      const { id } = parse(idSchema, request.params);
      const input = parse(grantSchema, request.body);
      const member = await db.transaction(async tx => {
        const { project } = await projectAccess(tx, id, user.id, 'owner', false, true);
        if (project.archivedAt || user.isMinorAccount || (await studentEnrollment(tx, user.id)).length) {
          throw new ApiError(403, 'FORBIDDEN', 'Collaborator sharing is unavailable for this project or account.');
        }
        const [recipient] = await tx.select({ id: users.id }).from(users)
          .where(and(eq(users.username, input.username), eligibleOwner(tx)));
        if (!recipient || recipient.id === user.id) missing('Eligible collaborator not found.');
        const [updated] = await tx.insert(projectMembers).values({ projectId: id, userId: recipient.id, role: input.role })
          .onConflictDoUpdate({ target: [projectMembers.projectId, projectMembers.userId], set: { role: input.role },
            setWhere: sql`${projectMembers.role} <> ${input.role}` }).returning();
        if (updated) await notify(tx, recipient.id, 'project_shared', 'Project shared with you: ' + project.title,
          '/projects/' + id + '/settings');
        return { userId: recipient.id, username: input.username, role: input.role };
      });
      return result(reply, member);
    });
  app.delete(projectRoot + '/members/:userId', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id, userId } = parse(idSchema.extend({ userId: uuid }), request.params);
    await db.transaction(async tx => {
      await projectAccess(tx, id, user.id, 'owner', false, true);
      await tx.delete(projectMembers).where(and(eq(projectMembers.projectId, id), eq(projectMembers.userId, userId)));
    });
    return result(reply, { removed: true });
  });

  app.put(projectRoot + '/reactions', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(idSchema, request.params);
    const { liked } = parse(z.strictObject({ liked: z.boolean() }), request.body);
    if (user.isMinorAccount || (await studentEnrollment(db, user.id)).length) {
      throw new ApiError(403, 'FORBIDDEN', 'Public reactions are unavailable for this account.');
    }
    await detail(id);
    const scope = and(eq(projectReactions.projectId, id), eq(projectReactions.userId, user.id));
    if (liked) await db.insert(projectReactions).values({ projectId: id, userId: user.id }).onConflictDoNothing();
    else await db.delete(projectReactions).where(scope);
    return result(reply, { liked });
  });
  app.get(projectRoot + '/reactions', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { id } = parse(idSchema, request.params);
    await detail(id);
    const [reaction] = await db.select({ id: projectReactions.projectId }).from(projectReactions)
      .where(and(eq(projectReactions.projectId, id), eq(projectReactions.userId, user.id)));
    return result(reply, { liked: Boolean(reaction) });
  });
}
