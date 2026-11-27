import QRCode from 'qrcode';
import { el, mount, icon, toast, copyText } from '../../lib/dom.js';
import { downloadBlob, safeFileName, surveyOpenState } from '../../lib/util.js';
import { state, survey } from '../store.js';
import { pageHead, empty } from '../ui.js';

export function studentUrl(s) {
  const base = state.settings.publicBaseUrl ? state.settings.publicBaseUrl.replace(/\/?$/, '/') : new URL('./', location.href).href;
  return `${base}index.html?s=${encodeURIComponent(s.id)}`;
}

export async function render(root) {
  const s = survey();
  if (!s) { mount(root, pageHead('QR Code分享'), empty('尚未建立問卷')); return; }
  const url = studentUrl(s);
  const opts = { errorCorrectionLevel: 'M', margin: 2, color: { dark: '#14243A', light: '#FFFFFF' } };
  const png = await QRCode.toDataURL(url, { ...opts, width: 1024 });
  const svg = await QRCode.toString(url, { ...opts, type: 'svg' });
  const st = surveyOpenState(s);
  const qCount = (state.versions.find((v) => v.id === s.currentVersionId) || { questions: [] }).questions.length;

  const present = () => {
    const node = el('div', { class: 'present', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'QR Code 課堂展示' },
      el('button', { class: 'btn close', type: 'button', onclick: () => close() }, '關閉（Esc）'),
      el('div', null,
        el('div', { class: 't1' }, '醫護教育與數位學習理論'),
        el('div', { class: 't2' }, '匿名學習經驗與需求調查'),
        el('div', { class: 'qrw' }, el('img', { src: png, alt: '問卷 QR Code' })),
        el('div', { class: 't3' }, '請掃描QR Code填寫問卷'),
        el('div', { class: 't4' }, `不需登入｜匿名填答｜共${qCount}題`),
        el('div', { class: 'url' }, url)));
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    function close() { document.removeEventListener('keydown', onKey); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); node.remove(); }
    document.addEventListener('keydown', onKey);
    document.body.appendChild(node);
    node.requestFullscreen?.().catch(() => {});
    node.querySelector('button').focus();
  };

  mount(root,
    pageHead('QR Code分享', '提供學生問卷專屬網址與 QR Code，可於課堂投影讓學生以手機掃描填答。'),
    !st.open ? el('div', { class: 'notice', style: { marginBottom: '16px' } }, `此問卷目前狀態為「${st.label}」，學生掃描後將看到未開放訊息。請至「問卷管理」開放收件。`) : null,
    el('div', { class: 'grid two' },
      el('div', { class: 'card' },
        el('h3', { class: 'section-title' }, '學生問卷專屬網址'),
        el('div', { class: 'row' }, el('input', { class: 'input grow', readonly: true, value: url, 'aria-label': '問卷網址', onfocus: (e) => e.target.select() }),
          el('button', { class: 'btn primary', type: 'button', onclick: () => copyText(url) }, icon('copy', 15), '複製網址')),
        el('p', { class: 'tiny muted', style: { marginTop: '10px' } }, state.settings.publicBaseUrl ? '網址依「系統設定」中的公開網址產生。' : '網址依目前後台所在網域產生；若後台與學生端網域不同，可於「系統設定」設定公開網址。'),
        el('div', { class: 'row', style: { marginTop: '16px' } },
          el('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener' }, icon('link', 15), '開啟學生端'),
          el('button', { class: 'btn navy', type: 'button', onclick: present }, icon('expand', 15), '全螢幕課堂展示'))),
      el('div', { class: 'card' },
        el('div', { class: 'qr-box' }, el('img', { src: png, alt: '問卷 QR Code', width: 320, height: 320 })),
        el('div', { class: 'row', style: { marginTop: '14px', justifyContent: 'center' } },
          el('button', { class: 'btn sm', type: 'button', onclick: async () => { const b = await (await fetch(png)).blob(); downloadBlob(b, `QRCode_${safeFileName(s.title)}.png`); toast('已下載 PNG', 'ok'); } }, '下載 PNG'),
          el('button', { class: 'btn sm', type: 'button', onclick: () => { downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `QRCode_${safeFileName(s.title)}.svg`); toast('已下載 SVG', 'ok'); } }, '下載 SVG')))));
}
