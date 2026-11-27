import { el, mount, toast, modal } from '../../lib/dom.js';
import { errorMessage } from '../../lib/firebase.js';
import { toLocalInput, toDate, fmtDateTime } from '../../lib/util.js';
import { state, survey, firestore, doc, setDoc, updateDoc, getDocs, query, collection, where, Timestamp, logAction, setDefaultSurvey, deleteSurveyAll, submittedCount } from '../store.js';
import { pageHead, empty, selectInput } from '../ui.js';

const ACTION_LABELS = {
  create_survey: '建立問卷', update_survey_info: '修改問卷設定', open_survey: '開放問卷', close_survey: '停止收件', create_version: '建立新版本', update_questions: '修改題目',
  archive_survey: '封存問卷', unarchive_survey: '取消封存', create_meaning_unit: '建立意義單元', delete_meaning_unit: '刪除意義單元', assign_code: '指定代碼', unassign_code: '移除代碼',
  create_code: '新增代碼', update_code: '修改代碼', merge_code: '合併代碼', delete_code: '刪除代碼', create_category: '新增類別', update_category: '修改類別', merge_category: '合併類別',
  delete_category: '刪除類別', create_theme: '新增主題', create_subtheme: '新增次主題', update_theme: '修改主題', update_subtheme: '修改次主題', delete_theme: '刪除主題',
  assign_code_category: '代碼歸入類別', assign_category_theme: '類別歸入主題', edit_analysis_copy: '編輯分析用副本', response_note: '問卷備註', mark_important: '標記重要資料',
  mark_quote: '標記重要引文', flag_quote: '代表性引文', flag_divergent: '反例標記', memo_meaning_unit: '意義單元備註', create_memo: '新增分析紀錄', update_memo: '修改分析紀錄',
  delete_memo: '刪除分析紀錄', ai_analyze: '執行AI分析', ai_review: '審核AI建議', restore_backup: '還原備份', update_settings: '修改系統設定',
};

export function render(root) {
  const s = survey();
  const g = state.settings;

  /* --- 全域設定 --- */
  const defSel = selectInput([['', '（未設定）'], ...state.surveys.filter((x) => !x.archived).map((x) => [x.id, x.title + (x.semester ? `（${x.semester}）` : '')])], g.defaultSurveyId || '', () => {});
  const baseUrl = el('input', { class: 'input', value: g.publicBaseUrl || '', placeholder: '例如 https://帳號.github.io/儲存庫名稱/' });
  const aiOn = el('input', { type: 'checkbox', checked: g.aiEnabled === true });
  const saveGlobal = async () => {
    try {
      if (aiOn.checked && g.aiEnabled !== true) {
        const ok = await modal({
          title: '啟用AI輔助分析模組',
          body: el('div', { class: 'small' },
            el('p', null, '啟用後，「AI輔助分析」頁面會依您選擇的範圍產生分析提示詞，由您自行複製到學校核可的 AI 工具，再將結果貼回系統核對。本平台不會自動傳送任何資料，也不需要 API Key 或任何費用。'),
            el('p', null, '使用前請確認：(1) 研究倫理審查核准的資料處理方式允許使用外部AI服務；(2) 已告知參與者或符合機構規定；(3) 資料已完成必要的去識別化。')),
          actions: [{ label: '取消', value: false }, { label: '我已了解，啟用', kind: 'primary', value: true }],
        });
        if (!ok) { aiOn.checked = false; return; }
      }
      await setDoc(doc(firestore, 'settings', 'global'), { publicBaseUrl: baseUrl.value.trim(), aiEnabled: aiOn.checked }, { merge: true });
      await setDefaultSurvey(defSel.value || null);
      await logAction('update_settings', { aiEnabled: aiOn.checked });
      toast('系統設定已儲存', 'ok');
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  const globalCard = el('div', { class: 'card' },
    el('h3', { class: 'section-title' }, '全域設定'),
    el('label', { class: 'field' }, el('span', { class: 'field-label' }, '預設問卷（學生開啟不含問卷代碼的網址時顯示）'), defSel),
    el('label', { class: 'field' }, el('span', { class: 'field-label' }, '學生端公開網址（選填，用於產生 QR Code）'), baseUrl),
    el('label', { class: 'check', style: { marginTop: '16px' } }, aiOn, el('span', null, el('strong', null, '啟用 AI 輔助質性分析模組（選配，預設關閉）'),
      el('div', { class: 'small muted' }, '關閉時，所有問卷、資料管理及人工質性分析功能皆可正常使用。'))),
    el('button', { class: 'btn primary', type: 'button', style: { marginTop: '16px' }, onclick: saveGlobal }, '儲存全域設定'));

  if (!s) { mount(root, pageHead('系統設定'), globalCard, el('div', { class: 'card', style: { marginTop: '16px' } }, empty('建立問卷後即可設定問卷專屬選項。'))); return; }

  /* --- 問卷專屬設定 --- */
  const expected = el('input', { class: 'input', type: 'number', min: 0, value: s.expectedCount || '', placeholder: '未設定則不顯示回收率' });
  const reveal = el('input', { class: 'input', type: 'datetime-local', value: toLocalInput(s.revealAfter) });
  const retention = el('input', { class: 'input', type: 'date', value: s.retentionUntil || '' });
  const revealDate = toDate(s.revealAfter);
  const revealActive = revealDate && revealDate.getTime() > Date.now();
  const retentionPast = s.retentionUntil && new Date(s.retentionUntil).getTime() < Date.now();

  const saveSurvey = async () => {
    try {
      const revealAfter = reveal.value ? Timestamp.fromDate(new Date(reveal.value)) : null;
      if (revealActive && (!revealAfter || revealAfter.toMillis() < revealDate.getTime())) {
        toast('延後檢視期間只能延後，不能提前或取消（由資料庫規則強制）', 'error');
        return;
      }
      await updateDoc(doc(firestore, 'surveys', s.id), { expectedCount: Math.max(0, parseInt(expected.value, 10) || 0), revealAfter, retentionUntil: retention.value || null });
      await logAction('update_settings', { expectedCount: parseInt(expected.value, 10) || 0, revealAfter: reveal.value || null, retentionUntil: retention.value || null });
      toast('問卷設定已儲存', 'ok');
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  const surveyCard = el('div', { class: 'card' },
    el('h3', { class: 'section-title' }, `問卷專屬設定：${s.title}`),
    el('label', { class: 'field' }, el('span', { class: 'field-label' }, '預計填答人數（用於計算回收率）'), expected),
    el('label', { class: 'field' }, el('span', { class: 'field-label' }, '延後檢視學生原始回答至（選填）'), reveal,
      el('div', { class: 'tiny muted', style: { marginTop: '4px' } }, '例如設定為學期成績送出之後，以降低授課教師與學生之間的權力關係影響。設定後在到期前只能延後、不能提前或取消，並由資料庫安全規則強制執行。'),
      revealActive ? el('div', { class: 'badge gold', style: { marginTop: '6px' } }, `延後檢視中，至 ${fmtDateTime(revealDate)}`) : null),
    el('label', { class: 'field' }, el('span', { class: 'field-label' }, '資料保留期限（選填）'), retention,
      retentionPast ? el('div', { class: 'notice danger small', style: { marginTop: '6px' } }, '已超過設定的資料保留期限，請依研究計畫規定備份後刪除資料。') : null),
    el('button', { class: 'btn primary', type: 'button', style: { marginTop: '14px' }, onclick: saveSurvey }, '儲存問卷設定'));

  /* --- 刪除 --- */
  const confirmInput = el('input', { class: 'input', placeholder: `刪除 ${s.title}`, 'aria-label': '刪除確認文字' });
  const delBtn = el('button', { class: 'btn danger', type: 'button' }, '永久刪除此問卷及所有資料');
  delBtn.addEventListener('click', async () => {
    if (confirmInput.value !== `刪除 ${s.title}`) { toast('確認文字不正確', 'error'); return; }
    const ok = await modal({
      title: '再次確認：永久刪除',
      body: el('p', { class: 'pre' }, `即將永久刪除「${s.title}」的 ${submittedCount()} 份回答、所有版本、編碼、類別、主題、備註及AI建議。\n此動作無法復原。建議先至「資料匯出」下載 JSON 備份。`),
      actions: [{ label: '取消', value: false }, { label: '確定永久刪除', kind: 'danger', value: true }],
    });
    if (!ok) return;
    delBtn.disabled = true;
    try {
      delBtn.textContent = '刪除中，請勿關閉頁面…';
      const n = await deleteSurveyAll(s.id, (c) => { delBtn.textContent = `刪除中…已處理 ${c} 筆`; });
      toast(`已刪除 ${n} 筆資料`, 'ok');
    } catch (e) { toast(errorMessage(e), 'error'); delBtn.disabled = false; }
  });
  const dangerCard = el('div', { class: 'card', style: { borderColor: '#e7caca' } },
    el('h3', { class: 'section-title', style: { color: 'var(--danger)' } }, '刪除資料'),
    el('p', { class: 'small' }, `若要刪除，請輸入「刪除 ${s.title}」後按下按鈕，系統會再次確認。`),
    confirmInput, el('div', { style: { marginTop: '10px' } }, delBtn));

  /* --- 分析紀錄 --- */
  const logBox = el('div');
  const loadLogs = async () => {
    try {
      const qs = await getDocs(query(collection(firestore, 'analysisLogs'), where('surveyId', '==', s.id)));
      const logs = qs.docs.map((d) => d.data()).sort((a, b) => (b.at?.seconds || 0) - (a.at?.seconds || 0)).slice(0, 300);
      mount(logBox, el('div', { class: 'tbl-wrap', style: { maxHeight: '420px' } }, el('table', { class: 'tbl' },
        el('thead', null, el('tr', null, ['時間', '動作', '內容摘要'].map((h) => el('th', null, h)))),
        el('tbody', null, logs.map((l) => el('tr', null, el('td', { style: { whiteSpace: 'nowrap' } }, fmtDateTime(l.at)), el('td', null, ACTION_LABELS[l.action] || l.action),
          el('td', { class: 'small' }, Object.entries(l.detail || {}).filter(([k]) => !['id'].includes(k)).map(([k, v]) => `${k}: ${typeof v === 'string' ? v.slice(0, 80) : JSON.stringify(v)}`).join('；'))))))));
    } catch (e) { toast(errorMessage(e), 'error'); }
  };

  mount(root,
    pageHead('系統設定', '問卷設定、研究倫理相關設定與資料管理。問卷名稱、說明與研究倫理文字請於「問卷管理」修改。'),
    el('div', { class: 'grid two' }, globalCard, surveyCard),
    el('div', { class: 'card', style: { marginTop: '16px' } },
      el('h3', { class: 'section-title' }, '分析與修改紀錄'),
      el('p', { class: 'small muted' }, '系統自動記錄問卷設定、題目版本、編碼、類別、主題、分析用副本等操作，紀錄不可修改或刪除，可作為研究稽核軌跡。'),
      el('button', { class: 'btn sm', type: 'button', onclick: loadLogs }, '載入最近 300 筆紀錄'), el('div', { style: { marginTop: '12px' } }, logBox)),
    el('div', { class: 'card', style: { marginTop: '16px' } },
      el('h3', { class: 'section-title' }, '教師帳號管理'),
      el('p', { class: 'small' }, '為安全起見，教師帳號的授權不在網頁中開放修改。新增或停用教師請由系統管理者依 docs/SETUP.md 的「教師帳號建立教學」操作（Firebase Console 或 scripts/add-admin.mjs）。'),
      el('p', { class: 'small muted' }, `目前登入：${state.user.email}`)),
    el('div', { style: { marginTop: '16px' } }, dangerCard));
}
