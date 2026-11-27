import { el, mount, icon, toast, copyText } from '../../lib/dom.js';
import { countChars } from '../../lib/util.js';
import { errorMessage } from '../../lib/firebase.js';
import {
  state, survey, allQuestions, answerOf, codesForAnswer, categoriesForAnswer, themesForAnswer, isAnswerCoded,
  setAnnotation, logAction,
} from '../store.js';
import { pageHead, empty, blocked, chip, seg, selectInput, stat, printNodes } from '../ui.js';

const ui = { mode: 'table', kw: '', anon: '', code: '', cat: '', theme: '', sort: 'anon', uncodedOnly: false, starredOnly: false, collapsed: false };

export function render(root, { args, go }) {
  const s = survey();
  if (!s) { mount(root, pageHead('逐題彙整'), empty('尚未建立問卷')); return; }
  if (state.responsesBlocked) { mount(root, pageHead('逐題彙整'), blocked(survey())); return; }
  const qs = allQuestions();
  if (!qs.length) { mount(root, pageHead('逐題彙整'), empty('此問卷尚無題目')); return; }
  const qid = qs.find((q) => q.id === args[0]) ? args[0] : qs[0].id;
  const qi = qs.findIndex((q) => q.id === qid);
  const q = qs[qi];

  const all = state.responses;
  const answered = all.filter((r) => answerOf(r, qid).trim());
  const chars = answered.map((r) => countChars(answerOf(r, qid)));
  const codedN = answered.filter((r) => isAnswerCoded(r.id, qid)).length;

  // 篩選
  const kw = ui.kw.trim().toLowerCase();
  let rows = answered.filter((r) => {
    const ann = state.annotations[r.id] || {};
    if (kw && !answerOf(r, qid).toLowerCase().includes(kw)) return false;
    if (ui.anon && !r.anonCode.includes(ui.anon.trim().toUpperCase())) return false;
    if (ui.code && !codesForAnswer(r.id, qid).some((c) => c.id === ui.code)) return false;
    if (ui.cat && !categoriesForAnswer(r.id, qid).some((c) => c.id === ui.cat)) return false;
    if (ui.theme && !themesForAnswer(r.id, qid).some((t) => t.id === ui.theme)) return false;
    if (ui.uncodedOnly && isAnswerCoded(r.id, qid)) return false;
    if (ui.starredOnly && !(ann.starred && ann.starred[qid])) return false;
    return true;
  });
  if (ui.sort === 'len-desc') rows = [...rows].sort((a, b) => countChars(answerOf(b, qid)) - countChars(answerOf(a, qid)));
  if (ui.sort === 'len-asc') rows = [...rows].sort((a, b) => countChars(answerOf(a, qid)) - countChars(answerOf(b, qid)));

  const plainText = () => rows.map((r) => `【${r.anonCode}】\n${answerOf(r, qid)}`).join('\n\n');
  const rerenderSelf = () => render(root, { args: [qid], go });

  const kwInput = el('input', { class: 'input search', type: 'search', placeholder: '搜尋關鍵字', value: ui.kw, 'aria-label': '搜尋關鍵字' });
  kwInput.addEventListener('change', () => { ui.kw = kwInput.value; rerenderSelf(); });
  kwInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { ui.kw = kwInput.value; rerenderSelf(); } });
  const anonInput = el('input', { class: 'input', placeholder: '匿名編號', value: ui.anon, style: { width: '130px' }, 'aria-label': '依匿名編號篩選' });
  anonInput.addEventListener('change', () => { ui.anon = anonInput.value; rerenderSelf(); });
  const set = (k) => (v) => { ui[k] = v; rerenderSelf(); };

  const toolbar = el('div', null,
    el('div', { class: 'toolbar' }, kwInput, anonInput,
      selectInput([['', '全部代碼'], ...state.codes.map((c) => [c.id, c.name])], ui.code, set('code'), { 'aria-label': '依代碼篩選' }),
      selectInput([['', '全部類別'], ...state.categories.map((c) => [c.id, c.name])], ui.cat, set('cat'), { 'aria-label': '依類別篩選' }),
      selectInput([['', '全部主題'], ...state.themes.map((t) => [t.id, `${t.level === 'subtheme' ? '└ ' : ''}${t.name}`])], ui.theme, set('theme'), { 'aria-label': '依主題篩選' }),
      selectInput([['anon', '依匿名編號'], ['len-desc', '字數多→少'], ['len-asc', '字數少→多']], ui.sort, set('sort'), { 'aria-label': '排序' })),
    el('div', { class: 'toolbar' },
      seg([['table', '表格模式'], ['card', '卡片模式'], ['plain', '純文字彙整']], ui.mode, set('mode'), '顯示模式'),
      el('button', { class: `btn sm ${ui.uncodedOnly ? 'on' : ''}`, type: 'button', 'aria-pressed': String(ui.uncodedOnly), onclick: () => { ui.uncodedOnly = !ui.uncodedOnly; rerenderSelf(); } }, '只顯示尚未編碼'),
      el('button', { class: `btn sm ${ui.starredOnly ? 'on' : ''}`, type: 'button', 'aria-pressed': String(ui.starredOnly), onclick: () => { ui.starredOnly = !ui.starredOnly; rerenderSelf(); } }, icon('star', 14), '只顯示重要引文'),
      el('button', { class: 'btn sm', type: 'button', onclick: () => { ui.collapsed = !ui.collapsed; rerenderSelf(); } }, ui.collapsed ? '展開全部長篇回答' : '收合長篇回答'),
      el('span', { class: 'grow' }),
      el('button', { class: 'btn sm', type: 'button', onclick: () => copyText(plainText()) }, icon('copy', 14), '複製本題全部回答'),
      el('button', { class: 'btn sm', type: 'button', onclick: () => exportQ('xlsx') }, '匯出 Excel'),
      el('button', { class: 'btn sm', type: 'button', onclick: () => exportQ('csv') }, 'CSV'),
      el('button', { class: 'btn sm', type: 'button', onclick: () => exportQ('docx') }, 'Word'),
      el('button', { class: 'btn sm', type: 'button', onclick: doPrint }, icon('print', 14), '列印')));

  async function exportQ(fmt) {
    try {
      const ex = await import('../../lib/exporters.js');
      await ex.exportQuestion(qid, fmt, rows);
    } catch (e) { toast(errorMessage(e), 'error'); }
  }
  function doPrint() {
    printNodes(`第${qi + 1}題　${q.text}`,
      el('p', null, `${s.title}｜本題有效回答 ${answered.length} 份（目前顯示 ${rows.length} 份）`),
      el('table', null, el('thead', null, el('tr', null, el('th', { style: { width: '80pt' } }, '匿名編號'), el('th', null, '學生原始回答'), el('th', { style: { width: '120pt' } }, '代碼'))),
        el('tbody', null, rows.map((r) => el('tr', null, el('td', null, r.anonCode), el('td', { class: 'pre' }, answerOf(r, qid)), el('td', null, codesForAnswer(r.id, qid).map((c) => c.name).join('、')))))));
  }

  const toggleStar = async (r) => {
    const ann = state.annotations[r.id] || {};
    const cur = !!(ann.starred && ann.starred[qid]);
    try {
      await setAnnotation(r.id, { starred: { ...(ann.starred || {}), [qid]: !cur } });
      await logAction('mark_quote', { responseId: r.id, questionId: qid, value: !cur });
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  const noteInput = (r) => {
    const ann = state.annotations[r.id] || {};
    const v = (ann.qNotes && ann.qNotes[qid]) || '';
    const ta = el('textarea', { class: 'input', rows: 2, value: v, placeholder: '研究備註', style: { minHeight: '60px', fontSize: '14px' }, 'aria-label': `${r.anonCode} 研究備註` });
    ta.addEventListener('blur', async () => {
      if (ta.value === v) return;
      try { await setAnnotation(r.id, { qNotes: { ...((state.annotations[r.id] || {}).qNotes || {}), [qid]: ta.value } }); toast('備註已儲存', 'ok'); }
      catch (e) { toast(errorMessage(e), 'error'); }
    });
    return ta;
  };

  const answerNode = (r) => {
    const t = answerOf(r, qid);
    const long = countChars(t) > 150;
    const node = el('div', { class: `answer-text ${ui.collapsed && long ? 'collapsed' : ''}` }, t);
    if (!long) return node;
    const btn = el('button', { class: 'btn-link tiny', type: 'button', 'aria-expanded': String(!ui.collapsed) }, ui.collapsed ? '展開全文' : '收合');
    btn.addEventListener('click', () => { const c = node.classList.toggle('collapsed'); btn.textContent = c ? '展開全文' : '收合'; btn.setAttribute('aria-expanded', String(!c)); });
    return el('div', null, node, btn);
  };

  const actions = (r) => {
    const ann = state.annotations[r.id] || {};
    const starred = !!(ann.starred && ann.starred[qid]);
    return el('div', { class: 'row', style: { gap: '4px' } },
      el('button', { class: 'btn xs', type: 'button', onclick: () => go(`#/coding/${qid}/${r.id}`) }, icon('code', 13), '編碼'),
      el('button', { class: `btn xs ${starred ? 'on' : ''}`, type: 'button', 'aria-pressed': String(starred), title: '標記重要引文', onclick: () => toggleStar(r) }, icon('star', 13), starred ? '重要' : '標記'),
      el('button', { class: 'btn xs', type: 'button', title: '複製此筆回答', onclick: () => copyText(`【${r.anonCode}】${answerOf(r, qid)}`) }, icon('copy', 13)));
  };

  let body;
  if (!rows.length) body = el('div', { class: 'card' }, empty(answered.length ? '沒有符合篩選條件的回答' : '本題尚無回答'));
  else if (ui.mode === 'plain') {
    body = el('div', { class: 'card' },
      el('div', { class: 'row between', style: { marginBottom: '10px' } }, el('span', { class: 'small muted' }, `依匿名編號排列，共 ${rows.length} 筆`),
        el('button', { class: 'btn sm primary', type: 'button', onclick: () => copyText(plainText()) }, icon('copy', 14), '一次複製全部')),
      el('textarea', { class: 'input', readonly: true, rows: 24, value: plainText(), 'aria-label': '純文字彙整', style: { fontSize: '15px' } }));
  } else if (ui.mode === 'card') {
    body = el('div', { class: 'grid', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' } }, rows.map((r) =>
      el('div', { class: 'card', style: { padding: '16px 18px' } },
        el('div', { class: 'row between', style: { marginBottom: '8px' } }, el('span', { class: 'mono' }, r.anonCode), el('span', { class: 'tiny muted' }, `${countChars(answerOf(r, qid))}字`)),
        answerNode(r),
        el('div', { class: 'chips', style: { margin: '10px 0' } },
          codesForAnswer(r.id, qid).map((c) => chip(c.name)), categoriesForAnswer(r.id, qid).map((c) => chip(c.name, 'cat')), themesForAnswer(r.id, qid).map((t) => chip(t.name, 'theme'))),
        noteInput(r), el('div', { style: { marginTop: '8px' } }, actions(r)))));
  } else {
    body = el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ['匿名編號', '學生原始回答', '質性代碼', '類別', '主題', '研究備註', ''].map((h) => el('th', null, h)))),
      el('tbody', null, rows.map((r) => el('tr', null,
        el('td', null, el('a', { class: 'mono', href: `#/responses/${r.id}` }, r.anonCode), el('div', { class: 'tiny muted' }, `${countChars(answerOf(r, qid))}字`)),
        el('td', { style: { minWidth: '320px', maxWidth: '560px' } }, answerNode(r)),
        el('td', { style: { minWidth: '120px' } }, el('div', { class: 'chips' }, codesForAnswer(r.id, qid).map((c) => chip(c.name)))),
        el('td', null, el('div', { class: 'chips' }, categoriesForAnswer(r.id, qid).map((c) => chip(c.name, 'cat')))),
        el('td', null, el('div', { class: 'chips' }, themesForAnswer(r.id, qid).map((t) => chip(t.name, 'theme')))),
        el('td', { style: { minWidth: '180px' } }, noteInput(r)),
        el('td', null, actions(r)))))));
  }

  mount(root,
    pageHead('逐題彙整', '選擇題號，系統自動將所有學生針對該題的原始回答集中呈現。代碼、類別與主題於「質性編碼」及「類別與主題分析」中建立與調整。'),
    el('div', { class: 'qtabs', role: 'tablist', 'aria-label': '題號' }, qs.map((x, i) =>
      el('button', { class: `btn sm ${x.id === qid ? 'navy' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(x.id === qid), title: x.text, onclick: () => go(`#/byq/${x.id}`) }, `Q${i + 1}`))),
    el('div', { class: 'card', style: { marginBottom: '16px' } },
      el('h3', { style: { fontSize: '17px', marginBottom: '14px' } }, `第${qi + 1}題：${q.text}`),
      el('div', { class: 'grid stats' },
        stat('問卷提交總數', all.length, '份'), stat('本題有效回答數', answered.length, '份', 'accent'),
        stat('本題未回答數', all.length - answered.length, '份'),
        stat('本題平均回答字數', chars.length ? Math.round(chars.reduce((a, b) => a + b, 0) / chars.length) : 0, '字'),
        stat('本題已編碼回答數', codedN, '份', 'gold'))),
    toolbar,
    el('div', { class: 'small muted', style: { marginBottom: '8px' } }, `顯示 ${rows.length}／${answered.length} 筆`),
    body);
}
