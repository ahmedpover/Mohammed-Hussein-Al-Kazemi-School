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
const indexedChapters = chapters.map(({ title, seconds }) => ({ title, segmentId: seconds / 60 + 1 }));
const quiz = {
  objectives: draft.objectives,
  questions: ['أي عبارة تطابق التعريف؟', 'ما الصياغة المعتمدة؟', 'أي نص يجمع القيدين؟'].map((question, index) => ({
    ...draft.questions[0], question, slot: index + 1, segmentId: index + 1,
  })),
};
const output = value => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(value) }] } }] });

function mockGemini(t, generate, scribe) {
  for (const [name, value] of [['GEMINI_API_KEY', 'test-only'], ['ELEVENLABS_API_KEY', scribe && 'test-scribe']]) {
    const previous = process.env[name];
    if (value) process.env[name] = value;
    else delete process.env[name];
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push(url);
    if (url.startsWith('https://api.elevenlabs.io/')) return scribe(url, options);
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
    if (requests === 2) return output({ chapters: indexedChapters.slice(0, 2) });
    if (requests === 3) {
      assert.doesNotMatch(parts[0].text, /"window":[12],/);
      return output({ chapters: [indexedChapters[2]] });
    }
    return output(quiz);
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

test('repairs only the invalid quiz question, including after the job is retried', { timeout: 3000 }, async t => {
  let request = 0;
  const calls = mockGemini(t, parts => {
    assert.equal(parts.length, 1);
    assert.match(parts[0].text, /الأهداف والاختبار/);
    request++;
    if (request === 1) {
      assert.match(parts[0].text, /أرقام الأسئلة المطلوبة: \[1,2,3\]/);
      return output({ ...quiz, questions: [quiz.questions[0], { ...quiz.questions[1], correct: 4 }, quiz.questions[2]] });
    }
    assert.match(parts[0].text, /أرقام الأسئلة المطلوبة: \[2\]/);
    assert.match(parts[0].text, /الأهداف محفوظة/);
    if (request < 4) return new Response(null, { status: 503 });
    return output({ objectives: [], questions: [{ ...quiz.questions[0], question: 'تغيير غير مطلوب' }, quiz.questions[1]] });
  });
  const job = { target: 'study', transcript, content: { chapters, questions: [], objectives: [] } };
  const failed = await runJob(job, sql => sql.includes("SET status='pending'"));
  const saved = failed[0].params[3];
  assert.deepEqual(Object.keys(saved.quiz.questions), ['1', '3']);
  const completed = await runJob({ ...job, draft_parts: structuredClone(saved) }, sql => sql.includes('content=$3'));
  assert.deepEqual(completed[0].params[2].chapters, chapters);
  assert.deepEqual(completed[0].params[2].questions.map(item => item.question), quiz.questions.map(item => item.question));
  assert.deepEqual(completed[0].params[2].questions.map(item => item.seconds), [0, 60, 120]);
  assert.ok(calls.every(url => url.endsWith(':generateContent')));
});

test('repairs only missing index windows after the job is retried', { timeout: 3000 }, async t => {
  let request = 0;
  mockGemini(t, ([part]) => {
    request++;
    if (request === 1) return output({ chapters: [{ title: 'توقيت غير صالح', segmentId: 99 }, indexedChapters[1]] });
    assert.doesNotMatch(part.text, /"window":2,/);
    if (request < 4) return new Response(null, { status: 503 });
    return output({ chapters: [indexedChapters[0], { ...indexedChapters[1], title: 'تغيير غير مطلوب' }, indexedChapters[2]] });
  });
  const job = { target: 'chapters', transcript, content: draft };
  const failed = await runJob(job, sql => sql.includes("SET status='pending'"));
  const saved = failed[0].params[3];
  assert.deepEqual(saved.index, { 2: [chapters[1]] });
  const completed = await runJob({ ...job, draft_parts: structuredClone(saved) }, sql => sql.includes('jsonb_set'));
  assert.deepEqual(JSON.parse(completed[0].params[2]), chapters);
});

test('Scribe sends the audio once, uses Arabic word timings, and cleans up the provider copy', { timeout: 3000 }, async t => {
  const audio = Buffer.from('mock audio');
  const calls = mockGemini(t, ([part]) => {
    assert.equal(part.fileData, undefined);
    assert.match(part.text, /"start":60,"text":"الخاتمة"/);
    return output({ chapters: [{ title: 'الخاتمة', segmentId: 4 }] });
  }, async (url, options) => {
    assert.equal(options.headers['xi-api-key'], 'test-scribe');
    assert.ok(options.signal instanceof AbortSignal);
    if (options.method === 'DELETE') {
      assert.equal(url, 'https://api.elevenlabs.io/v1/speech-to-text/transcripts/test-transcript');
      return new Response(null, { status: 204 });
    }
    assert.equal(url, 'https://api.elevenlabs.io/v1/speech-to-text');
    assert.equal(options.method, 'POST');
    assert.equal(options.body.get('model_id'), 'scribe_v3');
    assert.equal(options.body.get('language_code'), 'ara');
    assert.equal(options.body.get('timestamps_granularity'), 'word');
    assert.equal(options.body.get('tag_audio_events'), 'false');
    const uploaded = options.body.get('file');
    assert.equal(uploaded.type, 'audio/mpeg');
    assert.deepEqual(Buffer.from(await uploaded.arrayBuffer()), audio);
    return Response.json({
      audio_duration_secs: 75,
      transcription_id: 'test-transcript',
      words: [
        { type: 'word', text: 'المقدمة', start: 2.1, end: 3 },
        { type: 'spacing', text: ' ' },
        { type: 'audio_event', text: '(صوت)', start: 43, end: 44 },
        { type: 'word', text: 'الخاتمة', start: 68.1, end: 69 },
      ],
    });
  });
  const updates = await runJob({ target: 'chapters' }, sql => sql.includes('jsonb_set'), [], audio);
  assert.deepEqual(updates[0].params[2].segments[2], { start: 40, end: 60, text: '' });
  assert.deepEqual(JSON.parse(updates[1].params[2]), [{ title: 'الخاتمة', seconds: 60 }]);
  assert.equal(calls.length, 3);
});

test('falls back to Gemini audio when Scribe is unavailable, times out, or returns incomplete coverage', { timeout: 3000 }, async t => {
  const rate = 8000;
  const size = rate * 120 * 2;
  const audio = Buffer.alloc(44 + size);
  audio.write('RIFF', 0); audio.writeUInt32LE(36 + size, 4); audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(rate, 24); audio.writeUInt32LE(rate * 2, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write('data', 36); audio.writeUInt32LE(size, 40);
  const failures = [
    () => new Response(null, { status: 503 }),
    () => { throw new DOMException('Mock timeout', 'TimeoutError'); },
    () => Response.json({ words: [{ type: 'word', text: 'المقدمة', start: 2.1, end: 3 }] }),
  ];
  const calls = mockGemini(t, parts => parts[0].fileData
    ? output({ segments: segments.slice(0, 2) })
    : output({ chapters: [indexedChapters[0]] }), () => failures.shift()());

  for (let i = 0; i < 3; i++) {
    const updates = await runJob({ target: 'chapters' }, sql => sql.includes('jsonb_set'), [], audio);
    assert.equal(updates[0].params[2].duration, 120);
  }
  assert.equal(calls.filter(url => url === 'https://api.elevenlabs.io/v1/speech-to-text').length, 3);
  assert.equal(calls.filter(url => url.endsWith('/upload/mock')).length, 3);
});

test('index-only regeneration preserves the remaining content and reuses the transcript', { timeout: 3000 }, async t => {
  const calls = mockGemini(t, parts => {
    assert.equal(parts.length, 1);
    return output({ chapters: indexedChapters });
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
