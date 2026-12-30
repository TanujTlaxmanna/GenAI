import { createApp } from '../app';
import { testDatabase } from './database';

const webPort = process.env.PLATFORM_TEST_WEB_PORT ?? '3125';
const apiPort = Number(process.env.PLATFORM_TEST_API_PORT ?? '4125');
const { db, close } = await testDatabase();
const app = await createApp({ db, origin: 'http://127.0.0.1:' + webPort });
app.addHook('onClose', close);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close(); });
await app.listen({ host: '127.0.0.1', port: apiPort });
