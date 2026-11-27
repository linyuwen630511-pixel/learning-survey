// 通用工具（純函式）

/** 字數：去除空白後的字元數 */
export function countChars(text) {
  return [...String(text || '').replace(/\s/g, '')].length;
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function debounce(fn, ms = 400) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function toDate(t) {
  if (!t) return null;
  if (t instanceof Date) return t;
  if (typeof t.toDate === 'function') return t.toDate();
  if (typeof t.seconds === 'number') return new Date(t.seconds * 1000);
  if (typeof t === 'number' || typeof t === 'string') return new Date(t);
  return null;
}

export function fmtDateTime(t) {
  const d = toDate(t);
  if (!d || isNaN(d)) return '';
  return d.toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Date -> <input type=datetime-local> 值 */
export function toLocalInput(t) {
  const d = toDate(t);
  if (!d || isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function surveyOpenState(s, now = Date.now()) {
  if (!s) return { open: false, label: '不存在' };
  if (s.archived) return { open: false, label: '已封存' };
  if (s.status !== 'open') return { open: false, label: '已關閉' };
  const o = toDate(s.openAt);
  const c = toDate(s.closeAt);
  if (o && now < o.getTime()) return { open: false, label: '尚未開始' };
  if (c && now >= c.getTime()) return { open: false, label: '已截止' };
  return { open: true, label: '收件中' };
}

/** 防止 CSV/試算表公式注入：以 = + - @ Tab CR 開頭的儲存格加上單引號 */
export function neutralizeFormula(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function csvCell(v) {
  const s = neutralizeFormula(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** 產生含 UTF-8 BOM 的 CSV 字串（Excel 開啟繁體中文不亂碼） */
export function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) lines.push(r.map(csvCell).join(','));
  return '﻿' + lines.join('\r\n');
}

export function safeFileName(s) {
  return String(s || 'export').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/** 依匿名編號自然排序 */
export function byAnon(a, b) {
  return String(a.anonCode).localeCompare(String(b.anonCode), 'en');
}

/** localStorage 包裝（無痕模式或停用時不致錯誤） */
export const local = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
