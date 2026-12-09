import { randomUUID } from 'node:crypto';
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export function createLectureAudioStore(env = process.env, { Client = S3Client, sign = getSignedUrl, uuid = randomUUID } = {}) {
  const keys = ['BUCKET', 'ENDPOINT', 'REGION', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY'];
  const config = Object.fromEntries(keys.map(key => [key, env['LECTURE_AUDIO_' + key]?.trim()]));
  if (!keys.every(key => config[key] && !config[key].includes('${{'))) return null;
  const endpoint = new URL(config.ENDPOINT);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== '/') throw new Error('Invalid lecture audio endpoint');
  const client = new Client({
    endpoint: endpoint.origin,
    region: config.REGION,
    credentials: { accessKeyId: config.ACCESS_KEY_ID, secretAccessKey: config.SECRET_ACCESS_KEY },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
    maxAttempts: 2,
  });
  const Bucket = config.BUCKET;
  return {
    async put(lectureId, file) {
      const Key = `lectures/${lectureId}/${uuid()}`;
      await client.send(new PutObjectCommand({ Bucket, Key, Body: file.buffer, ContentLength: file.size, ContentType: file.mimetype }), { abortSignal: AbortSignal.timeout(90_000) });
      return Key;
    },
    async read(key) {
      const result = await client.send(new GetObjectCommand({ Bucket, Key: key }), { abortSignal: AbortSignal.timeout(90_000) });
      return Buffer.from(await result.Body.transformToByteArray());
    },
    playbackUrl(key, method = 'GET') {
      const Command = method === 'HEAD' ? HeadObjectCommand : GetObjectCommand;
      return sign(client, new Command({ Bucket, Key: key }), { expiresIn: 7200 });
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }), { abortSignal: AbortSignal.timeout(20_000) });
    },
    async check() {
      await client.send(new HeadBucketCommand({ Bucket }), { abortSignal: AbortSignal.timeout(12_000) });
    },
  };
}
