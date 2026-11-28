import { el, mount, icon, toast, promptDialog, modal } from '../../lib/dom.js';
import { countChars, downloadBlob, safeFileName } from '../../lib/util.js';
import { errorMessage } from '../../lib/firebase.js';
import {
  state, survey, questionsForResponse, answerOf, responseCodingProgress, codesForAnswer, setAnnotation, logAction, questionLabel,
  deleteSingleResponse,
} from '../store.js';

/** 刪除單份問卷：選擇原因並輸入匿名編號確認 */
async function deleteDialog(r, after) {
  const reason = el('select', { class: 'input', 'aria-label': '刪除原因' },
    ['測試資料', '重複填答', '學生要求撤回', '其他'].map((t) => el('option', { value: t }, t)));
  const other = el('input', { class: 'input hidden', placeholder: '請說明原因', style: { marginTop: '8px' }, 'aria-label': '其他原因說明' });
  reason.addEventListener('change', () => other.classList.toggle('hidden', reason.value !== '其他'));
  const confirmInput = el('input', { class: 'input', placeholder: r.anonCode, autocomplete: 'off', 'aria-label': '輸入匿名編號確認' });
  const msg = el('div', { class: 'small', style: { color: 'var(--danger)', minHeight: '20px', marginTop: '6px' } });
  const ok = await modal({
    title: `永久刪除問卷 ${r.anonCode}`,
    body: el('div', null,
      el('p', { class: 'small' }, `將永久刪除此份問卷的全部回答（${r.answeredCount} 題），以及它的意義單元、代碼對應、備註等分析資料。此動作無法復原。`),
      el('p', { class: 'small muted' }, '系統會保留一筆刪除紀錄（僅匿名編號、原因與日期，不含回答內容），作為研究稽核軌跡。'),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '刪除原因'), reason, other),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, `請輸入匿名編號「${r.anonCode}」以確認`), confirmInput),
      msg),
    actions: [
      { label: '取消', value: false },
      {
        label: '永久刪除', kind: 'danger',
        onClick: () => {
          if (confirmInput.value.trim().toUpperCase() !== r.anonCode) { msg.textContent = '匿名編號不正確。'; return false; }
          if (reason.value === '其他' && !other.value.trim()) { msg.textContent = '請說明刪除原因。'; return false; }
          return true;
        },
      },
    ],
  });
  if (!ok) return;
  try {
    await deleteSingleResponse(r, reason.value === '其他' ? `其他：${other.value.trim()}` : reason.value);
    toast(`已刪除問卷 ${r.anonCode}`, 'ok');
    if (after) after();
  } catch (e) {
    toast(e.code === 'permission-denied' ? '刪除被拒絕：請確認已在 Firebase 發布最新的安全規則。' : errorMessage(e), 'error');
  }
}
import { pageHead, empty, blocked, chip, printNodes } from '../ui.js';

let searchTerm = '';

export function render(root, { args, go }) {
  const s = survey();
  if (!s) { mount(root, pageHead('個別回答'), empty('尚未建立問卷')); return; }
  if (state.responsesBlocked) { mount(root, pageHead('個別回答'), blocked(survey())); return; }
  if (args[0]) { renderDetail(root, args[0], go); return; }

  const searchBox = el('input', { class: 'input search', type: 'search', placeholder: '搜尋匿名編號，例如 S-K7M2', value: searchTerm, 'aria-label': '搜尋匿名編號' });
  const tbody = el('tbody');
  const draw = () => {
    const term = searchTerm.trim().toUpperCase();
    const rows = state.responses.filter((r) => !term || r.anonCode.includes(term));
    mount(tbody, rows.length ? rows.map((r) => {
      const p = responseCodingProgress(r);
      const ann = state.annotations[r.id] || {};
      return el('tr', null,
        el('td', null, el('a', { class: 'mono', href: `#/responses/${r.id}` }, r.anonCode), ann.important ? el('span', { class: 'badge gold', style: { marginLeft: '6px' } }, icon('star', 12), '重要') : null),
        el('td', { class: 'num' }, `${r.answeredCount}／${questionsForResponse(r).length}`),
        el('td', { class: 'num' }, r.totalChars),
        el('td', null, p.total ? `${p.coded}／${p.total} 題` : '—', p.total && p.coded === p.total ? el('span', { class: 'badge teal', style: { marginLeft: '6px' } }, '完成') : null),
        el('td', null, ann.note ? el('span', { class: 'small muted' }, ann.note.slice(0, 30) + (ann.note.length > 30 ? '…' : '')) : '—'),
        el('td', null, el('div', { class: 'row', style: { gap: '4px' } },
          el('button', { class: 'btn xs', type: 'button', onclick: () => go(`#/responses/${r.id}`) }, '查看完整回答'),
          el('button', { class: 'btn xs', type: 'button', style: { color: 'var(--danger)' }, 'aria-label': `刪除 ${r.anonCode}`, title: '刪除此份問卷', onclick: () => deleteDialog(r) }, icon('trash', 13)))));
    }) : el('tr', null, el('td', { colspan: 6 }, empty(state.responses.length ? '找不到符合的匿名編號' : '尚無提交的問卷'))));
  };
  searchBox.addEventListener('input', () => { searchTerm = searchBox.value; draw(); });
  draw();

  mount(root,
    pageHead('個別回答', `共 ${state.responses.length} 份已提交問卷。學生原始回答為唯讀，不可覆寫。`),
    el('div', { class: 'toolbar' }, searchBox),
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ['匿名編號', '有效填答題數', '回答總字數', '編碼進度', '研究備註', ''].map((h, i) => el('th', { class: i === 1 || i === 2 ? 'num' : '' }, h)))),
      tbody)));
}

function renderDetail(root, id, go) {
  const list = state.responses;
  const idx = list.findIndex((r) => r.id === id);
  const r = list[idx];
  if (!r) { mount(root, pageHead('個別回答'), empty('找不到此問卷（可能尚未載入或已刪除）'), el('a', { href: '#/responses' }, '返回列表')); return; }
  const ann = state.annotations[r.id] || {};
  const qs = questionsForResponse(r);
  const prev = list[idx - 1];
  const next = list[idx + 1];

  const jump = el('input', { class: 'input', placeholder: '跳至匿名編號', style: { width: '160px' }, 'aria-label': '跳至匿名編號' });
  jump.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const t = list.find((x) => x.anonCode === jump.value.trim().toUpperCase());
    if (t) go(`#/responses/${t.id}`); else toast('找不到此匿名編號', 'error');
  });

  const note = el('textarea', { class: 'input', rows: 4, value: ann.note || '', placeholder: '教師研究備註（僅教師可見，與原始回答分開儲存）' });
  const saveNote = async () => {
    if ((ann.note || '') === note.value) return;
    try { await setAnnotation(r.id, { note: note.value }); await logAction('response_note', { responseId: r.id }); toast('備註已儲存', 'ok'); }
    catch (e) { toast(errorMessage(e), 'error'); }
  };
  note.addEventListener('blur', saveNote);

  const qBlocks = qs.map((q, i) => {
    const raw = answerOf(r, q.id);
    const copy = ann.editedAnswers && ann.editedAnswers[q.id];
    const codes = codesForAnswer(r.id, q.id);
    return el('section', { class: 'resp-q' },
      el('h4', null, `第${i + 1}題　${q.text}`),
      el('div', { class: 'raw-box' },
        el('div', { class: 'tiny muted', style: { marginBottom: '4px' } }, `學生原始回答（${countChars(raw)}字，唯讀）`),
        raw ? el('div', { class: 'answer-text' }, raw) : el('div', { class: 'muted' }, '（未填答）')),
      copy ? el('div', { class: 'copy-box' },
        el('div', { class: 'tiny', style: { color: '#7a6031', marginBottom: '4px' } }, '分析用副本（去識別化／文字整理）'),
        el('div', { class: 'answer-text' }, copy.text)) : null,
      el('div', { class: 'row', style: { marginTop: '8px' } },
        codes.length ? el('div', { class: 'chips' }, codes.map((c) => chip(c.name))) : el('span', { class: 'tiny muted' }, '尚未編碼'),
        el('span', { class: 'grow' }),
        raw ? el('button', { class: 'btn xs', type: 'button', onclick: () => go(`#/coding/${q.id}/${r.id}`) }, icon('code', 14), '編碼') : null,
        raw ? el('button', {
          class: 'btn xs', type: 'button',
          onclick: async () => {
            const text = await promptDialog(copy ? '編輯分析用副本' : '建立分析用副本', {
              label: '副本內容（原始回答不會被修改，修改歷程會記錄於分析紀錄）', value: copy ? copy.text : raw, multiline: true,
            });
            if (text === null) return;
            try {
              await setAnnotation(r.id, { editedAnswers: { ...(ann.editedAnswers || {}), [q.id]: { text, updatedAtMs: Date.now(), by: state.user.uid } } });
              await logAction('edit_analysis_copy', { responseId: r.id, anonCode: r.anonCode, questionId: q.id, before: copy ? copy.text : '(原始回答)', after: text });
              toast('已另存分析用副本', 'ok');
            } catch (e) { toast(errorMessage(e), 'error'); }
          },
        }, icon('edit', 14), copy ? '編輯副本' : '建立分析用副本') : null));
  });

  const doPrint = () => printNodes(`問卷 ${r.anonCode}`,
    el('p', null, `${survey().title}｜版本 v${r.versionNo || 1}｜有效填答 ${r.answeredCount} 題`),
    qs.map((q, i) => el('div', { class: 'keep' }, el('h3', null, `第${i + 1}題　${q.text}`), el('div', { class: 'pre' }, answerOf(r, q.id) || '（未填答）'))));

  mount(root,
    el('div', { class: 'page-head' },
      el('div', null,
        el('a', { href: '#/responses', class: 'small' }, '← 返回列表'),
        el('h2', { style: { margin: '6px 0 0', fontSize: '22px' } }, '匿名問卷 ', el('span', { class: 'mono' }, r.anonCode)),
        el('p', null, `版本 v${r.versionNo || 1}｜有效填答 ${r.answeredCount}／${qs.length} 題｜總字數 ${r.totalChars}｜第 ${idx + 1}／${list.length} 份`)),
      el('div', { class: 'row' },
        el('button', { class: 'btn sm', type: 'button', disabled: !prev, onclick: () => go(`#/responses/${prev.id}`) }, icon('chevL'), '上一份'),
        el('button', { class: 'btn sm', type: 'button', disabled: !next, onclick: () => go(`#/responses/${next.id}`) }, '下一份', icon('chevR')),
        jump)),
    el('div', { class: 'row', style: { marginBottom: '14px' } },
      el('button', {
        class: `btn sm ${ann.important ? 'on' : ''}`, type: 'button', 'aria-pressed': String(!!ann.important),
        onclick: async () => { await setAnnotation(r.id, { important: !ann.important }); await logAction('mark_important', { responseId: r.id, value: !ann.important }); },
      }, icon('star', 15), ann.important ? '已標記為重要資料' : '標記重要資料'),
      el('button', {
        class: 'btn sm', type: 'button', style: { color: 'var(--danger)' },
        onclick: () => deleteDialog(r, () => go('#/responses')),
      }, icon('trash', 15), '刪除此份問卷'),
      el('button', { class: 'btn sm', type: 'button', onclick: doPrint }, icon('print', 15), '列印／另存PDF'),
      el('button', {
        class: 'btn sm', type: 'button',
        onclick: async () => {
          const { exportResponseDocx } = await import('../../lib/exporters.js');
          exportResponseDocx(r).catch((e) => toast(errorMessage(e), 'error'));
        },
      }, icon('export', 15), '匯出 Word'),
      el('button', {
        class: 'btn sm', type: 'button',
        onclick: () => {
          const out = { anonCode: r.anonCode, versionNo: r.versionNo, questions: qs.map((q, i) => ({ no: i + 1, label: questionLabel(q.id), question: q.text, answer: answerOf(r, q.id) })) };
          downloadBlob(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), `${safeFileName(r.anonCode)}.json`);
        },
      }, '匯出 JSON')),
    el('div', { class: 'grid side' },
      el('div', { class: 'card' }, qBlocks),
      el('div', { class: 'card', style: { position: 'sticky', top: '80px' } },
        el('h3', { class: 'section-title' }, '教師研究備註'), note,
        el('p', { class: 'tiny muted' }, '離開欄位時自動儲存。'))));
}
