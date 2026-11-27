// AI 輔助分析（免費手動模式）
// 不呼叫任何付費 API、不需 API Key：系統產生提示詞 → 教師自行貼到學校核可的 AI 工具 → 貼回結果 → 系統逐字核對引文並儲存為待審建議
import { el, mount, toast, promptDialog, copyText } from '../../lib/dom.js';
import { errorMessage } from '../../lib/firebase.js';
import { fmtDateTime } from '../../lib/util.js';
import { TASKS, buildPrompt, extractJson, verifyResult } from '../../lib/aiPrompt.js';
import {
  state, survey, allQuestions, questionLabel, firestore, doc, updateDoc, add, nextCodeNo, logAction, answerOf, serverTimestamp,
} from '../store.js';
import { pageHead, empty, blocked, chip } from '../ui.js';

const LABEL = 'AI分析建議，尚待研究者確認';
let pending = null; // { items, questionIds, anonCodes, tasks }

export function render(root, { rerender }) {
  const s = survey();
  if (!s) { mount(root, pageHead('AI輔助分析'), empty('尚未建立問卷')); return; }
  if (state.settings.aiEnabled !== true) { mount(root, pageHead('AI輔助分析'), el('div', { class: 'notice' }, 'AI 模組目前為關閉狀態，可於「系統設定」啟用。')); return; }
  if (state.responsesBlocked) { mount(root, pageHead('AI輔助分析'), blocked(survey())); return; }

  const qs = allQuestions();
  const scope = el('select', { class: 'input', 'aria-label': '分析範圍' },
    el('option', { value: 'single' }, '單一題目分析'), el('option', { value: 'multi' }, '多題整合分析'),
    el('option', { value: 'all' }, '全部問卷分析'), el('option', { value: 'some' }, '指定部分匿名回答'));
  const qChecks = qs.map((q, i) => ({ q, cb: el('input', { type: 'checkbox', checked: i === 0 }) }));
  const anonInput = el('input', { class: 'input', placeholder: '輸入匿名編號，以逗號分隔，例如 S-K7M2, S-P4X9' });
  const qBox = el('div', null, qChecks.map(({ q, cb }, i) => el('label', { class: 'check small' }, cb, el('span', null, `Q${i + 1}　${q.text}`))));
  const anonBox = el('label', { class: 'field hidden' }, el('span', { class: 'field-label' }, '匿名編號'), anonInput);
  scope.addEventListener('change', () => {
    anonBox.classList.toggle('hidden', scope.value !== 'some');
    qBox.classList.toggle('hidden', scope.value === 'all');
    if (scope.value === 'single') { let first = true; qChecks.forEach(({ cb }) => { if (cb.checked && first) first = false; else cb.checked = false; }); }
  });
  qChecks.forEach(({ cb }) => cb.addEventListener('change', () => {
    if (scope.value === 'single' && cb.checked) qChecks.forEach((x) => { if (x.cb !== cb) x.cb.checked = false; });
  }));
  const taskChecks = Object.entries(TASKS).map(([k, t]) => ({ k, t, cb: el('input', { type: 'checkbox', checked: ['summary', 'codes', 'divergent', 'quotes'].includes(k) }) }));
  const eth = [
    '本次分析符合研究倫理審查核准之資料處理方式',
    '所使用的 AI 工具為學校或研究計畫核可，且不會以資料訓練模型',
    '已確認資料完成必要的去識別化（必要時已建立分析用副本）',
  ].map((t) => ({ t, cb: el('input', { type: 'checkbox' }) }));

  const promptBox = el('textarea', { class: 'input', rows: 10, readonly: true, 'aria-label': '分析提示詞', style: { fontSize: '13.5px' } });
  const resultBox = el('textarea', { class: 'input', rows: 10, placeholder: '將 AI 工具回覆的 JSON 內容完整貼在這裡', 'aria-label': 'AI 回覆內容', style: { fontSize: '13.5px' } });
  const toolName = el('input', { class: 'input', placeholder: '使用的 AI 工具與版本（例如：學校授權的某某 AI）', 'aria-label': 'AI 工具名稱' });
  const step2 = el('div', { class: `card ${pending ? '' : 'hidden'}`, style: { marginTop: '16px' } });

  const genBtn = el('button', { class: 'btn primary', type: 'button' }, '產生分析提示詞');
  genBtn.addEventListener('click', () => {
    if (!eth.every((x) => x.cb.checked)) { toast('請先完成三項研究倫理確認', 'error'); return; }
    const questionIds = scope.value === 'all' ? qs.map((q) => q.id) : qChecks.filter((x) => x.cb.checked).map((x) => x.q.id);
    if (!questionIds.length) { toast('請選擇題目', 'error'); return; }
    const anonCodes = scope.value === 'some' ? anonInput.value.split(/[,，\s]+/).map((x) => x.trim().toUpperCase()).filter(Boolean) : [];
    if (scope.value === 'some' && !anonCodes.length) { toast('請輸入匿名編號', 'error'); return; }
    const tasks = taskChecks.filter((x) => x.cb.checked).map((x) => x.k);
    if (!tasks.length) { toast('請至少選擇一項分析內容', 'error'); return; }
    const only = anonCodes.length ? new Set(anonCodes) : null;
    const items = [];
    state.responses.forEach((r) => {
      if (only && !only.has(r.anonCode)) return;
      const ed = (state.annotations[r.id] || {}).editedAnswers || {};
      questionIds.forEach((qid) => {
        const text = (ed[qid] && ed[qid].text) || answerOf(r, qid);
        if (text && text.trim()) items.push({ anonCode: r.anonCode, questionId: qid, text });
      });
    });
    if (!items.length) { toast('所選範圍內沒有可分析的回答', 'error'); return; }
    pending = { items, questionIds, anonCodes: only ? [...only] : null, tasks };
    const p = buildPrompt({ questions: questionIds.map((id) => ({ id, text: qs.find((q) => q.id === id).text })), items, tasks });
    promptBox.value = p.combined;
    drawStep2();
    step2.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  function drawStep2() {
    step2.classList.remove('hidden');
    mount(step2,
      el('h3', { class: 'section-title' }, '4. 複製提示詞到 AI 工具'),
      el('p', { class: 'small muted' }, `共 ${pending.items.length} 則回答（僅含匿名編號、題號與回答內容；若有分析用副本則使用副本）。`),
      promptBox,
      el('div', { class: 'row', style: { margin: '10px 0 18px' } }, el('button', { class: 'btn primary', type: 'button', onclick: () => copyText(promptBox.value) }, '複製提示詞')),
      el('h3', { class: 'section-title' }, '5. 貼回 AI 回覆，系統逐字核對引文'),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'AI 工具名稱（記錄用）'), toolName),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'AI 回覆內容'), resultBox),
      el('div', { class: 'row', style: { marginTop: '10px' } }, el('button', { class: 'btn primary', type: 'button', onclick: saveResult }, '核對並儲存為待審建議')));
  }

  async function saveResult() {
    if (!pending) return;
    let parsed;
    try { parsed = extractJson(resultBox.value); } catch { toast('無法辨識 JSON，請確認已完整貼上 AI 的回覆', 'error'); return; }
    const result = verifyResult(parsed, pending.items);
    try {
      const id = await add('aiSuggestions', {
        scope: { questionIds: pending.questionIds, anonCodes: pending.anonCodes, itemCount: pending.items.length },
        tasks: pending.tasks, model: toolName.value.trim() || '（未填寫）', result, label: LABEL, status: 'pending',
        researcherNote: '', createdBy: state.user.uid, createdAt: serverTimestamp(),
      });
      await logAction('ai_analyze', { suggestionId: id, tasks: pending.tasks, itemCount: pending.items.length });
      const all = [...result.quotes, ...result.codes.flatMap((c) => c.evidence), ...result.themes.flatMap((t) => t.evidence), ...result.divergent.flatMap((d) => d.evidence), ...result.needs.flatMap((n) => n.evidence)];
      const bad = all.filter((e) => !e.verified).length;
      toast(bad ? `已儲存；${bad} 則引文無法在原始回答中找到，已標示警告` : '已儲存，所有引文皆通過逐字核對', bad ? 'error' : 'ok');
      pending = null;
      resultBox.value = '';
      rerender();
    } catch (e) { toast(errorMessage(e), 'error'); }
  }

  mount(root,
    pageHead('AI輔助分析（選配・免費手動模式）', '系統不會自動傳送任何資料。由您複製提示詞到學校核可的 AI 工具，再將結果貼回；系統會逐字核對引文。AI 內容僅為建議，未經研究者確認不得列為正式研究結果。'),
    el('div', { class: 'grid two' },
      el('div', { class: 'card' },
        el('h3', { class: 'section-title' }, '1. 分析範圍'),
        el('label', { class: 'field' }, el('span', { class: 'field-label' }, '範圍'), scope), qBox, anonBox),
      el('div', { class: 'card' },
        el('h3', { class: 'section-title' }, '2. 分析內容'),
        el('div', { class: 'grid', style: { gridTemplateColumns: '1fr 1fr', gap: '4px 12px' } }, taskChecks.map((x) => el('label', { class: 'check small' }, x.cb, el('span', null, x.t)))),
        el('h3', { class: 'section-title', style: { marginTop: '18px' } }, '3. 研究倫理確認'),
        eth.map((x) => el('label', { class: 'check small' }, x.cb, el('span', null, x.t))),
        el('div', { style: { marginTop: '12px' } }, genBtn))),
    step2,
    el('h3', { class: 'section-title', style: { marginTop: '24px' } }, `AI 分析建議紀錄（${state.ai.length}）`),
    state.ai.length ? state.ai.map(suggestionCard) : el('div', { class: 'card' }, empty('尚無 AI 分析紀錄')));
  if (pending) { const p = buildPrompt({ questions: pending.questionIds.map((id) => ({ id, text: (qs.find((q) => q.id === id) || {}).text || '' })), items: pending.items, tasks: pending.tasks }); promptBox.value = p.combined; drawStep2(); }
}

function evidence(list) {
  return (list || []).map((e) => el('div', { class: 'quote' }, el('div', { class: 'answer-text small' }, e.quote || e.text),
    el('div', { class: 'src' }, `${e.anonCode}｜${questionLabel(e.questionId)}　`, e.verified ? el('span', { class: 'verified' }, '✓ 已於原始回答中逐字比對') : el('span', { class: 'unverified' }, '⚠ 無法在原始回答中找到此引文，請勿採用'))));
}

function suggestionCard(a) {
  const r = a.result || {};
  const setStatus = async (status) => {
    try {
      await updateDoc(doc(firestore, 'aiSuggestions', a.id), { status, reviewedBy: state.user.uid, reviewedAt: Date.now() });
      await logAction('ai_review', { suggestionId: a.id, status });
    } catch (e) { toast(errorMessage(e), 'error'); }
  };
  const statusLabel = { pending: '待審核', accepted: '研究者已接受（參考用）', rejected: '研究者已拒絕' }[a.status] || a.status;
  const sec = (title, body) => (body && (!Array.isArray(body) || body.length) ? el('div', { style: { marginTop: '14px' } }, el('h4', { style: { fontSize: '14.5px' } }, title), body) : null);
  return el('div', { class: 'card', style: { marginBottom: '14px' } },
    el('div', { class: 'ai-banner' }, LABEL),
    el('div', { class: 'row between', style: { marginTop: '10px' } },
      el('div', { class: 'small muted' }, `${fmtDateTime(a.createdAt)}｜${(a.scope.questionIds || []).map(questionLabel).join('、')}${a.scope.anonCodes ? `｜指定 ${a.scope.anonCodes.length} 份` : ''}｜${a.scope.itemCount} 則回答｜${a.model}`),
      el('span', { class: `badge ${a.status === 'accepted' ? 'teal' : a.status === 'rejected' ? 'danger' : 'gold'}` }, statusLabel)),
    el('details', { open: a.status === 'pending' },
      el('summary', { style: { cursor: 'pointer', marginTop: '10px', color: 'var(--teal)' } }, '展開／收合內容'),
      sec('回答內容摘要', r.summary ? el('p', { class: 'pre' }, r.summary) : null),
      sec('意義單元辨識建議', evidence(r.meaningUnits)),
      sec('初始代碼建議', (r.codes || []).map((c) => el('div', { style: { borderTop: '1px solid var(--line)', paddingTop: '8px', marginTop: '8px' } },
        el('div', { class: 'row between' }, el('strong', null, c.name),
          el('button', {
            class: 'btn xs', type: 'button',
            onclick: async () => {
              if (state.codes.some((x) => x.name === c.name)) { toast('代碼本已有同名代碼', 'error'); return; }
              await add('codes', { codeNo: nextCodeNo(), name: c.name, definition: c.definition || '', include: '', exclude: '', memo: '來源：AI建議，經研究者確認後加入代碼本', categoryId: null, source: 'ai' }, 'create_code');
              toast('已加入代碼本，請至編碼工作區人工套用於原始資料', 'ok');
            },
          }, '經確認後加入代碼本')),
        c.definition ? el('div', { class: 'small muted' }, c.definition) : null, evidence(c.evidence)))),
      sec('相似概念整理', (r.similar || []).map((x) => el('p', { class: 'small' }, el('strong', null, x.concept), `：${x.description}`, x.codes.length ? `（${x.codes.join('、')}）` : ''))),
      sec('類別歸納建議', (r.categories || []).map((x) => el('p', { class: 'small' }, el('strong', null, x.name), `：${x.description}`, el('div', { class: 'chips' }, x.codes.map((n) => chip(n)))))),
      sec('潛在主題建議', (r.themes || []).map((x) => el('div', null, el('p', { class: 'small' }, el('strong', null, x.name), `：${x.description}`, el('div', { class: 'chips' }, x.categories.map((n) => chip(n, 'cat')))), evidence(x.evidence)))),
      sec('不同觀點及反例', (r.divergent || []).map((x) => el('div', null, el('p', { class: 'small' }, x.description), evidence(x.evidence)))),
      sec('代表性引文建議', (r.quotes || []).map((q) => el('div', null, evidence([q]), q.reason ? el('div', { class: 'tiny muted' }, `理由：${q.reason}`) : null))),
      sec('學習困難與需求彙整', (r.needs || []).map((x) => el('div', null, el('p', { class: 'small' }, el('strong', null, x.item), `：${x.description}`), evidence(x.evidence)))),
      sec('教學現況與問題分析初稿', r.draftReport ? el('p', { class: 'pre small' }, r.draftReport) : null)),
    a.researcherNote ? el('div', { class: 'notice small', style: { marginTop: '12px' } }, `研究者註記：${a.researcherNote}`) : null,
    el('div', { class: 'row', style: { marginTop: '14px' } },
      el('button', { class: 'btn sm primary', type: 'button', onclick: () => setStatus('accepted') }, '接受（列為參考）'),
      el('button', { class: 'btn sm', type: 'button', onclick: () => setStatus('rejected') }, '拒絕'),
      el('button', {
        class: 'btn sm', type: 'button',
        onclick: async () => {
          const v = await promptDialog('研究者註記／修改說明', { value: a.researcherNote || '', multiline: true });
          if (v !== null) await updateDoc(doc(firestore, 'aiSuggestions', a.id), { researcherNote: v, reviewedBy: state.user.uid, reviewedAt: Date.now() });
        },
      }, '新增註記／修改說明')));
}
