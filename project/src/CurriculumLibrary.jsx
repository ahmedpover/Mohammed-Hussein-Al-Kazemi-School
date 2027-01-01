import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, ChevronLeft, ChevronRight, List, Search, Upload } from 'lucide-react';
import { api } from './api.js';
import { curriculumBooks } from './curriculum-books.js';
import { parseCurriculumBook, renderBookText, searchKey } from './curriculum-reader.jsx';
import './curriculum-library.css';

const formatNumber = new Intl.NumberFormat('ar-IQ-u-nu-arab');

export default function CurriculumLibrary({ role, route, open, close }) {
  const admin = role === 'admin';
  const book = curriculumBooks.find(item => item.id === route.bookId);
  const [available, setAvailable] = useState(null);
  const [catalogError, setCatalogError] = useState('');
  const [library, setLibrary] = useState({});
  const [bookError, setBookError] = useState(null);
  const [retry, setRetry] = useState(0);
  const [subject, setSubject] = useState('');
  const [fontSize, setFontSize] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('school-reading-size'));
      if (saved >= 18 && saved <= 34 && saved % 2 === 0) return saved;
    } catch { /* Device storage is optional. */ }
    return 22;
  });
  function resizeText(size) {
    setFontSize(size);
    try { localStorage.setItem('school-reading-size', String(size)); } catch { /* Session only. */ }
  }
  const [pageZoom, setPageZoom] = useState(100);
  const [search, setSearch] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState(null);
  const readerTop = useRef(null);
  const parsed = library[book?.id];
  const readerIndex = parsed?.entries.findIndex(unit => unit.id === route.unit) ?? -1;
  const unit = readerIndex >= 0 ? parsed.entries[readerIndex] : null;

  useEffect(() => {
    const controller = new AbortController();
    api('/curriculum-library', { signal: controller.signal })
      .then(setAvailable)
      .catch(error => { if (!controller.signal.aborted) setCatalogError(error.message); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!book || parsed) return;
    const controller = new AbortController();
    api('/curriculum-library/' + book.id, { signal: controller.signal })
      .then(result => {
        const content = parseCurriculumBook(result.content);
        if (!controller.signal.aborted) setLibrary(old => ({ ...old, [book.id]: content }));
      })
      .catch(error => {
        if (!controller.signal.aborted) setBookError({ id: book.id, message: error.message });
      });
    return () => controller.abort();
  }, [book, parsed, retry]);

  useEffect(() => {
    if (!unit) return;
    const anchor = route.anchor && document.getElementById('reading-' + route.anchor);
    const target = anchor || readerTop.current;
    target?.scrollIntoView({ block: 'start' });
    target?.focus({ preventScroll: true });
  }, [unit, route.anchor]);

  useEffect(() => {
    if (!unit) window.scrollTo(0, 0);
  }, [book?.id, unit]);

  const go = (next, replace = false) => open({ page: 'curriculum', ...next }, { replace });
  function openBook(id) {
    setSearch('');
    setBookError(null);
    go({ bookId: id });
  }

  async function upload(event, id) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = new FormData(form).get('book');
    if (!file?.size || file.size > 5 * 1024 * 1024) {
      setUploadMessage({ id, error: true, text: 'اختر ملف HTML بحجم لا يتجاوز ٥ ميغابايت.' });
      return;
    }
    setUploading(true);
    setUploadMessage(null);
    try {
      const content = await file.text();
      const parsedBook = parseCurriculumBook(content);
      await api('/curriculum-library/' + id, { method: 'PUT', body: content, headers: { 'Content-Type': 'text/plain;charset=utf-8' } });
      setLibrary(old => ({ ...old, [id]: parsedBook }));
      setAvailable(old => [...new Set([...(old || []), id])]);
      setUploadMessage({ id, text: 'الكتاب متاح للقراءة.' });
      form.reset();
    } catch (error) {
      setUploadMessage({ id, error: true, text: error.message });
    } finally {
      setUploading(false);
    }
  }

  if (book && unit) {
    const move = offset => {
      const next = parsed.entries[readerIndex + offset];
      if (next) go({ bookId: book.id, unit: next.id }, true);
    };
    const scanned = book.scanned;
    return <section className="curriculum-shell curriculum-reading" aria-label={book.title}>
      <div className="curriculum-reader-tools">
        <button type="button" className="text-button" onClick={() => close({ page: 'curriculum', bookId: book.id })}><List size={17}/> الفهرس</button>
        {scanned ? <div role="group" aria-label="تكبير الصفحة">
          <button type="button" aria-label="تصغير الصفحة" disabled={pageZoom <= 100} onClick={() => setPageZoom(zoom => zoom - 25)}>−</button>
          <button type="button" aria-label="تكبير الصفحة" disabled={pageZoom >= 200} onClick={() => setPageZoom(zoom => zoom + 25)}>+</button>
        </div> : <div role="group" aria-label="حجم الخط"><small>الخط</small>
          <button type="button" aria-label="تصغير الخط" disabled={fontSize <= 18} onClick={() => resizeText(fontSize - 2)}>أ−</button>
          <button type="button" aria-label="تكبير الخط" disabled={fontSize >= 34} onClick={() => resizeText(fontSize + 2)}>أ+</button>
        </div>}
      </div>
      <header className="curriculum-reader-head" ref={readerTop} tabIndex={-1}>
        <p>{book.title} {unit.pageLabel && <bdi>{unit.pageLabel}</bdi>}</p>
        <h2>{unit.title}</h2>
      </header>
      <article className={scanned ? 'curriculum-text curriculum-scanned' : 'curriculum-text'} data-book={book.id}
        style={scanned ? { '--page-zoom': pageZoom + '%' } : { '--reading-size': fontSize + 'px' }}>
        {[...unit.node.childNodes].map((child, index) => renderBookText(child, index))}
      </article>
      <div className="curriculum-reader-nav">
        <button type="button" onClick={() => move(-1)} disabled={readerIndex === 0}><ChevronRight size={18}/> السابق</button>
        <span>{formatNumber.format(readerIndex + 1)} من {formatNumber.format(parsed.entries.length)}</span>
        <button type="button" onClick={() => move(1)} disabled={readerIndex === parsed.entries.length - 1}>التالي <ChevronLeft size={18}/></button>
      </div>
    </section>;
  }

  if (book) {
    const error = bookError?.id === book.id ? bookError.message : '';
    const found = parsed?.toc.filter(entry => searchKey(entry.label).includes(searchKey(search.trim())));
    return <section className="curriculum-shell">
      <button type="button" className="back-button" onClick={() => close({ page: 'curriculum' })}><ArrowRight size={18}/> مكتبة المنهج</button>
      <header className="curriculum-heading"><BookCover book={book}/><div><span>{book.subject}</span><h2>{book.title}</h2><p>{book.author}</p></div></header>
      {parsed ? <>
        <label className="curriculum-search"><Search size={18} aria-hidden="true"/><input type="search" aria-label="البحث في الفهرس" placeholder="ابحث عن باب أو موضوع" value={search} onChange={event => setSearch(event.target.value)}/></label>
        {found.length ? <ol className="curriculum-list">{found.map(entry => <li key={entry.index}>
          <button type="button" className="curriculum-item" onClick={() => go({ bookId: book.id, unit: entry.unit, anchor: entry.anchor })}>
            <span className="curriculum-index" aria-hidden="true">{formatNumber.format(entry.index + 1)}</span>
            <strong>{entry.label}</strong><ChevronLeft size={18} aria-hidden="true"/>
          </button>
        </li>)}</ol> : <p className="quiet-empty">لم نجد موضوعًا بهذا الاسم.</p>}
      </> : error ? <div className="cloud-error" role="alert">{error}<button type="button" className="text-button" onClick={() => { setBookError(null); setRetry(value => value + 1); }}>إعادة المحاولة</button></div>
        : <p role="status" className="quiet-empty">جارٍ تحميل الكتاب…</p>}
    </section>;
  }

  const listed = curriculumBooks.filter(item => (admin || available?.includes(item.id)) && (!subject || item.subject === subject));
  return <section className="curriculum-shell">
    <header className="school-heading"><BookOpen aria-hidden="true" size={24} /><h2>مكتبة المنهج</h2></header>
    <div className="curriculum-filters" role="group" aria-label="المواد">
      {['', ...new Set(curriculumBooks.map(item => item.subject))].map(label => <button key={label} type="button" aria-pressed={subject === label} onClick={() => setSubject(label)}>{label || 'الكل'}</button>)}
    </div>
    {catalogError && <p role="alert" className="cloud-error">{catalogError}</p>}
    {!available && !catalogError && !admin && <p role="status" className="quiet-empty">جارٍ تحميل المكتبة…</p>}
    {available && !listed.length && <p className="quiet-empty">لا توجد كتب منشورة في هذه القائمة بعد.</p>}
    <ul className="curriculum-list">{listed.map(item => {
      const published = available?.includes(item.id);
      return <li key={item.id} className="curriculum-book">
        {published ? <button type="button" className="curriculum-item" onClick={() => openBook(item.id)}>
          <BookCard book={item}/><ChevronLeft size={18} aria-hidden="true"/>
        </button> : <div className="curriculum-item"><BookCard book={item}/></div>}
        {admin && <details className="curriculum-upload">
          <summary><Upload size={16}/>{published ? 'استبدال ملف الكتاب' : 'إضافة ملف الكتاب'}</summary>
          <form onSubmit={event => upload(event, item.id)}>
            <label>ملف القراءة <bdi dir="ltr">{item.filename}</bdi><input name="book" type="file" accept=".html,text/html" required disabled={uploading}/></label>
            <button type="submit" className="primary-button" disabled={uploading}>{uploading ? 'جارٍ الرفع…' : 'نشر للطلاب'}</button>
          </form>
          {uploadMessage?.id === item.id && <p role={uploadMessage.error ? 'alert' : 'status'} className={uploadMessage.error ? 'form-error' : 'scope-note'}>{uploadMessage.text}</p>}
        </details>}
      </li>;
    })}</ul>
  </section>;
}

const coverTitles = {
  'aqaid-imamiyya': 'عقائد الإمامية',
  masail: 'المسائل المنتخبة', mantiq: 'المنطق', qatr: 'قطر الندى',
  tuhfa: 'التحفة السنية', 'khulasat-al-mantiq': 'خلاصة المنطق',
};

function BookCover({ book }) {
  return <span className="book-binding" data-volume={book.id} aria-hidden="true">
    <span>{coverTitles[book.id] || book.subject}</span>
  </span>;
}

function BookCard({ book }) {
  return <>
    <BookCover book={book}/>
    <span className="curriculum-book-text"><small>{book.subject}</small><strong>{book.title}</strong><span>{book.author}</span></span>
  </>;
}
