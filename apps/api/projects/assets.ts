import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { assetIntent, uuid } from '@engineering-platform/api-contracts';
import { assets, projectRevisions } from '@engineering-platform/database';
import type { Sessions } from '../auth/session';
import { ApiError, missing, parse, result, unavailable, type Database } from '../http';
import { projectAccess } from './access';
import { writeOnce } from './idempotency';
import type { AssetStore } from './storage';

const path = '/api/v1/assets';
const params = z.object({ assetId: uuid });
const stored = ({ storageKey, ...object }: typeof assets.$inferSelect) => ({
  key: storageKey, byteLength: object.byteLength, sha256: object.sha256, mediaType: object.mediaType,
});
async function findAsset(db: Database, assetId: string) {
  const [asset] = await db.select().from(assets).where(eq(assets.id, assetId));
  if (!asset || asset.status === 'deleted') missing('Asset not found.');
  return asset;
}

export function assetRoutes(app: FastifyInstance, db: Database, sessions: Sessions, store?: AssetStore) {
  app.post(path + '/upload-intent', { config: { rateLimit: { max: 24, timeWindow: '1 minute' } } }, async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    if (!store) unavailable('Object storage is not configured.');
    const { filename, ...input } = parse(assetIntent, request.body);
    await projectAccess(db, input.projectId, user.id, 'editor');
    const { id } = await writeOnce(db, request, user.id, 'upload-intent', { filename, ...input }, async tx => {
      const { project } = await projectAccess(tx, input.projectId, user.id, 'editor', false, true);
      if (project.archivedAt) throw new ApiError(422, 'UNSUPPORTED_OPERATION', 'Restore the archived project before adding assets.');
      const id = randomUUID();
      const [created] = await tx.insert(assets).values({ ...input, id,
        storageKey: 'assets/' + input.projectId + '/' + id, originalName: filename, format: 'json', ownerId: user.id,
      }).returning({ id: assets.id });
      return created;
    });
    const asset = await findAsset(db, id);
    if (asset.status !== 'pending_upload') return result(reply, { assetId: id, status: asset.status });
    return result(reply, { assetId: id, status: asset.status, ...(await store.upload(stored(asset))) }, 201);
  });
  app.post(path + '/:assetId/complete', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { assetId } = parse(params, request.params);
    if (!store) unavailable('Object storage is not configured.');
    const target = await findAsset(db, assetId);
    await projectAccess(db, target.projectId, user.id, 'editor');
    const ready = await db.transaction(async tx => {
      await projectAccess(tx, target.projectId, user.id, 'editor', false, true);
      const asset = await findAsset(tx, assetId);
      if (asset.status === 'ready') return true;
      if (asset.status !== 'pending_upload') return false;
      if (!await store.verifyAndSeal(stored(asset))) return false;
      await tx.update(assets).set({ status: 'ready' }).where(eq(assets.id, asset.id));
      return true;
    });
    if (!ready) throw new ApiError(422, 'INVALID_PARAMETERS', 'Upload the declared JSON bytes and checksum before completing.');
    return result(reply, { assetId, status: 'ready' });
  });
  app.get(path + '/:assetId/download-url', async (request, reply) => {
    const { user } = await sessions.actor(request);
    const { assetId } = parse(params, request.params);
    const asset = await findAsset(db, assetId);
    await projectAccess(db, asset.projectId, user.id);
    if (asset.status !== 'ready') missing('Asset not found.');
    if (!store) unavailable('Object storage is not configured.');
    return result(reply, { assetId, ...(await store.download(stored(asset))) });
  });
  app.delete(path + '/:assetId', async (request, reply) => {
    const { user } = await sessions.actor(request, true);
    const { assetId } = parse(params, request.params);
    const asset = await findAsset(db, assetId);
    await db.transaction(async tx => {
      await projectAccess(tx, asset.projectId, user.id, 'owner', false, true);
      const [reference] = await tx.select({ revision: projectRevisions.revision }).from(projectRevisions).where(and(
        eq(projectRevisions.projectId, asset.projectId),
        sql`(${projectRevisions.document}->'assetRefs') @> ${JSON.stringify([{ assetId }])}::jsonb`,
      )).limit(1);
      if (reference) throw new ApiError(422, 'UNSUPPORTED_OPERATION', 'An immutable project revision still references this asset.');
      await tx.update(assets).set({ status: 'deleted', deletedAt: new Date() }).where(eq(assets.id, assetId));
    });
    return result(reply, { assetId, status: 'deleted' });
  });
}
