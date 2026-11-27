// 資料匯出：Excel（多工作表）、CSV（UTF-8 BOM、防公式注入）、Word（正式學術格式）、PDF（列印）、JSON（備份）
// 匯出內容僅含匿名編號與回答，不含任何姓名、帳號、電子郵件等識別資訊。
import { el } from './dom.js';
import { toCsv, downloadBlob, safeFileName, todayStr, countChars, toDate } from './util.js';
import {
  state, survey, allQuestions, answerOf, questionLabel, questionText, codesForAnswer, categoriesForAnswer, themesForAnswer,
  codeById, categoryById, themeById, themeChain, codeStats, statsFor, codesInCategory, assignmentsFor, codeNoLabel,
  questionsForResponse, questionStats,
} from '../admin/store.js';

/* ============================== 表格資料 ============================== */

const join = (arr) => arr.map((x) => x.name).join('、');

export function tableOverview() {
  const s = survey();
  const qst = questionStats();
  const rows = [
    ['問卷名稱', s.title], ['學期／梯次', s.semester || ''], ['匯出日期', new Date().toLocaleDateString('zh-TW')],
    ['已提交問卷總數', state.responses.length], ['問卷版本數', state.versions.length],
    ['預計填答人數', s.expectedCount || '未設定'],
    ['回收率', s.expectedCount ? `${Math.round((state.responses.length / s.expectedCount) * 1000) / 10}%` : '未設定預計人數，不計算'],
    ['代碼數', state.codes.length], ['類別數', state.categories.length],
    ['主題數', state.themes.filter((t) => t.level !== 'subtheme').length], ['次主題數', state.themes.filter((t) => t.level === 'subtheme').length],
    ['意義單元數', state.meaningUnits.length], ['', ''],
    ['題號', '題目／有效回答數／未回答數／平均字數'],
    ...qst.map((x) => [x.label, `${x.q.text}／${x.answered}／${x.unanswered}／${x.avgChars}`]),
    ['', ''], ['說明', '回答字數僅為描述性資訊，不代表學習投入程度或資料品質。'],
  ];
  return { headers: ['項目', '內容'], rows };
}

export function tableAllResponses() {
  const qs = allQuestions();
  return {
    headers: ['匿名編號', '問卷版本', '有效填答題數', '回答總字數', ...qs.map((q, i) => `Q${i + 1} ${q.text}`)],
    rows: state.responses.map((r) => [r.anonCode, `v${r.versionNo || 1}`, r.answeredCount, r.totalChars, ...qs.map((q) => answerOf(r, q.id))]),
  };
}

export function tableQuestion(qid, rows) {
  const list = rows || state.responses.filter((r) => answerOf(r, qid).trim());
  return {
    headers: ['匿名編號', '學生原始回答', '字數', '質性代碼', '類別', '主題／次主題', '重要引文', '研究備註'],
    rows: list.map((r) => {
      const ann = state.annotations[r.id] || {};
      return [r.anonCode, answerOf(r, qid), countChars(answerOf(r, qid)), join(codesForAnswer(r.id, qid)), join(categoriesForAnswer(r.id, qid)),
        join(themesForAnswer(r.id, qid)), ann.starred && ann.starred[qid] ? '是' : '', (ann.qNotes && ann.qNotes[qid]) || ''];
    }),
  };
}

export function tableCoding() {
  const rows = [];
  [...state.meaningUnits].sort((a, b) => a.anonCode.localeCompare(b.anonCode) || questionLabel(a.questionId).localeCompare(questionLabel(b.questionId), 'en', { numeric: true }) || a.start - b.start).forEach((m) => {
    const as = state.assignments.filter((a) => a.meaningUnitId === m.id);
    const codes = as.map((a) => codeById(a.codeId)).filter(Boolean);
    const base = [m.anonCode, questionLabel(m.questionId), m.text, `${m.start}-${m.end}`];
    const tail = [m.quote ? '是' : '', m.divergent ? '是' : '', m.note || ''];
    if (!codes.length) rows.push([...base, '', '（未指定代碼）', '', '', '', ...tail]);
    codes.forEach((c) => {
      const cat = c.categoryId && categoryById(c.categoryId);
      const ch = cat ? themeChain(cat.id) : {};
      rows.push([...base, codeNoLabel(c), c.name, cat ? cat.name : '', ch.subtheme ? ch.subtheme.name : '', ch.theme ? ch.theme.name : '', ...tail]);
    });
  });
  return { headers: ['匿名編號', '題號', '意義單元（原文）', '原文位置', '代碼編號', '代碼', '類別', '次主題', '主題', '代表性引文', '反例／不同觀點', '分析備註'], rows };
}

export function tableCodebook() {
  return {
    headers: ['代碼編號', '代碼名稱', '操作性定義', '納入原則', '排除原則', '使用原則／分析備註', '所屬類別', '使用次數', '涉及的匿名問卷數', '代表性引文'],
    rows: state.codes.map((c) => {
      const st = codeStats(c.id);
      const quotes = assignmentsFor('code', c.id).map((a) => state.meaningUnits.find((m) => m.id === a.meaningUnitId)).filter((m) => m && m.quote);
      return [codeNoLabel(c), c.name, c.definition || '', c.include || '', c.exclude || '', c.memo || '', c.categoryId && categoryById(c.categoryId) ? categoryById(c.categoryId).name : '',
        st.occurrences, st.responses, quotes.map((m) => `「${m.text}」（${m.anonCode}，${questionLabel(m.questionId)}）`).join('\n')];
    }),
  };
}

export function tableThemes() {
  const rows = [];
  const pushCats = (theme, sub, cats) => cats.forEach((cat) => {
    const codes = codesInCategory(cat.id);
    rows.push([theme ? theme.name : '（未歸入主題）', theme ? theme.definition || '' : '', sub ? sub.name : '', cat.name, cat.definition || '',
      codes.map((c) => `${codeNoLabel(c)} ${c.name}`).join('、'), statsFor('category', cat.id).responses, theme ? statsFor('theme', theme.id).responses : '']);
  });
  state.themes.filter((t) => t.level !== 'subtheme').forEach((t) => {
    const direct = state.categories.filter((c) => c.themeId === t.id);
    const subs = state.themes.filter((x) => x.parentId === t.id);
    if (!direct.length && !subs.length) rows.push([t.name, t.definition || '', '', '', '', '', '', statsFor('theme', t.id).responses]);
    pushCats(t, null, direct);
    subs.forEach((s) => {
      const cats = state.categories.filter((c) => c.themeId === s.id);
      if (!cats.length) rows.push([t.name, t.definition || '', s.name, '', '', '', '', statsFor('theme', t.id).responses]);
      pushCats(t, s, cats);
    });
  });
  pushCats(null, null, state.categories.filter((c) => !c.themeId || !themeById(c.themeId)));
  return { headers: ['主題', '主題定義', '次主題', '類別', '類別定義', '包含代碼', '提及該類別的匿名問卷數', '提及該主題的匿名問卷數'], rows };
}

export function tableQuotes() {
  const rows = [];
  state.meaningUnits.filter((m) => m.quote).forEach((m) => {
    const codes = state.assignments.filter((a) => a.meaningUnitId === m.id).map((a) => codeById(a.codeId)).filter(Boolean);
    const cats = [...new Set(codes.map((c) => c.categoryId).filter(Boolean))].map(categoryById).filter(Boolean);
    const themes = [...new Set(cats.map((c) => { const ch = themeChain(c.id); return ch.theme && ch.theme.name; }).filter(Boolean))];
    rows.push(['意義單元', themes.join('、'), join(cats), join(codes), m.anonCode, questionLabel(m.questionId), m.text, m.divergent ? '是' : '']);
  });
  state.responses.forEach((r) => {
    const st = (state.annotations[r.id] || {}).starred || {};
    Object.entries(st).filter(([, v]) => v).forEach(([qid]) => rows.push(['逐題彙整標記（整段回答）', '', '', join(codesForAnswer(r.id, qid)), r.anonCode, questionLabel(qid), answerOf(r, qid), '']));
  });
  return { headers: ['來源', '主題', '類別', '代碼', '匿名編號', '題號', '引文（原文）', '反例／不同觀點'], rows };
}

export function tableMemos() {
  const rows = state.memos.map((m) => [m.kind, m.targetKind ? `${m.targetKind}:${(m.targetKind === 'code' ? codeById(m.targetId) : m.targetKind === 'category' ? categoryById(m.targetId) : themeById(m.targetId) || {}).name || '(已刪除)'}` : '整體分析', '', m.text, m.author || '', fmtDate(m.createdAtMs)]);
  state.responses.forEach((r) => {
    const a = state.annotations[r.id];
    if (!a) return;
    if (a.note) rows.push(['個別問卷備註', r.anonCode, '', a.note, '', fmtDate(a.updatedAtMs)]);
    Object.entries(a.qNotes || {}).filter(([, v]) => v).forEach(([qid, v]) => rows.push(['逐題備註', r.anonCode, questionLabel(qid), v, '', '']));
    if (a.important) rows.push(['標記重要資料', r.anonCode, '', '是', '', '']);
    Object.entries(a.editedAnswers || {}).forEach(([qid, v]) => rows.push(['分析用副本（去識別化／整理）', r.anonCode, questionLabel(qid), v.text, '', fmtDate(v.updatedAtMs)]));
  });
  state.meaningUnits.filter((m) => m.note).forEach((m) => rows.push(['意義單元分析備註', m.anonCode, questionLabel(m.questionId), `「${m.text}」\n${m.note}`, '', '']));
  return { headers: ['類型', '對象／匿名編號', '題號', '內容', '紀錄者', '日期'], rows };
}

function fmtDate(ms) { const d = toDate(ms); return d ? d.toLocaleDateString('zh-TW') : ''; }

/* ============================== CSV ============================== */

export function downloadCsv(name, t) {
  downloadBlob(new Blob([toCsv(t.headers, t.rows)], { type: 'text/csv;charset=utf-8' }), `${safeFileName(name)}_${todayStr()}.csv`);
}

/* ============================== Excel ============================== */

async function workbook() {
  const mod = await import('exceljs');
  const ExcelJS = mod.default || mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = '質性研究資料管理與分析中心';
  wb.created = new Date();
  return wb;
}
function addSheet(wb, name, t, widths) {
  const ws = wb.addWorksheet(name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow(t.headers);
  // 學生回答以「文字」型別寫入，Excel 不會將其視為公式執行
  t.rows.forEach((r) => ws.addRow(r.map((v) => (v === null || v === undefined ? '' : v))));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF14243A' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  ws.columns.forEach((col, i) => {
    const longest = Math.max(...t.rows.slice(0, 200).map((r) => String(r[i] ?? '').length), String(t.headers[i]).length);
    col.width = widths && widths[i] ? widths[i] : Math.min(70, Math.max(10, longest * 1.6));
    col.alignment = { wrapText: true, vertical: 'top' };
  });
  return ws;
}
async function saveWb(wb, name) {
  const buf = await wb.xlsx.writeBuffer();
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${safeFileName(name)}_${todayStr()}.xlsx`);
}

export async function exportAllXlsx() {
  const wb = await workbook();
  addSheet(wb, '問卷總覽', tableOverview(), [22, 90]);
  addSheet(wb, '全部學生回答', tableAllResponses());
  allQuestions().forEach((q, i) => addSheet(wb, `Q${i + 1}回答彙整`, tableQuestion(q.id), [12, 70, 8, 24, 20, 20, 10, 30]));
  addSheet(wb, '質性編碼資料', tableCoding());
  addSheet(wb, '代碼本', tableCodebook());
  addSheet(wb, '類別與主題', tableThemes());
  addSheet(wb, '代表性引文', tableQuotes());
  addSheet(wb, '研究者備註', tableMemos());
  await saveWb(wb, `${survey().title}_研究資料`);
}

/* ============================== Word / 列印共用區塊模型 ============================== */
// blocks: {t:'h1'|'h2'|'h3'|'p'|'note'|'table'|'quote'|'pagebreak', text, headers, rows, src}

function blocksQuestion(qid, rows) {
  const qi = allQuestions().findIndex((q) => q.id === qid);
  const list = rows || state.responses.filter((r) => answerOf(r, qid).trim());
  return [
    { t: 'h2', text: `第${qi + 1}題　${questionText(qid)}` },
    { t: 'p', text: `有效回答 ${state.responses.filter((r) => answerOf(r, qid).trim()).length} 份；以下依匿名編號排列${rows ? `（目前篩選 ${list.length} 份）` : ''}。` },
    { t: 'table', headers: ['匿名編號', '學生原始回答', '質性代碼'], rows: list.map((r) => [r.anonCode, answerOf(r, qid), join(codesForAnswer(r.id, qid))]), widths: [14, 64, 22] },
  ];
}

function blocksAllByQuestion() {
  return allQuestions().flatMap((q, i) => [...(i ? [{ t: 'pagebreak' }] : []), ...blocksQuestion(q.id)]);
}

function muQuote(m) { return { t: 'quote', text: m.text, src: `${m.anonCode}，${questionLabel(m.questionId)}` }; }

function blocksThemes({ withQuotes = true } = {}) {
  const out = [];
  const catBlock = (cat, level) => {
    const st = statsFor('category', cat.id);
    out.push({ t: level, text: `類別：${cat.name}` });
    if (cat.definition) out.push({ t: 'p', text: `定義：${cat.definition}` });
    out.push({ t: 'p', text: `包含代碼：${codesInCategory(cat.id).map((c) => `${c.name}（${codeStats(c.id).responses}份）`).join('、') || '—'}；提及此類別的匿名問卷數：${st.responses} 份。` });
    if (withQuotes) {
      const mus = assignmentsFor('category', cat.id).map((a) => state.meaningUnits.find((m) => m.id === a.meaningUnitId)).filter(Boolean);
      const uniq = [...new Map(mus.map((m) => [m.id, m])).values()];
      uniq.filter((m) => m.quote).forEach((m) => out.push(muQuote(m)));
      const div = uniq.filter((m) => m.divergent);
      if (div.length) { out.push({ t: 'p', text: '反例／不同觀點：' }); div.forEach((m) => out.push(muQuote(m))); }
    }
  };
  const mains = state.themes.filter((t) => t.level !== 'subtheme');
  mains.forEach((t, i) => {
    const st = statsFor('theme', t.id);
    out.push({ t: 'h2', text: `主題${i + 1}：${t.name}` });
    if (t.definition) out.push({ t: 'p', text: `主題定義：${t.definition}` });
    out.push({ t: 'p', text: `提及此主題的匿名問卷數：${st.responses} 份（代碼出現次數 ${st.occurrences} 次）。` });
    state.categories.filter((c) => c.themeId === t.id).forEach((c) => catBlock(c, 'h3'));
    state.themes.filter((s) => s.parentId === t.id).forEach((s) => {
      out.push({ t: 'h3', text: `次主題：${s.name}` });
      if (s.definition) out.push({ t: 'p', text: `定義：${s.definition}` });
      out.push({ t: 'p', text: `提及此次主題的匿名問卷數：${statsFor('subtheme', s.id).responses} 份。` });
      state.categories.filter((c) => c.themeId === s.id).forEach((c) => catBlock(c, 'h3'));
    });
  });
  const loose = state.categories.filter((c) => !c.themeId || !themeById(c.themeId));
  if (loose.length) { out.push({ t: 'h2', text: '尚未歸入主題的類別' }); loose.forEach((c) => catBlock(c, 'h3')); }
  const looseCodes = state.codes.filter((c) => !c.categoryId || !categoryById(c.categoryId));
  if (looseCodes.length) out.push({ t: 'h2', text: '尚未歸入類別的代碼' }, { t: 'p', text: looseCodes.map((c) => `${c.name}（${codeStats(c.id).responses}份）`).join('、') });
  if (!out.length) out.push({ t: 'p', text: '尚未建立類別或主題。' });
  return out;
}

function blocksCodebook() {
  const t = tableCodebook();
  return [{ t: 'h2', text: '代碼本' }, { t: 'table', headers: ['編號', '代碼', '操作性定義', '納入原則', '排除原則', '使用次數', '涉及問卷數'], rows: t.rows.map((r) => [r[0], r[1], r[2], r[3], r[4], r[7], r[8]]), widths: [8, 14, 28, 20, 20, 5, 5] }];
}

function blocksQuotes() {
  const quotes = state.meaningUnits.filter((m) => m.quote);
  return [{ t: 'h2', text: '代表性引文' }, ...(quotes.length ? quotes.sort((a, b) => a.anonCode.localeCompare(b.anonCode)).map((m) => {
    const codes = state.assignments.filter((a) => a.meaningUnitId === m.id).map((a) => codeById(a.codeId)).filter(Boolean);
    return { ...muQuote(m), src: `${m.anonCode}，${questionLabel(m.questionId)}；代碼：${join(codes) || '—'}` };
  }) : [{ t: 'p', text: '尚未選擇代表性引文。' }])];
}

function blocksAnalysis() {
  return [
    { t: 'h2', text: '分析架構' },
    { t: 'p', text: `學生原始回答 → 意義單元（${state.meaningUnits.length}）→ 初始代碼（${state.codes.length}）→ 類別（${state.categories.length}）→ 次主題（${state.themes.filter((t) => t.level === 'subtheme').length}）→ 主題（${state.themes.filter((t) => t.level !== 'subtheme').length}）` },
    ...blocksThemes(), { t: 'pagebreak' }, ...blocksCodebook(),
  ];
}

function blocksReport() {
  const s = survey();
  const qst = questionStats();
  const accepted = state.ai.filter((a) => a.status === 'accepted');
  const memos = state.memos;
  const out = [
    { t: 'note', text: '本報告由系統依研究者完成之質性編碼結果自動彙整。資料描述與引文皆可追溯至匿名問卷；結果詮釋、討論與教學建議請由研究者依分析歷程撰寫（以【研究者撰寫】標示處）。' },
    { t: 'h2', text: '一、資料蒐集概況' },
    { t: 'p', text: `本調查「${s.title}」${s.semester ? `（${s.semester}）` : ''}採匿名、自願填答之開放式問卷，共 ${qst.length} 題，回收有效問卷 ${state.responses.length} 份${s.expectedCount ? `，以預計填答人數 ${s.expectedCount} 人計，回收率為 ${Math.round((state.responses.length / s.expectedCount) * 1000) / 10}%` : ''}。各題填答情形如下表。` },
    { t: 'table', headers: ['題號', '題目', '有效回答', '未回答'], rows: qst.map((x) => [x.label, x.q.text, x.answered, x.unanswered]), widths: [8, 70, 11, 11] },
    { t: 'h2', text: '二、資料分析方法' },
    { t: 'p', text: `研究者採開放式、歸納式質性內容分析，逐題閱讀學生回答，選取意義單元並進行初始編碼，再將相近代碼歸納為類別，並進一步整合為次主題與主題。本次分析共建立意義單元 ${state.meaningUnits.length} 個、初始代碼 ${state.codes.length} 個、類別 ${state.categories.length} 個、主題 ${state.themes.filter((t) => t.level !== 'subtheme').length} 個。統計時區分代碼出現次數與提及之匿名問卷數，且不以出現頻率作為判定主題重要性的唯一依據。` },
    { t: 'p', text: '【研究者撰寫】編碼者人數、檢核方式（例如同儕檢核、共識討論）、研究者立場與反思。' },
    { t: 'h2', text: '三、教學現況與學習需求分析結果' },
    ...blocksThemes(),
    { t: 'p', text: '【研究者撰寫】各主題之綜合詮釋。' },
    { t: 'h2', text: '四、分析決策與研究者反思紀錄' },
    ...(memos.length ? memos.map((m) => ({ t: 'p', text: `〔${m.kind}〕${m.text}` })) : [{ t: 'p', text: '（尚無紀錄）' }]),
    { t: 'h2', text: '五、結論與教學改善建議' },
    { t: 'p', text: '【研究者撰寫】' },
  ];
  if (accepted.length) {
    out.push({ t: 'h2', text: '附錄：經研究者確認之AI輔助分析摘要' }, { t: 'note', text: '下列內容由AI產生並經研究者審閱標記為「接受」，僅作為分析參考，不直接作為研究結果。' });
    accepted.forEach((a) => { if (a.result && a.result.summary) out.push({ t: 'p', text: a.result.summary }); if (a.researcherNote) out.push({ t: 'p', text: `研究者註記：${a.researcherNote}` }); });
  }
  return out;
}

export const DOC_KINDS = {
  allByQuestion: ['全部問卷逐題彙整', blocksAllByQuestion],
  analysis: ['質性分析結果', blocksAnalysis],
  themes: ['類別及主題整理', () => blocksThemes({ withQuotes: false })],
  quotes: ['代表性引文', blocksQuotes],
  report: ['教學現況與學習需求分析報告', blocksReport],
};

/* ---- Word 產生器 ---- */

async function toDocx(title, blocks) {
  const d = await import('docx');
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle, AlignmentType, PageBreak, ShadingType } = d;
  const font = { ascii: 'Times New Roman', hAnsi: 'Times New Roman', eastAsia: '新細明體' };
  const run = (text, opts = {}) => new TextRun({ text: String(text ?? ''), font, ...opts });
  const multiline = (text, opts) => String(text ?? '').split('\n').map((line, i) => new TextRun({ text: line, font, break: i ? 1 : 0, ...opts }));
  const border = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
  const borders = { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border };
  const children = [
    new Paragraph({ heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, children: [run(title, { bold: true, size: 32 })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 240 }, children: [run(`${survey().title}${survey().semester ? `｜${survey().semester}` : ''}｜產出日期：${new Date().toLocaleDateString('zh-TW')}`, { size: 20 })] }),
  ];
  for (const b of blocks) {
    if (b.t === 'pagebreak') children.push(new Paragraph({ children: [new PageBreak()] }));
    else if (b.t === 'h1' || b.t === 'h2' || b.t === 'h3') {
      children.push(new Paragraph({ heading: b.t === 'h3' ? HeadingLevel.HEADING_3 : b.t === 'h2' ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_1, spacing: { before: 240, after: 120 }, children: [run(b.text, { bold: true, size: b.t === 'h3' ? 24 : 28 })] }));
    } else if (b.t === 'p') children.push(new Paragraph({ spacing: { after: 120, line: 360 }, children: multiline(b.text, { size: 24 }) }));
    else if (b.t === 'note') children.push(new Paragraph({ spacing: { after: 160 }, shading: { type: ShadingType.CLEAR, fill: 'F2F2F2' }, children: multiline(b.text, { size: 20, italics: true }) }));
    else if (b.t === 'quote') {
      children.push(new Paragraph({ indent: { left: 567 }, spacing: { after: 60, line: 340 }, children: [run('「'), ...multiline(b.text, { size: 22 }), run('」')] }));
      children.push(new Paragraph({ indent: { left: 567 }, alignment: AlignmentType.RIGHT, spacing: { after: 160 }, children: [run(`（${b.src}）`, { size: 20 })] }));
    } else if (b.t === 'table') {
      const widths = b.widths || b.headers.map(() => Math.floor(100 / b.headers.length));
      const cell = (text, header, w) => new TableCell({
        width: { size: w, type: WidthType.PERCENTAGE },
        shading: header ? { type: ShadingType.CLEAR, fill: 'E7E9ED' } : undefined,
        margins: { top: 60, bottom: 60, left: 100, right: 100 },
        children: [new Paragraph({ children: multiline(text, { size: 21, bold: header }) })],
      });
      children.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE }, borders,
        rows: [new TableRow({ tableHeader: true, children: b.headers.map((h, i) => cell(h, true, widths[i])) }),
          ...b.rows.map((r) => new TableRow({ cantSplit: false, children: r.map((v, i) => cell(v, false, widths[i])) }))],
      }));
      children.push(new Paragraph({ children: [] }));
    }
  }
  const doc = new Document({
    creator: '質性研究資料管理與分析中心', title,
    styles: { default: { document: { run: { font, size: 24, color: '000000' } } } },
    sections: [{ properties: { page: { margin: { top: 1440, bottom: 1440, left: 1300, right: 1300 } } }, children }],
  });
  return Packer.toBlob(doc);
}

export async function exportDocx(kind, qid) {
  let title; let blocks;
  if (kind === 'question') { title = `第${allQuestions().findIndex((q) => q.id === qid) + 1}題回答彙整`; blocks = blocksQuestion(qid); }
  else { [title] = DOC_KINDS[kind]; blocks = DOC_KINDS[kind][1](); }
  downloadBlob(await toDocx(title, blocks), `${safeFileName(title)}_${todayStr()}.docx`);
}

export async function exportResponseDocx(r) {
  const qs = questionsForResponse(r);
  const blocks = [{ t: 'p', text: `匿名編號：${r.anonCode}　問卷版本：v${r.versionNo || 1}　有效填答：${r.answeredCount} 題` },
    ...qs.flatMap((q, i) => [{ t: 'h3', text: `第${i + 1}題　${q.text}` }, { t: 'p', text: answerOf(r, q.id) || '（未填答）' }])];
  downloadBlob(await toDocx(`匿名問卷 ${r.anonCode}`, blocks), `問卷_${safeFileName(r.anonCode)}_${todayStr()}.docx`);
}

export async function exportQuestion(qid, fmt, rows) {
  const label = `Q${allQuestions().findIndex((q) => q.id === qid) + 1}`;
  if (fmt === 'csv') downloadCsv(`${label}回答彙整`, tableQuestion(qid, rows));
  else if (fmt === 'xlsx') { const wb = await workbook(); addSheet(wb, `${label}回答彙整`, tableQuestion(qid, rows), [12, 70, 8, 24, 20, 20, 10, 30]); await saveWb(wb, `${label}回答彙整`); }
  else downloadBlob(await toDocx(`${label}回答彙整`, blocksQuestion(qid, rows)), `${label}回答彙整_${todayStr()}.docx`);
}

/* ---- 列印（PDF） ---- */

export function blocksToNodes(blocks) {
  return blocks.map((b) => {
    if (b.t === 'pagebreak') return el('div', { style: { pageBreakAfter: 'always' } });
    if (b.t === 'h1' || b.t === 'h2' || b.t === 'h3') return el(b.t, null, b.text);
    if (b.t === 'p') return el('p', { class: 'pre' }, b.text);
    if (b.t === 'note') return el('p', { class: 'pre', style: { background: '#f2f2f2', padding: '6pt', fontStyle: 'italic' } }, b.text);
    if (b.t === 'quote') return el('div', { class: 'keep', style: { margin: '6pt 0 6pt 20pt' } }, el('div', { class: 'pre' }, `「${b.text}」`), el('div', { style: { textAlign: 'right', fontSize: '10pt' } }, `（${b.src}）`));
    return el('table', null, el('thead', null, el('tr', null, b.headers.map((h) => el('th', null, h)))),
      el('tbody', null, b.rows.map((r) => el('tr', null, r.map((v) => el('td', { class: 'pre' }, String(v ?? '')))))));
  });
}
export function printBlocks(kind) {
  const [title, fn] = DOC_KINDS[kind];
  return { title, nodes: blocksToNodes(fn()) };
}

/* ============================== JSON 備份 ============================== */

function serialize(v) {
  if (v && typeof v === 'object') {
    if (typeof v.toMillis === 'function') return { __ts: v.toMillis() };
    if (Array.isArray(v)) return v.map(serialize);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, serialize(x)]));
  }
  return v;
}
export function exportJson() {
  const s = survey();
  const data = {
    format: 'lena-backup', schema: 1, exportedAt: new Date().toISOString(),
    survey: serialize(s),
    collections: {
      surveyVersions: serialize(state.versions), responses: serialize(state.responses),
      responseAnnotations: serialize(Object.values(state.annotations)), meaningUnits: serialize(state.meaningUnits),
      codes: serialize(state.codes), codeAssignments: serialize(state.assignments), categories: serialize(state.categories),
      themes: serialize(state.themes), researchMemos: serialize(state.memos), aiSuggestions: serialize(state.ai),
    },
  };
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${safeFileName(s.title)}_備份_${todayStr()}.json`);
}
