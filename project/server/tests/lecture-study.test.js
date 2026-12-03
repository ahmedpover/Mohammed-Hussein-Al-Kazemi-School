import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateStudy, validateStudy } from '../lecture-study.js';

const draft = {
  objectives: ['تعريف الاستقراء'],
  chapters: [{ title: 'التعريف', seconds: 6 }],
  questions: [{
    question: 'ما الموضوع؟', options: ['القياس', 'الاستقراء'], correct: 1,
    explanation: 'يشرح التسجيل الاستقراء.', seconds: 6,
  }],
};

test('study validation sorts chapter times and rejects impossible answer indexes', () => {
  const result = validateStudy({ ...draft, chapters: [...draft.chapters, { title: 'المقدمة', seconds: 0 }] });
  assert.deepEqual(result.chapters.map(item => item.seconds), [0, 6]);
  assert.throws(() => validateStudy({ ...draft, questions: [{ ...draft.questions[0], correct: 2 }] }));
  assert.throws(() => validateStudy({ ...draft, chapters: [{ title: 'خطأ', seconds: -1 }] }));
});

test('Gemini reviews the draft against the same audio before returning content', async t => {
  const oldKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-only';
  t.after(() => {
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
  });
  const base = 'https://generativelanguage.googleapis.com';
  const file = { name: 'files/test', state: 'ACTIVE', uri: base + '/v1beta/files/test', mimeType: 'audio/mpeg' };
  const published = { ...draft, chapters: [{ title: 'التعريف', seconds: 14 }] };
  const generationRequests = [];
  let deleted = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers['x-goog-api-key'], 'test-only');
    if (url.endsWith('/upload/v1beta/files')) {
      return new Response(null, { headers: { 'x-goog-upload-url': base + '/upload/mock' } });
    }
    if (url.endsWith('/upload/mock')) return Response.json({ file });
    if (options.method === 'DELETE') {
      deleted = true;
      return new Response(null, { status: 204 });
    }
    const request = JSON.parse(options.body);
    generationRequests.push(request.contents[0].parts);
    const value = generationRequests.length === 1 ? { draft, transcript: [{ seconds: 6, text: 'مقطع الدرس' }] } : published;
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] });
  });
  assert.deepEqual(await generateStudy(Buffer.from('test audio'), 'audio/mpeg'), published);
  assert.equal(generationRequests.length, 2);
  assert.equal(generationRequests[1][0].fileData.fileUri, file.uri);
  assert.match(generationRequests[1][1].text, /مقطع الدرس/);
  assert.ok(deleted);
});
