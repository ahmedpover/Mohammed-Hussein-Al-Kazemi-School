import React, { createContext, useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import './school-select.css';

const DialogContext = createContext(null);

export function useSchoolDialogs() {
  return useContext(DialogContext);
}

export function SchoolDialogs({ children }) {
  const [request, setRequest] = useState(null);
  const pending = useRef(null);
  const sequence = useRef(0);

  function ask(kind, message, options) {
    if (pending.current) return Promise.resolve(kind === 'prompt' ? null : false);
    return new Promise(resolve => {
      const opener = document.activeElement;
      const next = { kind, message, resolve, opener, id: ++sequence.current, ...options };
      pending.current = next;
      setRequest(next);
    });
  }

  function finish(result) {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    setRequest(null);
    current.resolve(result);
    requestAnimationFrame(() => {
      if (!pending.current && current.opener?.isConnected) current.opener.focus({ preventScroll: true });
    });
  }

  const dialogs = {
    confirm: (message, options) => ask('confirm', message, options),
    prompt: (message, options) => ask('prompt', message, options),
    alert: (message, options) => ask('alert', message, options),
  };

  return <DialogContext.Provider value={dialogs}>
    {children}
    {request && createPortal(<SchoolMessage key={request.id} request={request} finish={finish} />,
      request.opener?.closest('.app') || document.querySelector('.app') || document.body)}
  </DialogContext.Provider>;
}

function SchoolMessage({ request, finish }) {
  const { kind, message, title, action, danger, label, initialValue = '' } = request;
  const [text, setText] = useState(initialValue);
  const dialog = useRef(null);
  const cancelButton = useRef(null);
  const input = useRef(null);
  const titleId = useId();
  const messageId = useId();
  function complete(result) {
    dialog.current.close();
    finish(result);
  }
  const dismiss = () => complete(kind === 'prompt' ? null : false);

  useLayoutEffect(() => {
    dialog.current.showModal();
    (input.current || cancelButton.current)?.focus();
  }, []);

  return <dialog ref={dialog} className="school-dialog school-message"
    aria-labelledby={titleId} aria-describedby={messageId}
    onCancel={event => { event.preventDefault(); dismiss(); }}>
    <form onSubmit={event => { event.preventDefault(); complete(kind === 'prompt' ? text : true); }}>
      <header className="school-dialog-header">
        <h3 id={titleId}>{title || (kind === 'confirm' ? 'تأكيد الإجراء' : kind === 'prompt' ? 'تأكيد البيانات' : 'تنبيه')}</h3>
        <button type="button" className="school-dialog-close" aria-label="إغلاق النافذة" onClick={dismiss}><X size={20} aria-hidden="true" /></button>
      </header>
      <div className="school-message-body">
        <p id={messageId}>{message}</p>
        {kind === 'prompt' && <label>
          {label || 'النص المطلوب'}
          <input ref={input} dir="auto" value={text} onChange={event => setText(event.target.value)} autoComplete="off" />
        </label>}
      </div>
      <div className="school-message-actions">
        {kind !== 'alert' && <button type="button" ref={cancelButton} className="secondary-button" onClick={dismiss}>إلغاء</button>}
        <button type="submit" ref={kind === 'alert' ? cancelButton : undefined} className={danger ? 'primary-button school-message-danger' : 'primary-button'}>
          {action || (kind === 'alert' ? 'حسنًا' : 'تأكيد')}
        </button>
      </div>
    </form>
  </dialog>;
}
