import { el, icon, mount } from '../lib/dom.js';

export function pageHead(title, desc, ...actions) {
  return el('div', { class: 'page-head' },
    el('div', null, el('h2', { style: { margin: 0, fontSize: '22px' } }, title), desc ? el('p', null, desc) : null),
    actions.length ? el('div', { class: 'row' }, actions) : null);
}

export function stat(k, v, sub, cls = '') {
  return el('div', { class: `stat ${cls}` }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, String(v), sub ? el('small', null, sub) : null));
}

export function empty(msg, iconName = 'list') {
  return el('div', { class: 'empty' }, icon(iconName, 40), el('div', null, msg));
}

export function chip(text, cls = '', onRemove) {
  return el('span', { class: `chip ${cls}` }, text,
    onRemove ? el('button', { type: 'button', 'aria-label': `移除 ${text}`, onclick: onRemove }, '×') : null);
}

export function tabs(items, active, onSelect) {
  return el('div', { class: 'tabs', role: 'tablist' },
    items.map(([key, label]) => el('button', {
      type: 'button', role: 'tab', 'aria-selected': String(key === active), class: key === active ? 'on' : '',
      onclick: () => onSelect(key),
    }, label)));
}

export function seg(items, active, onSelect, label) {
  return el('div', { class: 'seg', role: 'group', 'aria-label': label },
    items.map(([key, text]) => el('button', { type: 'button', class: key === active ? 'on' : '', 'aria-pressed': String(key === active), onclick: () => onSelect(key) }, text)));
}

export function selectInput(options, value, onChange, attrs = {}) {
  const s = el('select', { class: 'input', ...attrs },
    options.map(([v, t]) => el('option', { value: v, selected: v === value }, t)));
  s.addEventListener('change', () => onChange(s.value));
  return s;
}

/** 以 #print-root 列印（亦可另存為 PDF） */
export function printNodes(title, ...nodes) {
  let root = document.getElementById('print-root');
  if (!root) { root = el('div', { id: 'print-root' }); document.body.appendChild(root); }
  mount(root, el('h1', null, title), nodes);
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
}

export function blocked(survey) {
  const ra = survey && survey.revealAfter;
  const ms = ra && (ra.toMillis ? ra.toMillis() : ra.seconds * 1000);
  if (!ms || ms <= Date.now()) {
    return el('div', { class: 'notice danger' },
      el('strong', null, '目前無法讀取學生原始回答。'),
      el('div', null, '請確認：(1) 此帳號已列入 admins 授權名單且 active 為 true；(2) 已部署最新的 firestore.rules（firebase deploy --only firestore）。若剛結束延後檢視期間，請重新整理頁面。'));
  }
  return el('div', { class: 'notice' },
    el('strong', null, '原始回答目前設定為延後檢視。'),
    el('div', null, '依「系統設定」中的延後檢視時間，在該時間之前無法讀取學生原始回答，以降低授課教師與學生之間的權力關係影響。到期後即可檢視。'));
}
