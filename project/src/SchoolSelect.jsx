import React, { Children, isValidElement, useId, useRef } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import './school-select.css';

function optionText(children) {
  return Children.toArray(children).join('');
}

export default function SchoolSelect({ children, value, onChange, disabled, required, className = '', 'aria-label': label, ...props }) {
  const dialog = useRef(null);
  const select = useRef(null);
  const trigger = useRef(null);
  const titleId = useId();
  const options = Children.toArray(children).filter(isValidElement).map(option => {
    const text = optionText(option.props.children);
    return { text, value: String(option.props.value ?? text), disabled: option.props.disabled };
  });
  const selected = options.find(option => option.value === String(value));
  const first = options.find(option => !option.disabled && (!required || option.value !== ''));

  function open() {
    if (disabled || dialog.current.open) return;
    dialog.current.showModal();
    const active = dialog.current.querySelector('[aria-pressed="true"]:not(:disabled)')
      || dialog.current.querySelector('.school-select-option:not(:disabled)');
    active?.focus();
    active?.scrollIntoView({ block: 'nearest' });
  }

  function choose(option) {
    const input = select.current;
    dialog.current.close();
    if (input.value !== option.value) {
      input.value = option.value;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }

  return <span className={`school-select ${className}`}>
    <button type="button" className="school-select-trigger" ref={trigger} disabled={disabled || !first}
      aria-haspopup="dialog" aria-label={`${label}، ${selected?.text || 'اختر'}`} onClick={open}>
      <span>{selected?.text || 'اختر…'}</span><ChevronDown size={17} aria-hidden="true" />
    </button>
    <select {...props} hidden ref={select} value={value} onChange={onChange} required={required} disabled={disabled}
      onInvalid={event => { event.preventDefault(); open(); }}>
      {children}
    </select>
    <dialog ref={dialog} className="school-select-dialog" aria-labelledby={titleId}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        dialog.current.close();
      }}
      onClose={() => trigger.current?.focus({ preventScroll: true })}>
      <div className="school-select-panel">
        <div className="school-select-header">
          <h3 id={titleId}>{label}</h3>
          <button type="button" className="school-select-close" aria-label="إغلاق القائمة" onClick={() => dialog.current.close()}><X size={20} aria-hidden="true" /></button>
        </div>
        <div className="school-select-options">
          {options.filter(option => !required || option.value !== '').map(option =>
            <button type="button" className="school-select-option" key={option.value} disabled={option.disabled}
              aria-pressed={option === selected} onClick={() => choose(option)}>
              <span>{option.text}</span>
              {option === selected && <Check size={19} aria-hidden="true" />}
            </button>)}
          {!first && <p>لا توجد خيارات متاحة.</p>}
        </div>
      </div>
    </dialog>
  </span>;
}
