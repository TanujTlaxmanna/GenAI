import { createHash } from 'node:crypto';
import { GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export type StoredObject = { key: string; byteLength: number; sha256: string; mediaType: string };
export interface AssetStore {
  health(): Promise<void>;
  upload(object: StoredObject): Promise<{ uploadUrl: string; headers: Record<string, string>; expiresIn: number }>;
  verifyAndSeal(object: StoredObject): Promise<boolean>;
  download(object: StoredObject): Promise<{ downloadUrl: string; expiresIn: number }>;
}
export function createS3Store(bucket: string, endpoint?: string): AssetStore {
  const location = endpoint && new URL(endpoint);
  if (location && location.protocol !== 'https:' && !['localhost', '127.0.0.1', 'minio'].includes(location.hostname)) {
    throw new Error('S3_ENDPOINT requires HTTPS outside local development.');
  }
  const client = new S3Client({
    region: process.env.AWS_REGION ?? 'us-east-1', endpoint: endpoint || undefined, forcePathStyle: !!endpoint,
  });
  const uploadSeconds = 180;
  const downloadSeconds = 60;
  const staging = (key: string) => 'incoming/' + key;
  const checksum = (hex: string) => Buffer.from(hex, 'hex').toString('base64');
  return {
    async health() { await client.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal: AbortSignal.timeout(4000) }); },
    async upload({ key, byteLength, mediaType, sha256 }) {
      const headers = { 'content-type': mediaType, 'x-amz-checksum-sha256': checksum(sha256) };
      const command = new PutObjectCommand({ Bucket: bucket, Key: staging(key),
        ContentType: mediaType, ContentLength: byteLength, ChecksumSHA256: headers['x-amz-checksum-sha256'] });
      const uploadUrl = await getSignedUrl(client, command, {
        expiresIn: uploadSeconds, unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
        signableHeaders: new Set(['content-type', 'content-length']),
      });
      return { uploadUrl, headers, expiresIn: uploadSeconds };
    },
    async verifyAndSeal(object) {
      let response;
      const abortSignal = AbortSignal.timeout(12_000);
      try {
        response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: staging(object.key) }), { abortSignal });
      } catch (error) {
        if ((error as { name?: string }).name === 'NoSuchKey') return false;
        throw error;
      }
      if (!response.Body) return false;
      const reader = response.Body.transformToWebStream().getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        if (response.ContentLength !== object.byteLength || response.ContentType !== object.mediaType) return false;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          length += value.byteLength;
          if (length > object.byteLength) return false;
          chunks.push(value);
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      const data = Buffer.concat(chunks);
      if (length !== object.byteLength || createHash('sha256').update(data).digest('hex') !== object.sha256) return false;
      try {
        const json: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
        if (!json || typeof json !== 'object') return false;
      } catch { return false; }
      // Seal the verified bytes at a private key that the client cannot overwrite.
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: object.key, Body: data,
        ContentType: object.mediaType, ContentLength: length, ChecksumSHA256: checksum(object.sha256),
      }), { abortSignal });
      return true;
    },
    async download({ key }) {
      const downloadUrl = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key,
        ResponseContentDisposition: 'attachment; filename="engineering-asset.json"',
      }), { expiresIn: downloadSeconds });
      return { downloadUrl, expiresIn: downloadSeconds };
    },
  };
}
