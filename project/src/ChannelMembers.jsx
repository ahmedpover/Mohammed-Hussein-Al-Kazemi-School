import PagedList from './PagedList.jsx';
import { useSchoolDialogs } from './SchoolDialogs.jsx';
import SchoolSelect from './SchoolSelect.jsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Plus, Search, X } from 'lucide-react';
import { api } from './api.js';
import { addChannelMembers, removeChannelMember } from './cloudData.js';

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

export default function ChannelMembers({ channel, canAdd, userId, adding, onAdd, onCancelAdd, onBack }) {
  const dialogs = useSchoolDialogs();
  const path = `/channels/${channel.id}/members`;
  const [members, setMembers] = useState([]);
  const [available, setAvailable] = useState([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [availableSearch, setAvailableSearch] = useState('');
  const [group, setGroup] = useState('');
  const addingRef = useRef(false);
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

  useEffect(() => {
    addingRef.current = adding;
    if (!adding) {
      setAvailableSearch('');
      setGroup('');
      setSelected([]);
    }
    return () => { addingRef.current = false; };
  }, [adding]);

  async function change(action, success, afterSave) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await action();
      setMessage(success(result));
      await reload();
      afterSave?.();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  function addSelected(event) {
    event.preventDefault();
    void change(async () => {
      let added = 0;
      for (let start = 0; start < selected.length; start += 500) {
        const batch = selected.slice(start, start + 500);
        const result = await addChannelMembers(channel.id, batch);
        added += result.added;
        const completed = new Set(batch);
        setSelected(ids => ids.filter(id => !completed.has(id)));
        setAvailable(students => students.filter(student => !completed.has(student.id)));
      }
      return { added };
    }, ({ added }) => added ? `أُضيف الطلاب إلى القناة. عددهم: ${added}.` : 'جميع الطلاب المحدّدين أعضاء في القناة بالفعل.', () => {
      if (addingRef.current) onCancelAdd();
    });
  }

  async function remove(student) {
    if (!await dialogs.confirm(`إزالة «${student.name}» من القناة؟`, { title: 'إزالة الطالب', action: 'إزالة', danger: true })) return;
    void change(
      () => removeChannelMember(channel.id, student.id),
      () => 'تمت إزالة الطالب من القناة.',
    );
  }

  const groups = [...new Set(available.map(student => student.groupName).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'ar'));
  const list = adding ? available : members;
  const search = adding ? availableSearch : memberSearch;
  const setSearch = adding ? setAvailableSearch : setMemberSearch;
  const shown = list.filter(student => matches(student, search) && (!adding || !group || student.groupName === group));

  const allShownSelected = shown.length > 0 && shown.every(student => selected.includes(student.id));

  function toggleShown() {
    const shownIds = new Set(shown.map(student => student.id));
    setSelected(ids => allShownSelected
      ? ids.filter(id => !shownIds.has(id))
      : [...new Set([...ids, ...shownIds])]);
  }

  return <section className="section-block channel-members">
    <button className="back-button" onClick={adding ? onCancelAdd : onBack} disabled={busy}>
      <ArrowRight size={17} /> {adding ? 'العودة إلى طلاب القناة' : 'العودة إلى القناة'}
    </button>
    <div className="channel-members-heading">
      <div>
        <h3>{adding ? 'إضافة طلاب' : `طلاب القناة (${members.length})`}</h3>
        <p>{channel.name}</p>
      </div>
      {!adding && canAdd && <button type="button" className="primary-button" onClick={onAdd} disabled={busy}>
        <Plus size={17} /> إضافة
      </button>}
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p className="form-error" role="alert">{error} <button className="text-button" disabled={busy || loading} onClick={load}>إعادة التحميل</button></p>}
    {loading && <p role="status">جارٍ تحميل الطلاب…</p>}
    {loaded && <form onSubmit={adding ? addSelected : event => event.preventDefault()}>
      <fieldset disabled={busy || loading} aria-label={adding ? 'إضافة طلاب' : 'الطلاب المنضمّون'}>
        <div className="channel-member-filters">
          <label className="channel-member-search">
            <Search size={17} aria-hidden="true" />
            <input type="search" aria-label="بحث عن طالب" placeholder="ابحث بالاسم أو البريد" value={search} onChange={event => setSearch(event.target.value)} />
          </label>
          {adding && <SchoolSelect aria-label="تصفية حسب الشعبة" value={group} onChange={event => setGroup(event.target.value)}>
            <option value="">كل الشعب</option>
            {groups.map(name => <option key={name} value={name}>{name}</option>)}
          </SchoolSelect>}
        </div>
        {adding && shown.length > 0 && <div className="group-select-tools">
          <button type="button" className="text-button" onClick={toggleShown}>
            {allShownSelected ? 'إلغاء تحديد النتائج' : search.trim() || group ? 'تحديد جميع النتائج' : 'تحديد الكل'}
          </button>
        </div>}
        {shown.length ? <PagedList as="ul" key={JSON.stringify([adding,memberSearch,availableSearch,group])} size={8} className="channel-member-list">
          {shown.map(student => {
            const checked = selected.includes(student.id);
            return <li key={student.id} className={adding && checked ? 'channel-member-selected' : undefined}>
              {adding ? <label>
                <input type="checkbox" checked={checked} onChange={event => {
                  const include = event.target.checked;
                  setSelected(ids => include ? [...ids, student.id] : ids.filter(id => id !== student.id));
                }} />
                <StudentInfo student={student} />
              </label> : <>
                <StudentInfo student={student} />
                {student.id !== userId && <button type="button" className="channel-member-remove" aria-label={`إزالة ${student.name} من القناة`} onClick={() => remove(student)}>
                  <X size={19} aria-hidden="true" />
                </button>}
              </>}
            </li>;
          })}
        </PagedList> : <p className="quiet-empty">{list.length ? 'لا توجد نتائج مطابقة.' : adding ? 'لا يوجد طلاب مسجّلون متاحون للإضافة.' : 'لا يوجد طلاب منضمّون إلى القناة.'}</p>}
        {adding && <div className="channel-member-submit">
          <button className="primary-button" disabled={!selected.length} type="submit">إضافة الطلاب المحدّدين ({selected.length})</button>
        </div>}
      </fieldset>
    </form>}
  </section>;
}
