import { el, mount, icon, toast, modal, confirmDialog } from '../../lib/dom.js';
import { surveyOpenState, toLocalInput, toDate } from '../../lib/util.js';
import { errorMessage } from '../../lib/firebase.js';
import { DEFAULT_TITLE, DEFAULT_INTRO, DEFAULT_QUESTIONS } from '../../lib/defaultSurvey.js';
import { mountSurvey } from '../../student/survey.js';
import {
  state, survey, currentVersion, selectSurvey, firestore, doc, collection, addDoc, updateDoc,
  Timestamp, logAction, syncPublic, setDefaultSurvey, isVersionLocked, submittedCount,
} from '../store.js';
import { pageHead, empty, selectInput } from '../ui.js';

let workingQuestions = null; // 題目編輯中的暫存
let workingFor = null;

const newQid = () => `q${Math.random().toString(36).slice(2, 8)}`;

async function createSurvey({ title, semester, questions, intro, mode = 'paged' }) {
  const ref = await addDoc(collection(firestore, 'surveys'), {
    title, semester: semester || '', intro, mode, status: 'closed', archived: false,
    openAt: null, closeAt: null, expectedCount: 0, revealAfter: null,
    createdAtMs: Date.now(), createdBy: state.user.uid,
  });
  const vref = await addDoc(collection(firestore, 'surveyVersions'), {
    surveyId: ref.id, versionNo: 1, questions, locked: false, createdAtMs: Date.now(), note: '初始版本',
  });
  await updateDoc(ref, { currentVersionId: vref.id });
  await syncPublic(ref.id);
  if (!state.settings.defaultSurveyId) await setDefaultSurvey(ref.id);
  await logActionFor(ref.id, 'create_survey', { title });
  selectSurvey(ref.id);
  return ref.id;
}

async function logActionFor(surveyId, action, detail) {
  await addDoc(collection(firestore, 'analysisLogs'), { surveyId, action, detail, actorUid: state.user.uid, at: Timestamp.now() });
}

async function newSurveyDialog(source) {
  const title = el('input', { class: 'input', value: source ? `${source.title}（複本）` : DEFAULT_TITLE });
  const semester = el('input', { class: 'input', placeholder: '例如：114學年度第2學期', value: '' });
  const tpl = selectInput(source ? [['copy', '複製目前問卷的題目與說明']] : [['default', '正式問卷（9題，依研究計畫）'], ['blank', '空白問卷']], source ? 'copy' : 'default', () => {});
  const r = await modal({
    title: source ? '複製問卷' : '建立新問卷',
    body: el('div', null,
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '問卷名稱'), title),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '學期／梯次（選填，用於區分不同學期的獨立問卷）'), semester),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '題目來源'), tpl),
      el('p', { class: 'tiny muted', style: { marginTop: '12px' } }, '新問卷預設為「關閉」狀態，確認內容後再手動開放收件。每份問卷的回答與分析資料彼此獨立。')),
    actions: [{ label: '取消', value: null }, { label: '建立', kind: 'primary', value: true }],
  });
  if (!r || !title.value.trim()) return;
  try {
    let questions; let intro; let mode = 'paged';
    if (source) {
      const v = state.versions.find((x) => x.id === source.currentVersionId);
      questions = (v ? v.questions : []).map((q) => ({ ...q }));
      intro = source.intro; mode = source.mode || 'paged';
    } else if (tpl.value === 'default') { questions = DEFAULT_QUESTIONS.map((q) => ({ ...q })); intro = DEFAULT_INTRO; }
    else { questions = [{ id: newQid(), text: '（請輸入題目）', required: false }]; intro = DEFAULT_INTRO; }
    await createSurvey({ title: title.value.trim(), semester: semester.value.trim(), questions, intro, mode });
    toast('問卷已建立', 'ok');
  } catch (e) { toast(errorMessage(e), 'error'); }
}

export function render(root, { rerender }) {
  const s = survey();
  const list = el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
    el('thead', null, el('tr', null, ['問卷名稱', '學期', '狀態', '已提交', '版本', '操作'].map((h) => el('th', null, h)))),
    el('tbody', null, state.surveys.map((x) => {
      const st = surveyOpenState(x);
      const vcount = x.id === state.surveyId ? state.versions.length : '';
      return el('tr', null,
        el('td', null, x.id === state.surveyId ? el('strong', null, x.title) : x.title,
          state.settings.defaultSurveyId === x.id ? el('span', { class: 'badge gold', style: { marginLeft: '8px' } }, '預設') : null),
        el('td', null, x.semester || '—'),
        el('td', null, el('span', { class: `badge ${st.open ? 'teal' : ''}` }, st.label)),
        el('td', { class: 'num' }, x.id === state.surveyId ? submittedCount() : '—'),
        el('td', null, vcount ? `v${vcount}` : '—'),
        el('td', null, el('div', { class: 'row' },
          x.id !== state.surveyId ? el('button', { class: 'btn xs', type: 'button', onclick: () => selectSurvey(x.id) }, '切換至此問卷') : el('span', { class: 'badge navy' }, '目前'),
          el('button', {
            class: 'btn xs', type: 'button',
            onclick: async () => {
              const archive = !x.archived;
              if (archive && !(await confirmDialog('封存問卷', '封存後問卷將停止收件，資料仍完整保留，可隨時取消封存。'))) return;
              await updateDoc(doc(firestore, 'surveys', x.id), { archived: archive, ...(archive ? { status: 'closed' } : {}) });
              await syncPublic(x.id);
              await logActionFor(x.id, archive ? 'archive_survey' : 'unarchive_survey', {});
            },
          }, x.archived ? '取消封存' : '封存'))));
    }))));

  if (!s) {
    mount(root, pageHead('問卷管理', '建立與管理問卷、題目版本及收件時間。',
      el('button', { class: 'btn primary', type: 'button', onclick: () => newSurveyDialog() }, icon('plus'), '建立新問卷')),
    el('div', { class: 'card' }, empty('尚未建立問卷。建議使用「正式問卷（9題）」範本建立。', 'survey')));
    return;
  }

  const v = currentVersion();
  if (workingFor !== `${s.id}:${v ? v.id : ''}` || !workingQuestions) {
    workingQuestions = (v ? v.questions : []).map((q) => ({ ...q }));
    workingFor = `${s.id}:${v ? v.id : ''}`;
  }

  /* --- 基本資料 --- */
  const fTitle = el('input', { class: 'input', value: s.title });
  const fSem = el('input', { class: 'input', value: s.semester || '' });
  const fIntro = el('textarea', { class: 'input', rows: 14, value: s.intro || '' });
  const fMode = selectInput([['paged', '模式A：單題逐頁填寫（建議，適合手機）'], ['all', '模式B：完整問卷同頁填寫']], s.mode || 'paged', () => {});
  const fOpen = el('input', { class: 'input', type: 'datetime-local', value: toLocalInput(s.openAt) });
  const fClose = el('input', { class: 'input', type: 'datetime-local', value: toLocalInput(s.closeAt) });
  const saveInfo = async () => {
    try {
      const openAt = fOpen.value ? Timestamp.fromDate(new Date(fOpen.value)) : null;
      const closeAt = fClose.value ? Timestamp.fromDate(new Date(fClose.value)) : null;
      if (openAt && closeAt && closeAt.toMillis() <= openAt.toMillis()) { toast('截止時間需晚於開放時間', 'error'); return; }
      await updateDoc(doc(firestore, 'surveys', s.id), {
        title: fTitle.value.trim() || s.title, semester: fSem.value.trim(), intro: fIntro.value, mode: fMode.value, openAt, closeAt,
      });
      await syncPublic(s.id);
      await logAction('update_survey_info', { title: fTitle.value.trim() });
      toast('問卷設定已儲存', 'ok');
    } catch (e) { toast(errorMessage(e), 'error'); }
  };
  const st = surveyOpenState(s);
  const setStatus = async (status) => {
    if (s.archived) { toast('請先取消封存', 'error'); return; }
    await updateDoc(doc(firestore, 'surveys', s.id), { status });
    await syncPublic(s.id);
    await logAction(status === 'open' ? 'open_survey' : 'close_survey', {});
    toast(status === 'open' ? '已開放收件' : '已停止收件', 'ok');
  };

  const infoCard = el('div', { class: 'card' },
    el('div', { class: 'row between', style: { marginBottom: '16px' } },
      el('h3', { class: 'section-title', style: { margin: 0 } }, '問卷基本資料與收件設定'),
      el('div', { class: 'row' },
        el('span', { class: `badge ${st.open ? 'teal' : ''}` }, `目前：${st.label}`),
        s.status === 'open'
          ? el('button', { class: 'btn sm danger', type: 'button', onclick: () => setStatus('closed') }, '手動停止收件')
          : el('button', { class: 'btn sm primary', type: 'button', onclick: () => setStatus('open') }, '手動開放問卷'))),
    el('div', { class: 'form-grid' },
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '問卷名稱'), fTitle),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '學期／梯次'), fSem),
      el('label', { class: 'field full' }, el('span', { class: 'field-label' }, '首頁說明與研究倫理文字（學生首頁顯示）'), fIntro),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '填答模式'), fMode),
      el('div'),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '自動開放時間（選填）'), fOpen),
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '自動截止時間（選填）'), fClose)),
    el('p', { class: 'tiny muted' }, '問卷需為「開放」狀態，且目前時間落在開放與截止時間之間（若有設定），學生才能填答與送出。'),
    el('div', { class: 'row', style: { marginTop: '12px' } },
      el('button', { class: 'btn primary', type: 'button', onclick: saveInfo }, '儲存基本資料'),
      el('button', { class: 'btn', type: 'button', onclick: () => previewDialog(s, workingQuestions, fIntro.value, fMode.value, fTitle.value) }, '預覽學生填答畫面')));

  /* --- 題目編輯 --- */
  const locked = v && isVersionLocked(v.id);
  const qList = el('div');
  const drawQ = () => mount(qList, workingQuestions.map((q, i) => {
    const ta = el('textarea', { class: 'input', rows: 2, value: q.text, 'aria-label': `第${i + 1}題題目` });
    ta.addEventListener('input', () => { q.text = ta.value; });
    const req = el('input', { type: 'checkbox', checked: q.required });
    req.addEventListener('change', () => { q.required = req.checked; });
    return el('div', { class: 'q-editor' },
      el('div', { class: 'n' }, `${i + 1}`),
      el('div', null, ta, el('label', { class: 'check small', style: { marginTop: '6px' } }, req, el('span', null, '必填（預設為選填，學生可跳過）'))),
      el('div', { class: 'row', style: { flexDirection: 'column', gap: '4px' } },
        el('button', { class: 'btn xs', type: 'button', disabled: i === 0, 'aria-label': '上移', onclick: () => { [workingQuestions[i - 1], workingQuestions[i]] = [workingQuestions[i], workingQuestions[i - 1]]; drawQ(); } }, '↑'),
        el('button', { class: 'btn xs', type: 'button', disabled: i === workingQuestions.length - 1, 'aria-label': '下移', onclick: () => { [workingQuestions[i + 1], workingQuestions[i]] = [workingQuestions[i], workingQuestions[i + 1]]; drawQ(); } }, '↓'),
        el('button', { class: 'btn xs', type: 'button', 'aria-label': '刪除題目', onclick: () => { workingQuestions.splice(i, 1); drawQ(); } }, icon('trash', 14))));
  }));
  drawQ();

  const saveQuestions = async () => {
    const qs = workingQuestions.map((q) => ({ id: q.id, text: q.text.trim(), required: !!q.required })).filter((q) => q.text);
    if (!qs.length) { toast('至少需要一題', 'error'); return; }
    try {
      if (locked) {
        const ok = await confirmDialog('建立新的問卷版本',
          `目前版本 v${v.versionNo} 已開始收件，為維持研究資料一致性，修改將另存為新版本 v${state.versions.length + 1}。\n\n既有回答仍對應原始題目；未修改的題目沿用相同題目代碼，可於逐題彙整中合併檢視。`,
          { okLabel: '建立新版本' });
        if (!ok) return;
        // 題目文字若有修改，給予新的題目代碼，避免不同題意的回答被合併
        const prev = new Map(v.questions.map((q) => [q.id, q.text]));
        const finalQs = qs.map((q) => (prev.has(q.id) && prev.get(q.id) !== q.text ? { ...q, id: newQid() } : q));
        const vref = await addDoc(collection(firestore, 'surveyVersions'), {
          surveyId: s.id, versionNo: state.versions.length + 1, questions: finalQs, locked: false, createdAtMs: Date.now(), note: '',
        });
        await updateDoc(doc(firestore, 'surveys', s.id), { currentVersionId: vref.id });
        await syncPublic(s.id);
        await logAction('create_version', { versionId: vref.id, versionNo: state.versions.length + 1 });
        toast('已建立新版本', 'ok');
      } else {
        await updateDoc(doc(firestore, 'surveyVersions', v.id), { questions: qs });
        await syncPublic(s.id);
        await logAction('update_questions', { versionId: v.id });
        toast('題目已儲存', 'ok');
      }
      workingQuestions = null;
      rerender();
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  const qCard = el('div', { class: 'card', style: { marginTop: '18px' } },
    el('div', { class: 'row between', style: { marginBottom: '12px' } },
      el('h3', { class: 'section-title', style: { margin: 0 } }, `題目設定（目前版本 v${v ? v.versionNo : '-'}）`),
      locked ? el('span', { class: 'badge gold' }, icon('lock', 13), '此版本已開始收件，修改將建立新版本') : el('span', { class: 'badge teal' }, '尚未收件，可直接修改')),
    qList,
    el('div', { class: 'row', style: { marginTop: '14px' } },
      el('button', { class: 'btn', type: 'button', onclick: () => { workingQuestions.push({ id: newQid(), text: '', required: false }); drawQ(); } }, icon('plus'), '新增題目'),
      el('button', { class: 'btn', type: 'button', onclick: () => { workingQuestions = null; rerender(); } }, '放棄修改'),
      el('button', { class: 'btn primary', type: 'button', onclick: saveQuestions }, locked ? '另存為新版本' : '儲存題目')));

  const verCard = el('div', { class: 'card', style: { marginTop: '18px' } },
    el('h3', { class: 'section-title' }, '版本紀錄'),
    el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
      el('thead', null, el('tr', null, ['版本', '題數', '狀態', '回答份數', '題目'].map((h) => el('th', null, h)))),
      el('tbody', null, state.versions.map((x) => el('tr', null,
        el('td', null, `v${x.versionNo}`, x.id === s.currentVersionId ? el('span', { class: 'badge teal', style: { marginLeft: '6px' } }, '使用中') : null),
        el('td', { class: 'num' }, x.questions.length),
        el('td', null, isVersionLocked(x.id) ? '已收件（鎖定）' : '可編輯'),
        el('td', { class: 'num' }, state.responses.filter((r) => r.versionId === x.id).length),
        el('td', null, el('details', null, el('summary', { class: 'small' }, '檢視題目'),
          el('ol', { class: 'small', style: { paddingLeft: '20px' } }, x.questions.map((q) => el('li', null, q.text, el('span', { class: 'tiny muted' }, `［${q.id}${q.required ? '・必填' : ''}］`))))))))))));

  mount(root,
    pageHead('問卷管理', '建立與管理問卷、題目版本及收件時間。',
      el('button', { class: 'btn', type: 'button', onclick: () => newSurveyDialog(s) }, icon('copy'), '複製目前問卷'),
      el('button', { class: 'btn primary', type: 'button', onclick: () => newSurveyDialog() }, icon('plus'), '建立新問卷')),
    el('h3', { class: 'section-title' }, '所有問卷'), list,
    el('div', { style: { marginTop: '22px' } }, infoCard), qCard, verCard);
}

function previewDialog(s, questions, intro, mode, title) {
  const box = el('div', { style: { background: 'var(--bg)', padding: '12px', borderRadius: '8px' } });
  modal({
    title: '預覽學生填答畫面（不會送出資料）', wide: true,
    body: el('div', null, el('div', { class: 'preview-banner' }, '預覽模式：此畫面的填答不會儲存或送出'), box),
    actions: [{ label: '關閉預覽', value: true, kind: 'primary' }],
  });
  mountSurvey(box, {
    surveyId: `preview-${s.id}`, versionId: 'preview', title: title || s.title, intro, mode,
    questions: questions.filter((q) => q.text.trim()),
  }, { preview: true });
}

export { toDate };
