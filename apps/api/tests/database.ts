import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as embedded } from 'drizzle-orm/pglite';
import { migrate as migrateEmbedded } from 'drizzle-orm/pglite/migrator';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import * as schema from '@engineering-platform/database';
import type { Database } from '../http';

const migrationsFolder = fileURLToPath(new URL('../../../packages/database/migrations', import.meta.url));

export async function testDatabase(): Promise<{ db: Database; close: () => Promise<void> }> {
  if (process.env.TEST_DATABASE_URL) {
    const db = drizzle(process.env.TEST_DATABASE_URL, { schema });
    await migrate(db, { migrationsFolder });
    return { db, close: () => db.$client.end() };
  }
  const engine = new PGlite();
  const db = embedded(engine, { schema });
  await migrateEmbedded(db, { migrationsFolder });
  return { db, close: () => engine.close() };
}
