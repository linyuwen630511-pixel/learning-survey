// 安全的 DOM 建構工具：所有字串一律以 textContent 寫入，避免 XSS。
// 本專案不以 innerHTML 呈現任何使用者或學生輸入內容。

/**
 * el('div', {class:'x', onclick: fn}, '文字', childNode, [陣列])
 */
export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (k === 'value') node.value = v;
      else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') node[k] = !!v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') throw new Error('html attribute is not allowed');
      else node.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(node, c);
    else if (c instanceof Node) node.appendChild(c);
    else node.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export function mount(node, ...children) {
  clear(node);
  append(node, children);
  return node;
}

/** 線條式圖示（SVG path 為程式內建常數，非使用者輸入） */
const ICONS = {
  dashboard: 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z',
  survey: 'M9 4h6M9 4a2 2 0 0 0-2 2v0H5v15h14V6h-2a2 2 0 0 0-2-2M9 11h6M9 15h4',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  code: 'M7 7h10M7 12h10M7 17h6M4 4h16v16H4z',
  theme: 'M12 3l9 5-9 5-9-5 9-5zm-9 9l9 5 9-5M3 16l9 5 9-5',
  export: 'M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm8-3a8 8 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a8 8 0 0 0-2-1.2L15 2h-4l-.5 2.6a8 8 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A8 8 0 0 0 4 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a8 8 0 0 0 2 1.2L11 22h4l.5-2.6a8 8 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z',
  logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10',
  ai: 'M12 3v3m0 12v3M3 12h3m12 0h3M6 6l2 2m8 8l2 2M6 18l2-2m8-8l2-2M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z',
  check: 'M5 12l5 5L20 7',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16v4z',
  chevL: 'M15 6l-6 6 6 6',
  chevR: 'M9 6l6 6-6 6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm9 3l-4.3-4.3',
  lock: 'M6 11h12v10H6zM9 11V7a3 3 0 0 1 6 0v4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
};

export function icon(name, size = 18) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name] || '');
  svg.appendChild(p);
  return svg;
}

let toastTimer;
export function toast(message, kind = 'info') {
  let t = document.getElementById('toast');
  if (!t) {
    t = el('div', { id: 'toast', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(t);
  }
  t.className = `toast show ${kind}`;
  t.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}

/** 對話框（以原生 <dialog> 實作，支援鍵盤 Esc 關閉） */
export function modal({ title, body, actions = [], wide = false }) {
  return new Promise((resolve) => {
    const dlg = el('dialog', { class: `modal${wide ? ' wide' : ''}`, 'aria-label': title });
    const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    const footer = el('div', { class: 'modal-actions' },
      actions.map((a) => el('button', {
        class: `btn ${a.kind || 'ghost'}`, type: 'button',
        onclick: async () => {
          if (a.onClick) { const r = await a.onClick(dlg); if (r === false) return; close(r === undefined ? a.value : r); }
          else close(a.value);
        },
      }, a.label)));
    dlg.append(el('h3', { class: 'modal-title' }, title), el('div', { class: 'modal-body' }, body), footer);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(undefined); });
    document.body.appendChild(dlg);
    dlg.showModal();
    const first = dlg.querySelector('input, textarea, select');
    if (first) first.focus();
  });
}

export async function confirmDialog(title, message, { okLabel = '確認', danger = false } = {}) {
  const r = await modal({
    title,
    body: el('p', { class: 'pre' }, message),
    actions: [
      { label: '取消', value: false },
      { label: okLabel, value: true, kind: danger ? 'danger' : 'primary' },
    ],
  });
  return r === true;
}

export async function promptDialog(title, { label = '', value = '', multiline = false, placeholder = '' } = {}) {
  const input = multiline
    ? el('textarea', { class: 'input', rows: 5, value, placeholder, 'aria-label': label || title })
    : el('input', { class: 'input', value, placeholder, 'aria-label': label || title });
  const r = await modal({
    title,
    body: el('label', { class: 'field' }, label ? el('span', { class: 'field-label' }, label) : null, input),
    actions: [
      { label: '取消', value: null },
      { label: '確定', kind: 'primary', onClick: () => input.value },
    ],
  });
  return r === undefined ? null : r;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已複製到剪貼簿', 'ok');
  } catch {
    const ta = el('textarea', { value: text, style: { position: 'fixed', opacity: '0' } });
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast('已複製到剪貼簿', 'ok');
  }
}
