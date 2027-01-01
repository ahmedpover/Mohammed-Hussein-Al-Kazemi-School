import PagedList from './PagedList.jsx';
import { useSchoolDialogs } from './SchoolDialogs.jsx';
import { useMotionState } from './motion.js';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, CalendarDays, Bell, Search, Users, Trash2, Plus, FolderPlus, GraduationCap, UserPlus, X, ChevronLeft, UserRound, FolderOpen } from 'lucide-react';
import { api, date } from './api.js';
import StudentChannels from './StudentChannels.jsx';
import AttendanceHistory from './AttendanceHistory.jsx';
import { loadStudents, loadStudent, sendStudentNotification, deleteStudent, loadStudentGroups, createStudentGroup, loadGroupStudents, addStudentsToGroup, removeStudentFromGroup, deleteStudentGroup } from './cloudData.js';
import './admin.css';

function StudentRegistry({ students, absenceStats, onOpen, showGroup }) {
  return <PagedList size={5} className="lecture-stack">{students.map(student => (
    <article className="lecture-row" key={student.id}>
      <div className="round-icon mint"><Users size={18}/></div>
      <div className="lecture-main">
        <div className="registry-student-name">
          <strong>{student.name} {student.role === 'representative' && <span className="overline">(ممثل الشعبة)</span>}</strong>
          {showGroup && <span className="registry-student-group">{student.groupName || 'بلا شعبة'}</span>}
        </div>
        {student.role !== 'representative' && student.email && <span dir="ltr">{student.email}</span>}
        <small>غياب: {absenceStats[student.id]?.absences || 0} · تأخير: {absenceStats[student.id]?.delays || 0} · المواد: {student.subjects?.join('، ') || 'لم يسجّل مادة'}</small>
      </div>
      <button className="row-action" onClick={event => onOpen(student, event.currentTarget)}>فتح الحساب</button>
    </article>
  ))}</PagedList>;
}

export default function AdminStudents({onOpenAttendance, channels}) {
  const dialogs = useSchoolDialogs();
 const [students,setStudents]=useState([]),[groups,setGroups]=useState([]),[selected,setSelected]=useMotionState(null),[activeGroup,setActiveGroup]=useState(null),[adding,setAdding]=useState(false),[checked,setChecked]=useState([]),[message,setMessage]=useState(''),[search,setSearch]=useState(''),[groupSearch,setGroupSearch]=useState(''),[newGroup,setNewGroup]=useState(''),[showCreate,setShowCreate]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const lastStudentButton = useRef(null);
 const [absenceStats,setAbsenceStats]=useState({});
 const [memberSearch,setMemberSearch]=useState('');
 const [showUnassigned,setShowUnassigned]=useState(false);
 const refresh=async()=>{const [all,allGroups,attendance]=await Promise.all([loadStudents(),loadStudentGroups(),api('/attendance/students')]);setStudents(all);setGroups(allGroups);setAbsenceStats(Object.fromEntries(attendance.map(s=>[s.id,s])));};
 useEffect(()=>{refresh().catch(e=>setError(e.message));},[]);
 async function open(student, button){lastStudentButton.current = button;setError('');setNotice('');try{const result=await loadStudent(student.id);setSelected(result);setMessage('');}catch(e){setError(e.message);}}
 async function send(e){e.preventDefault();setBusy(true);setError('');try{await sendStudentNotification(selected.id,message);setMessage('');setNotice('وصل الإشعار إلى حساب الطالب.');}catch(cause){setError(cause.message);}finally{setBusy(false);}}
 async function remove(){if(await dialogs.prompt(`لحذف حساب الطالب «${selected.name}» نهائيًا، اكتب اسمه كما هو:\n${selected.name}`, { label: 'اسم الطالب', action: 'حذف الحساب', danger: true })!==selected.name)return;setBusy(true);setError('');try{await deleteStudent(selected.id,selected.name);setSelected(null);await refresh();setNotice('حُذف حساب الطالب وبياناته.');if(activeGroup)await openGroup(activeGroup);}catch(cause){setError(cause.message);}finally{setBusy(false);}}
 async function openGroup(group){setMemberSearch('');setError('');setNotice('');setAdding(false);setChecked([]);try{const result=await loadGroupStudents(group.id);setActiveGroup({...result.group,studentCount:result.students.length});setGroupMembers(result.students);}catch(e){setError(e.message);}}
 const [groupMembers,setGroupMembers]=useState([]);
 async function reloadGroup(){if(!activeGroup)return;const [result]=await Promise.all([loadGroupStudents(activeGroup.id),refresh()]);setGroupMembers(result.students);setActiveGroup({...result.group,studentCount:result.students.length});}
 async function startAdding(){setError('');setChecked([]);setGroupSearch('');try{setStudents(await loadStudents());setAdding(true);}catch(e){setError(e.message);}}
 async function createGroup(e){e.preventDefault();setBusy(true);setError('');try{await createStudentGroup(newGroup);setNewGroup('');setShowCreate(false);await refresh();setNotice('تم إنشاء مجموعة الطلاب.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function addSelected(){setBusy(true);setError('');try{await addStudentsToGroup(activeGroup.id,checked);await reloadGroup();setChecked([]);setAdding(false);setNotice(`تمت إضافة الطلاب المحددين إلى ${activeGroup.name}.`);}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function removeFromGroup(student){if(!await dialogs.confirm(`إزالة ${student.name} من مجموعة ${activeGroup.name}؟`, { action: 'إزالة', danger: true }))return;setBusy(true);try{await removeStudentFromGroup(activeGroup.id,student.id);await reloadGroup();setNotice('تمت إزالة الطالب من المجموعة.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function deleteGroup(group){if(!await dialogs.confirm(`حذف مجموعة «${group.name}»؟ سيعود طلابها إلى قائمة غير المصنفين، ولن تُحذف حساباتهم.`, { action: 'حذف المجموعة', danger: true }))return;setBusy(true);try{await deleteStudentGroup(group.id);if(activeGroup?.id===group.id)setActiveGroup(null);await refresh();setNotice('تم حذف المجموعة، وحُفظت حسابات الطلاب.');}catch(e){setError(e.message);}finally{setBusy(false);}}
 useEffect(() => {
   if (selected) window.scrollTo(0, 0);
   else if (lastStudentButton.current?.isConnected) {
     lastStudentButton.current.focus({ preventScroll: true });
     lastStudentButton.current.scrollIntoView({ block: 'center' });
     lastStudentButton.current = null;
   } else if (activeGroup) window.scrollTo(0, 0);
 }, [selected?.id, activeGroup?.id]);
 const filtered=students.filter(student=>`${student.name} ${student.email||''}`.toLowerCase().includes(search.trim().toLowerCase()));
 const unassignedStudents=students.filter(student=>student.role==='student'&&!student.groupName);
 const visibleGroupMembers=groupMembers.filter(student=>student.name.includes(memberSearch.trim()));
 const visibleCandidates = students.filter(student => student.role === 'student' && student.groupId !== activeGroup?.id &&
   [student.name, student.email, student.groupName].some(value => value?.toLowerCase().includes(groupSearch.trim().toLowerCase())));
 const allCandidatesSelected = visibleCandidates.length > 0 && visibleCandidates.every(student => checked.includes(student.id));
 function toggleCandidates() {
   const ids = new Set(visibleCandidates.map(student => student.id));
   setChecked(previous => allCandidatesSelected ? previous.filter(id => !ids.has(id)) : [...new Set([...previous, ...ids])]);
 }
 return <div className="admin-students">
  {error&&<p className="cloud-error" role="alert">{error}</p>}{notice&&<p className="admin-success" role="status">{notice}</p>}
  {selected && <><button className="back-button" onClick={()=>{setSelected(null);setNotice('');}}><ArrowRight size={18}/> {activeGroup?`العودة إلى ${activeGroup.name}`:'مجموعات الطلاب'}</button>
    <section className="section-block student-sheet" key={selected.id}
      onToggleCapture={event => {
        if (event.target.open) event.target.scrollIntoView({ block: 'nearest' });
      }}>
      <header>
        <UserRound size={22}/>
        <div><h3>{selected.name}</h3>
          <strong>{selected.groupName || 'بلا شعبة'}</strong>
          {selected.role !== 'representative' && selected.email && <p dir="ltr">{selected.email}</p>}
          <p>تاريخ التسجيل: {date(selected.createdAt)}</p>
        </div>
      </header>
      <details name="student-sheet">
        <summary><BookOpen/>قنوات الطالب ({selected.channels.length})<ChevronLeft/></summary>
        <StudentChannels key={selected.id} student={selected} channels={channels} disabled={busy} onChange={updated => {
    const studentId = selected.id;
    setSelected(current => current?.id === studentId ? {...current, channels: updated} : current);
    const subjects = [...new Set(updated.map(channel => channel.subject))].sort((a, b) => a.localeCompare(b, 'ar'));
    setStudents(current => current.map(student => student.id === studentId ? {
      ...student, channelCount: updated.length, subjects,
    } : student));
    setGroupMembers(current => current.map(student => student.id === studentId ? { ...student, subjects } : student));
  }}/>
      </details>
      <details name="student-sheet">
        <summary><CalendarDays/>الحضور والغياب<ChevronLeft/></summary>
        <AttendanceHistory studentId={selected.id} onEditLesson={onOpenAttendance}/>
      </details>
      <details name="student-sheet">
        <summary><Bell/>إرسال إشعار خاص<ChevronLeft/></summary>
        <form className="admin-message-form" onSubmit={send}><label>نص الإشعار<textarea value={message} onChange={e=>setMessage(e.target.value)} maxLength="1000" required rows="4" placeholder="مثال: تنبيه بشأن الحضور"/></label><button className="primary-button" disabled={busy||!message.trim()}>إرسال الإشعار</button></form>
      </details>
      {selected.role!=='representative' && <details name="student-sheet" className="sheet-danger">
        <summary><Trash2/>حذف الحساب<ChevronLeft/></summary>
        <p>سيُحذف الحساب، وتُحذف عضوياته وإشعاراته نهائيًا.</p><button type="button" className="account-delete-button" disabled={busy} onClick={remove}><Trash2 size={16}/> حذف الحساب</button>
      </details>}
    </section></>}
  <div className="student-lists" hidden={Boolean(selected)}>
  {activeGroup?<><button className="back-button" onClick={()=>{setActiveGroup(null);setAdding(false);setNotice('');setError('');}}><ArrowRight size={18}/> مجموعات الطلاب</button><section className="section-block"><div className="section-head"><div><span className="overline">مجموعة الطلاب</span><h3>{activeGroup.name}</h3><p>عدد طلاب المجموعة: {groupMembers.length}</p></div><div className="round-icon mint"><GraduationCap size={22}/></div></div>{!adding?<><div className="group-actions"><button className="primary-button" onClick={startAdding}><UserPlus size={17}/> إضافة طلاب</button><button className="account-delete-button" onClick={()=>deleteGroup(activeGroup)} disabled={busy}><Trash2 size={16}/> حذف المجموعة</button></div>{groupMembers.length>0&&<label className="admin-search"><Search size={18}/><input type="search" aria-label="البحث عن طالب في المجموعة" value={memberSearch} onChange={e=>setMemberSearch(e.target.value)} placeholder="ابحث باسم الطالب في المجموعة"/></label>}
  {visibleGroupMembers.length?<PagedList key={memberSearch} size={5} className="lecture-stack">{visibleGroupMembers.map(student=><article className="lecture-row" key={student.id}><div className="round-icon mint"><UserRound size={18}/></div><div className="lecture-main"><strong>{student.name} {student.role==='representative'&&<span className="overline">(ممثل الشعبة)</span>}</strong>{student.role !== 'representative' && student.email && <span dir="ltr">{student.email}</span>}<small>غياب: {absenceStats[student.id]?.absences||0} · تأخير: {absenceStats[student.id]?.delays||0}</small><small>المواد: {student.subjects?.join('، ') || 'لم ينضمّ إلى أي مادة'}</small></div><button className="row-action" onClick={event=>open(student,event.currentTarget)}>فتح الحساب</button><button className="icon-action" title="إزالة من المجموعة" aria-label={`إزالة ${student.name} من المجموعة`} disabled={student.role==='representative'} onClick={()=>removeFromGroup(student)}><X size={17}/></button></article>)}</PagedList>:groupMembers.length?<p className="quiet-empty">لا يوجد طلاب يطابقون البحث.</p>:<div className="group-empty"><FolderOpen size={32}/><strong>هذه المجموعة فارغة</strong><p>اضغط على «إضافة طلاب» لاختيار الطلاب.</p></div>}</>:<><div className="section-head add-students-head"><div><h3>إضافة طلاب إلى المجموعة</h3><p>تظهر هنا حسابات الطلاب خارج هذه المجموعة. إذا اخترت طالبًا من مجموعة أخرى، سينتقل إلى هذه المجموعة.</p></div><button className="icon-action" onClick={()=>setAdding(false)} aria-label="إغلاق"><X size={19}/></button></div><label className="admin-search"><Search size={18}/><input value={groupSearch} onChange={e=>setGroupSearch(e.target.value)} placeholder="ابحث بالاسم أو البريد أو الشعبة"/></label>{visibleCandidates.length?<><div className="group-select-tools"><button type="button" className="text-action" onClick={toggleCandidates}>{allCandidatesSelected?'إلغاء تحديد النتائج':'تحديد جميع النتائج'}</button><span>تم تحديد {checked.length}</span></div><PagedList key={groupSearch} size={6} className="lecture-stack">{visibleCandidates.map(student=><label className={`lecture-row selectable-student ${checked.includes(student.id)?'is-checked':''}`} key={student.id}><input type="checkbox" checked={checked.includes(student.id)} onChange={e=>setChecked(old=>e.target.checked?[...old,student.id]:old.filter(id=>id!==student.id))}/><div className="round-icon mint"><UserRound size={18}/></div><div className="lecture-main"><strong>{student.name} {student.role==='representative'&&<span className="overline">(ممثل الشعبة)</span>}</strong>{student.role !== 'representative' && student.email && <span dir="ltr">{student.email}</span>}<small>{student.groupName || 'بلا شعبة'}</small><small>غياب: {absenceStats[student.id]?.absences||0} · تأخير: {absenceStats[student.id]?.delays||0}</small></div></label>)}</PagedList><div className="sticky-add-footer"><button className="secondary-button" onClick={()=>setAdding(false)}>إلغاء</button><button className="primary-button" disabled={!checked.length||busy} onClick={addSelected}><UserPlus size={17}/> إضافة الطلاب المحدّدين ({checked.length})</button></div></>:<p className="quiet-empty">لا يوجد طلاب متاحون يطابقون البحث.</p>}</>}</section></>
  :<><section className="section-block"><div className="section-head"><div><h3>مجموعات الطلاب</h3><p>نظّم الطلاب في مجموعات لتسهيل إدارتهم.</p></div><Users size={22}/></div><div className="group-toolbar"><span className="scope-note">المجموعات: {groups.length} · حسابات الطلاب: {students.length}</span><button className="primary-button" onClick={()=>setShowCreate(v=>!v)}><FolderPlus size={17}/> إضافة مجموعة</button></div>{showCreate&&<form className="create-group-form" onSubmit={createGroup}><label>اسم المجموعة<input value={newGroup} onChange={e=>setNewGroup(e.target.value)} maxLength="80" required autoFocus placeholder="مثال: الشعبة أ"/></label><div><button className="secondary-button" type="button" onClick={()=>{setShowCreate(false);setNewGroup('');}}>إلغاء</button><button className="primary-button" disabled={busy||!newGroup.trim()}>إنشاء المجموعة</button></div></form>}{groups.length?<div className="student-group-grid">{groups.map(group=><article className="student-group-card" key={group.id}><button className="student-group-open" onClick={()=>openGroup(group)}><div className="group-card-icon"><GraduationCap size={23}/></div><strong>{group.name}</strong><span>عدد الطلاب: {group.studentCount}</span><div className="group-card-bottom"><span>عرض الطلاب</span><ChevronLeft size={17}/></div></button></article>)}</div>:<div className="group-empty"><FolderPlus size={32}/><strong>لم تُنشأ أي مجموعة بعد</strong><p>أنشئ مجموعة، مثل «الشعبة أ»، ثم أضف الطلاب إليها.</p></div>}<button type="button" className="unassigned-summary" aria-expanded={showUnassigned} aria-controls="unassigned-students" onClick={()=>setShowUnassigned(open=>!open)}>
    <span className="unassigned-summary-copy"><strong>الطلاب غير المصنّفين</strong><span>حسابات الطلاب التي لم تُضف إلى أي مجموعة.</span></span>
    <span className="unassigned-count">{unassignedStudents.length}</span>
    <ChevronLeft className="unassigned-chevron" size={17} aria-hidden="true"/>
  </button>
  <div id="unassigned-students" hidden={!showUnassigned}>
    {showUnassigned&&(unassignedStudents.length
      ? <StudentRegistry students={unassignedStudents} absenceStats={absenceStats} onOpen={open}/>
      : <p className="quiet-empty">لا يوجد طلاب غير مصنّفين حاليًا.</p>)}
  </div>
  <details className="all-students-fallback"><summary>عرض سجل الطلاب الكامل</summary>
    <label className="admin-search"><Search size={18}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث بالاسم أو البريد الإلكتروني"/></label>
    {filtered.length?<StudentRegistry key={search} students={filtered} absenceStats={absenceStats} onOpen={open} showGroup/>:<p className="quiet-empty">لا توجد حسابات تطابق البحث.</p>}
  </details></section></>}
  </div>
 </div>;
}
