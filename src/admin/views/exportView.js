import { el, mount, icon, toast, confirmDialog } from '../../lib/dom.js';
import { errorMessage } from '../../lib/firebase.js';
import { state, survey, allQuestions, restoreBackup } from '../store.js';
import { pageHead, empty, blocked, selectInput, printNodes } from '../ui.js';

export function render(root) {
  const s = survey();
  if (!s) { mount(root, pageHead('資料匯出'), empty('尚未建立問卷')); return; }
  if (state.responsesBlocked) { mount(root, pageHead('資料匯出'), blocked(survey())); return; }

  const run = (fn) => async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try { const ex = await import('../../lib/exporters.js'); await fn(ex); toast('檔案已產生', 'ok'); }
    catch (err) { console.error(err); toast(errorMessage(err), 'error'); }
    finally { btn.disabled = false; }
  };
  const qs = allQuestions();
  const qSelCsv = selectInput(qs.map((q, i) => [q.id, `Q${i + 1}`]), qs[0] && qs[0].id, () => {}, { 'aria-label': '選擇題號', style: { width: '90px' } });
  const qSelDoc = selectInput(qs.map((q, i) => [q.id, `Q${i + 1}`]), qs[0] && qs[0].id, () => {}, { 'aria-label': '選擇題號', style: { width: '90px' } });

  const card = (title, desc, ...body) => el('div', { class: 'card' }, el('h3', { class: 'section-title' }, icon('export'), title), desc ? el('p', { class: 'small muted' }, desc) : null, el('div', { class: 'row' }, body));

  const fileInput = el('input', { type: 'file', accept: 'application/json,.json', class: 'input', 'aria-label': '選擇備份檔' });
  const overwrite = el('input', { type: 'checkbox' });
  const restore = async (e) => {
    const btn = e.currentTarget;
    const f = fileInput.files[0];
    if (!f) { toast('請先選擇備份檔', 'error'); return; }
    let backup;
    try { backup = JSON.parse(await f.text()); } catch { toast('檔案不是有效的 JSON', 'error'); return; }
    if (backup.format !== 'lena-backup') { toast('此檔案不是本系統的備份檔', 'error'); return; }
    const n = (backup.collections.responses || []).length;
    if (!(await confirmDialog('還原備份', `將還原問卷「${backup.survey.title}」及 ${n} 份回答與所有分析資料。${overwrite.checked ? '\n\n已勾選覆蓋：同代碼的既有資料將被備份內容取代。' : ''}`, { okLabel: '開始還原', danger: overwrite.checked }))) return;
    btn.disabled = true;
    try {
      const n = await restoreBackup(backup, overwrite.checked, (c) => { btn.textContent = `還原中…已寫入 ${c} 筆`; });
      toast(`還原完成，共 ${n} 筆資料`, 'ok');
    } catch (err) { toast(errorMessage(err), 'error'); }
    finally { btn.disabled = false; btn.textContent = '從備份還原'; }
  };

  const printBtn = (kind, label) => el('button', {
    class: 'btn sm', type: 'button',
    onclick: async () => { const ex = await import('../../lib/exporters.js'); const { title, nodes } = ex.printBlocks(kind); printNodes(title, el('p', null, `${s.title}${s.semester ? `｜${s.semester}` : ''}`), nodes); },
  }, icon('print', 14), label);

  mount(root,
    pageHead('資料匯出中心', `目前問卷：${s.title}（${state.responses.length} 份）`),
    el('div', { class: 'notice teal', style: { marginBottom: '16px' } }, '所有匯出檔案僅包含系統匿名編號與回答內容，不含姓名、帳號、電子郵件或其他識別資訊。檔案下載後請依研究倫理規範妥善保存（例如加密儲存、限制存取）。'),
    el('div', { class: 'grid two' },
      card('Excel（.xlsx）多工作表', '包含：問卷總覽、全部學生回答、Q1～Q' + qs.length + '回答彙整、質性編碼資料、代碼本、類別與主題、代表性引文、研究者備註。',
        el('button', { class: 'btn primary', type: 'button', onclick: run((ex) => ex.exportAllXlsx()) }, '匯出完整 Excel')),
      card('CSV（UTF-8 BOM）', '可直接以 Excel 開啟而不亂碼；已防範公式注入（以 = + - @ 開頭的內容會加上單引號）。',
        el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.downloadCsv('全部問卷原始資料', ex.tableAllResponses())) }, '全部問卷原始資料'),
        el('span', { class: 'row', style: { gap: '4px' } }, qSelCsv, el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.exportQuestion(qSelCsv.value, 'csv')) }, '單題回答資料')),
        el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.downloadCsv('質性編碼資料', ex.tableCoding())) }, '質性編碼資料'),
        el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.downloadCsv('代碼本', ex.tableCodebook())) }, '代碼本'),
        el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.downloadCsv('類別及主題資料', ex.tableThemes())) }, '類別及主題資料')),
      card('Word（.docx）', '白底黑字、正式學術格式，表格可直接編輯。',
        el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.exportDocx('allByQuestion')) }, '全部問卷逐題彙整'),
        el('span', { class: 'row', style: { gap: '4px' } }, qSelDoc, el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.exportDocx('question', qSelDoc.value)) }, '單一題目回答彙整')),
        el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.exportDocx('analysis')) }, '質性分析結果'),
        el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.exportDocx('themes')) }, '類別及主題整理'),
        el('button', { class: 'btn sm', type: 'button', onclick: run((ex) => ex.exportDocx('quotes')) }, '代表性引文'),
        el('button', { class: 'btn sm primary', type: 'button', onclick: run((ex) => ex.exportDocx('report')) }, '教學現況與學習需求分析報告')),
      card('PDF（列印／另存PDF）', '開啟列印視窗後，於印表機選擇「另存為 PDF」即可保存。',
        printBtn('allByQuestion', '問卷逐題彙整'), printBtn('analysis', '質性分析結果'), printBtn('quotes', '代表性引文'), printBtn('report', '分析報告')),
      el('div', { class: 'card', style: { gridColumn: '1 / -1' } },
        el('h3', { class: 'section-title' }, icon('export'), 'JSON 完整備份與還原'),
        el('p', { class: 'small muted' }, '備份包含本問卷的版本、全部回答及所有分析資料（代碼、類別、主題、備註、AI建議），可用於還原或移轉至另一個 Firebase 專案。分析修改紀錄（analysisLogs）保留於資料庫中，不包含在備份檔內。'),
        el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', onclick: run((ex) => ex.exportJson()) }, '下載 JSON 備份')),
        el('hr', { style: { border: 0, borderTop: '1px solid var(--line)', margin: '18px 0' } }),
        el('div', { class: 'row' }, fileInput, el('label', { class: 'check small' }, overwrite, el('span', null, '覆蓋既有資料')),
          el('button', { class: 'btn', type: 'button', onclick: restore }, '從備份還原')))));
}
