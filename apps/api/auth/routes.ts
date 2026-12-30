import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { loginBody, profilePatch, registerBody } from '@engineering-platform/api-contracts';
import { userRoles, users } from '@engineering-platform/database';
import { ApiError, parse, result, type Database } from '../http';
import { hashPassword, publicUserColumns, verifyPassword, type Sessions } from './session';

export async function identityRoutes(app: FastifyInstance, db: Database, sessions: Sessions) {
  const strictLimit = { config: { rateLimit: { max: 12, timeWindow: '1 minute' } } };
  const dummyHash = await hashPassword(randomBytes(32).toString('base64url'));

  app.post('/api/v1/auth/register', strictLimit, async (request, reply) => {
    const { password, ageBand, ...input } = parse(registerBody, request.body);
    const passwordHash = await hashPassword(password);
    const user = await db.transaction(async tx => {
      const [created] = await tx.insert(users)
        .values({ ...input, passwordHash, isMinorAccount: ageBand === 'under18' })
        .onConflictDoNothing().returning(publicUserColumns);
      if (!created) throw new ApiError(422, 'INVALID_PARAMETERS', 'That email or username is unavailable.');
      await tx.insert(userRoles).values({ userId: created.id, role: 'registered_user' });
      return created;
    });
    const csrfToken = await sessions.open(reply, user.id);
    return result(reply, { user, csrfToken }, 201);
  });
  app.post('/api/v1/auth/login', strictLimit, async (request, reply) => {
    const { email, password } = parse(loginBody, request.body);
    const [account] = await db.select({ user: publicUserColumns, passwordHash: users.passwordHash, status: users.status })
      .from(users).where(eq(users.email, email));
    const valid = await verifyPassword(account?.passwordHash ?? dummyHash, password);
    if (!valid || account?.status !== 'active') throw new ApiError(401, 'UNAUTHENTICATED', 'Email or password is incorrect.');
    return result(reply, { user: account.user, csrfToken: await sessions.open(reply, account.user.id) });
  });
  app.get('/api/v1/auth/me', async (request, reply) => {
    const { user, roles, csrfToken } = await sessions.actor(request);
    return result(reply, { user, roles, csrfToken, featureFlags: { ai: false, community: false, education: false } });
  });
  app.post('/api/v1/auth/logout', async (request, reply) => {
    await sessions.close(request, reply);
    return result(reply, { signedOut: true });
  });
  app.post('/api/v1/auth/logout-all', async (request, reply) => {
    await sessions.close(request, reply, true);
    return result(reply, { signedOut: true });
  });
  app.get('/api/v1/users/me', async (request, reply) => result(reply, (await sessions.actor(request)).user));
  app.patch('/api/v1/users/me', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const patch = parse(profilePatch, request.body);
    const [updated] = await db.update(users).set({ ...patch, updatedAt: new Date() })
      .where(eq(users.id, user.id)).returning(publicUserColumns);
    return result(reply, updated);
  });
}
