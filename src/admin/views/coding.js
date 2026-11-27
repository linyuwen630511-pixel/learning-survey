import { el, mount, icon, toast, modal, confirmDialog } from '../../lib/dom.js';
import { errorMessage } from '../../lib/firebase.js';
import {
  state, survey, allQuestions, answerOf, musFor, codesForMu, isAnswerCoded, codeById, categoryById,
  add, update, remove, nextCodeNo, codeNoLabel, codeStats, batchUpdate, logAction, questionLabel, responseById,
} from '../store.js';
import { pageHead, empty, blocked, chip, tabs, selectInput } from '../ui.js';

let tab = 'work';
let selMu = null;
let codeFilter = '';
let listFilter = 'all';

export function render(root, ctx) {
  const s = survey();
  if (!s) { mount(root, pageHead('質性編碼'), empty('尚未建立問卷')); return; }
  if (state.responsesBlocked) { mount(root, pageHead('質性編碼'), blocked(survey())); return; }
  mount(root,
    pageHead('質性編碼', '採開放式、歸納式編碼：選取學生回答中的文字片段建立意義單元，再指定初始代碼。代碼本預設為空白，由研究者依資料自行建立。'),
    tabs([['work', '編碼工作區'], ['codebook', `代碼本（${state.codes.length}）`]], tab, (k) => { tab = k; ctx.rerender(); }),
    tab === 'work' ? workspace(ctx) : codebook(ctx));
}

/* ============================== 工作區 ============================== */

function workspace({ args, go, rerender }) {
  const qs = allQuestions();
  const qid = qs.find((q) => q.id === args[0]) ? args[0] : qs[0] && qs[0].id;
  if (!qid) return empty('此問卷尚無題目');
  let list = state.responses.filter((r) => answerOf(r, qid).trim());
  if (listFilter === 'uncoded') list = list.filter((r) => !isAnswerCoded(r.id, qid));
  if (listFilter === 'coded') list = list.filter((r) => isAnswerCoded(r.id, qid));
  const rid = list.find((r) => r.id === args[1]) ? args[1] : list[0] && list[0].id;
  const r = rid && responseById(rid);
  const idx = list.findIndex((x) => x.id === rid);

  /* --- 左欄 --- */
  const left = el('div', { class: 'pane sticky' },
    el('div', { class: 'pane-head' }, '題目與匿名學生'),
    el('div', { class: 'pane-body' },
      selectInput(qs.map((q, i) => [q.id, `Q${i + 1}　${q.text.slice(0, 22)}${q.text.length > 22 ? '…' : ''}`]), qid, (v) => { selMu = null; go(`#/coding/${v}`); }, { 'aria-label': '選擇題目' }),
      el('div', { style: { marginTop: '8px' } },
        selectInput([['all', '全部回答'], ['uncoded', '尚未編碼'], ['coded', '已編碼']], listFilter, (v) => { listFilter = v; rerender(); }, { 'aria-label': '列表篩選' }))),
    list.length
      ? el('ul', { class: 'resp-list' }, list.map((x) => el('li', null, el('button', {
        type: 'button', class: x.id === rid ? 'on' : '', 'aria-current': x.id === rid ? 'true' : null,
        onclick: () => { selMu = null; go(`#/coding/${qid}/${x.id}`); },
      }, el('span', { class: 'mono' }, x.anonCode), el('span', { class: `dot ${isAnswerCoded(x.id, qid) ? 'on' : ''}`, title: isAnswerCoded(x.id, qid) ? '已編碼' : '未編碼' })))))
      : el('div', { class: 'pane-body small muted' }, '沒有符合的回答'));

  if (!r) return el('div', { class: 'coding' }, left, el('div', { class: 'pane' }, empty('本題尚無回答')), el('div'));

  const text = answerOf(r, qid);
  const mus = musFor(r.id, qid);
  if (selMu && !mus.find((m) => m.id === selMu)) selMu = null;
  const q = qs.find((x) => x.id === qid);

  /* --- 中欄：原始回答與選取 --- */
  const textBox = el('div', { class: 'code-text', tabindex: '0', 'aria-label': '學生原始回答，可選取文字建立意義單元' });
  buildHighlights(textBox, text, mus, (id) => { selMu = id; rerender(); });
  let pending = null;
  const selQuote = el('span', { class: 'q' });
  const selBar = el('div', { class: 'sel-bar hidden', role: 'region', 'aria-label': '已選取文字' },
    selQuote,
    el('button', { class: 'btn sm primary', type: 'button', onclick: () => pending && createMu(pending.start, pending.end) }, '標記為意義單元'),
    el('button', { class: 'btn sm ghost', style: { color: '#fff' }, type: 'button', onclick: () => { window.getSelection().removeAllRanges(); selBar.classList.add('hidden'); } }, '取消'));
  const onSel = () => {
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    if (!textBox.contains(range.startContainer) || !textBox.contains(range.endContainer)) return;
    const pre = document.createRange();
    pre.selectNodeContents(textBox);
    pre.setEnd(range.startContainer, range.startOffset);
    let start = pre.toString().length;
    let end = start + range.toString().length;
    // 去除選取範圍頭尾空白
    while (start < end && /\s/.test(text[start])) start++;
    while (end > start && /\s/.test(text[end - 1])) end--;
    if (end <= start) return;
    pending = { start, end };
    selQuote.textContent = `「${text.slice(start, end)}」`;
    selBar.classList.remove('hidden');
  };
  textBox.addEventListener('mouseup', onSel);
  textBox.addEventListener('keyup', onSel);
  textBox.addEventListener('touchend', () => setTimeout(onSel, 50));

  async function createMu(start, end) {
    const overlap = mus.find((m) => m.start === start && m.end === end);
    if (overlap) { selMu = overlap.id; rerender(); return; }
    try {
      const id = await add('meaningUnits', {
        responseId: r.id, anonCode: r.anonCode, questionId: qid, start, end, text: text.slice(start, end), note: '', quote: false, divergent: false,
      }, 'create_meaning_unit');
      selMu = id;
      window.getSelection().removeAllRanges();
      toast('已建立意義單元，請於右欄指定代碼', 'ok');
    } catch (e) { toast(errorMessage(e), 'error'); }
  }

  const middle = el('div', { class: 'pane' },
    el('div', { class: 'pane-head' },
      el('span', null, el('span', { class: 'mono' }, r.anonCode), el('span', { class: 'muted small' }, `　${questionLabel(qid)}　${idx + 1}／${list.length}`)),
      el('span', { class: 'row', style: { gap: '6px' } },
        el('button', { class: 'btn xs', type: 'button', disabled: idx <= 0, 'aria-label': '上一位', onclick: () => { selMu = null; go(`#/coding/${qid}/${list[idx - 1].id}`); } }, icon('chevL', 14)),
        el('button', { class: 'btn xs', type: 'button', disabled: idx >= list.length - 1, 'aria-label': '下一位', onclick: () => { selMu = null; go(`#/coding/${qid}/${list[idx + 1].id}`); } }, icon('chevR', 14)))),
    el('div', { class: 'pane-body' },
      el('div', { class: 'small muted', style: { marginBottom: '6px' } }, q.text),
      el('div', { class: 'notice teal small', style: { marginBottom: '10px' } }, '以滑鼠或鍵盤（Shift＋方向鍵）選取文字後，按「標記為意義單元」。已標記的片段以底線顯示，點選可編輯。'),
      textBox,
      selBar,
      el('div', { class: 'row', style: { marginTop: '10px' } },
        el('button', { class: 'btn sm', type: 'button', onclick: () => createMu(0, text.length) }, '整段回答標記為一個意義單元')),
      el('h4', { style: { fontSize: '14.5px', marginTop: '20px' } }, `本回答的意義單元（${mus.length}）`),
      mus.length ? mus.map((m) => el('div', {
        class: `mu-item ${m.id === selMu ? 'on' : ''}`, tabindex: '0', role: 'button', 'aria-pressed': String(m.id === selMu),
        onclick: () => { selMu = m.id; rerender(); },
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selMu = m.id; rerender(); } },
      },
      el('div', { class: 't' }, m.text),
      el('div', { class: 'chips', style: { marginTop: '6px' } },
        codesForMu(m.id).map((c) => chip(c.name)),
        m.quote ? chip('代表性引文', 'theme') : null, m.divergent ? chip('反例／不同觀點', 'cat') : null,
        !codesForMu(m.id).length ? el('span', { class: 'tiny', style: { color: 'var(--danger)' } }, '尚未指定代碼') : null)))
        : el('p', { class: 'small muted' }, '尚未建立意義單元。')));

  /* --- 右欄 --- */
  const right = el('div', { class: 'pane sticky right' }, el('div', { class: 'pane-head' }, '質性編碼與研究備註'),
    el('div', { class: 'pane-body' }, selMu ? muPanel(mus.find((m) => m.id === selMu), r, rerender) : el('div', null,
      el('p', { class: 'small muted' }, '請選取文字建立意義單元，或點選已建立的意義單元進行編碼。'),
      el('h4', { style: { fontSize: '14px' } }, '代碼本摘要'),
      state.codes.length ? el('div', { class: 'chips' }, state.codes.map((c) => chip(`${c.name}（${codeStats(c.id).occurrences}）`)))
        : el('p', { class: 'tiny muted' }, '代碼本目前為空白。建立第一個意義單元後即可新增代碼。'))));

  return el('div', { class: 'coding' }, left, middle, right);
}

function buildHighlights(box, text, mus, onPick) {
  if (!mus.length) { box.textContent = text; return; }
  const cuts = new Set([0, text.length]);
  mus.forEach((m) => { cuts.add(Math.max(0, Math.min(text.length, m.start))); cuts.add(Math.max(0, Math.min(text.length, m.end))); });
  const pts = [...cuts].sort((a, b) => a - b);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]; const b = pts[i + 1];
    const seg = text.slice(a, b);
    const cover = mus.filter((m) => m.start <= a && m.end >= b).sort((x, y) => (x.end - x.start) - (y.end - y.start));
    if (!cover.length) { box.appendChild(document.createTextNode(seg)); continue; }
    const m = cover[0];
    const mark = el('mark', { class: m.id === selMu ? 'sel' : '', title: codesForMu(m.id).map((c) => c.name).join('、') || '未指定代碼', onclick: () => onPick(m.id) }, seg);
    box.appendChild(mark);
  }
}

function muPanel(mu, r, rerender) {
  if (!mu) return el('div');
  const assigned = new Set(state.assignments.filter((a) => a.meaningUnitId === mu.id).map((a) => a.codeId));
  const filterInput = el('input', { class: 'input', placeholder: '搜尋或輸入新代碼名稱', value: codeFilter, 'aria-label': '搜尋代碼' });
  const listBox = el('div', { style: { maxHeight: '300px', overflow: 'auto', margin: '8px 0' } });
  const drawList = () => {
    const f = codeFilter.trim();
    const codes = state.codes.filter((c) => !f || c.name.includes(f));
    mount(listBox, codes.length ? codes.map((c) => {
      const cb = el('input', { type: 'checkbox', checked: assigned.has(c.id) });
      cb.addEventListener('change', () => toggleCode(c, cb.checked));
      return el('label', { class: 'code-check' }, cb, el('span', null, el('span', { class: 'tiny muted' }, `${codeNoLabel(c)} `), c.name,
        c.definition ? el('div', { class: 'tiny muted' }, c.definition) : null));
    }) : el('p', { class: 'tiny muted' }, f ? '沒有符合的代碼，可直接新增。' : '代碼本為空白。'));
  };
  filterInput.addEventListener('input', () => { codeFilter = filterInput.value; drawList(); });
  drawList();

  async function toggleCode(c, on) {
    try {
      if (on) {
        await add('codeAssignments', { codeId: c.id, meaningUnitId: mu.id, responseId: r.id, questionId: mu.questionId, anonCode: r.anonCode }, 'assign_code');
      } else {
        const a = state.assignments.find((x) => x.meaningUnitId === mu.id && x.codeId === c.id);
        if (a) await remove('codeAssignments', a.id, 'unassign_code', { codeId: c.id, meaningUnitId: mu.id });
      }
    } catch (e) { toast(errorMessage(e), 'error'); }
  }

  const newDef = el('input', { class: 'input', placeholder: '代碼定義（選填）', 'aria-label': '新代碼定義' });
  const createCode = async () => {
    const name = filterInput.value.trim();
    if (!name) { toast('請輸入代碼名稱', 'error'); filterInput.focus(); return; }
    if (state.codes.some((c) => c.name === name)) { toast('已有相同名稱的代碼，請直接勾選', 'error'); return; }
    try {
      const id = await add('codes', { codeNo: nextCodeNo(), name, definition: newDef.value.trim(), include: '', exclude: '', memo: '', categoryId: null }, 'create_code');
      await add('codeAssignments', { codeId: id, meaningUnitId: mu.id, responseId: r.id, questionId: mu.questionId, anonCode: r.anonCode }, 'assign_code');
      codeFilter = '';
      toast(`已建立代碼「${name}」並套用`, 'ok');
    } catch (e) { toast(errorMessage(e), 'error'); }
  };
  filterInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); createCode(); } });

  const note = el('textarea', { class: 'input', rows: 3, value: mu.note || '', placeholder: '分析備註（例如：詮釋、疑問、與其他資料的關聯）', 'aria-label': '意義單元分析備註' });
  note.addEventListener('blur', () => { if (note.value !== (mu.note || '')) update('meaningUnits', mu.id, { note: note.value }, 'memo_meaning_unit').catch((e) => toast(errorMessage(e), 'error')); });
  const flag = (key, label) => {
    const cb = el('input', { type: 'checkbox', checked: !!mu[key] });
    cb.addEventListener('change', () => update('meaningUnits', mu.id, { [key]: cb.checked }, `flag_${key}`).catch((e) => toast(errorMessage(e), 'error')));
    return el('label', { class: 'check small' }, cb, el('span', null, label));
  };

  return el('div', null,
    el('div', { class: 'quote' }, el('div', { class: 'answer-text small' }, mu.text), el('div', { class: 'src' }, `${mu.anonCode}｜${questionLabel(mu.questionId)}`)),
    el('h4', { style: { fontSize: '14px', marginTop: '14px' } }, '指定代碼（可複選）'),
    filterInput, listBox,
    el('div', { class: 'row', style: { gap: '6px' } }, el('div', { class: 'grow' }, newDef),
      el('button', { class: 'btn sm primary', type: 'button', onclick: createCode }, icon('plus', 14), '新增代碼')),
    el('h4', { style: { fontSize: '14px', marginTop: '16px' } }, '標記'),
    flag('quote', '列為代表性引文'), flag('divergent', '反例／不同觀點（保留不符合主要主題的資料）'),
    el('h4', { style: { fontSize: '14px', marginTop: '16px' } }, '分析備註'), note,
    el('div', { class: 'row', style: { marginTop: '14px' } },
      el('button', { class: 'btn sm', type: 'button', onclick: () => { selMu = null; rerender(); } }, '完成'),
      el('button', {
        class: 'btn sm', type: 'button', style: { color: 'var(--danger)' },
        onclick: async () => {
          if (!(await confirmDialog('刪除意義單元', '將刪除此意義單元及其代碼對應（學生原始回答不受影響）。', { danger: true, okLabel: '刪除' }))) return;
          const ops = state.assignments.filter((a) => a.meaningUnitId === mu.id).map((a) => ({ type: 'delete', col: 'codeAssignments', id: a.id }));
          await batchUpdate([...ops, { type: 'delete', col: 'meaningUnits', id: mu.id }]);
          await logAction('delete_meaning_unit', { id: mu.id, text: mu.text.slice(0, 200) });
          selMu = null;
        },
      }, icon('trash', 14), '刪除意義單元')));
}

/* ============================== 代碼本 ============================== */

export async function editCodeDialog(c) {
  const f = {
    name: el('input', { class: 'input', value: c ? c.name : '' }),
    definition: el('textarea', { class: 'input', rows: 3, value: c ? c.definition : '' }),
    include: el('textarea', { class: 'input', rows: 2, value: c ? c.include : '' }),
    exclude: el('textarea', { class: 'input', rows: 2, value: c ? c.exclude : '' }),
    memo: el('textarea', { class: 'input', rows: 2, value: c ? c.memo : '' }),
  };
  const lab = (t, n) => el('label', { class: 'field' }, el('span', { class: 'field-label' }, t), n);
  const ok = await modal({
    title: c ? `編輯代碼 ${codeNoLabel(c)}` : '新增代碼',
    body: el('div', null, lab('代碼名稱', f.name), lab('操作性定義', f.definition), lab('納入原則（何種資料適用此代碼）', f.include), lab('排除原則（何種資料不適用）', f.exclude), lab('代碼使用原則／分析備註', f.memo)),
    actions: [{ label: '取消', value: false }, { label: '儲存', kind: 'primary', value: true }],
  });
  if (!ok) return;
  const data = Object.fromEntries(Object.entries(f).map(([k, n]) => [k, n.value.trim()]));
  if (!data.name) { toast('代碼名稱不可空白', 'error'); return; }
  if (state.codes.some((x) => x.name === data.name && (!c || x.id !== c.id))) { toast('已有相同名稱的代碼，可使用「合併」', 'error'); return; }
  try {
    if (c) await update('codes', c.id, data, 'update_code');
    else await add('codes', { ...data, codeNo: nextCodeNo(), categoryId: null }, 'create_code');
    toast('代碼已儲存', 'ok');
  } catch (e) { toast(errorMessage(e), 'error'); }
}

export async function mergeCodeDialog(src) {
  const others = state.codes.filter((c) => c.id !== src.id);
  if (!others.length) { toast('沒有其他代碼可合併', 'error'); return; }
  const sel = selectInput(others.map((c) => [c.id, `${codeNoLabel(c)} ${c.name}`]), others[0].id, () => {});
  const ok = await modal({
    title: `合併代碼「${src.name}」`,
    body: el('div', null, el('p', { class: 'small' }, '將此代碼的所有意義單元對應移至目標代碼，並刪除此代碼。原定義會附加至目標代碼的分析備註。'), el('label', { class: 'field' }, el('span', { class: 'field-label' }, '合併至'), sel)),
    actions: [{ label: '取消', value: false }, { label: '合併', kind: 'primary', value: true }],
  });
  if (!ok) return;
  const target = codeById(sel.value);
  const targetMus = new Set(state.assignments.filter((a) => a.codeId === target.id).map((a) => a.meaningUnitId));
  const ops = [];
  state.assignments.filter((a) => a.codeId === src.id).forEach((a) => {
    if (targetMus.has(a.meaningUnitId)) ops.push({ type: 'delete', col: 'codeAssignments', id: a.id });
    else ops.push({ type: 'update', col: 'codeAssignments', id: a.id, data: { codeId: target.id } });
  });
  const memo = [target.memo, `〔合併自 ${codeNoLabel(src)}「${src.name}」${src.definition ? `：${src.definition}` : ''}〕`].filter(Boolean).join('\n');
  ops.push({ type: 'update', col: 'codes', id: target.id, data: { memo, updatedAtMs: Date.now() } });
  ops.push({ type: 'delete', col: 'codes', id: src.id });
  try {
    await batchUpdate(ops);
    await logAction('merge_code', { from: src.id, fromName: src.name, to: target.id, toName: target.name });
    toast('代碼已合併', 'ok');
  } catch (e) { toast(errorMessage(e), 'error'); }
}

export async function deleteCode(c) {
  const st = codeStats(c.id);
  if (!(await confirmDialog('刪除代碼', `確定刪除「${c.name}」？\n此代碼目前套用於 ${st.occurrences} 個意義單元，相關對應將一併移除（意義單元本身保留）。`, { danger: true, okLabel: '刪除' }))) return;
  const ops = state.assignments.filter((a) => a.codeId === c.id).map((a) => ({ type: 'delete', col: 'codeAssignments', id: a.id }));
  ops.push({ type: 'delete', col: 'codes', id: c.id });
  try { await batchUpdate(ops); await logAction('delete_code', { id: c.id, name: c.name }); toast('代碼已刪除', 'ok'); }
  catch (e) { toast(errorMessage(e), 'error'); }
}

let openCode = null;
function codebook({ rerender }) {
  const rows = state.codes.map((c) => {
    const st = codeStats(c.id);
    const mus = state.assignments.filter((a) => a.codeId === c.id).map((a) => state.meaningUnits.find((m) => m.id === a.meaningUnitId)).filter(Boolean);
    const quotes = mus.filter((m) => m.quote);
    const cat = c.categoryId && categoryById(c.categoryId);
    const main = el('tr', null,
      el('td', { class: 'mono' }, codeNoLabel(c)),
      el('td', null, el('strong', null, c.name), cat ? el('div', null, chip(cat.name, 'cat')) : null),
      el('td', { class: 'pre small', style: { minWidth: '160px' } }, c.definition || '—'),
      el('td', { class: 'pre small' }, c.include || '—'),
      el('td', { class: 'pre small' }, c.exclude || '—'),
      el('td', { class: 'small', style: { minWidth: '200px' } }, quotes.length ? quotes.slice(0, 2).map((m) => el('div', { class: 'quote' }, el('div', { class: 'answer-text' }, m.text), el('div', { class: 'src' }, `${m.anonCode}｜${questionLabel(m.questionId)}`))) : el('span', { class: 'tiny muted' }, '尚未指定（於工作區勾選「列為代表性引文」）')),
      el('td', { class: 'num' }, st.occurrences),
      el('td', { class: 'num' }, st.responses),
      el('td', null, el('div', { class: 'row', style: { gap: '4px' } },
        el('button', { class: 'btn xs', type: 'button', onclick: () => { openCode = openCode === c.id ? null : c.id; rerender(); } }, openCode === c.id ? '收合' : '資料'),
        el('button', { class: 'btn xs', type: 'button', onclick: () => editCodeDialog(c) }, '編輯'),
        el('button', { class: 'btn xs', type: 'button', onclick: () => mergeCodeDialog(c) }, '合併'),
        el('button', { class: 'btn xs', type: 'button', onclick: () => deleteCode(c), 'aria-label': `刪除 ${c.name}` }, icon('trash', 13)))));
    if (openCode !== c.id) return main;
    return [main, el('tr', null, el('td', { colspan: 9, style: { background: '#fafbfc' } },
      mus.length ? mus.map((m) => el('div', { class: 'quote' }, el('div', { class: 'answer-text small' }, m.text),
        el('div', { class: 'src row' }, `${m.anonCode}｜${questionLabel(m.questionId)}`,
          el('a', { href: `#/coding/${m.questionId}/${m.responseId}`, class: 'tiny' }, '開啟原始回答'),
          el('button', { class: `btn xs ${m.quote ? 'on' : ''}`, type: 'button', onclick: () => update('meaningUnits', m.id, { quote: !m.quote }, 'flag_quote') }, m.quote ? '代表性引文 ✓' : '設為代表性引文'))))
        : el('span', { class: 'small muted' }, '尚無套用資料')))];
  });
  return el('div', null,
    el('div', { class: 'row between', style: { marginBottom: '12px' } },
      el('p', { class: 'small muted', style: { margin: 0 } }, '「使用次數」為代碼被套用於意義單元的次數；「涉及問卷數」為提及此代碼的匿名問卷份數。兩者意義不同，且皆不等同於重要性。'),
      el('button', { class: 'btn sm primary', type: 'button', onclick: () => editCodeDialog(null) }, icon('plus', 14), '新增代碼')),
    state.codes.length
      ? el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
        el('thead', null, el('tr', null, ['代碼編號', '代碼名稱', '操作性定義', '納入原則', '排除原則', '代表性引文', '使用次數', '涉及問卷數', ''].map((h, i) => el('th', { class: i === 6 || i === 7 ? 'num' : '' }, h)))),
        el('tbody', null, rows)))
      : el('div', { class: 'card' }, empty('代碼本目前為空白。請依實際資料進行歸納式編碼。', 'code')));
}
