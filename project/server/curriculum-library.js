import express from 'express';
import { curriculumBooks } from '../src/curriculum-books.js';

export async function initCurriculumLibrary(query) {
  await query(`CREATE TABLE IF NOT EXISTS curriculum_books (
    id text PRIMARY KEY,
    content text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`);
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
