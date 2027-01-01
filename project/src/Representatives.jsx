import PagedList from './PagedList.jsx';
import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import { useSchoolDialogs } from './SchoolDialogs.jsx';
import SchoolSelect from './SchoolSelect.jsx';
import { api, json } from './api.js';

export default function Representatives() {
  const dialogs = useSchoolDialogs();
  const [people, setPeople] = useState([]);
  const [groups, setGroups] = useState([]);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function refresh() {
    const [reps, all] = await Promise.all([api('/admin/representatives'), api('/admin/student-groups')]);
    setPeople(reps);
    setGroups(all);
  }

  useEffect(() => { refresh().catch(cause => setError(cause.message)); }, []);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await json('/admin/representatives', 'POST', form);
      setForm(null);
      await refresh();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(person) {
    const action = person.userId ? 'حذف الحساب نهائيًا' : 'إلغاء الدعوة';
    const message = person.userId
      ? `حذف حساب «${person.name}» نهائيًا؟ ستُحذف دعوته ومنشوراته ومحاضراته وسجل حضوره الشخصي. تبقى سجلات حضور بقية الطلاب محفوظة.`
      : `إلغاء دعوة «${person.name}»؟`;
    if (!await dialogs.confirm(message, { action, danger: true })) return;
    setBusy(true);
    setError('');
    try {
      await api('/admin/representatives/' + encodeURIComponent(person.email), { method: 'DELETE' });
      setForm(null);
      await refresh();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="cloud-admin"><section className="section-block">
    <div className="section-head">
      <div><h3>ممثلو الشعب</h3><p>يستعمل ممثل الشعبة رمز الدخول الذي تعطيه الإدارة.</p></div>
      <button type="button" className="primary-button" disabled={busy} onClick={() => setForm({
        name: '', groupId: groups[0]?.id || '', active: true, code: '', hasCode: false,
      })}><Plus size={17}/> إضافة ممثل</button>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {people.length ? <PagedList size={6} className="lecture-stack">{people.map(person => <article className="lecture-row" key={person.email}>
      <div className="round-icon mint"><Users size={19}/></div>
      <div className="lecture-main">
        <strong>{person.name} {!person.active && ' (موقوف)'}</strong>
        <small>الشعبة: {person.groupName || 'غير محددة'}</small>
        <small>رمز الدخول: {person.code ? <bdi dir="ltr">{person.code}</bdi> : person.hasCode ? 'تعذّر عرضه' : 'لم يُعيّن'}</small>
      </div>
      <button type="button" className="row-action" disabled={busy} onClick={() => setForm({
        identifier: person.email, name: person.name, groupId: person.groupId || '',
        active: person.active, code: '', hasCode: person.hasCode,
      })}>تعديل</button>
      <button type="button" className="row-action danger-text" disabled={busy} onClick={() => remove(person)}>
        <Trash2 size={15}/> {person.userId ? 'حذف الحساب' : 'إلغاء الدعوة'}
      </button>
    </article>)}</PagedList> : <p className="quiet-empty">لم تُضَف حسابات لممثلي الشعب بعد.</p>}
    {form && <form className="cloud-invite-form" onSubmit={submit}>
      <h3>بيانات ممثل الشعبة</h3>
      <label>اسم الممثل<input required maxLength={70} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })}/></label>
      <label>الشعبة<SchoolSelect aria-label="الشعبة" required value={form.groupId} onChange={event => setForm({ ...form, groupId: event.target.value })}>
        <option value="">اختر الشعبة…</option>
        {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
      </SchoolSelect></label>
      <label>رمز الدخول<input dir="ltr" type="text" inputMode="numeric" autoComplete="off" required={!form.hasCode} minLength={6} maxLength={20}
        placeholder={form.hasCode ? 'اتركه فارغًا للاحتفاظ بالرمز' : 'من ٦ إلى ٢٠ رقمًا'}
        value={form.code} onChange={event => setForm({ ...form, code: event.target.value })}/></label>
      <label className="cloud-check"><input type="checkbox" checked={form.active} onChange={event => setForm({ ...form, active: event.target.checked })}/> الحساب فعّال</label>
      <div className="modal-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => setForm(null)}>إلغاء</button>
        <button className="primary-button" disabled={busy || !groups.length}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
      </div>
    </form>}
  </section></div>;
}
