import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import SchoolSelect from './SchoolSelect.jsx';
import { useSchoolDialogs } from './SchoolDialogs.jsx';
import { addChannelMembers, removeChannelMember } from './cloudData.js';

export default function StudentChannels({ student, channels, onChange, disabled }) {
  const dialogs = useSchoolDialogs();
  const [adding, setAdding] = useState(false);
  const [channelId, setChannelId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const available = channels.filter(channel => !student.channels.some(joined => joined.id === channel.id));
  const chosen = available.find(channel => channel.id === channelId);

  async function change(action, updated, message) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
      onChange(updated);
      setNotice(message);
      return true;
    } catch (cause) {
      setError(cause.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event) {
    event.preventDefault();
    if (!chosen || busy || disabled) return;
    const success = await change(
      () => addChannelMembers(chosen.id, [student.id]),
      [...student.channels, chosen],
      'تمت إضافة الطالب إلى القناة.',
    );
    if (success) {
      setAdding(false);
      setChannelId('');
    }
  }

  async function remove(channel) {
    if (!await dialogs.confirm(`إزالة «${student.name}» من قناة «${channel.name}»؟`, {
      title: 'إزالة الطالب من القناة', action: 'إزالة', danger: true,
    })) return;
    await change(
      () => removeChannelMember(channel.id, student.id),
      student.channels.filter(joined => joined.id !== channel.id),
      'تمت إزالة الطالب من القناة.',
    );
  }

  return <section className="student-channels" aria-label="قنوات الطالب">
    <div className="channel-members-heading">
      <div><h3>قنوات الطالب ({student.channels.length})</h3></div>
      {!adding && <button type="button" className="primary-button" disabled={busy || disabled || !available.length} onClick={() => setAdding(true)}>
        <Plus size={17} aria-hidden="true" /> إضافة إلى قناة
      </button>}
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="admin-success" role="status">{notice}</p>}
    {adding && <form className="student-channel-form" onSubmit={add}>
      <SchoolSelect aria-label="القناة" value={chosen?.id || ''} onChange={event => setChannelId(event.target.value)} required disabled={busy || disabled}>
        <option value="">اختر قناة…</option>
        {available.map(channel => <option key={channel.id} value={channel.id}>{channel.name} · @{channel.handle}</option>)}
      </SchoolSelect>
      <div className="modal-actions">
        <button type="button" className="secondary-button" disabled={busy} onClick={() => { setAdding(false); setChannelId(''); }}>إلغاء</button>
        <button type="submit" className="primary-button" disabled={!chosen || busy || disabled}>إضافة</button>
      </div>
    </form>}
    {!available.length && <p className="scope-note">{channels.length ? 'الطالب منضمّ إلى كل القنوات المتاحة.' : 'لا توجد قنوات متاحة للإضافة.'}</p>}
    {student.channels.length ? <ul className="channel-member-list">
      {student.channels.map(channel => <li key={channel.id}>
        <span className="channel-member-info">
          <strong>{channel.name}</strong>
          <small>{channel.subject}{channel.book && ` · ${channel.book}`}</small>
          {channel.handle && <small dir="ltr">@{channel.handle}</small>}
        </span>
        <button type="button" className="channel-member-remove" aria-label={`إزالة الطالب من قناة ${channel.name}`}
          onClick={() => remove(channel)} disabled={busy || disabled}>
          <X size={19} aria-hidden="true" />
        </button>
      </li>)}
    </ul> : <p className="quiet-empty">لم ينضمّ الطالب إلى أي قناة بعد.</p>}
  </section>;
}
