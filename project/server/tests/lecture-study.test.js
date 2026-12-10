import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startLectureStudyWorker, validateGeneratedStudy, validateStudy } from '../lecture-study.js';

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

const base = 'https://generativelanguage.googleapis.com';
const file = { name: 'files/test', state: 'ACTIVE', uri: base + '/v1beta/files/test', mimeType: 'audio/mpeg' };
const segments = Array.from({ length: 12 }, (_, i) => ({
  start: 60 * i, end: 60 * (i + 1), text: `شرح الدرس ${i}`,
}));
const transcript = { duration: 720, segments };
const chapters = [0, 300, 600].map(seconds => ({ title: `شرح عند ${seconds}`, seconds }));
const output = value => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] });

function mockGemini(t, generate) {
  const previous = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-only';
  t.after(() => {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(url);
    if (url.endsWith('/upload/v1beta/files')) return new Response(null, { headers: { 'x-goog-upload-url': base + '/upload/mock' } });
    if (url.endsWith('/upload/mock')) return Response.json({ file });
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    return generate(JSON.parse(options.body).contents[0].parts);
  });
  return requests;
}

async function runJob(job, finishWhen, updates = [], audio = Buffer.from('test audio')) {
  const saved = Promise.withResolvers();
  startLectureStudyWorker(async (sql, params) => {
    if (sql.includes("SET status='processing'")) return { rows: [{ lecture_id: 'lesson', revision: 'revision', retry_count: 0, ...job }] };
    if (sql.includes('FROM media')) return { rows: [{ content: audio, mime: 'audio/mpeg' }] };
    updates.push({ sql, params });
    if (finishWhen(sql)) saved.resolve(updates);
    return { rowCount: 1 };
  });
  return saved.promise;
}

test('publishes a full index before the quiz, using just one audio request', { timeout: 3000 }, async t => {
  let requests = 0;
  const calls = mockGemini(t, parts => {
    requests++;
    if (requests === 1) {
      assert.equal(parts[0].fileData.fileUri, file.uri);
      return output({ segments });
    }
    assert.equal(parts.length, 1);
    assert.match(parts[0].text, /شرح الدرس 11/);
    if (requests === 2) return output({ chapters: chapters.slice(0, 2) }); // Misses the final window.
    if (requests === 3) return output({ chapters });
    return output({ objectives: draft.objectives, questions: draft.questions });
  });
  const updates = await runJob({ target: 'study' }, sql => sql.includes('content=$3'));
  assert.match(updates[0].sql, /SET transcript=/);
  assert.deepEqual(updates[0].params[2], transcript);
  assert.match(updates[1].sql, /jsonb_set/);
  assert.deepEqual(JSON.parse(updates[1].params[2]), chapters);
  assert.deepEqual(updates[2].params[2].chapters, chapters);
  assert.equal(calls.filter(url => url.endsWith('/upload/mock')).length, 1);
  assert.equal(requests, 4);
});

test('rejects a transcript that stops early using the actual audio duration', { timeout: 3000 }, async t => {
  const rate = 8000;
  const size = rate * 120 * 2;
  const audio = Buffer.alloc(44 + size);
  audio.write('RIFF', 0); audio.writeUInt32LE(36 + size, 4); audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(rate, 24); audio.writeUInt32LE(rate * 2, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write('data', 36); audio.writeUInt32LE(size, 40);
  mockGemini(t, parts => {
    assert.match(parts[1].text, /120 ثانية/);
    return output({ segments: [segments[0]] });
  });
  const updates = await runJob({ target: 'study' }, sql => sql.includes("SET status='pending'"), [], audio);
  assert.equal(updates.length, 1);
  assert.match(updates[0].sql, /retry_count=retry_count\+1/);
});

test('resumes a failed quiz from the saved transcript and index', { timeout: 3000 }, async t => {
  let shouldFail = true;
  const calls = mockGemini(t, parts => {
    assert.equal(parts.length, 1);
    assert.match(parts[0].text, /الأهداف والاختبار/);
    return shouldFail ? new Response(null, { status: 503 }) : output(draft);
  });
  const job = { target: 'study', transcript, content: { chapters, questions: [], objectives: [] } };
  const failed = await runJob(job, sql => sql.includes("SET status='pending'"));
  assert.match(failed[0].sql, /retry_count=retry_count\+1/);
  shouldFail = false;
  const completed = await runJob(job, sql => sql.includes('content=$3'));
  assert.deepEqual(completed[0].params[2].chapters, chapters);
  assert.ok(calls.every(url => url.endsWith(':generateContent')));
});

test('index-only regeneration preserves the remaining content and reuses the transcript', { timeout: 3000 }, async t => {
  const calls = mockGemini(t, parts => {
    assert.equal(parts.length, 1);
    return output({ chapters });
  });
  const updates = await runJob({ target: 'chapters', transcript, content: draft }, sql => sql.includes('jsonb_set'));
  assert.match(updates[0].sql, /WHEN target='chapters' THEN 'ready'/);
  assert.deepEqual(JSON.parse(updates[0].params[2]), chapters);
  assert.equal(calls.length, 1);
});

test('stops retrying after exhausting attempts at a stage', { timeout: 3000 }, async t => {
  mockGemini(t, () => new Response(null, { status: 503 }));
  const updates = await runJob({ target: 'chapters', transcript, retry_count: 3 }, sql => sql.includes("SET status='failed'"));
  assert.equal(updates.length, 1);
});
