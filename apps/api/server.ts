import { drizzle } from 'drizzle-orm/node-postgres';
import * as schema from '@engineering-platform/database';
import { createApp } from './app';
import { createS3Store } from './projects/storage';

if (!process.env.DATABASE_URL || !process.env.APP_ORIGIN) {
  throw new Error('Configure DATABASE_URL and APP_ORIGIN before starting the API.');
}
const db = drizzle(process.env.DATABASE_URL, { schema });
const store = process.env.S3_BUCKET ? createS3Store(process.env.S3_BUCKET, process.env.S3_ENDPOINT) : undefined;
const app = await createApp({ db, origin: process.env.APP_ORIGIN, store, logger: true });
app.addHook('onClose', async () => { await db.$client.end(); });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close(); });
await app.listen({ host: process.env.API_HOST ?? '127.0.0.1', port: Number(process.env.API_PORT ?? 4100) });
