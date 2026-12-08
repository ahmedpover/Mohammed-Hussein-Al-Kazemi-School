import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { api, json } from './api.js';

function matches(student, search) {
  const term = search.trim().toLowerCase();
  return [student.name, student.email, student.groupName].some(value => value?.toLowerCase().includes(term));
}

function StudentInfo({ student }) {
  return <span className="channel-member-info">
    <strong>{student.name}{student.role === 'representative' && ' · ممثل شعبة'}</strong>
    {student.groupName && <small>{student.groupName}</small>}
    {student.email && <small dir="ltr">{student.email}</small>}
  </span>;
}

export default function ChannelMembers({ channel, canAdd, userId, onBack }) {
  const path = `/channels/${channel.id}/members`;
  const [members, setMembers] = useState([]);
  const [available, setAvailable] = useState([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [availableSearch, setAvailableSearch] = useState('');
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    const [current, eligible] = await Promise.all([
      api(path),
      canAdd ? api(path + '/available') : [],
    ]);
    setMembers(current);
    setAvailable(eligible);
    setLoaded(true);
  }, [path, canAdd]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try { await reload(); }
    catch (cause) { setError(cause.message); }
    finally { setLoading(false); }
  }, [reload]);

  useEffect(() => { void load(); }, [load]);

  async function change(action, success) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await action();
      setMessage(success(result));
      await reload();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  function addSelected(event) {
    event.preventDefault();
    void change(async () => {
      const result = await json(path, 'POST', { studentIds: selected });
      setSelected([]);
      return result;
    }, ({ added }) => added ? `تمت إضافة ${added} من الطلاب إلى القناة.` : 'الحسابات المختارة منضمّة إلى القناة.');
  }

  function remove(student) {
    if (!window.confirm(`إزالة «${student.name}» من القناة؟`)) return;
    void change(
      () => api(`${path}/${student.id}`, { method: 'DELETE' }),
      () => 'تمت إزالة الطالب من القناة.',
    );
  }

  const shownMembers = members.filter(student => matches(student, memberSearch));
  const shownAvailable = available.filter(student => matches(student, availableSearch));

  return <section className="section-block channel-members">
    <button className="back-button" onClick={onBack}><ArrowRight size={17} /> العودة إلى القناة</button>
    <h3>طلاب القناة</h3>
    <p>{channel.name}</p>
    {message && <p role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error} <button className="text-button" disabled={busy || loading} onClick={load}>إعادة التحميل</button></p>}
    {loading && <p role="status">جارٍ تحميل الطلاب…</p>}
    {loaded && <fieldset disabled={busy || loading}>
      <legend>الطلاب المنضمّون ({members.length})</legend>
      <label className="channel-member-search"><Search size={17} aria-hidden="true" />
        <input type="search" aria-label="ابحث بين الطلاب المنضمّين" placeholder={canAdd ? 'ابحث بالاسم أو البريد أو الشعبة' : 'ابحث بالاسم أو الشعبة'} value={memberSearch} onChange={event => setMemberSearch(event.target.value)} />
      </label>
      {shownMembers.length ? <ul className="channel-member-list">
        {shownMembers.map(student => <li key={student.id}>
          <StudentInfo student={student} />
          {student.id !== userId && <button type="button" className="text-button danger-text" aria-label={`إزالة ${student.name} من القناة`} onClick={() => remove(student)}>إزالة</button>}
        </li>)}
      </ul> : <p className="quiet-empty">{members.length ? 'لا توجد نتائج مطابقة.' : 'لا يوجد طلاب منضمّون إلى القناة.'}</p>}
    </fieldset>}
    {loaded && canAdd && <form onSubmit={addSelected}>
      <fieldset disabled={busy || loading}>
        <legend>إضافة طلاب مسجّلين</legend>
        <label className="channel-member-search"><Search size={17} aria-hidden="true" />
          <input type="search" aria-label="ابحث بين الطلاب المتاحين للإضافة" placeholder="ابحث بالاسم أو البريد أو الشعبة" value={availableSearch} onChange={event => setAvailableSearch(event.target.value)} />
        </label>
        {shownAvailable.length ? <ul className="channel-member-list">
          {shownAvailable.map(student => <li key={student.id}><label>
            <input type="checkbox" checked={selected.includes(student.id)} disabled={selected.length >= 500 && !selected.includes(student.id)} onChange={event => {
              const checked = event.target.checked;
              setSelected(ids => checked ? [...ids, student.id] : ids.filter(id => id !== student.id));
            }} />
            <StudentInfo student={student} />
          </label></li>)}
        </ul> : <p className="quiet-empty">{available.length ? 'لا توجد نتائج مطابقة.' : 'لا يوجد طلاب مسجّلون متاحون للإضافة.'}</p>}
        <button className="primary-button" disabled={!selected.length} type="submit">إضافة المحدّدين ({selected.length})</button>
        {selected.length > 0 && <button className="text-button" type="button" onClick={() => setSelected([])}>إلغاء التحديد</button>}
      </fieldset>
    </form>}
  </section>;
}
