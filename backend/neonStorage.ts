import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

/** Neon Object Storage (S3-compatible), used for tutor recordings.
 *  Variables use their own names so no other AWS client signs with this credential. */
export type ObjectStore = {
  put: (key: string, bytes: Buffer, contentType: string) => Promise<void>;
  get: (key: string) => Promise<Buffer | null>;
  del: (key: string) => Promise<void>;
};

export const neonStorageConfigured = (env: NodeJS.ProcessEnv = process.env) =>
  Boolean(env.NEON_S3_ENDPOINT && env.NEON_S3_BUCKET && env.NEON_S3_ACCESS_KEY_ID && env.NEON_S3_SECRET_ACCESS_KEY);

let cached: { key: string; store: ObjectStore } | null = null;

export function neonObjectStore(env: NodeJS.ProcessEnv = process.env): ObjectStore {
  if (!neonStorageConfigured(env)) throw new Error('Neon storage is not configured');
  const signature = [env.NEON_S3_ENDPOINT, env.NEON_S3_BUCKET, env.NEON_S3_ACCESS_KEY_ID].join('|');
  if (cached?.key === signature) return cached.store;
  const client = new S3Client({
    region: env.NEON_S3_REGION || 'eu-central-1',
    endpoint: env.NEON_S3_ENDPOINT,
    credentials: { accessKeyId: env.NEON_S3_ACCESS_KEY_ID!, secretAccessKey: env.NEON_S3_SECRET_ACCESS_KEY! },
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
  });
  const Bucket = env.NEON_S3_BUCKET!;
  const store: ObjectStore = {
    put: async (Key, bytes, ContentType) => { await client.send(new PutObjectCommand({ Bucket, Key, Body: bytes, ContentType })); },
    get: async Key => {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket, Key }));
        return result.Body ? Buffer.from(await result.Body.transformToByteArray()) : null;
      } catch (error: any) {
        if (error?.name === 'NoSuchKey' || error?.$metadata?.httpStatusCode === 404) return null;
        throw error;
      }
    },
    del: async Key => { await client.send(new DeleteObjectCommand({ Bucket, Key })); },
  };
  cached = { key: signature, store };
  return store;
}
