import { and, count, desc, eq, isNull, lt, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { uuid } from '@engineering-platform/api-contracts';
import { notifications } from '@engineering-platform/database';
import type { Sessions } from '../auth/session';
import { missing, parse, result, type Database } from '../http';

export async function notify(db: Database, userId: string, type: string, title: string, href: string) {
  await db.insert(notifications).values({ userId, type, payload: { title, href } });
}

const cursorSchema = z.object({ before: z.iso.datetime().optional(), id: uuid.optional() })
  .refine(value => Boolean(value.before) === Boolean(value.id));

export function notificationRoutes(app: FastifyInstance, db: Database, sessions: Sessions) {
  const path = '/api/v1/notifications';
  app.get(path, async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { before, id } = parse(cursorSchema, request.query);
    const date = before && new Date(before);
    const owner = eq(notifications.userId, user.id);
    const [rows, [summary]] = await Promise.all([
      db.select().from(notifications).where(and(owner, date && id
        ? or(lt(notifications.createdAt, date), and(eq(notifications.createdAt, date), lt(notifications.id, id)))
        : undefined)).orderBy(desc(notifications.createdAt), desc(notifications.id)).limit(31),
      db.select({ unread: count() }).from(notifications).where(and(owner, isNull(notifications.readAt))),
    ]);
    const items = rows.slice(0, 30);
    const last = items.at(-1);
    return result(reply, { items, unread: summary.unread,
      next: rows.length > 30 && last ? { before: last.createdAt, id: last.id } : null });
  });
  app.post(path + '/:id/read', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { id } = parse(z.object({ id: uuid }), request.params);
    const [item] = await db.select({ id: notifications.id }).from(notifications)
      .where(and(eq(notifications.id, id), eq(notifications.userId, user.id)));
    if (!item) missing('Notification not found.');
    await db.update(notifications).set({ readAt: new Date() }).where(and(
      eq(notifications.id, id), eq(notifications.userId, user.id), isNull(notifications.readAt)));
    return result(reply, { read: true });
  });
  app.post(path + '/read-all', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    await db.update(notifications).set({ readAt: new Date() })
      .where(and(eq(notifications.userId, user.id), isNull(notifications.readAt)));
    return result(reply, { read: true });
  });
}
