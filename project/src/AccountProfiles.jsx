import PagedList from './PagedList.jsx';
import React, { useEffect, useState } from 'react';
import { api, json } from './api.js';
import SchoolSelect from './SchoolSelect.jsx';

import './account.css';

const roles = { admin: 'إدارة', teacher: 'أستاذ', student: 'طالب', representative: 'ممثل شعبة' };

function EditName({ name, endpoint, onSaved, loginName }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await json(endpoint, 'PATCH', { name: value });
      onSaved(result);
      setEditing(false);
      setNotice('تم حفظ الاسم.');
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    {!editing ? <button type="button" className="secondary-button" onClick={() => { setValue(name); setNotice(''); setEditing(true); }}>تغيير الاسم</button> :
      <form className="profile-settings-form" onSubmit={save}>
        <label>الاسم الكامل<input value={value} onChange={event => setValue(event.target.value)} maxLength={70} required /></label>
        {loginName && <small>هذا الاسم يُستخدم أيضًا لتسجيل الدخول.</small>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="submit" className="primary-button" disabled={busy || !value.trim()}>حفظ الاسم</button>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => { setError(''); setEditing(false); }}>إلغاء</button>
        </div>
      </form>}
    {notice && <p className="scope-note" role="status">{notice}</p>}
  </>;
}

export function StudentProfileSettings({ account, onSaved }) {
  const [expanded, setExpanded] = useState(false);
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function openGroup() {
    if (expanded) { setExpanded(false); return; }
    setGroupId(account.groupId || '');
    setExpanded(true);
    setBusy(true);
    setError('');
    setNotice('');
    try { setGroups(await api('/auth/student-groups')); }
    catch (cause) { setError(cause.message); }
    finally { setBusy(false); }
  }

  async function saveGroup(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      onSaved(await json('/me/group', 'PATCH', { groupId }));
      setExpanded(false);
      setNotice('تم حفظ شعبتك.');
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="profile-settings">
    <EditName name={account.name} endpoint="/me/name" onSaved={onSaved} loginName />
    <button type="button" className="secondary-button" aria-expanded={expanded} disabled={busy} onClick={openGroup}>شعبتي</button>
    {notice && <p className="scope-note" role="status">{notice}</p>}
    {expanded && <form className="profile-settings-form" onSubmit={saveGroup}>
      <label>الشعبة
        <SchoolSelect aria-label="الشعبة" value={groupId} required disabled={busy} onChange={event => setGroupId(event.target.value)}>
          <option value="">اختر شعبتك…</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </SchoolSelect>
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!busy && !error && !groups.length && <p className="scope-note">لا توجد شعب متاحة حاليًا.</p>}
      <button className="primary-button" disabled={busy || !groupId || groupId === account.groupId}>حفظ الشعبة</button>
    </form>}
  </div>;
}

export function AdminAccountProfiles({ onSaved }) {
  const [accounts, setAccounts] = useState(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api('/admin/accounts').then(setAccounts).catch(cause => setError(cause.message)); }, []);
  const filtered = accounts?.filter(item => [item.name, item.email, item.groupName, roles[item.role]].some(value => value?.toLowerCase().includes(search.trim().toLowerCase())));

  return <section className="section-block">
    <div className="section-head"><div><h3>أسماء الحسابات</h3></div></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!accounts && !error && <p role="status">جارٍ تحميل الحسابات…</p>}
    {accounts && <>
      <label className="admin-search"><input type="search" aria-label="البحث عن حساب" placeholder="ابحث بالاسم أو البريد أو الشعبة" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <PagedList as="ul" key={search} size={6} className="channel-member-list profile-account-list">
        {filtered.map(item => <li key={item.id}>
          <span className="channel-member-info">
            <strong>{item.name}</strong><small>{roles[item.role]}{item.groupName && ` · ${item.groupName}`}</small>
            {item.email && <small dir="ltr">{item.email}</small>}
          </span>
          <EditName name={item.name} endpoint={`/admin/accounts/${item.id}/name`} loginName={item.role === 'student'}
            onSaved={result => { setAccounts(current => current.map(account => account.id === result.id ? { ...account, name: result.name } : account)); onSaved(result); }} />
        </li>)}
      </PagedList>
      {!filtered.length && <p className="quiet-empty">لا توجد حسابات مطابقة.</p>}
    </>}
  </section>;
}
