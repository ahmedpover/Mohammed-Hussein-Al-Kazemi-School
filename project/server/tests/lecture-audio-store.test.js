import test from 'node:test';
import assert from 'node:assert/strict';
import { createLectureAudioStore } from '../lecture-audio-store.js';

const cfg = {
  LECTURE_AUDIO_BUCKET: 'example-audio-store',
  LECTURE_AUDIO_ENDPOINT: 'https://s3.example.test',
  LECTURE_AUDIO_REGION: 'auto',
  LECTURE_AUDIO_ACCESS_KEY_ID: 'test-access',
  LECTURE_AUDIO_SECRET_ACCESS_KEY: 'test-secret',
};

test('does not guess credentials or accept Railway template placeholders', () => {
  assert.equal(createLectureAudioStore({}), null);
  assert.equal(createLectureAudioStore({...cfg, LECTURE_AUDIO_REGION: ''}), null);
  assert.equal(createLectureAudioStore({...cfg, LECTURE_AUDIO_SECRET_ACCESS_KEY: '${{audio.SECRET_ACCESS_KEY}}'}), null);
  assert.throws(() => createLectureAudioStore({...cfg, LECTURE_AUDIO_ENDPOINT: 'http://s3.example.test'}), /Invalid lecture audio endpoint/);
});

test('stores recording bytes privately and reads or removes by the same object key', async () => {
  const calls = [];
  class FakeClient {
    async send(command) {
      calls.push(command);
      return { Body: { transformToByteArray: async () => Buffer.from('sound') } };
    }
  }
  const store = createLectureAudioStore(cfg, { Client: FakeClient, uuid: () => 'file-id', sign: (_, command, options) => {
    calls.push(command);
    assert.equal(options.expiresIn, 7200);
    return 'https://s3.example.test/signed';
  } });
  const key = await store.put('lecture-id', { buffer: Buffer.from('sound'), size: 5, mimetype: 'audio/mpeg' });
  assert.equal(key, 'lectures/lecture-id/file-id');
  assert.equal(calls[0].input.ACL, undefined);
  assert.equal(calls[0].input.ContentType, 'audio/mpeg');
  assert.equal(calls[0].input.Body.toString(), 'sound');
  assert.equal(await store.playbackUrl(key), 'https://s3.example.test/signed');
  assert.equal((await store.read(key)).toString(), 'sound');
  await store.remove(key);
  await store.check();
  assert.deepEqual(calls.map(c => c.constructor.name), ['PutObjectCommand','GetObjectCommand','GetObjectCommand','DeleteObjectCommand','HeadBucketCommand']);
  assert.ok(calls.slice(0,4).every(c => c.input.Key === key && c.input.Bucket === cfg.LECTURE_AUDIO_BUCKET));
});

test('signs a virtual-hosted S3 URL for direct playback without adding a Range requirement', async () => {
  const url = new URL(await createLectureAudioStore(cfg).playbackUrl('lectures/id/test'));
  assert.equal(url.hostname, 'example-audio-store.s3.example.test');
  assert.equal(url.pathname, '/lectures/id/test');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '7200');
  assert.ok(url.searchParams.get('X-Amz-Signature'));
  assert.ok(!url.searchParams.get('X-Amz-SignedHeaders').includes('range'));
  assert.ok(!url.href.includes(cfg.LECTURE_AUDIO_SECRET_ACCESS_KEY));
});
