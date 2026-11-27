import '@fontsource/noto-sans-tc/400.css';
import '@fontsource/noto-sans-tc/500.css';
import '@fontsource/noto-sans-tc/700.css';
import '../styles/base.css';
import '../styles/student.css';
// 學生端使用 Firestore Lite（REST，不保留離線佇列）：每次寫入都直接得到伺服器的成功或失敗結果
import { getFirestore, connectFirestoreEmulator, doc, getDoc, writeBatch } from 'firebase/firestore/lite';
import { app, isConfigured, USE_EMULATORS, errorMessage } from '../lib/firebase.js';
import { generateAnonCode, prepareAnswers, dayStamp } from '../lib/core.js';
import { mountSurvey, renderMessage } from './survey.js';

const root = document.getElementById('app');
const TIMEOUT = 25000;

function withTimeout(p, ms = TIMEOUT) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))]);
}
const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);

function openState(p) {
  if (!p) return { open: false, msg: '找不到此問卷，請確認網址是否正確。' };
  if (p.status !== 'open') return { open: false, msg: p.archived ? '本問卷已結束並封存，感謝您的關心。' : '本問卷目前未開放填答。' };
  const now = Date.now();
  if (ms(p.openAt) && now < ms(p.openAt)) return { open: false, msg: '本問卷尚未開始收件，請於開放時間後再填寫。' };
  if (ms(p.closeAt) && now >= ms(p.closeAt)) return { open: false, msg: '本問卷已截止收件，感謝您的關心。' };
  return { open: true };
}

async function boot() {
  if (!isConfigured) {
    renderMessage(root, '系統尚未完成設定', '網站管理者尚未設定 Firebase 連線資訊，請聯絡授課教師。');
    return;
  }
  const db = getFirestore(app);
  if (USE_EMULATORS) connectFirestoreEmulator(db, location.hostname, 8080);

  let surveyId = new URLSearchParams(location.search).get('s');
  let pub;
  try {
    if (!surveyId) {
      const c = await withTimeout(getDoc(doc(db, 'publicConfig', 'main')));
      surveyId = c.exists() ? c.data().defaultSurveyId : null;
      if (!surveyId) { renderMessage(root, '學習經驗與需求調查', '目前沒有開放中的問卷。'); return; }
    }
    const snap = await withTimeout(getDoc(doc(db, 'publicSurveys', surveyId)));
    pub = snap.exists() ? snap.data() : null;
  } catch (e) {
    renderMessage(root, '暫時無法載入問卷', `${errorMessage(e)}\n\n請確認網路連線後重新整理頁面。`);
    return;
  }
  const st = openState(pub);
  if (!st.open) { renderMessage(root, (pub && pub.title) || '學習經驗與需求調查', st.msg); return; }
  document.title = pub.title;

  const survey = {
    surveyId, versionId: pub.versionId, versionNo: pub.versionNo, title: pub.title, intro: pub.intro || '',
    mode: pub.mode === 'all' ? 'all' : 'paged', questions: pub.questions || [],
  };

  /** 以批次寫入一次建立 4 份文件；任何一項不符合安全規則，整批都不會寫入 */
  async function commitOnce(payload, anonCode) {
    const b = writeBatch(db);
    b.set(doc(db, 'responses', payload.submissionId), {
      surveyId, versionId: survey.versionId, versionNo: survey.versionNo, anonCode,
      answers: payload.cleanAnswers, submittedDay: dayStamp(), schema: 1,
    });
    b.set(doc(db, 'anonCodes', anonCode), { surveyId, submissionId: payload.submissionId });
    b.set(doc(db, 'receipts', payload.submissionId), { surveyId, anonCode, versionId: survey.versionId });
    b.set(doc(db, 'versionLocks', survey.versionId), { surveyId, by: payload.submissionId });
    await withTimeout(b.commit());
  }

  async function receipt(id) {
    try {
      const r = await withTimeout(getDoc(doc(db, 'receipts', id)), 10000);
      return r.exists() ? r.data() : null;
    } catch { return null; }
  }

  async function submit(payload) {
    try { payload.cleanAnswers = prepareAnswers(payload.answers, survey.questions); }
    catch (e) {
      throw new Error(e.message === 'required_missing' ? '尚有必填題目未填寫。' : '單題回答超過字數上限（20,000字），請精簡後再送出。');
    }
    let code = payload.anonCode || generateAnonCode();
    let lastErr;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await commitOnce(payload, code);
        return { ok: true, anonCode: code };
      } catch (e) {
        lastErr = e;
        // 先確認是否其實已經寫入成功（例如上次送出時網路中斷）
        const r = await receipt(payload.submissionId);
        if (r) return { ok: true, anonCode: r.anonCode, duplicate: true };
        if (e.code !== 'permission-denied') break;
        // 被規則拒絕：檢查是否問卷已關閉或已改版
        const snap = await getDoc(doc(db, 'publicSurveys', surveyId)).catch(() => null);
        const p = snap && snap.exists() ? snap.data() : null;
        const s2 = openState(p);
        if (!s2.open) throw new Error(s2.msg);
        if (p.versionId !== survey.versionId) throw new Error('問卷題目已更新，請重新整理頁面後送出（您的回答已保留在此瀏覽器）。');
        // 其餘情形最可能是匿名編號恰好重複 → 重新產生後再試
        code = generateAnonCode(attempt >= 2 ? 5 : 4);
      }
    }
    throw lastErr;
  }

  mountSurvey(root, survey, {
    newAnonCode: () => generateAnonCode(),
    submit,
    errorMessage,
  });
}

boot();
