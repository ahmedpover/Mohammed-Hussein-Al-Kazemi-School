import { useSchoolDialogs } from './SchoolDialogs.jsx';
import SchoolSelect from './SchoolSelect.jsx';
import LectureStudy, { useLectureStudy } from './LectureStudy.jsx';
import MobileNavigation from './MobileNavigation.jsx';
import PushOptIn from './PushOptIn.jsx';
import LecturePlayer from './LecturePlayer.jsx';
import { useMotionState } from './motion.js';
import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, GraduationCap, LogOut, Moon, Sun, UserRound, Users, Plus, Headphones, MessagesSquare, X, Trash2, ArrowRight, FileText, Bell } from 'lucide-react';
import { me, logout, deleteAccount, date, api, json } from './api.js';
import CloudAccount from './CloudAccount.jsx';
import { StudentProfileSettings, AdminAccountProfiles } from './AccountProfiles.jsx';
import Channels from './Channels.jsx';
import AdminStudents from './AdminStudents.jsx';
import Notifications from './Notifications.jsx';
import Questions from './Questions.jsx';
import Attendance from './Attendance.jsx';
import AttendanceHistory from './AttendanceHistory.jsx';
import Representatives from './Representatives.jsx';
import { createChannel, updateChannel, createPost, createPoll, votePoll, formatDate, joinChannel, leaveChannel, removeChannel, removeLecture, removePost, saveInvite, saveLecture, loadData, loadPosts, deleteTeacher, loadChannelTeachers } from './cloudData.js';
import { useSchoolNavigation } from './navigation.js';
import { useSchoolResource } from './school-resource.js';
import './cloud.css';

const SCHOOL = 'مدرسة الشيخ محمد حسين الكاظمي';

export default function CloudApp() {
  const dialogs = useSchoolDialogs();
  const [user, setUser] = useState(undefined);
  const [deviceAccounts,setDeviceAccounts]=useState([]);
  const [addingAccount,setAddingAccount]=useState(false);
  const [switching,setSwitching]=useState(false);
  const [identity, setIdentity] = useState(null);
  const [error, setError] = useState('');
  const { route, open, close, reset } = useSchoolNavigation();
  const { page, lectureId: selectedLecture, attendanceLessonId: requestedAttendanceLesson } = route;
  const [dark, setDark] = useState(() => { try { return localStorage.getItem('hawza-cloud-dark') === '1'; } catch { return false; } });
  const [editingLecture, setEditingLecture] = useMotionState(undefined);
  const [toast, setToast] = useState('');
  const [playingLecture, setPlayingLecture] = useState(null);
  const [deletingAccount, setDeletingAccount] = useMotionState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  async function refreshUser(restoreLink = false) {
    const current = await me();
    try { setDeviceAccounts((await api('/auth/accounts')).accounts); }
    catch { setDeviceAccounts([]); }
    setUser(current);
    setIdentity(current);
    reset();
    if (!current || !restoreLink) return;

    const params = new URLSearchParams(location.search);
    const linkedPage = params.get('page');
    const lectureId = params.get('lecture');
    const allowed = ['channels', 'lectures', 'questions'];
    if (current.role === 'student') allowed.push('notifications');
    if (['admin', 'representative'].includes(current.role)) allowed.push('attendance');
    if (lectureId && /^[0-9a-f-]{36}$/i.test(lectureId)) {
      open({ page: 'lectures' });
      open({ page: 'lectures', lectureId });
    } else if (allowed.includes(linkedPage)) {
      open({ page: linkedPage });
    }
  }
  useEffect(() => { (async()=>{const accountId=new URLSearchParams(location.search).get('account');if(accountId && /^[0-9a-f-]{36}$/i.test(accountId)){try{await json('/auth/switch','POST',{accountId});}catch{/* Keep current account if the target was removed from device. */}const params=new URLSearchParams(location.search);params.delete('account');history.replaceState(null,'',location.pathname+(params.toString()?'?'+params:''));}await refreshUser(true);})().catch(() => {setUser(null);setError('تعذر الاتصال بالخادم.');}); }, []);
  useEffect(() => { try { localStorage.setItem('hawza-cloud-dark', dark ? '1' : '0'); } catch {} }, [dark]);
  const accountId = identity?.id;
  const role = identity?.role;
  const loadAccountData = useCallback(async signal => {
    const data = await loadData(signal);
    return { ...data, lectures: data.lectures.map(item => ({ ...item, date: date(item.createdAt) })) };
  }, [accountId]);
  const { value: data, error: dataError, reload: refresh } = useSchoolResource(
    loadAccountData, Boolean(accountId), 'تعذّر تحميل بيانات المدرسة. ستُعاد المحاولة تلقائيًا.',
  );
  const { channels = [], lectures = [], joined = [], invites = [], notifications = [] } = data || {};
  const loadTeachers = useCallback(signal => loadChannelTeachers(signal), [accountId]);
  const { value: channelTeachers = [], error: teachersError } = useSchoolResource(
    loadTeachers, role === 'admin' && page === 'channels', 'تعذّر تحميل قائمة الأساتذة.',
  );
  const activeChannelId = page === 'channels' && !route.viewingMembers ? route.channelId : null;
  const canReadPosts = channels.some(channel => channel.id === activeChannelId
    && (role === 'admin' || channel.ownerId === accountId || joined.includes(channel.id)));
  const loadActivePosts = useCallback(async signal => {
    const items = await loadPosts(activeChannelId, signal);
    return items.map(item => ({ ...item, date: date(item.createdAt) }));
  }, [accountId, activeChannelId]);
  const { value: activePosts, error: postsError, reload: refreshPosts } = useSchoolResource(
    loadActivePosts, Boolean(accountId && canReadPosts), 'تعذّر تحميل رسائل هذه القناة.',
  );
  const signOut=async()=>{try{await logout();}catch(e){setError(e.message);return;}setPlayingLecture(null);try{setDeviceAccounts((await api('/auth/accounts')).accounts);}catch{setDeviceAccounts([]);}setUser(null);setIdentity(null);reset();};
  const switchTo=async accountId=>{if(accountId===user?.id)return;setSwitching(true);setError('');try{await json('/auth/switch','POST',{accountId});setPlayingLecture(null);setIdentity(null);await refreshUser();}catch(e){setError(e.message);}finally{setSwitching(false);}};
  const onAddedAccount=async()=>{setAddingAccount(false);setPlayingLecture(null);setIdentity(null);await refreshUser();};
  const removeMyAccount=async event=>{event.preventDefault();setDeleteBusy(true);setError('');try { await deleteAccount(deletePassword);setIdentity(null);setUser(null);reset();try{setDeviceAccounts((await api('/auth/accounts')).accounts);}catch{setDeviceAccounts([]);}setDeletePassword('');setDeletingAccount(false); } catch(cause) {setError(cause.message||'تعذر حذف الحساب.');} finally {setDeleteBusy(false);} };
  const say = message => { setToast(message); setTimeout(() => setToast(''), 3800); };
  const attempt = async (action, success) => { try { setError(''); const result = await action(); if (success) say(success); await Promise.all([refresh(), refreshPosts()]); return result; } catch (cause) { setError(cause.message || 'تعذر تنفيذ العملية.'); throw cause; } };
  function profileSaved(update) {
    if (update.name && update.id) {
      setDeviceAccounts(accounts => accounts.map(account => account.id === update.id ? { ...account, name: update.name } : account));
    }
    if (update.id && update.id !== user?.id) return;
    setUser(current => current && { ...current, ...update });
    setIdentity(current => current && { ...current, ...update });
  }

  const isTeacher = role === 'teacher';
  const isRep = role === 'representative';
  const mine = lectures.filter(item => item.ownerId === user?.id || channels.some(channel => channel.id === item.channelId && channel.ownerId === user?.id));
  const teacherChannels = channels.filter(item => item.ownerId === user?.id);
  const lecturePublishChannels = role === 'admin' ? channels : isRep ? channels.filter(item=>joined.includes(item.id)) : teacherChannels;
  const canPublishLectures = role === 'admin' || isTeacher || isRep;
  const listed = isTeacher ? mine : ['student','representative'].includes(role) ? lectures.filter(item => item.channelId && joined.includes(item.channelId)) : lectures;
  const displayChannels = channels.map(channel => channel.id === activeChannelId ? { ...channel, posts: activePosts } : channel);
  const unread = notifications.filter(item => !item.readAt).length;

  if (user === undefined) return <div className="app cloud-loading">جارٍ تحميل حساب المدرسة…</div>;
  if (!user) return <div className={`app ${dark ? 'dark' : ''}`}><div className="entry entry-account"><main className="entry-main"><div className="entry-top"><Brand /><button className="icon-button" onClick={() => setDark(!dark)} aria-label="تبديل المظهر">{dark ? <Sun /> : <Moon />}</button></div><div className="entry-content">{deviceAccounts.length>0&&<section className="account-card multi-accounts"><h3>تبديل الحساب</h3><p>اختر حساباً محفوظاً على هذا الجهاز من دون إدخال البريد أو كلمة المرور.</p><div className="multi-account-list">{deviceAccounts.map(a=><button key={a.id} disabled={switching} className="multi-account-item" onClick={()=>switchTo(a.id)}><span className="avatar">{a.name[0]}</span><span><strong>{a.name}</strong><small>{a.role==='teacher'?'أستاذ':a.role==='student'?'طالب':a.role==='representative'?'ممثل شعبة':'إدارة'}{a.email && ` · ${a.email}`}</small></span><span>دخول</span></button>)}</div></section>}<CloudAccount onLogin={() => refreshUser(true)} /></div><footer className="entry-footer">{SCHOOL}</footer></main></div></div>;
  if (!identity) return <div className="app cloud-loading"><p>{error}</p><button className="secondary-button" onClick={signOut}>تسجيل الخروج</button></div>;

  const accountMenu=<section className="multi-accounts"><h4>الحسابات المضافة على هذا الجهاز</h4><p className="form-note">كل حساب مستقل في قنواته وصلاحياته وسجل حضوره. التبديل لا يحتاج كلمة المرور خلال صلاحية تسجيل الدخول.</p><div className="multi-account-list">{deviceAccounts.map(account=><button className={'multi-account-item '+(account.id===user.id?'current':'')} key={account.id} disabled={switching||account.id===user.id} onClick={()=>switchTo(account.id)}><span className="avatar">{account.name[0]}</span><span><strong>{account.name}</strong><small>{account.role==='teacher'?'أستاذ':account.role==='student'?'طالب':account.role==='representative'?'ممثل شعبة':'إدارة'}{account.email && ` · ${account.email}`}</small></span><span>{account.id===user.id?'الحالي':'تبديل'}</span></button>)}</div><button className="primary-button" onClick={()=>setAddingAccount(true)}><Plus size={17}/> إضافة حساب</button>{addingAccount&&<div className="multi-account-form"><button className="secondary-button" onClick={()=>setAddingAccount(false)}>إلغاء</button><CloudAccount onLogin={onAddedAccount}/></div>}</section>;
  const tabs = role === 'admin'
    ? [['home','الرئيسية',BookOpen],['teachers','الأساتذة',Users],['representatives','ممثلو الشعب',Users],['students','الطلاب',GraduationCap],['account-names','أسماء الحسابات',UserRound],['channels','القنوات',MessagesSquare],['lectures','المحاضرات',Headphones],['questions','الأسئلة والأجوبة',FileText],['attendance','الحضور والغياب',GraduationCap],['account','الحساب',UserRound]]
    : role === 'representative' ? [['home','الرئيسية',BookOpen],['channels','قنوات المواد',MessagesSquare],['lectures','المحاضرات',Headphones],['attendance','تسجيل الحضور',GraduationCap],['questions','الأسئلة والأجوبة',FileText],['account','الحساب',UserRound]]
    : [['home','الرئيسية',BookOpen],['channels','قنوات المواد',MessagesSquare],['lectures','المحاضرات',Headphones],['questions','الأسئلة والأجوبة',FileText],...(role === 'student' ? [['notifications',`الإشعارات${unread ? ` (${unread})` : ''}`,Bell]] : []),['account','الحساب',UserRound]];
  const mobileTabIds = role === 'representative' ? ['home','channels','attendance','questions'] : role === 'admin' ? ['home', 'students', 'attendance', 'questions'] : role === 'student' ? ['home', 'channels', 'questions', 'notifications'] : ['home', 'channels', 'lectures', 'questions'];
  const mobileTabs = tabs.filter(([id]) => mobileTabIds.includes(id));
  const navigate = id => {
    if (id === page && !selectedLecture && !route.channelId && !route.drawer) return;
    if (id === page && route.drawer) {
      close({ page });
      return;
    }
    setEditingLecture(undefined);
    open({ page: id }, { replace: Boolean(route.drawer) });
    setError('');
  };
  const title = {home:'الرئيسية',teachers:'إدارة الأساتذة',representatives:'ممثلو الشعب',students:'سجل الطلاب','account-names':'أسماء الحسابات',channels:'قنوات المواد',lectures:'المحاضرات',questions:'الأسئلة والأجوبة',attendance:'الحضور والغياب',notifications:'إشعاراتي',account:'الحساب'}[page];
  const navigation = <>{/* Shared links keep mobile and desktop permissions identical. */}<div className="sidebar-head"><Brand /></div><span className="side-caption">القائمة الرئيسية</span><nav className="side-nav">{tabs.map(([id, label, Icon]) => <button key={id} onClick={() => navigate(id)} aria-current={page === id ? 'page' : undefined} className={`side-link ${page === id ? 'active' : ''}`}><Icon size={19} />{label}</button>)}</nav><div className="sidebar-bottom"><div className="school-mark"><span>المنصة التعليمية</span><strong>{SCHOOL}</strong></div><button className="side-link" onClick={() => setDark(!dark)}>{dark ? <Sun size={19} /> : <Moon size={19} />}{dark ? 'الوضع الفاتح' : 'الوضع الداكن'}</button><button className="side-link" onClick={() => navigate('account')}><Users size={19}/> تبديل الحساب</button><button className="side-link logout" onClick={signOut}><LogOut size={19} />إزالة الحساب الحالي من الجهاز</button></div></>;
  return <div className={`app cloud-app ${dark ? 'dark' : ''}`}><div className="workspace"><aside className="sidebar desktop-sidebar">{navigation}</aside>
    <div className="content-wrap"><header className="topbar"><div className="topbar-start"><MobileNavigation dark={dark} openInHistory={Boolean(route.drawer)} onOpen={() => open({ ...route, drawer: true })} onClose={() => close({ page })}>{navigation}</MobileNavigation><span className="topbar-title">{SCHOOL}</span></div><div className="topbar-end"><span className="demo-pill">حساب المدرسة</span><div className="avatar">{identity.name?.[0] || 'ح'}</div></div></header><main className="main-content">{!displayChannels.some(channel => channel.id === activeChannelId) && <div className="page-heading"><div><span className="overline">{role === 'admin' ? 'الإدارة' : role === 'teacher' ? 'الأستاذ' : role === 'representative' ? 'ممثل الشعبة' : 'الطالب'} / {title}</span><h2>{title}</h2></div></div>}{dataError && <div className="cloud-error" role="status">{dataError}<button type="button" className="text-button" onClick={refresh}>إعادة المحاولة</button></div>}{error && <div className="cloud-error" role="alert">{error}<button aria-label="إغلاق التنبيه" onClick={() => setError('')}><X size={17} /></button></div>}
      {page === 'home' && <>{<PushOptIn key={user.id} />}<div className="welcome-banner"><div><span className="welcome-kicker">مرحبًا، {identity.name}</span><h3>{role === 'admin' ? 'لوحة إدارة المدرسة' : role === 'teacher' ? 'موادك ومحاضراتك' : isRep ? 'قنواتك وتسجيل الحضور' : 'تابع موادك وقنواتك'}</h3><p>{role === 'admin' ? 'تابع الطلاب والأساتذة والقنوات والمحاضرات من حساب الإدارة.' : role === 'teacher' ? 'انشر الدروس والقنوات في المواد التي اعتمدتها الإدارة.' : isRep ? 'انضم للقنوات المطلوبة، وسجّل حضور طلاب شعبتك واعتمده.' : 'ابحث عن قناة أستاذك واطلع على المحاضرات المنشورة.'}</p><button onClick={() => navigate(role === 'admin' ? 'teachers' : role === 'teacher' ? 'lectures' : 'channels')}>{role === 'admin' ? 'إدارة الأساتذة' : role === 'teacher' ? 'محاضراتي' : 'قنوات المواد'}</button></div><div className="arch-motif" aria-hidden="true"><GraduationCap size={48} /></div></div>{role === 'teacher' && <p className="scope-note">المواد المعتمدة لك: {identity.subjects.join('، ') || 'لا توجد مادة مخصصة بعد'}</p>}<div className="cloud-shortcuts">{(role === 'admin' ? [['الأساتذة', 'teachers', Users], ['الطلاب', 'students', GraduationCap], ['القنوات', 'channels', MessagesSquare], ['المحاضرات', 'lectures', Headphones], ['الأسئلة والأجوبة', 'questions', FileText], ['الحضور والغياب','attendance',GraduationCap]] : isRep ? [['قنوات المواد','channels',MessagesSquare],['المحاضرات','lectures',Headphones],['تسجيل الحضور','attendance',GraduationCap], ['الأسئلة والأجوبة','questions',FileText]] : [['قنوات المواد', 'channels', MessagesSquare], ['المحاضرات', 'lectures', Headphones], ['الأسئلة والأجوبة', 'questions', FileText]]).map(([name, id, Icon]) => <button key={id} onClick={() => navigate(id)} className="channel-home-link"><Icon size={24} /><strong>{name}</strong></button>)}</div></>}
      {page === 'teachers' && role === 'admin' && <TeacherManagement invites={invites} onSave={data => attempt(() => saveInvite(data), 'حُفظت بيانات الأستاذ')} onDelete={email => attempt(() => deleteTeacher(email,email), 'حُذف حساب الأستاذ ودعوته')} />}
      {page === 'representatives' && role === 'admin' && <Representatives />}
      {page === 'account-names' && role === 'admin' && <AdminAccountProfiles onSaved={profileSaved} />}
      {page === 'students' && role === 'admin' && <AdminStudents channels={channels} onOpenAttendance={lessonId=>open({ page: 'attendance', attendanceLessonId: lessonId })} />}
      {page === 'attendance' && (role === 'admin' || isRep) && <Attendance representative={isRep} subjects={channels.map(x=>x.subject)} initialLessonId={requestedAttendanceLesson} />}
      {page === 'channels' && <Channels postsError={postsError} postsLoading={canReadPosts && !activePosts && !postsError} onRetryPosts={refreshPosts} teachersError={teachersError} role={role} userId={user.id} channelTeachers={channelTeachers} channels={displayChannels} lectures={lectures} joined={joined} allowedSubjects={isTeacher ? identity.subjects : undefined} activeChannelId={route.channelId ?? null} onOpenChannel={channelId => open({ page: 'channels', channelId })} onCloseChannel={() => close({ page: 'channels' })} viewingMembers={route.viewingMembers} addingMembers={route.addingMembers} onAddMembers={channelId => open({ page: 'channels', channelId, viewingMembers: true, addingMembers: true })} onCloseAddMembers={() => close({ page: 'channels', channelId: route.channelId, viewingMembers: true })} onOpenMembers={channelId => open({ page: 'channels', channelId, viewingMembers: true })} onCloseMembers={() => close({ page: 'channels', channelId: route.channelId })} onOpenLecture={lectureId => open({ page: 'lectures', lectureId })}
        onCreate={data => attempt(() => createChannel(user, data, identity.name), 'أُنشئت القناة')}
        onUpdate={(channel,data) => attempt(() => updateChannel(channel,data), 'حُفظت معلومات القناة')}
        onJoin={id => attempt(() => joinChannel(user.id, id), 'انضممت إلى القناة').catch(() => {})}
        onLeave={id => attempt(() => leaveChannel(user.id, id), 'غادرت القناة').catch(() => {})}
        onPost={(id, post) => attempt(() => createPost(user, id, post), 'نُشرت الرسالة')}
        onPoll={(id,poll) => attempt(() => createPoll(id,poll), 'نُشر الاستفتاء')}
        onVote={(postId,choice) => attempt(() => votePoll(postId,choice), 'تم تسجيل التصويت')}
        onDeletePost={async (id, postId) => { const post = (id === activeChannelId ? activePosts || [] : []).find(item => item.id === postId); if (post && await dialogs.confirm('حذف هذا المنشور؟', { action: 'حذف', danger: true })) attempt(() => removePost(id, post), 'حُذف المنشور').catch(() => {}); }}
        onDeleteChannel={async channel => { if (!await dialogs.confirm(`حذف قناة «${channel.name}» ومنشوراتها؟`, { action: 'حذف القناة', danger: true })) return false; await attempt(() => removeChannel(channel), 'حُذفت القناة'); return true; }} />}
      {page === 'lectures' && (selectedLecture ? <LectureView key={selectedLecture} lecture={lectures.find(item => item.id === selectedLecture) || selectedLecture} onBack={() => close({ page: 'lectures' })} onPlay={setPlayingLecture} /> : <section className="section-block cloud-lectures"><div className="section-head"><div><h3>{isTeacher ? 'محاضراتي' : 'المواد والمحاضرات'}</h3><p>عدد المحاضرات: {listed.length}</p></div>{canPublishLectures && <button className="primary-button" onClick={() => { if (!lecturePublishChannels.length) { say(role === 'admin' ? 'لا توجد قنوات منشأة بعد. اطلب من أحد الأساتذة إنشاء قناة أولاً.' : isRep ? 'انضم إلى قناة أولًا لتتمكّن من نشر المحاضرات فيها.' : 'أنشئ قناة أولاً، ثم اخترها عند نشر المحاضرة.'); return; } setEditingLecture(null); }}><Plus size={17} /> إضافة محاضرة</button>}</div>{canPublishLectures && editingLecture !== undefined && <LectureForm initial={editingLecture} channels={lecturePublishChannels} onCancel={() => setEditingLecture(undefined)} onSave={async data => { await attempt(() => saveLecture(user, data, editingLecture, identity.name), 'حُفظت المحاضرة'); setEditingLecture(undefined); }} />}{listed.length ? <div className="lecture-stack">{listed.map(item => <article className="lecture-row" key={item.id}><div className="round-icon mint"><BookOpen size={21} /></div><button className="lecture-main" onClick={() => open({ page: 'lectures', lectureId: item.id })}><strong>{item.title}</strong><span>{item.channelName ? `${item.channelName} · ` : ''}{item.subject} · {item.book} · {item.date}</span></button>{((isTeacher && item.ownerId === user.id) || (role === 'admin' && item.ownerId === user.id) || (isRep && joined.includes(item.channelId))) && <><button className="row-action" onClick={() => setEditingLecture(item)}>تعديل</button><button className="row-action danger-text" onClick={async () => { if (await dialogs.confirm('حذف هذه المحاضرة؟', { action: 'حذف', danger: true })) attempt(() => removeLecture(item), 'حُذفت المحاضرة').catch(() => {}); }} aria-label="حذف المحاضرة"><Trash2 size={16} /></button></>}</article>)}</div> : <p className="quiet-empty">لا توجد محاضرات منشورة بعد.</p>}</section>)}
      {page === 'questions' && <Questions role={role} userId={user.id} />}
      {page === 'notifications' && role === 'student' && <Notifications items={notifications} onRefresh={refresh} />}
      {page === 'account' && <section className="account-card">{<PushOptIn key={user.id} />}<span className="overline">حساب المدرسة</span><h3>{identity.name}</h3><p>{role === 'admin' ? 'مدير المدرسة' : role === 'teacher' ? 'أستاذ معتمد' : isRep ? 'ممثل شعبة' : 'طالب'}</p>{user.email && <p dir="ltr">{user.email}</p>}{role === 'student' && <StudentProfileSettings key={user.id} account={identity} onSaved={profileSaved} />}{(role === 'student' || isRep) && <AttendanceHistory />}{isTeacher && <p className="account-notice">المواد المعتمدة: {identity.subjects.join('، ')}</p>}{accountMenu}<button className="secondary-button" onClick={signOut}>إزالة الحساب الحالي من الجهاز</button>{role !== 'admin' && role !== 'representative' && <div className="account-delete"><h4>حذف الحساب نهائيًا</h4><p>{isTeacher ? 'سيُحذف حسابك وقنواتك ومنشوراتها ومحاضراتك وملفاتها ورمز دعوتك.' : 'سيُحذف حسابك وعضوياتك في القنوات وإشعاراتك.'} لا يمكن التراجع عن الحذف.</p>{!deletingAccount ? <button type="button" className="account-delete-button" onClick={() => setDeletingAccount(true)}>حذف حسابي</button> : <form onSubmit={removeMyAccount}><label htmlFor="delete-account-password">أدخل كلمة المرور للتأكيد</label><input id="delete-account-password" type="password" autoComplete="current-password" value={deletePassword} onChange={event=>setDeletePassword(event.target.value)} required /><div className="account-delete-actions"><button type="button" className="secondary-button" onClick={() => {setDeletingAccount(false);setDeletePassword('');}}>إلغاء</button><button className="account-delete-button" disabled={deleteBusy}>{deleteBusy ? 'جارٍ الحذف…' : 'تأكيد الحذف النهائي'}</button></div></form>}</div>}</section>}
      <footer className="site-footer">{SCHOOL}</footer></main></div></div><nav className="mobile-bottom-nav" aria-label="التنقل السريع">{mobileTabs.map(([id, label, Icon]) => <button type="button" key={id} onClick={() => navigate(id)} aria-current={page === id ? 'page' : undefined} className={`mobile-bottom-link ${page === id ? 'active' : ''}`}><span className="mobile-bottom-icon"><Icon size={21} strokeWidth={page === id ? 2.5 : 1.9} />{id === 'notifications' && unread > 0 && <span className="mobile-unread-dot" aria-label={`عدد الإشعارات غير المقروءة: ${unread}`} />}</span><span className="mobile-bottom-label">{label.replace(/ \(.*\)/, '')}</span></button>)}</nav>{playingLecture && <LecturePlayer key={playingLecture.id} lecture={playingLecture} onClose={() => setPlayingLecture(null)} />}{toast && <div role="status" className="toast">{toast}</div>}</div>;
}

function Brand() { return <div className="brand"><div className="brand-icon"><BookOpen size={22} /></div><div><strong>مدرسة الشيخ محمد حسين</strong><span>الكاظمي</span></div></div>; }

function TeacherManagement({ invites, onSave, onDelete }) {
  const dialogs = useSchoolDialogs();
  const [editing, setEditing] = useMotionState(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [subjects, setSubjects] = useState('');
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState(null);
  async function issueRecovery(item) {
    setBusy(true);
    setRecovery(null);
    try {
      const { code } = await json('/admin/teacher-recovery', 'POST', { email: item.email });
      setRecovery({ email: item.email, code });
    } catch (cause) {
      setRecovery({ error: cause.message });
    } finally {
      setBusy(false);
    }
  }
  const [issuedCode, setIssuedCode] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const open = item => { setEditing(item ? (item.email || '') : null); setEmail(item?.email || ''); setName(item?.name || ''); setSubjects(item?.subjects?.join('، ') || ''); setActive(item?.active ?? true); setInviteCode(''); setError(''); };
  const submit = async e => { e.preventDefault(); setBusy(true); setError(''); try { const result = await onSave({ email, name, subjects: subjects.split(/[,،\n]/).map(s => s.trim()).filter(Boolean), active, inviteCode }); setIssuedCode(result?.inviteCode || ''); open(null); } catch (cause) { setError(cause.message); } finally { setBusy(false); } };
  const remove = async item => { if(await dialogs.prompt(`لحذف الأستاذ «${item.name}» وحسابه وقنواته ومحاضراته نهائيًا، اكتب بريده كما هو:\n${item.email}`, { label: 'بريد الأستاذ', action: 'حذف الأستاذ', danger: true })!==item.email)return;setBusy(true);setError('');try{await onDelete(item.email);setEditing(null);setIssuedCode('');}catch(cause){setError(cause.message);}finally{setBusy(false);} };
  return <div className="cloud-admin"><section className="section-block"><div className="section-head"><div><h3>الأساتذة المعتمدون</h3><p>يستطيع الأستاذ التسجيل ببريده بعد إضافته هنا.</p></div><button className="primary-button" onClick={() => { setIssuedCode(''); open({}); }}><Plus size={17} /> إضافة أستاذ</button></div>{invites.length ? <div className="lecture-stack">{invites.map(item => <article className="lecture-row" key={item.email}><div className="round-icon mint"><Users size={20} /></div><div className="lecture-main"><strong>{item.name} {item.active ? '' : '· موقوف'}</strong><span dir="ltr">{item.email}</span><small>{item.subjects?.join('، ')}</small></div>{item.active && <button type="button" className="row-action" disabled={busy} onClick={() => issueRecovery(item)}>رمز استعادة</button>}<button className="row-action" onClick={() => { setIssuedCode(''); open(item); }}>تعديل</button><button type="button" className="row-action danger-text" disabled={busy} onClick={() => remove(item)} aria-label={`حذف الأستاذ ${item.name}`}><Trash2 size={16} /> حذف</button></article>)}</div> : <p className="quiet-empty">لم تُضف أي أستاذ بعد.</p>}{recovery?.error && <p role="alert" className="form-error">{recovery.error}</p>}
    {recovery?.code && <div className="account-notice" role="status">
      رمز الاستعادة لحساب <bdi>{recovery.email}</bdi> <code dir="ltr">{recovery.code}</code>.
      أرسله إلى الأستاذ بصورة خاصة. يُستخدم مرة واحدة خلال ٣٠ دقيقة.
      <button type="button" className="text-button" onClick={() => setRecovery(null)}>إخفاء الرمز</button>
    </div>}{issuedCode && <div className="account-notice" role="status">رمز دعوة الأستاذ الجديد: <code dir="ltr">{issuedCode}</code> — انسخه الآن وأعطه للأستاذ بصورة خاصة؛ لن يظهر مجددًا.</div>}</section>
    {editing !== null && <section className="section-block cloud-invite-form"><div className="section-head"><h3>{editing ? 'تعديل صلاحيات الأستاذ' : 'إضافة أستاذ'}</h3><button className="icon-button" onClick={() => setEditing(null)} aria-label="إغلاق"><X /></button></div><form onSubmit={submit}><label>اسم الأستاذ<input value={name} onChange={e => setName(e.target.value)} maxLength="70" required /></label><label>بريد الأستاذ<input value={email} onChange={e => setEmail(e.target.value)} dir="ltr" type="email" required readOnly={Boolean(editing)} /></label><label>المواد المعتمدة <small>افصل بينها بفاصلة</small><textarea value={subjects} onChange={e => setSubjects(e.target.value)} placeholder="الفقه، الأصول" required /></label><label>رمز دعوة الأستاذ <small>اكتب رمزًا من ١٢ حرفًا إنجليزيًا أو رقمًا على الأقل، أو اتركه فارغًا لإنشاء رمز تلقائي.</small><input dir="ltr" value={inviteCode} onChange={e => setInviteCode(e.target.value)} minLength="12" maxLength="64" pattern="[A-Za-z0-9_-]{12,64}" autoComplete="off" placeholder="اختياري" /></label><label className="cloud-check"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> الحساب فعّال</label>{error && <p role="alert" className="form-error">{error}</p>}<div className="modal-actions"><button className="secondary-button" type="button" onClick={() => setEditing(null)}>إلغاء</button><button className="primary-button" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ الأستاذ'}</button></div></form><p className="form-note">أعطِ الأستاذ بريده ورمز الدعوة بصورة خاصة؛ يختار كلمة مروره بنفسه.</p></section>}
  </div>;
}

function LectureForm({ initial, channels, onSave, onCancel }) {
  const [title, setTitle] = useState(initial?.title || '');
  // Existing lectures without a channel stay editable, but must be assigned before saving.
  const [channelId, setChannelId] = useState(initial?.channelId || '');
  const [book, setBook] = useState(initial?.book || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [audio, setAudio] = useState(null);
  const [pdf, setPdf] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selectedChannel = channels.find(item => item.id === channelId);
  function changeChannel(value) {
    setChannelId(value);
    const channel = channels.find(item => item.id === value);
    if (channel) setBook(channel.book || '');
  }
  async function submit(e) {
    e.preventDefault(); setError('');
    if (!channelId || !selectedChannel) { setError('اختر القناة التي ستُنشر فيها المحاضرة.'); return; }
    if(audio?.size>100*1024*1024){setError('التسجيل الصوتي يجب ألا يتجاوز ١٠٠ ميغابايت.');return;}
    if(pdf?.size>25*1024*1024){setError('ملف PDF يجب ألا يتجاوز ٢٥ ميغابايت.');return;}
    setBusy(true);
    try { await onSave({ title, channelId, book, description, audio, pdf }); }
    catch (cause) { setError(cause.message || 'تعذر حفظ المحاضرة.'); }
    finally { setBusy(false); }
  }
  return <form className="cloud-lecture-form" onSubmit={submit}>
    <label>عنوان المحاضرة<input value={title} onChange={e => setTitle(e.target.value)} required maxLength="100" /></label>
    <label>القناة التي ستُنشر فيها<SchoolSelect aria-label="القناة" value={channelId} onChange={e => changeChannel(e.target.value)} required>
      <option value="">اختر قناة…</option>{channels.map(item => <option key={item.id} value={item.id}>{item.name} — {item.subject}</option>)}
    </SchoolSelect></label>
    {selectedChannel && <p className="scope-note">ستظهر هذه المحاضرة لطلاب قناة «{selectedChannel.name}» المنضمّين إليها فقط. المادة: {selectedChannel.subject}.</p>}
    {!channels.length && <p className="form-note">لا توجد قناة متاحة للنشر حالياً.</p>}
    <label>الكتاب<input value={book} onChange={e => setBook(e.target.value)} required maxLength="100" /></label>
    <label>وصف مختصر<textarea value={description} onChange={e => setDescription(e.target.value)} maxLength="500" /></label>
    <div className="cloud-files"><label>تسجيل صوتي (حتى ١٠٠ ميغابايت) <input type="file" accept="audio/*" onChange={e => setAudio(e.target.files[0] || null)} /></label><label>ملف PDF <input type="file" accept="application/pdf" onChange={e => setPdf(e.target.files[0] || null)} /></label></div>
    {error && <p role="alert" className="form-error">{error}</p>}
    <div className="modal-actions"><button type="button" className="secondary-button" onClick={onCancel}>إلغاء</button><button className="primary-button" disabled={busy || !channels.length}>{busy ? 'جارٍ الحفظ…' : 'حفظ المحاضرة'}</button></div>
  </form>;
}

function LectureView({ lecture, onBack, onPlay }) {
  const studyState = useLectureStudy(lecture.audioUrl ? lecture.id : null);
  const open = seconds => onPlay({ ...lecture, chapters: studyState.study?.content?.chapters || [], jump: seconds == null ? null : { seconds } });
  return <section className="section-block cloud-lecture-view"><button className="back-button" onClick={onBack}><ArrowRight size={18} /> المحاضرات</button><span className="overline">{lecture.subject} · {lecture.book}</span><h2>{lecture.title}</h2><p>{lecture.description}</p><span className="scope-note">{lecture.teacherName} · {lecture.channelName ? `قناة ${lecture.channelName} · ` : ''}{lecture.date || formatDate(lecture.createdAt)}</span>{lecture.audioUrl && <button className="primary-button" onClick={() => open()}><Headphones size={18} /> فتح المشغّل الصوتي</button>}{lecture.audioUrl && <LectureStudy id={lecture.id} {...studyState} onSeek={open} />}{lecture.pdfUrl && <a className="outline-button" href={lecture.pdfUrl} target="_blank" rel="noreferrer"><FileText size={18} /> عرض ملف PDF</a>}{!lecture.audioUrl && !lecture.pdfUrl && <p className="quiet-empty">لم تُرفق ملفات بهذه المحاضرة.</p>}</section>;
}
