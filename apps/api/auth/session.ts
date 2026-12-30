import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sessions, userRoles, users } from '@engineering-platform/database';
import { ApiError, type Database } from '../http';

const SESSION_SECONDS = 60 * 60 * 24 * 7;
const ARGON = { algorithm: 2, memoryCost: 19 * 1024, timeCost: 2, parallelism: 1 } as const;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const csrf = (token: string) => createHmac('sha256', Buffer.from(token, 'base64url'))
  .update('engineering-platform/session-csrf/v1').digest('base64url');
export const hashPassword = (password: string) => hash(password, ARGON);
export const verifyPassword = (encoded: string, password: string) => verify(encoded, password);
export const publicUserColumns = {
  id: users.id, email: users.email, username: users.username, displayName: users.displayName,
  isMinorAccount: users.isMinorAccount, privacySettings: users.privacySettings,
};

export function sessionService(db: Database, secure: boolean) {
  const name = secure ? '__Host-engineering_session' : 'engineering_session';
  const options = { path: '/', secure, httpOnly: true, sameSite: 'lax' as const };

  return {
    async open(reply: FastifyReply, userId: string) {
      const token = randomBytes(32).toString('base64url');
      await db.insert(sessions).values({ userId, tokenHash: digest(token), expiresAt: new Date(Date.now() + SESSION_SECONDS * 1000) });
      reply.setCookie(name, token, { ...options, maxAge: SESSION_SECONDS });
      return csrf(token);
    },
    async actor(request: FastifyRequest, write = false) {
      const token = request.cookies[name];
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
        throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
      }
      const [actor] = await db.select({ user: publicUserColumns, sessionId: sessions.id })
        .from(sessions).innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, digest(token)), isNull(sessions.revokedAt),
          gt(sessions.expiresAt, new Date()), eq(users.status, 'active')));
      if (!actor) throw new ApiError(401, 'UNAUTHENTICATED', 'Your session has expired. Sign in again.');
      const csrfToken = csrf(token);
      if (write) {
        const value = request.headers['x-csrf-token'];
        if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value) ||
            !timingSafeEqual(Buffer.from(value), Buffer.from(csrfToken))) {
          throw new ApiError(403, 'FORBIDDEN', 'The session CSRF token is missing or invalid.');
        }
      }
      const roles = await db.select({ role: userRoles.role }).from(userRoles).where(eq(userRoles.userId, actor.user.id));
      return { ...actor, roles: roles.map(item => item.role), csrfToken };
    },
    async close(request: FastifyRequest, reply: FastifyReply, everywhere = false) {
      const actor = await this.actor(request, true);
      const scope = everywhere ? eq(sessions.userId, actor.user.id) : eq(sessions.id, actor.sessionId);
      await db.update(sessions).set({ revokedAt: new Date() }).where(and(scope, isNull(sessions.revokedAt)));
      reply.clearCookie(name, options);
    },
  };
}

export type Sessions = ReturnType<typeof sessionService>;
