import React, { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import './paged-list.css';

export default function PagedList({ as: List = 'div', children, className, size = 6 }) {
  const [requested, setRequested] = useState(0);
  const list = useRef(null);
  const rows = React.Children.toArray(children);
  const pages = Math.ceil(rows.length / size);
  const page = Math.min(requested, Math.max(0, pages - 1));
  function move(next) {
    setRequested(next);
    list.current.focus({ preventScroll: true });
    list.current.scrollIntoView({ block: 'start' });
  }
  return <>
    <List className={className} ref={list} tabIndex={-1}>
      {rows.slice(page * size, (page + 1) * size)}
    </List>
    {pages > 1 && <nav className="list-pages" aria-label="صفحات القائمة">
      <button type="button" disabled={!page} onClick={() => move(page - 1)}><ChevronRight size={16}/>السابق</button>
      <span aria-live="polite">{page + 1} من {pages}</span>
      <button type="button" disabled={page + 1 === pages} onClick={() => move(page + 1)}>التالي<ChevronLeft size={16}/></button>
    </nav>}
  </>;
}
