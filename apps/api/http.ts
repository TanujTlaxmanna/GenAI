import type { FastifyReply } from 'fastify';
import type { ErrorCode } from '@engineering-platform/api-contracts';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type * as schema from '@engineering-platform/database';
import { z } from 'zod';

export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: ErrorCode, message: string, readonly details?: unknown) {
    super(message);
  }
}
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ApiError(400, 'INVALID_PARAMETERS', 'Check the request fields.', result.error.issues.map(issue => ({
      path: issue.path.join('.'), message: issue.message,
    })));
  }
  return result.data;
}
export function result<T>(reply: FastifyReply, data: T, status = 200) {
  return reply.code(status).send({ data, meta: { requestId: reply.request.id, timestamp: new Date().toISOString() } });
}
export function unavailable(message: string): never { throw new ApiError(503, 'FEATURE_UNAVAILABLE', message); }
export function missing(message: string): never { throw new ApiError(404, 'NOT_FOUND', message); }
