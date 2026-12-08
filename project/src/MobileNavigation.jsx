import React, { useRef } from 'react';
import { Menu, X } from 'lucide-react';

export default function MobileNavigation({ children, dark, openInHistory, onOpen, onClose }) {
  const dialog = useRef(null);
  const previousOverflow = useRef('');
  const managed = openInHistory !== undefined;
  const close = () => {
    if (managed) onClose();
    else dialog.current?.close();
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  const show = () => {
    const node = dialog.current;
    if (!node || node.open) return;
    previousOverflow.current = document.body.style.overflow;
    node.showModal();
    document.body.style.overflow = 'hidden';
  };

  React.useEffect(() => {
    if (!managed) return;
    if (openInHistory) show();
    else dialog.current?.close();
  }, [managed, openInHistory]);

  React.useEffect(() => {
    const node = dialog.current;
    const media = window.matchMedia('(max-width: 800px)');
    const resize = () => { if (!media.matches && node?.open) closeRef.current(); };
    media.addEventListener('change', resize);
    return () => {
      media.removeEventListener('change', resize);
      if (node?.open) document.body.style.overflow = previousOverflow.current;
    };
  }, []);
  return <>
    <button type="button" className="icon-button mobile-menu-toggle" aria-label="فتح قائمة الصفحات" aria-haspopup="dialog" aria-controls="mobile-navigation" onClick={managed ? onOpen : show}><Menu size={24} /></button>
    <dialog id="mobile-navigation" ref={dialog} className={`mobile-navigation ${dark ? 'dark' : ''}`} aria-label="قائمة الصفحات" onCancel={event => { if (managed) { event.preventDefault(); close(); } }} onClose={() => { document.body.style.overflow = previousOverflow.current; }} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="sidebar mobile-sidebar" onClick={event => { if(!managed && event.target.closest('.side-nav button, .logout')) close(); }}>
        <button type="button" autoFocus className="icon-button mobile-menu-close" aria-label="إغلاق القائمة" onClick={close}><X size={23} /></button>
        {children}
      </div>
    </dialog>
  </>;
}
