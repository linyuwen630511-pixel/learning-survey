// 純函式（瀏覽器與 Node 測試共用）

// 排除易混淆字元（0/O、1/I/L）
export const ANON_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const MAX_ANSWER_CHARS = 20000;

/** 以密碼學安全亂數產生匿名編號（例如 S-K7M2），與任何個人資料、IP 或裝置無關。 */
export function generateAnonCode(len = 4) {
  const out = [];
  const buf = new Uint32Array(len);
  globalThis.crypto.getRandomValues(buf);
  for (let i = 0; i < len; i++) out.push(ANON_ALPHABET[buf[i] % ANON_ALPHABET.length]);
  return `S-${out.join('')}`;
}

export function isAnonCode(v) {
  return typeof v === 'string' && /^S-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4,6}$/.test(v);
}

/** 移除控制字元（保留換行與 tab），統一換行，去除頭尾空白；不做其他改寫。 */
export function cleanText(v) {
  if (typeof v !== 'string') return '';
  return v
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
}

/**
 * 整理學生回答：只保留有內容的題目（安全規則以「題目代碼是否存在」檢查必填）。
 * @throws Error('required_missing' | 'answer_too_long')
 */
export function prepareAnswers(raw, questions) {
  const answers = {};
  for (const q of questions) {
    const t = cleanText(raw[q.id] || '');
    if (t.length > MAX_ANSWER_CHARS) throw new Error('answer_too_long');
    if (q.required && !t) throw new Error('required_missing');
    if (t) answers[q.id] = t;
  }
  return answers;
}

/** 僅保留日期（台北時區），避免儲存精確填答時間 */
export function dayStamp(now = new Date(), tz = 'Asia/Taipei') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** 檢查 AI 引文是否逐字存在於原始回答 */
export function verifyQuote(quote, answerText) {
  if (!quote || !answerText) return false;
  const norm = (s) => String(s).replace(/\s+/g, '');
  const q = norm(quote).replace(/^[「『"“]+|[」』"”]+$/g, '');
  return q.length > 0 && norm(answerText).includes(q);
}
