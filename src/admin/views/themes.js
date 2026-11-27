import { el, mount, icon, toast, modal, confirmDialog } from '../../lib/dom.js';
import { errorMessage } from '../../lib/firebase.js';
import { fmtDateTime } from '../../lib/util.js';
import {
  state, survey, codeById, categoryById, themeById, codesInCategory, categoriesInTheme, statsFor, codeStats,
  assignmentsFor, add, update, remove, batchUpdate, logAction, questionLabel, codeNoLabel,
} from '../store.js';
import { pageHead, empty, chip, tabs, selectInput } from '../ui.js';
import { editCodeDialog } from './coding.js';

let tab = 'board';
let codeView = 'unassigned';
let focus = null; // {kind, id}

export function render(root, ctx) {
  if (!survey()) { mount(root, pageHead('類別與主題分析'), empty('尚未建立問卷')); return; }
  mount(root,
    pageHead('類別與主題分析', '將代碼歸納為類別，再將類別歸納為次主題與主題。所有分析結果皆可追溯至原始匿名問卷。'),
    el('div', { class: 'flow', 'aria-label': '分析架構' }, ['學生原始回答', '意義單元', '初始代碼', '類別', '次主題', '主題'].flatMap((t, i) => (i ? ['→', el('span', null, t)] : [el('span', null, t)]))),
    tabs([['board', '分類架構（拖曳調整）'], ['trace', '主題追溯與代表性引文'], ['memos', `分析決策與研究者反思（${state.memos.length}）`]], tab, (k) => { tab = k; ctx.rerender(); }),
    tab === 'board' ? board(ctx) : tab === 'trace' ? trace(ctx) : memos(ctx));
}

/* ---------------- 共用對話框 ---------------- */

async function editNode(kind, node, parentId) {
  const name = el('input', { class: 'input', value: node ? node.name : '' });
  const def = el('textarea', { class: 'input', rows: 4, value: node ? node.definition || '' : '' });
  const label = { category: '類別', theme: '主題', subtheme: '次主題' }[kind];
  const ok = await modal({
    title: `${node ? '編輯' : '新增'}${label}`,
    body: el('div', null,
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, `${label}名稱`), name),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, `${label}定義／說明`), def)),
    actions: [{ label: '取消', value: false }, { label: '儲存', kind: 'primary', value: true }],
  });
  if (!ok || !name.value.trim()) return;
  const data = { name: name.value.trim(), definition: def.value.trim() };
  try {
    if (node) await update(kind === 'category' ? 'categories' : 'themes', node.id, data, `update_${kind}`);
    else if (kind === 'category') await add('categories', { ...data, themeId: null, order: Date.now() }, 'create_category');
    else await add('themes', { ...data, level: kind, parentId: kind === 'subtheme' ? parentId : null, order: Date.now() }, `create_${kind}`);
  } catch (e) { toast(errorMessage(e), 'error'); }
}

async function pick(title, options, current) {
  const sel = selectInput(options, current || '', () => {});
  const ok = await modal({ title, body: el('label', { class: 'field' }, el('span', { class: 'field-label' }, '選擇'), sel), actions: [{ label: '取消', value: false }, { label: '確定', kind: 'primary', value: true }] });
  return ok ? sel.value : undefined;
}

const setCodeCategory = (codeId, catId) => update('codes', codeId, { categoryId: catId || null }, 'assign_code_category').catch((e) => toast(errorMessage(e), 'error'));
const setCategoryTheme = (catId, themeId) => update('categories', catId, { themeId: themeId || null }, 'assign_category_theme').catch((e) => toast(errorMessage(e), 'error'));

function themeOptions() {
  const out = [['', '（不歸入主題）']];
  state.themes.filter((t) => t.level !== 'subtheme').forEach((t) => {
    out.push([t.id, `主題：${t.name}`]);
    state.themes.filter((s) => s.parentId === t.id).forEach((s) => out.push([s.id, `　└ 次主題：${s.name}`]));
  });
  return out;
}

/* ---------------- 拖曳 ---------------- */

function draggable(node, payload) {
  node.setAttribute('draggable', 'true');
  node.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', payload); e.dataTransfer.effectAllowed = 'move'; });
  return node;
}
function dropTarget(node, accept, onDrop) {
  node.addEventListener('dragover', (e) => { e.preventDefault(); node.classList.add('over'); });
  node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('over'); });
  node.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation(); node.classList.remove('over');
    const [kind, id] = e.dataTransfer.getData('text/plain').split(':');
    if (accept.includes(kind)) onDrop(kind, id);
  });
  return node;
}

/* ---------------- 分類架構看板 ---------------- */

function board({ rerender }) {
  const codes = codeView === 'unassigned' ? state.codes.filter((c) => !c.categoryId || !categoryById(c.categoryId)) : state.codes;
  const codeChip = (c, inCat) => {
    const st = codeStats(c.id);
    return draggable(el('div', { class: 'drag-chip' },
      el('span', null, el('span', { class: 'tiny muted' }, `${codeNoLabel(c)} `), c.name, el('span', { class: 'tiny muted' }, `（${st.responses}份）`)),
      el('span', { class: 'row', style: { gap: '2px' } },
        el('button', { class: 'btn xs', type: 'button', title: '歸入類別', 'aria-label': `將 ${c.name} 歸入類別`, onclick: async () => { const v = await pick(`將代碼「${c.name}」歸入類別`, [['', '（未歸類）'], ...state.categories.map((x) => [x.id, x.name])], c.categoryId); if (v !== undefined) setCodeCategory(c.id, v); } }, '歸入'),
        inCat ? el('button', { class: 'btn xs', type: 'button', title: '移出類別', 'aria-label': `將 ${c.name} 移出類別`, onclick: () => setCodeCategory(c.id, null) }, '×') : null)),
    `code:${c.id}`);
  };

  const col1 = dropTarget(el('div', { class: 'col' },
    el('h3', null, '初始代碼', el('button', { class: 'btn xs', type: 'button', onclick: () => editCodeDialog(null) }, icon('plus', 12), '代碼')),
    el('div', { style: { marginBottom: '8px' } }, selectInput([['unassigned', '僅顯示尚未歸類'], ['all', '顯示全部代碼']], codeView, (v) => { codeView = v; rerender(); }, { 'aria-label': '代碼顯示範圍' })),
    codes.length ? codes.map((c) => codeChip(c, false)) : el('div', { class: 'drop-zone-hint' }, state.codes.length ? '所有代碼皆已歸類' : '尚無代碼，請先於「質性編碼」建立'),
    el('div', { class: 'drop-zone-hint', style: { marginTop: '8px' } }, '將代碼拖回此處可取消歸類')), ['code'], (k, id) => setCodeCategory(id, null));

  const catCard = (cat) => {
    const st = statsFor('category', cat.id);
    const chain = cat.themeId ? themeById(cat.themeId) : null;
    return draggable(dropTarget(el('div', { class: 'drop' },
      el('div', { class: 'drop-head' }, el('strong', null, cat.name), el('span', { class: 'tiny muted' }, `${st.responses}份問卷／${st.occurrences}次`)),
      cat.definition ? el('div', { class: 'def' }, cat.definition) : null,
      chain ? el('div', { style: { marginBottom: '6px' } }, chip(chain.name, 'theme')) : null,
      codesInCategory(cat.id).map((c) => codeChip(c, true)),
      el('div', { class: 'drop-zone-hint' }, '拖曳代碼至此'),
      el('div', { class: 'row', style: { gap: '4px', marginTop: '8px' } },
        el('button', { class: 'btn xs', type: 'button', onclick: async () => { const v = await pick(`將類別「${cat.name}」歸入主題`, themeOptions(), cat.themeId); if (v !== undefined) setCategoryTheme(cat.id, v); } }, '歸入主題'),
        el('button', { class: 'btn xs', type: 'button', onclick: () => editNode('category', cat) }, '編輯'),
        el('button', { class: 'btn xs', type: 'button', onclick: () => mergeCategory(cat) }, '合併'),
        el('button', {
          class: 'btn xs', type: 'button', 'aria-label': `刪除類別 ${cat.name}`,
          onclick: async () => {
            if (!(await confirmDialog('刪除類別', `刪除「${cat.name}」？其代碼將變為未歸類（代碼與編碼資料保留）。`, { danger: true, okLabel: '刪除' }))) return;
            await batchUpdate([...codesInCategory(cat.id).map((c) => ({ type: 'update', col: 'codes', id: c.id, data: { categoryId: null } })), { type: 'delete', col: 'categories', id: cat.id }]);
            await logAction('delete_category', { id: cat.id, name: cat.name });
          },
        }, icon('trash', 12)))), ['code'], (k, id) => setCodeCategory(id, cat.id)), `category:${cat.id}`);
  };

  const unthemed = state.categories.filter((c) => !c.themeId || !themeById(c.themeId));
  const col2 = dropTarget(el('div', { class: 'col' },
    el('h3', null, `類別（${state.categories.length}）`, el('button', { class: 'btn xs', type: 'button', onclick: () => editNode('category') }, icon('plus', 12), '類別')),
    state.categories.length ? state.categories.map(catCard) : el('div', { class: 'drop-zone-hint' }, '新增類別後，將代碼拖曳至類別中'),
    unthemed.length && state.themes.length ? el('div', { class: 'tiny muted', style: { marginTop: '6px' } }, `尚有 ${unthemed.length} 個類別未歸入主題`) : null), ['category'], (k, id) => setCategoryTheme(id, null));

  const catMini = (cat) => draggable(el('div', { class: 'drag-chip' }, el('span', null, cat.name, el('span', { class: 'tiny muted' }, `（${statsFor('category', cat.id).responses}份）`)),
    el('button', { class: 'btn xs', type: 'button', 'aria-label': `將 ${cat.name} 移出主題`, onclick: () => setCategoryTheme(cat.id, null) }, '×')), `category:${cat.id}`);

  const themeCard = (t) => {
    const st = statsFor('theme', t.id);
    const subs = state.themes.filter((s) => s.parentId === t.id);
    return dropTarget(el('div', { class: 'drop' },
      el('div', { class: 'drop-head' }, el('strong', null, `主題：${t.name}`), el('span', { class: 'tiny muted' }, `${st.responses}份問卷`)),
      t.definition ? el('div', { class: 'def' }, t.definition) : null,
      state.categories.filter((c) => c.themeId === t.id).map(catMini),
      subs.map((s) => dropTarget(el('div', { class: 'drop sub' },
        el('div', { class: 'drop-head' }, el('strong', null, `次主題：${s.name}`), el('span', { class: 'tiny muted' }, `${statsFor('subtheme', s.id).responses}份`)),
        s.definition ? el('div', { class: 'def' }, s.definition) : null,
        state.categories.filter((c) => c.themeId === s.id).map(catMini),
        el('div', { class: 'drop-zone-hint' }, '拖曳類別至此'),
        el('div', { class: 'row', style: { gap: '4px', marginTop: '6px' } },
          el('button', { class: 'btn xs', type: 'button', onclick: () => editNode('subtheme', s) }, '編輯'),
          el('button', { class: 'btn xs', type: 'button', 'aria-label': `刪除次主題 ${s.name}`, onclick: () => deleteTheme(s) }, icon('trash', 12)))),
      ['category'], (k, id) => setCategoryTheme(id, s.id))),
      el('div', { class: 'drop-zone-hint' }, '拖曳類別至此'),
      el('div', { class: 'row', style: { gap: '4px', marginTop: '8px' } },
        el('button', { class: 'btn xs', type: 'button', onclick: () => editNode('subtheme', null, t.id) }, icon('plus', 12), '次主題'),
        el('button', { class: 'btn xs', type: 'button', onclick: () => editNode('theme', t) }, '編輯'),
        el('button', { class: 'btn xs', type: 'button', onclick: () => { focus = { kind: 'theme', id: t.id }; tab = 'trace'; rerender(); } }, '追溯'),
        el('button', { class: 'btn xs', type: 'button', 'aria-label': `刪除主題 ${t.name}`, onclick: () => deleteTheme(t) }, icon('trash', 12)))),
    ['category'], (k, id) => setCategoryTheme(id, t.id));
  };

  const mains = state.themes.filter((t) => t.level !== 'subtheme');
  const col3 = el('div', { class: 'col' },
    el('h3', null, `主題與次主題（${mains.length}）`, el('button', { class: 'btn xs', type: 'button', onclick: () => editNode('theme') }, icon('plus', 12), '主題')),
    mains.length ? mains.map(themeCard) : el('div', { class: 'drop-zone-hint' }, '新增主題後，將類別拖曳至主題或次主題'));

  return el('div', null,
    el('p', { class: 'small muted' }, '可用滑鼠拖曳，或使用各項目的「歸入」按鈕（支援鍵盤操作）。括號內為提及該項目的匿名問卷數。'),
    el('div', { class: 'board' }, col1, col2, col3));
}

async function mergeCategory(src) {
  const others = state.categories.filter((c) => c.id !== src.id);
  if (!others.length) { toast('沒有其他類別可合併', 'error'); return; }
  const v = await pick(`將類別「${src.name}」合併至`, others.map((c) => [c.id, c.name]), others[0].id);
  if (!v) return;
  const target = categoryById(v);
  const def = [target.definition, `〔合併自「${src.name}」${src.definition ? `：${src.definition}` : ''}〕`].filter(Boolean).join('\n');
  await batchUpdate([
    ...codesInCategory(src.id).map((c) => ({ type: 'update', col: 'codes', id: c.id, data: { categoryId: target.id } })),
    { type: 'update', col: 'categories', id: target.id, data: { definition: def } },
    { type: 'delete', col: 'categories', id: src.id },
  ]);
  await logAction('merge_category', { from: src.name, to: target.name });
  toast('類別已合併', 'ok');
}

async function deleteTheme(t) {
  const label = t.level === 'subtheme' ? '次主題' : '主題';
  if (!(await confirmDialog(`刪除${label}`, `刪除「${t.name}」？其下的類別將變為未歸入主題（類別與代碼保留）。`, { danger: true, okLabel: '刪除' }))) return;
  const subs = state.themes.filter((s) => s.parentId === t.id);
  const ids = [t.id, ...subs.map((s) => s.id)];
  await batchUpdate([
    ...state.categories.filter((c) => ids.includes(c.themeId)).map((c) => ({ type: 'update', col: 'categories', id: c.id, data: { themeId: null } })),
    ...subs.map((s) => ({ type: 'delete', col: 'themes', id: s.id })),
    { type: 'delete', col: 'themes', id: t.id },
  ]);
  await logAction('delete_theme', { name: t.name, level: t.level });
}

/* ---------------- 主題追溯 ---------------- */

function trace({ rerender }) {
  const nodeBtn = (kind, item, label, cls) => {
    const st = kind === 'code' ? codeStats(item.id) : statsFor(kind, item.id);
    const on = focus && focus.kind === kind && focus.id === item.id;
    return el('span', { class: 'node' },
      el('button', { class: `btn xs ${on ? 'on' : ''}`, type: 'button', onclick: () => { focus = { kind, id: item.id }; rerender(); } }, label),
      chip(item.name, cls),
      el('span', { class: 'tiny muted' }, `${st.responses}份問卷${kind === 'code' ? `／出現${st.occurrences}次` : `／代碼出現${st.occurrences}次`}`));
  };
  const catNode = (c) => el('li', null, nodeBtn('category', c, '類別', 'cat'),
    el('ul', null, codesInCategory(c.id).map((code) => el('li', null, nodeBtn('code', code, '代碼', '')))));
  const mains = state.themes.filter((t) => t.level !== 'subtheme');
  const tree = el('div', { class: 'tree' }, el('ul', null,
    mains.map((t) => el('li', null, nodeBtn('theme', t, '主題', 'theme'),
      el('ul', null,
        state.themes.filter((s) => s.parentId === t.id).map((s) => el('li', null, nodeBtn('subtheme', s, '次主題', 'theme'),
          el('ul', null, state.categories.filter((c) => c.themeId === s.id).map(catNode)))),
        state.categories.filter((c) => c.themeId === t.id).map(catNode))))));

  const looseCats = state.categories.filter((c) => !c.themeId || !themeById(c.themeId));
  const looseCodes = state.codes.filter((c) => !c.categoryId || !categoryById(c.categoryId));

  return el('div', { class: 'grid split' },
    el('div', { class: 'card' },
      el('h3', { class: 'section-title' }, '分析架構'),
      mains.length ? tree : el('p', { class: 'small muted' }, '尚未建立主題。'),
      (looseCats.length || looseCodes.length) ? el('div', { style: { marginTop: '18px' } },
        el('h4', { style: { fontSize: '14px' } }, '尚未歸入上層的項目（保留，不強制歸類）'),
        el('div', { class: 'tree' }, el('ul', null,
          looseCats.map(catNode),
          looseCodes.map((c) => el('li', null, nodeBtn('code', c, '代碼', '')))))) : null,
      el('p', { class: 'tiny muted', style: { marginTop: '16px' } }, '「份問卷」為提及該項目的匿名問卷數；「出現次數」為代碼被套用於意義單元的次數。請勿單純以出現頻率判定主題的重要性。')),
    el('div', { class: 'card' }, focus ? detail(focus, rerender) : empty('點選左側項目，檢視其對應的原始回答、代表性引文與反例。', 'theme')));
}

function detail(f, rerender) {
  const item = f.kind === 'code' ? codeById(f.id) : f.kind === 'category' ? categoryById(f.id) : themeById(f.id);
  if (!item) return empty('此項目已不存在');
  const as = assignmentsFor(f.kind, f.id);
  const st = f.kind === 'code' ? codeStats(f.id) : statsFor(f.kind, f.id);
  const muIds = [...new Set(as.map((a) => a.meaningUnitId))];
  const mus = muIds.map((id) => state.meaningUnits.find((m) => m.id === id)).filter(Boolean).sort((a, b) => a.anonCode.localeCompare(b.anonCode));
  const quotes = mus.filter((m) => m.quote);
  const divergent = mus.filter((m) => m.divergent);
  const label = { theme: '主題', subtheme: '次主題', category: '類別', code: '代碼' }[f.kind];
  const muNode = (m) => el('div', { class: 'quote' },
    el('div', { class: 'answer-text small' }, m.text),
    el('div', { class: 'src row' },
      `${m.anonCode}｜${questionLabel(m.questionId)}｜代碼：${state.assignments.filter((a) => a.meaningUnitId === m.id).map((a) => (codeById(a.codeId) || {}).name).filter(Boolean).join('、')}`,
      el('a', { class: 'tiny', href: `#/coding/${m.questionId}/${m.responseId}` }, '開啟原始問卷'),
      el('button', { class: `btn xs ${m.quote ? 'on' : ''}`, type: 'button', onclick: () => update('meaningUnits', m.id, { quote: !m.quote }, 'flag_quote') }, m.quote ? '代表性引文 ✓' : '選為代表性引文'),
      el('button', { class: `btn xs ${m.divergent ? 'on' : ''}`, type: 'button', onclick: () => update('meaningUnits', m.id, { divergent: !m.divergent }, 'flag_divergent') }, m.divergent ? '反例 ✓' : '標記反例')));
  const relatedMemos = state.memos.filter((x) => x.targetKind === f.kind && x.targetId === f.id);
  return el('div', null,
    el('div', { class: 'row between' }, el('h3', { style: { margin: 0 } }, `${label}：${item.name}`),
      f.kind !== 'code' ? el('button', { class: 'btn xs', type: 'button', onclick: () => editNode(f.kind, item) }, '編輯定義') : el('button', { class: 'btn xs', type: 'button', onclick: () => editCodeDialog(item) }, '編輯代碼')),
    el('p', { class: 'pre small', style: { marginTop: '8px' } }, item.definition || el('span', { class: 'muted' }, '（尚未撰寫定義）')),
    el('div', { class: 'row', style: { margin: '10px 0' } },
      el('span', { class: 'badge teal' }, `提及的匿名問卷數：${st.responses}`),
      el('span', { class: 'badge' }, `代碼出現次數：${st.occurrences}`),
      el('span', { class: 'badge' }, `意義單元數：${mus.length}`)),
    el('h4', { style: { fontSize: '14.5px', marginTop: '16px' } }, `代表性引文（${quotes.length}）`),
    quotes.length ? quotes.map(muNode) : el('p', { class: 'tiny muted' }, '尚未選擇。可於下方資料中點選「選為代表性引文」。'),
    el('h4', { style: { fontSize: '14.5px', marginTop: '16px' } }, `反例／不同觀點（${divergent.length}）`),
    divergent.length ? divergent.map(muNode) : el('p', { class: 'tiny muted' }, '尚未標記。'),
    relatedMemos.length ? el('div', null, el('h4', { style: { fontSize: '14.5px', marginTop: '16px' } }, '相關分析紀錄'), relatedMemos.map((m) => el('div', { class: 'notice small', style: { marginBottom: '6px' } }, el('strong', null, `${m.kind}｜`), m.text))) : null,
    el('details', { style: { marginTop: '16px' }, open: mus.length <= 15 },
      el('summary', { style: { cursor: 'pointer', fontWeight: 500, color: 'var(--navy)' } }, `全部對應的原始資料（${mus.length} 個意義單元）`),
      mus.map(muNode)));
}

/* ---------------- 分析備註與反思 ---------------- */

const MEMO_KINDS = ['分析決策', '研究者反思', '分析備註', '反例紀錄', '主題定義修訂'];

function targetOptions() {
  return [['', '（整體分析，不指定對象）'],
    ...state.themes.map((t) => [`${t.level === 'subtheme' ? 'subtheme' : 'theme'}:${t.id}`, `${t.level === 'subtheme' ? '次主題' : '主題'}：${t.name}`]),
    ...state.categories.map((c) => [`category:${c.id}`, `類別：${c.name}`]),
    ...state.codes.map((c) => [`code:${c.id}`, `代碼：${c.name}`])];
}
function targetName(m) {
  if (!m.targetKind) return '整體分析';
  const item = m.targetKind === 'code' ? codeById(m.targetId) : m.targetKind === 'category' ? categoryById(m.targetId) : themeById(m.targetId);
  const label = { theme: '主題', subtheme: '次主題', category: '類別', code: '代碼' }[m.targetKind];
  return item ? `${label}：${item.name}` : `${label}（已刪除）`;
}

function memos() {
  const kind = selectInput(MEMO_KINDS.map((k) => [k, k]), MEMO_KINDS[0], () => {}, { 'aria-label': '紀錄類型' });
  const target = selectInput(targetOptions(), '', () => {}, { 'aria-label': '對象' });
  const text = el('textarea', { class: 'input', rows: 5, placeholder: '記錄分析決策、編碼調整理由、研究者立場與反思、反例的處理方式等。', 'aria-label': '紀錄內容' });
  const save = async () => {
    if (!text.value.trim()) { toast('請輸入內容', 'error'); return; }
    const [tk, tid] = target.value ? target.value.split(':') : [null, null];
    try {
      await add('researchMemos', { kind: kind.value, targetKind: tk, targetId: tid, text: text.value.trim(), author: state.user.email }, 'create_memo');
      text.value = '';
      toast('已新增紀錄', 'ok');
    } catch (e) { toast(errorMessage(e), 'error'); }
  };
  return el('div', { class: 'grid split' },
    el('div', { class: 'card' },
      el('h3', { class: 'section-title' }, '新增紀錄'),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '類型'), kind),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '對象'), target),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '內容'), text),
      el('button', { class: 'btn primary', type: 'button', style: { marginTop: '12px' }, onclick: save }, '儲存紀錄')),
    el('div', null, state.memos.length ? state.memos.map((m) => el('div', { class: 'card', style: { padding: '16px 18px', marginBottom: '10px' } },
      el('div', { class: 'row between' },
        el('div', { class: 'row' }, el('span', { class: 'badge gold' }, m.kind), el('span', { class: 'small' }, targetName(m))),
        el('span', { class: 'tiny muted' }, `${m.author || ''}　${fmtDateTime(m.createdAtMs)}`)),
      el('div', { class: 'pre', style: { marginTop: '8px' } }, m.text),
      el('div', { class: 'row', style: { marginTop: '8px' } },
        el('button', {
          class: 'btn xs', type: 'button',
          onclick: async () => {
            const ta = el('textarea', { class: 'input', rows: 6, value: m.text });
            const ok = await modal({ title: '編輯紀錄', body: ta, actions: [{ label: '取消', value: false }, { label: '儲存', kind: 'primary', value: true }] });
            if (ok) update('researchMemos', m.id, { text: ta.value }, 'update_memo');
          },
        }, '編輯'),
        el('button', { class: 'btn xs', type: 'button', onclick: async () => { if (await confirmDialog('刪除紀錄', '確定刪除此筆紀錄？', { danger: true, okLabel: '刪除' })) remove('researchMemos', m.id, 'delete_memo'); } }, icon('trash', 12)))))
      : el('div', { class: 'card' }, empty('尚無分析紀錄'))));
}
