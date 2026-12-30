import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { expect, it, vi } from 'vitest';
import { createS3Store } from '../projects/storage';

it('signs the staging upload and seals verified bytes under the private key', async () => {
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'test-access-key');
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test-secret-key');
  vi.stubEnv('AWS_REGION', 'us-east-1');
  const source = Buffer.from('{"part":"test"}');
  const sha256 = createHash('sha256').update(source).digest('hex');
  const asset = { key: 'assets/project/asset', mediaType: 'application/json', byteLength: source.length, sha256 };
  let received: Buffer | undefined;
  const server = createServer(async (request, reply) => {
    const path = new URL(request.url!, 'http://localhost').pathname;
    if (request.method === 'GET' && path === '/engineering/incoming/assets/project/asset') {
      reply.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': source.length });
      reply.end(source);
    } else if (request.method === 'PUT' && path === '/engineering/assets/project/asset') {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk);
      received = Buffer.concat(chunks);
      reply.end();
    } else { reply.writeHead(404).end(); }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Storage fixture did not start.');
    const store = createS3Store('engineering', 'http://127.0.0.1:' + address.port);
    const upload = await store.upload(asset);
    expect(new URL(upload.uploadUrl).pathname).toBe('/engineering/incoming/assets/project/asset');
    expect(new URL(upload.uploadUrl).searchParams.get('X-Amz-SignedHeaders')).toContain('x-amz-checksum-sha256');
    expect(upload.headers['x-amz-checksum-sha256']).toBe(Buffer.from(sha256, 'hex').toString('base64'));
    expect(await store.verifyAndSeal({ ...asset, sha256: '0'.repeat(64) })).toBe(false);
    expect(received).toBeUndefined();
    expect(await store.verifyAndSeal(asset)).toBe(true);
    expect(received).toEqual(source);
    const download = await store.download(asset);
    expect(new URL(download.downloadUrl).pathname).toBe('/engineering/assets/project/asset');
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    vi.unstubAllEnvs();
  }
});
