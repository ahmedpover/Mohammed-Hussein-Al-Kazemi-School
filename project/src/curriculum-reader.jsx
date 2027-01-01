import React from 'react';

const allowedTags = new Set(['p', 'div', 'section', 'h2', 'h3', 'h4', 'ol', 'ul', 'li', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'strong', 'em', 'b', 'i', 'small', 'sup', 'sub', 'bdi', 'br', 'blockquote', 'figure', 'figcaption', 'span', 'hr', 'a']);
const omittedTags = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT']);
export const searchKey = value => value.normalize('NFKC').replace(/[\p{M}ـ]/gu, '').replace(/[أإآٱ]/g, 'ا').replace(/[ىي]/g, 'ي').toLowerCase();

export function parseCurriculumBook(source) {
  const template = document.createElement('template');
  template.innerHTML = source;
  const main = template.content.querySelector('main');
  const nav = template.content.querySelector('nav');
  // Keep the original footnotes in storage, but omit their standalone pages from Aqaid reading and navigation.
  const isAqaid = template.content.querySelector('title')?.textContent.trim() === 'عقائد الإمامية';
  const units = main ? [...main.children].filter(node => node.tagName === 'SECTION' && node.id && !(isAqaid && /^notes-\d+$/.test(node.id))) : [];
  if (!nav || !units.length) throw new Error('ملف الكتاب لا يحتوي على فهرس ومتن صالحين.');
  const unitForAnchor = new Map();
  for (const unit of units) {
    unitForAnchor.set(unit.id, unit.id);
    for (const target of unit.querySelectorAll('[id]')) unitForAnchor.set(target.id, unit.id);
  }
  const toc = [...nav.querySelectorAll('a[href^="#"]')].flatMap((link, index) => {
    const anchor = link.getAttribute('href').slice(1);
    const unit = unitForAnchor.get(anchor);
    if (!unit) return [];
    const label = link.cloneNode(true);
    label.querySelectorAll('bdi').forEach(node => node.remove());
    return [{ index, label: label.textContent.trim(), anchor, unit }];
  });
  if (!toc.length) throw new Error('روابط الفهرس لا تؤدي إلى متن الكتاب.');
  const titles = new Map();
  for (const entry of toc) if (!titles.has(entry.unit)) titles.set(entry.unit, entry.label);
  let title = toc[0].label;
  const entries = units.map(node => {
    title = titles.get(node.id) || title;
    const pageLabel = node.querySelector(':scope > .page-no, :scope > .page-number')?.textContent.trim() || '';
    return { id: node.id, node, title, pageLabel };
  });
  return { entries, toc };
}

export function renderBookText(node, key) {
  if (node.nodeType === 3) return node.nodeValue;
  if (node.nodeType !== 1 || omittedTags.has(node.tagName)) return null;
  if (node.matches('a.page, a.page-no, a.page-number')) return null;
  if (node.tagName === 'IMG') {
    const src = node.getAttribute('src');
    return /^data:image\/(?:png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(src ?? '')
      ? <img key={key} src={src} alt={node.getAttribute('alt') || 'رسم من الكتاب'} loading="lazy"/> : null;
  }
  const tag = node.tagName.toLowerCase();
  const children = [...node.childNodes].map((child, i) => renderBookText(child, i));
  if (!allowedTags.has(tag)) return <React.Fragment key={key}>{children}</React.Fragment>;
  const props = { key, id: node.id ? 'reading-' + node.id : undefined };
  if (tag === 'p' && searchKey(node.textContent.trim()) === 'بسم الله الرحمن الرحيم') {
    props.className = 'reading-basmala';
  }
  if (tag === 'a') return React.createElement('span', props, children);
  if (tag === 'br' || tag === 'hr') return React.createElement(tag, props);
  if (['td', 'th'].includes(tag)) {
    props.colSpan = Math.min(30, node.colSpan);
    props.rowSpan = Math.min(30, node.rowSpan);
  }
  return React.createElement(tag, props, children);
}
