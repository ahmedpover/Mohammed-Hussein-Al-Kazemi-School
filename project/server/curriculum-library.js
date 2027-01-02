import express from 'express';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { curriculumBooks } from '../src/curriculum-books.js';

export async function initCurriculumLibrary(query) {
  await query(`CREATE TABLE IF NOT EXISTS curriculum_books (
    id text PRIMARY KEY,
    content text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
  // Install the supplied, Quran-proofread book on fresh databases.
  const bookId = 'aqaid-imamiyya';
  const content = await readFile(new URL('./books/Aqaid-Al-Imamiyya.html', import.meta.url), 'utf8');
  await query('INSERT INTO curriculum_books (id, content) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING',
    [bookId, content]);
  // One-time correction of the original January 1 seed only. Never overwrite
  // administrator edits or other books. The WHERE content check also prevents
  // losing an administrator edit made concurrently with startup.
  const { rows: [current] } = await query('SELECT content FROM curriculum_books WHERE id=$1', [bookId]);
  if (!current) return;
  if (current.content === content) {
    console.info('AQAID_QURAN_AUDIT_VERIFIED');
    return;
  }
  const originalBlobSha = createHash('sha1')
    .update('blob ' + Buffer.byteLength(current.content, 'utf8') + '\0')
    .update(current.content, 'utf8').digest('hex');
  if (originalBlobSha !== '663ed458bf40bdeb61d9d92b55e5ee8310946ab0') {
    console.info('AQAID_QURAN_AUDIT_SKIPPED_CUSTOM_CONTENT');
    return;
  }
  const { rows: updated } = await query(
    'UPDATE curriculum_books SET content=$2, updated_at=now() WHERE id=$1 AND content=$3 RETURNING id',
    [bookId, content, current.content]);
  if (updated.length === 1) console.info('AQAID_QURAN_AUDIT_APPLIED');
  else console.info('AQAID_QURAN_AUDIT_SKIPPED_CONCURRENT_EDIT');
}

export function installCurriculumLibrary(app, { query, requireUser, wrap, fail, admin }) {
  app.get('/api/curriculum-library', requireUser, wrap(async (_req, res) => {
    const { rows } = await query('SELECT id FROM curriculum_books');
    res.set('Cache-Control','private, no-store').json(rows.map(row => row.id));
  }));
  app.get('/api/curriculum-library/:id', requireUser, wrap(async (req, res) => {
    const { rows: [book] } = await query('SELECT content FROM curriculum_books WHERE id=$1', [req.params.id]);
    if (!book) throw fail(404, 'هذا الكتاب غير متاح بعد.');
    res.set('Cache-Control','private, no-store').json(book);
  }));
  app.put('/api/curriculum-library/:id', requireUser, wrap((req, _res, next) => {
    admin(req);
    next();
  }), express.text({ type: 'text/plain', limit: '5mb' }), wrap(async (req, res) => {
    if (!curriculumBooks.some(book => book.id === req.params.id)) throw fail(404, 'هذا الكتاب غير موجود في المنهج.');
    if (typeof req.body !== 'string' || !/<main\b/i.test(req.body) || !/<nav\b/i.test(req.body) || req.body.includes('\0')) {
      throw fail(400, 'ارفع ملف القراءة بصيغة HTML وفيه متن وفهرس.');
    }
    await query(`INSERT INTO curriculum_books (id, content) VALUES ($1,$2)
      ON CONFLICT (id) DO UPDATE SET content=EXCLUDED.content, updated_at=now()`, [req.params.id, req.body]);
    res.set('Cache-Control','private, no-store').json({ ok: true });
  }));
}
