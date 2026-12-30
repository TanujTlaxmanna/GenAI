import { randomUUID } from 'node:crypto';
import fastify from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { sql } from 'drizzle-orm';
import { identityRoutes } from './auth/routes';
import { sessionService } from './auth/session';
import { platformOpenApi } from './openapi';
import { aiRoutes } from './ai/routes';
import type { AIProviderAdapter } from '../../modules/ai-orchestration/provider.mjs';
import { communityRoutes } from './community/routes';
import { educationRoutes } from './education/routes';
import { notificationRoutes } from './notifications/routes';
import { projectRoutes } from './projects/routes';
import { assetRoutes } from './projects/assets';
import type { AssetStore } from './projects/storage';
import { ApiError, result, type Database } from './http';

export async function createApp(options: { db: Database; origin: string; store?: AssetStore; logger?: boolean; aiProvider?: AIProviderAdapter }) {
  const origin = new URL(options.origin);
  if (origin.origin !== options.origin || (origin.protocol !== 'https:' &&
      (origin.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(origin.hostname)))) {
    throw new Error('APP_ORIGIN must be an exact HTTPS origin or an HTTP loopback origin.');
  }
  const app = fastify({
    bodyLimit: 2_000_000, requestIdHeader: false, logController: new fastify.LogController({ disableRequestLogging: true }),
    genReqId(raw) {
      const candidate = raw.headers['x-request-id'];
      return typeof candidate === 'string' && /^[a-z0-9_-]{1,64}$/i.test(candidate) ? candidate : randomUUID();
    },
    logger: options.logger ?? false,
  });

  await app.register(cookie);
  await app.register(rateLimit, { max: 240, timeWindow: '1 minute' });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('X-Request-Id', request.id).header('Cache-Control', 'no-store').header('X-Content-Type-Options', 'nosniff');
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers.origin !== origin.origin) {
      throw new ApiError(403, 'FORBIDDEN', 'The request origin is not permitted.');
    }
  });
  app.addHook('preValidation', async request => {
    const pending: [unknown, number][] = [[request.body, 0]];
    let count = 0;
    while (pending.length) {
      const [value, depth] = pending.pop()!;
      if (++count > 125_000 || depth > 72) {
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The request exceeds its document structure limits.');
      }
      if (value && typeof value === 'object') {
        for (const child of Object.values(value)) pending.push([child, depth + 1]);
      }
    }
  });
  app.addHook('onResponse', async (request, reply) => {
    request.log.info({ method: request.method, route: request.routeOptions.url,
      status: reply.statusCode, durationMs: reply.elapsedTime }, 'HTTP response');
  });
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.status).send({ error: {
        code: error.code, message: error.message, requestId: request.id, details: error.details,
      } });
    }
    const failure = error as { statusCode?: number; name?: string; code?: string };
    const status = failure?.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: {
      code: status === 429 ? 'RESOURCE_LIMIT' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_PARAMETERS',
      message: status === 429 ? 'Too many requests. Try again later.' : 'The request could not be read.',
      requestId: request.id,
    } });
    request.log.error({ name: failure?.name, code: failure?.code }, 'Request failed');
    return reply.code(500).send({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.', requestId: request.id } });
  });
  app.setNotFoundHandler((request, reply) => reply.code(404).send({ error: {
    code: 'NOT_FOUND', message: 'This endpoint is unavailable.', requestId: request.id,
  } }));

  const sessions = sessionService(options.db, origin.protocol === 'https:');
  await identityRoutes(app, options.db, sessions, Boolean(options.aiProvider));
  projectRoutes(app, options.db, sessions);
  communityRoutes(app, options.db, sessions);
  educationRoutes(app, options.db, sessions);
  notificationRoutes(app, options.db, sessions);
  aiRoutes(app, options.db, sessions, options.aiProvider);
  assetRoutes(app, options.db, sessions, options.store);
  app.get('/api/v1/openapi.json', async () => platformOpenApi(origin.protocol === 'https:'));
  app.get('/health/live', async (_request, reply) => result(reply, { status: 'live' }));
  app.get('/health/ready', async (_request, reply) => {
    try {
      await options.db.execute(sql`select 1 from users limit 1`);
      await options.store?.health();
    } catch { throw new ApiError(503, 'FEATURE_UNAVAILABLE', 'A backing service is unavailable.'); }
    return result(reply, { status: 'ready', storage: options.store ? 'ready' : 'unconfigured' });
  });
  return app;
}
