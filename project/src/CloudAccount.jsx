import { useMotionState } from './motion.js';
import React, { useEffect, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { api, json } from './api.js';
import SchoolSelect from './SchoolSelect.jsx';
import './account.css';

export default function CloudAccount({ onLogin }) {
  const [mode, setMode] = useMotionState('login');
  const [staff, setStaff] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [groupId, setGroupId] = useState('');
  const [groups, setGroups] = useState([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const registering = mode === 'register';

  useEffect(() => {
    if (!registering || staff) return;
    let active = true;
    setLoadingGroups(true);
    api('/auth/student-groups').then(result => {
      if (active) setGroups(result);
    }).catch(cause => {
      if (active) setError(cause.message);
    }).finally(() => {
      if (active) setLoadingGroups(false);
    });
    return () => { active = false; };
  }, [registering, staff]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = staff ? { email, password, ...(registering && { name, inviteCode }) }
        : { name, password, ...(registering && { groupId }) };
      await json('/auth/' + mode, 'POST', body);
      await onLogin();
    } catch (cause) {
      setError(cause.message);
    } finally {
      setBusy(false);
    }
  }

  return <section className="account-card account-form cloud-auth">
    <div className="account-medallion"><LockKeyhole size={26} /></div>
    <span className="overline">بوابة المدرسة</span>
    <h2>{registering ? 'إنشاء حساب' : 'تسجيل الدخول'}</h2>
    <div className="account-tabs">
      <button type="button" disabled={busy} className={!registering ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }}>تسجيل الدخول</button>
      <button type="button" disabled={busy} className={registering ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }}>إنشاء حساب</button>
    </div>
    <SchoolSelect aria-label="نوع الحساب" value={staff ? 'staff' : 'student'} disabled={busy}
      onChange={event => { setStaff(event.target.value === 'staff'); setPassword(''); setError(''); }}>
      <option value="student">طالب</option>
      <option value="staff">{registering ? 'أستاذ أو ممثل شعبة — لدي دعوة' : 'إدارة أو أستاذ أو ممثل شعبة'}</option>
    </SchoolSelect>
    <form onSubmit={submit}>
      {(!staff || registering) && <label>الاسم الكامل<input value={name} onChange={event => setName(event.target.value)} required maxLength={70} autoComplete={registering ? 'name' : 'username'} /></label>}
      {staff && <label>البريد الإلكتروني<input dir="ltr" type="email" value={email} onChange={event => setEmail(event.target.value)} required autoComplete="username" /></label>}
      <label>كلمة المرور<input dir="ltr" type="password" value={password} onChange={event => setPassword(event.target.value)} minLength={registering ? 10 : 1} maxLength={128} required autoComplete={registering ? 'new-password' : 'current-password'} /></label>
      {registering && staff && <label>رمز الدعوة<input dir="ltr" value={inviteCode} onChange={event => setInviteCode(event.target.value)} required autoComplete="off" /></label>}
      {registering && !staff && <label>الشعبة
        <SchoolSelect aria-label="الشعبة" value={groupId} onChange={event => setGroupId(event.target.value)} required disabled={loadingGroups}>
          <option value="">{loadingGroups ? 'جارٍ تحميل الشعب…' : 'اختر شعبتك…'}</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </SchoolSelect>
        {!loadingGroups && !groups.length && <small>إذا لم تظهر شعبتك، تواصل مع إدارة المدرسة.</small>}
      </label>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <button className="primary-button" disabled={busy || (registering && !staff && !groupId)}>{busy ? 'جارٍ التنفيذ…' : registering ? 'إنشاء الحساب' : 'دخول'}</button>
    </form>
  </section>;
}
