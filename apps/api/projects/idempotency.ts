import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { idempotency } from '@engineering-platform/database';
import { ApiError, type Database } from '../http';

export async function writeOnce<T>(db: Database, request: FastifyRequest, userId: string, route: string,
  input: unknown, action: (tx: Database) => Promise<T>): Promise<T> {
  const key = request.headers['idempotency-key'];
  if (key === undefined) return db.transaction(action);
  if (typeof key !== 'string' || !/^[a-z0-9_-]{1,80}$/i.test(key)) {
    throw new ApiError(400, 'INVALID_PARAMETERS', 'Idempotency-Key must contain 1 to 80 letters, digits, dashes or underscores.');
  }
  const fingerprint = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return db.transaction(async tx => {
    const match = and(eq(idempotency.userId, userId), eq(idempotency.route, route), eq(idempotency.key, key));
    const inserted = await tx.insert(idempotency).values({ userId, route, key, fingerprint })
      .onConflictDoNothing().returning({ key: idempotency.key });
    if (inserted.length === 0) {
      const [previous] = await tx.select().from(idempotency).where(match);
      if (previous.fingerprint !== fingerprint) {
        throw new ApiError(409, 'REVISION_CONFLICT', 'The idempotency key was already used for a different request.');
      }
      return previous.result as T;
    }
    const response = await action(tx);
    await tx.update(idempotency).set({ result: response }).where(match);
    return response;
  });
}
