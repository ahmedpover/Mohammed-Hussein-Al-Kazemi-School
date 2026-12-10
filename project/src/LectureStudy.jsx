import { useSchoolDialogs } from './SchoolDialogs.jsx';
import SchoolSelect from './SchoolSelect.jsx';
import React, { useEffect, useState } from 'react';
import { api, json } from './api.js';
import './lecture-study.css';

const empty = { objectives: [], chapters: [], questions: [] };
const blank = {
  objectives: () => '',
  chapters: () => ({ title: '', seconds: 0 }),
  questions: () => ({ question: '', options: ['', '', '', ''], correct: 0, explanation: '', seconds: 0 }),
};
const labels = { objectives: 'هدف', chapters: 'موضوع', questions: 'سؤال' };

const statusRetryDelays = [4500, 9000, 18000, 30000];
const waiting = status => status === 'pending' || status === 'processing';
const transientStatus = error => error instanceof TypeError || error instanceof SyntaxError
  || error?.name === 'TimeoutError' || [408, 429, 500, 502, 503, 504].includes(error?.status);

export function useLectureStudy(id) {
  const [study, setStudy] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer;
    let failures = 0;
    const load = async () => {
      try {
        const next = await api(`/lectures/${id}/study`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        });
        if (controller.signal.aborted) return;
        failures = 0;
        setStudy(next);
        setError('');
        if (next.enabled && waiting(next.status)) timer = setTimeout(load, statusRetryDelays[0]);
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (transientStatus(cause)) {
          const delay = statusRetryDelays[Math.min(failures++, statusRetryDelays.length - 1)];
          if (failures >= 3) setError('تعذّر تحديث حالة إعداد المراجعة. ستُعاد المحاولة تلقائيًا.');
          timer = setTimeout(load, delay);
        } else {
          setError(cause.message);
        }
      }
    };
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [id, study?.refresh]);
  return { study, setStudy, error };
}

export default function LectureStudy({ id, study, setStudy, error, onSeek }) {
  const dialogs = useSchoolDialogs();
  const [editor, setEditor] = useState(null);
  const [quiz, setQuiz] = useState(false);
  const [answers, setAnswers] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const content = study?.content || empty;
  useEffect(() => {
    setQuiz(false);
    setAnswers({});
    setSubmitted(false);
  }, [study?.revision]);
  if (!study && !error) return null;

  const edit = (type, index, value) => setEditor(old => ({
    ...old, content: { ...old.content, [type]: old.content[type].map((item, i) => i === index ? value : item) },
  }));
  const changeList = (type, change) => setEditor(old => ({
    ...old, content: { ...old.content, [type]: change(old.content[type]) },
  }));
  const run = async action => {
    setBusy(true);
    setMessage('');
    try { await action(); }
    catch (cause) { setMessage(transientStatus(cause) ? 'تعذّر الاتصال بالخادم. حاول مرة أخرى.' : cause.message); }
    finally { setBusy(false); }
  };

  const generating = waiting(study?.status);
  const queue = target => run(async () => {
    await json(`/lectures/${id}/study/generate`, 'POST', { target });
    setStudy(old => ({ ...old, status: 'pending', target, retryCount: 0, refresh: (old?.refresh || 0) + 1 }));
  });

  return <section className="lecture-study" aria-label="مراجعة الدرس">
    {(message || error) && <p role="alert">{message || error}</p>}
    {study?.enabled && generating && !error && <p role="status">{study.retryCount > 0 ? 'جارٍ إعادة المحاولة تلقائيًا لإعداد المراجعة…' : study.target === 'chapters' ? 'جارٍ إعداد الفهرس التفصيلي…' : content.chapters.length ? 'الفهرس متاح. جارٍ إعداد الأهداف والاختبار…' : 'جارٍ إعداد الفهرس ومواد مراجعة الدرس…'}</p>}
    {study?.status === 'failed' && <p>{study.target === 'chapters' ? 'تعذّر إعداد الفهرس التفصيلي.' : 'تعذّر إعداد مواد مراجعة الدرس تلقائيًا.'}</p>}
    {!!content.objectives.length && <><h3>ما ينبغي أن تعرفه بعد الدرس</h3><ol>{content.objectives.map((goal, index) => <li key={index}>{goal}</li>)}</ol></>}
    {!!content.questions.length && <button className="outline-button" type="button" aria-expanded={quiz} onClick={() => setQuiz(!quiz)}>اختبار في الدرس</button>}
    {quiz && <form onSubmit={event => { event.preventDefault(); setSubmitted(true); }}>
      {content.questions.map((item, index) => <fieldset key={index}>
        <legend>{index + 1}. {item.question}</legend>
        {item.options.map((option, choice) => <label className="study-choice" key={choice}><input type="radio" name={`question-${index}`} checked={answers[index] === choice} disabled={submitted} required
          onChange={() => setAnswers({ ...answers, [index]: choice })} /> {option}</label>)}
        {submitted && <div><p><strong>{answers[index] === item.correct ? 'إجابة صحيحة' : `الإجابة الصحيحة: ${item.options[item.correct]}`}</strong> — {item.explanation}</p>
          <button type="button" className="outline-button" onClick={() => onSeek(item.seconds)}>ارجع إلى الشرح</button></div>}
      </fieldset>)}
      {submitted ? <><p role="status">النتيجة: {content.questions.filter((item, index) => answers[index] === item.correct).length} من {content.questions.length}</p>
        <button type="button" className="outline-button" onClick={() => { setAnswers({}); setSubmitted(false); }}>أعد الاختبار</button></>
        : <button className="primary-button">صحّح إجاباتي</button>}
    </form>}
    {study?.canEdit && <div className="study-actions">
      {!editor && <button type="button" className="outline-button" onClick={() => setEditor({ revision: study.revision, content })}>تعديل الأهداف والفهرس والاختبار</button>}
      {study.enabled && (!study.status || ['ready', 'failed'].includes(study.status)) && <button type="button" className="outline-button" disabled={busy} onClick={async () => {
        if (study.content && !await dialogs.confirm('إعادة التوليد تستبدل الأهداف والاختبار عند نجاحها. يبقى الفهرس الحالي. تتابع؟')) return;
        void queue('study');
      }}>{study.content ? 'أعد توليد الأهداف والاختبار' : study.status === 'failed' ? 'أعد التوليد' : 'ولّد مواد الدرس'}</button>}
      {study.enabled && study.content && !generating && <button type="button" className="outline-button" disabled={busy} onClick={async () => {
        if (await dialogs.confirm('يحلّ الفهرس التفصيلي محل الفهرس الحالي إذا نجح التوليد. تتابع؟')) void queue('chapters');
      }}>أعد توليد الفهرس التفصيلي</button>}
    </div>}
    {editor && <form className="study-editor" onSubmit={event => { event.preventDefault(); void run(async () => {
      const saved = await json(`/lectures/${id}/study`, 'PUT', editor);
      setStudy(saved);
      setEditor(null);
    }); }}>
      {Object.keys(labels).map(type => <fieldset key={type}><legend>{({ objectives: 'الأهداف', chapters: 'الفهرس', questions: 'الاختبار' })[type]}</legend>
        {editor.content[type].map((item, index) => <div className="study-edit-row" key={index}>
          {type === 'objectives' ? <label>الهدف {index + 1}<input required maxLength={250} value={item} onChange={e => edit(type, index, e.target.value)} /></label>
            : <>
              <label>{type === 'chapters' ? 'عنوان الموضوع' : 'نص السؤال'}<input required maxLength={type === 'chapters' ? 180 : 350}
                value={type === 'chapters' ? item.title : item.question} onChange={e => edit(type, index, { ...item, [type === 'chapters' ? 'title' : 'question']: e.target.value })} /></label>
              <label>التوقيت بالثواني<input required type="number" min="0" max="35999" step="1" value={item.seconds}
                onChange={e => edit(type, index, { ...item, seconds: e.target.value === '' ? '' : Number(e.target.value) })} /></label>
              {type === 'questions' && <>
                {item.options.map((option, choice) => <label key={choice}>الاختيار {choice + 1}<input required maxLength={220} value={option}
                  onChange={e => edit(type, index, { ...item, options: item.options.map((text, i) => i === choice ? e.target.value : text) })} /></label>)}
                <label>الاختيار الصحيح<SchoolSelect aria-label="الإجابة الصحيحة" value={item.correct} onChange={e => edit(type, index, { ...item, correct: Number(e.target.value) })}>
                  {item.options.map((_, choice) => <option key={choice} value={choice}>{choice + 1}</option>)}</SchoolSelect></label>
                <label>شرح الإجابة<textarea required maxLength={500} value={item.explanation} onChange={e => edit(type, index, { ...item, explanation: e.target.value })} /></label>
              </>}
            </>}
          <button type="button" className="outline-button" onClick={() => changeList(type, items => items.filter((_, i) => i !== index))}>إزالة {labels[type]}</button>
        </div>)}
        <button type="button" className="outline-button" disabled={editor.content[type].length >= (type === 'chapters' ? 35 : 12)}
          onClick={() => changeList(type, items => [...items, blank[type]()])}>إضافة {labels[type]}</button>
      </fieldset>)}
      <div className="study-actions"><button className="primary-button" disabled={busy}>حفظ ونشر التعديلات</button>
        <button type="button" className="outline-button" disabled={busy} onClick={() => setEditor(null)}>إلغاء</button></div>
    </form>}
  </section>;
}
