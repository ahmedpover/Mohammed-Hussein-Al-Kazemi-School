import assert from 'node:assert/strict';
import { test } from 'node:test';
import { generateStudy, startLectureStudyWorker, validateGeneratedStudy, validateStudy } from '../lecture-study.js';

const draft = {
  objectives: ['تعريف العكس المستوي'],
  chapters: [{ title: 'التعريف', seconds: 6 }],
  questions: [{
    kind: 'wording',
    question: 'أي عبارة تطابق التعريف؟',
    options: ['تبديل طرفي القضية مع بقاء الكم والصدق', 'تبديل طرفي القضية مع بقاء الكيف والصدق',
      'تبديل طرفي القضية مع بقاء الكيف والكذب', 'تبديل طرفي القضية مع زوال الكيف والصدق'],
    correct: 1,
    explanation: 'القيد هو بقاء الكيف والصدق.', seconds: 6,
  }],
};

test('study validation sorts chapter times and rejects impossible answer indexes', () => {
  const result = validateStudy({ ...draft, chapters: [...draft.chapters, { title: 'المقدمة', seconds: 0 }] });
  assert.deepEqual(result.chapters.map(item => item.seconds), [0, 6]);
  assert.throws(() => validateStudy({ ...draft, questions: [{ ...draft.questions[0], correct: 4 }] }));
  assert.throws(() => validateStudy({ ...draft, chapters: [{ title: 'خطأ', seconds: -1 }] }));
});

test('generated objectives are short and definition distractors stay close to the correct wording', () => {
  assert.deepEqual(validateGeneratedStudy(draft), validateStudy(draft));
  assert.throws(() => validateGeneratedStudy({
    ...draft, objectives: ['فهم معنى التعريف وأوجه استعماله وكيفية تطبيقه على القضايا'],
  }), /short heading/);
  assert.throws(() => validateGeneratedStudy({
    ...draft, questions: [{ ...draft.questions[0], options: ['موضوع بعيد', ...draft.questions[0].options.slice(1)] }],
  }), /one or two words/);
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
  assert.deepEqual(await generateStudy(Buffer.from('test audio'), 'audio/mpeg'), validateStudy(published));
  assert.equal(generationRequests.length, 2);
  assert.equal(generationRequests[1][0].fileData.fileUri, file.uri);
  assert.match(generationRequests[1][1].text, /مقطع الدرس/);
  assert.ok(deleted);
});

test('missing model and invalid reviewed output fall through without uploading the audio again', async t => {
  const previous = { key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL };
  process.env.GEMINI_API_KEY = 'test-only';
  process.env.GEMINI_MODEL = 'gemini-missing';
  t.after(() => {
    for (const [name, value] of [['GEMINI_API_KEY', previous.key], ['GEMINI_MODEL', previous.model]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  const base = 'https://generativelanguage.googleapis.com';
  const file = { name: 'files/test', state: 'ACTIVE', uri: base + '/v1beta/files/test', mimeType: 'audio/mpeg' };
  let uploads = 0;
  const attempts = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/upload/v1beta/files')) {
      uploads++;
      return new Response(null, { headers: { 'x-goog-upload-url': base + '/upload/mock' } });
    }
    if (url.endsWith('/upload/mock')) return Response.json({ file });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    const model = url.split('/').at(-1).split(':')[0];
    attempts.push(model);
    if (model === 'gemini-missing') return new Response(null, { status: 404 });
    const value = attempts.length === 2 ? { draft, transcript: [{ seconds: 6, text: 'مقطع الدرس' }] }
      : attempts.length === 3 ? { objectives: [], chapters: [], questions: [] } : draft;
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] });
  });
  assert.deepEqual(await generateStudy(Buffer.from('test audio'), 'audio/mpeg'), validateStudy(draft));
  assert.deepEqual(attempts, ['gemini-missing', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-missing', 'gemini-3.1-flash-lite']);
  assert.equal(uploads, 1);
});

test('index-only generation reviews separate conditions against the same recording', async t => {
  const oldKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-only';
  t.after(() => {
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
  });
  const base = 'https://generativelanguage.googleapis.com';
  const file = { name: 'files/index', state: 'ACTIVE', uri: base + '/v1beta/files/index', mimeType: 'audio/mpeg' };
  const draft = { chapters: [{ seconds: 20, title: 'شروط العكس' }] };
  const reviewed = { chapters: [
    { seconds: 22, title: 'الشرط الأول: بقاء الكيف' },
    { seconds: 45, title: 'الشرط الثاني: بقاء الصدق' },
  ] };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/upload/v1beta/files')) return new Response(null, { headers: { 'x-goog-upload-url': base + '/upload/mock' } });
    if (url.endsWith('/upload/mock')) return Response.json({ file });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    const payload = JSON.parse(options.body);
    requests.push(payload);
    const result = requests.length === 1 ? draft : reviewed;
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(result) }] } }] });
  });
  assert.deepEqual(await generateStudy(Buffer.from('audio sample'), 'audio/mpeg', 'chapters'), reviewed);
  assert.equal(requests.length, 2);
  assert.equal(requests[1].contents[0].parts[0].fileData.fileUri, file.uri);
  assert.match(requests[1].contents[0].parts[1].text, /شروط العكس/);
  assert.deepEqual(Object.keys(requests[1].generationConfig.responseSchema.properties), ['chapters']);
});

test('worker retries temporary overload or invalid generated output, and stops when retries are exhausted', { timeout: 3000 }, async t => {
  const previousKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-only';
  t.after(() => {
    if (previousKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previousKey;
  });
  const base = 'https://generativelanguage.googleapis.com';
  const file = { name: 'files/index', state: 'ACTIVE', uri: base + '/v1beta/files/index', mimeType: 'audio/mpeg' };
  let generationRequests = 0;
  let badOutput = false;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/upload/v1beta/files')) return new Response(null, { headers: { 'x-goog-upload-url': base + '/upload/mock' } });
    if (url.endsWith('/upload/mock')) return Response.json({ file });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    generationRequests++;
    if (badOutput) return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{}' }] } }] });
    return new Response(null, { status: 503 });
  });

  for (const [retries, invalid] of [[0, false], [0, true], [3, false]]) {
    badOutput = invalid;
    const saved = Promise.withResolvers();
    startLectureStudyWorker(async (sql, params) => {
      if (sql.includes("SET status='processing'")) {
        return { rows: [{ lecture_id: 'lesson', revision: 'revision', target: 'chapters', retry_count: retries }] };
      }
      if (sql.includes('FROM media')) return { rows: [{ content: Buffer.from('audio'), mime: 'audio/mpeg' }] };
      saved.resolve({ sql, params });
      return { rowCount: 1 };
    });
    const result = await saved.promise;
    assert.deepEqual(result.params.slice(0, 2), ['lesson', 'revision']);
    if (retries === 0) {
      assert.match(result.sql, /status='pending'/);
      assert.match(result.sql, /retry_count=retry_count\+1/);
      assert.ok(result.params[2] >= 15 && result.params[2] <= 19);
    } else {
      assert.match(result.sql, /status='failed'/);
    }
  }
  assert.equal(generationRequests, 9);
});
