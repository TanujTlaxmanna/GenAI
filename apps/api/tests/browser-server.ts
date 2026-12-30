import { createApp } from '../app';
import { testDatabase } from './database';

const { db, close } = await testDatabase();
const app = await createApp({ db, origin: 'http://127.0.0.1:3125' });
app.addHook('onClose', close);
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { void app.close(); });
await app.listen({ host: '127.0.0.1', port: 4125 });
