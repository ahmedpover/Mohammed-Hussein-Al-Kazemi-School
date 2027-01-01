import React from 'react';
import { ArrowLeft, ChevronLeft, Headphones } from 'lucide-react';
import './study-home.css';

const actions = {
  student: ['قنوات المواد', 'استكشف قنوات أساتذتك', 'channels'],
  representative: ['تسجيل الحضور', 'سجلّ حضور الشعبة', 'attendance'],
  teacher: ['محاضراتي', 'إدارة المحاضرات', 'lectures'],
  admin: ['سجل الطلاب', 'إدارة شؤون الطلاب', 'students'],
};

export default function StudyHome({ identity, tabs, lectures, navigate, onLecture }) {
  const { role, name, subjects } = identity;
  const [action, heading, destination] = actions[role];
  const recent = [...lectures].sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 4);
  const featured = role === 'student' && recent[0];
  const others = featured ? recent.slice(1) : recent.slice(0, 3);
  const shortcuts = tabs.filter(([id]) => !['home','account','notifications','account-names'].includes(id));
  const notifications = tabs.find(([id]) => id === 'notifications');
  return <div className="study-home">
    <div className="study-greeting">
      <h2>مرحبًا، {name}</h2>
      {notifications && <button onClick={() => navigate('notifications')} aria-label={notifications[1]}>
        {React.createElement(notifications[2], {size:20})}
        {notifications[1].includes('(') && <i />}
      </button>}
    </div>
    <section className="study-feature">
      <small>{featured ? ['أحدث محاضرة', featured.subject].filter(Boolean).join(' · ') : 'مدرسة الشيخ محمد حسين الكاظمي'}</small>
      <h3>{featured ? featured.title : heading}</h3>
      {featured && <p>{featured.book}</p>}
      {role === 'teacher' && <p>المواد المعتمدة لك حسب سجل الإدارة<br/>{subjects?.join('، ') || 'لا توجد مادة مخصصة بعد'}</p>}
      <button onClick={() => featured ? onLecture(featured.id) : navigate(destination)}>
        {featured ? 'فتح المحاضرة' : action}<ArrowLeft size={17}/>
      </button>
    </section>
    <div className="study-links">
      {shortcuts.map(([id,label,Icon]) => <button key={id} onClick={() => navigate(id)}>
        <Icon size={22}/>{label}
      </button>)}
    </div>
    {!!others.length && <section>
      <div className="study-heading"><h3>{featured ? 'محاضرات سابقة' : 'أحدث المحاضرات'}</h3>
        <button onClick={() => navigate('lectures')}>عرض الكل <ArrowLeft size={15}/></button>
      </div>
      {others.map(item => <button className="study-row" key={item.id} onClick={() => onLecture(item.id)}>
        <Headphones size={20}/><span><strong>{item.title}</strong>
          <small>{[item.subject,item.book,item.date].filter(Boolean).join(' · ')}</small></span><ChevronLeft size={17}/>
      </button>)}
    </section>}
  </div>;
}
