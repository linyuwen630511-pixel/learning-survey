// 教師後台資料層：即時同步 Firestore（跨裝置同步）並提供衍生計算
import {
  getFirestore, connectFirestoreEmulator, collection, doc, query, where, onSnapshot,
  addDoc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, writeBatch, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import { app, USE_EMULATORS } from '../lib/firebase.js';
import { countChars, byAnon } from '../lib/util.js';

export const db = getFirestore(app);
if (USE_EMULATORS) connectFirestoreEmulator(db, location.hostname, 8080);
export { serverTimestamp, Timestamp };

export const state = {
  user: null,
  surveys: [],
  surveyId: null,
  settings: {},
  versions: [],
  responses: [],
  responsesBlocked: false,
  receipts: [],
  versionLocks: [],
  annotations: {},
  meaningUnits: [],
  codes: [],
  assignments: [],
  categories: [],
  themes: [],
  memos: [],
  ai: [],
  ready: false,
};

const listeners = new Set();
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
let emitTimer;
function emit() {
  clearTimeout(emitTimer);
  emitTimer = setTimeout(() => listeners.forEach((fn) => fn()), 30);
}

const withId = (d) => ({ id: d.id, ...d.data() });

let globalUnsubs = [];
let surveyUnsubs = [];

export function startGlobal() {
  stopAll();
  globalUnsubs.push(onSnapshot(collection(db, 'surveys'), (qs) => {
    state.surveys = qs.docs.map(withId).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
    if (!state.surveyId || !state.surveys.find((s) => s.id === state.surveyId)) {
      const saved = localStorage.getItem('lena:admin:survey');
      const pick = state.surveys.find((s) => s.id === saved) || state.surveys.find((s) => !s.archived) || state.surveys[0];
      selectSurvey(pick ? pick.id : null);
    }
    state.ready = true;
    emit();
  }, onErr));
  globalUnsubs.push(onSnapshot(doc(db, 'settings', 'global'), (d) => { state.settings = d.exists() ? d.data() : {}; emit(); }, onErr));
}

function onErr(e) { console.error(e); }

export function stopAll() {
  globalUnsubs.forEach((u) => u());
  surveyUnsubs.forEach((u) => u());
  globalUnsubs = [];
  surveyUnsubs = [];
}

export function selectSurvey(id) {
  surveyUnsubs.forEach((u) => u());
  surveyUnsubs = [];
  state.surveyId = id;
  Object.assign(state, { versions: [], responses: [], receipts: [], versionLocks: [], annotations: {}, meaningUnits: [], codes: [], assignments: [], categories: [], themes: [], memos: [], ai: [], responsesBlocked: false });
  if (!id) { emit(); return; }
  try { localStorage.setItem('lena:admin:survey', id); } catch { /* ignore */ }
  const sub = (col, apply) => {
    surveyUnsubs.push(onSnapshot(query(collection(db, col), where('surveyId', '==', id)), (qs) => { apply(qs.docs.map(withId)); emit(); },
      (e) => {
        if (col === 'responses' && e.code === 'permission-denied') { state.responsesBlocked = true; state.responses = []; emit(); }
        else onErr(e);
      }));
  };
  sub('surveyVersions', (a) => { state.versions = a.sort((x, y) => x.versionNo - y.versionNo); });
  sub('responses', (a) => {
    // 回答數與字數於讀取時計算（學生端不提交統計值，避免被竄改）
    state.responses = a.map((r) => {
      const answers = Object.fromEntries(Object.entries(r.answers || {}).map(([k, v]) => [k, typeof v === 'string' ? v : String(v ?? '')]));
      const vals = Object.values(answers).filter((v) => v.trim());
      return { ...r, answers, answeredCount: vals.length, totalChars: vals.reduce((n, v) => n + countChars(v), 0) };
    }).sort(byAnon);
    state.responsesBlocked = false;
  });
  sub('receipts', (a) => { state.receipts = a; });
  sub('versionLocks', (a) => { state.versionLocks = a; });
  sub('responseAnnotations', (a) => { state.annotations = Object.fromEntries(a.map((x) => [x.id, x])); });
  sub('meaningUnits', (a) => { state.meaningUnits = a; });
  sub('codes', (a) => { state.codes = a.sort((x, y) => (x.codeNo || 0) - (y.codeNo || 0)); });
  sub('codeAssignments', (a) => { state.assignments = a; });
  sub('categories', (a) => { state.categories = a.sort((x, y) => (x.order || 0) - (y.order || 0) || x.name.localeCompare(y.name)); });
  sub('themes', (a) => { state.themes = a.sort((x, y) => (x.order || 0) - (y.order || 0) || x.name.localeCompare(y.name)); });
  sub('researchMemos', (a) => { state.memos = a.sort((x, y) => (y.createdAtMs || 0) - (x.createdAtMs || 0)); });
  sub('aiSuggestions', (a) => { state.ai = a.sort((x, y) => (y.createdAt?.seconds || 0) - (x.createdAt?.seconds || 0)); });
  emit();
}

/* ---------- 寫入輔助（自動記錄分析紀錄） ---------- */

export async function logAction(action, detail = {}) {
  try {
    await addDoc(collection(db, 'analysisLogs'), {
      surveyId: state.surveyId, action, detail, actorUid: state.user.uid, at: serverTimestamp(),
    });
  } catch (e) { console.warn('log failed', e); }
}

export async function add(col, data, logAs) {
  const ref = await addDoc(collection(db, col), { surveyId: state.surveyId, createdAtMs: Date.now(), ...data });
  if (logAs) await logAction(logAs, { id: ref.id, ...summarize(data) });
  return ref.id;
}
export async function update(col, id, data, logAs) {
  await updateDoc(doc(db, col, id), { ...data, updatedAtMs: Date.now() });
  if (logAs) await logAction(logAs, { id, ...summarize(data) });
}
export async function remove(col, id, logAs, extra) {
  await deleteDoc(doc(db, col, id));
  if (logAs) await logAction(logAs, { id, ...(extra || {}) });
}
export async function setAnnotation(responseId, patch) {
  const r = state.responses.find((x) => x.id === responseId);
  await setDoc(doc(db, 'responseAnnotations', responseId), {
    surveyId: state.surveyId, responseId, anonCode: r ? r.anonCode : '', ...patch, updatedAtMs: Date.now(),
  }, { merge: true });
}
function summarize(data) {
  const out = {};
  for (const [k, v] of Object.entries(data)) {
    if (typeof v === 'string') out[k] = v.slice(0, 200);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v;
  }
  return out;
}

export { db as firestore, doc, collection, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, writeBatch, query, where };

/* ---------- 學生端公開資料同步（publicSurveys） ---------- */

/** 將問卷的公開資訊（名稱、說明、狀態、時間、目前版本題目）同步至 publicSurveys，供學生端讀取 */
export async function syncPublic(surveyId) {
  const sSnap = await getDoc(doc(db, 'surveys', surveyId));
  if (!sSnap.exists()) return;
  const s = sSnap.data();
  if (!s.currentVersionId) return;
  const vSnap = await getDoc(doc(db, 'surveyVersions', s.currentVersionId));
  if (!vSnap.exists()) return;
  const v = vSnap.data();
  const questions = (v.questions || []).map((q) => ({ id: q.id, text: q.text, required: !!q.required }));
  await setDoc(doc(db, 'publicSurveys', surveyId), {
    title: s.title || '', intro: s.intro || '', mode: s.mode === 'all' ? 'all' : 'paged',
    status: s.archived || s.deletionRequested ? 'closed' : (s.status === 'open' ? 'open' : 'closed'),
    archived: !!s.archived, openAt: s.openAt || null, closeAt: s.closeAt || null,
    versionId: vSnap.id, versionNo: v.versionNo || 1, questions,
    questionIds: questions.map((q) => q.id), requiredIds: questions.filter((q) => q.required).map((q) => q.id),
  });
}

export async function setDefaultSurvey(surveyId) {
  await setDoc(doc(db, 'settings', 'global'), { defaultSurveyId: surveyId || null }, { merge: true });
  await setDoc(doc(db, 'publicConfig', 'main'), { defaultSurveyId: surveyId || null });
}

export const isVersionLocked = (vid) => state.versionLocks.some((l) => l.id === vid);
export const submittedCount = () => (state.responsesBlocked ? state.receipts.length : state.responses.length);

/* ---------- 刪除整份問卷（二次確認後執行） ---------- */

const SURVEY_COLS = ['surveyVersions', 'responseAnnotations', 'meaningUnits', 'codes', 'codeAssignments', 'categories', 'themes',
  'researchMemos', 'aiSuggestions', 'anonCodes', 'versionLocks', 'deletedResponses', 'analysisLogs'];

/* ---------- 刪除單份問卷（例如測試資料） ---------- */

/**
 * 刪除一份已提交的問卷及其分析資料。原始回答內容不保留；
 * 同時寫入 deletedResponses 稽核紀錄（僅匿名編號、原因、日期），安全規則要求兩者同批完成。
 * 匿名編號登記（anonCodes）保留，避免編號被重複使用。
 */
export async function deleteSingleResponse(r, reason) {
  const ops = [
    ...state.meaningUnits.filter((m) => m.responseId === r.id).map((m) => ({ type: 'delete', col: 'meaningUnits', id: m.id })),
    ...state.assignments.filter((a) => a.responseId === r.id).map((a) => ({ type: 'delete', col: 'codeAssignments', id: a.id })),
  ];
  if (state.annotations[r.id]) ops.push({ type: 'delete', col: 'responseAnnotations', id: r.id });
  await batchUpdate(ops);
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const b = writeBatch(db);
  b.delete(doc(db, 'responses', r.id));
  b.delete(doc(db, 'receipts', r.id));
  b.set(doc(db, 'deletedResponses', r.id), {
    surveyId: r.surveyId, anonCode: r.anonCode, reason, deletedBy: state.user.uid,
    deletedDay: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
  });
  await b.commit();
  await logAction('delete_response', { anonCode: r.anonCode, reason, analysisItems: ops.length });
}

export async function deleteSurveyAll(surveyId, onProgress = () => {}) {
  const sRef = doc(db, 'surveys', surveyId);
  const title = (await getDoc(sRef)).data().title;
  // 1. 先標記刪除程序（安全規則僅在此標記存在時允許刪除原始回答）並關閉學生端
  await updateDoc(sRef, { deletionRequested: true, status: 'closed' });
  await deleteDoc(doc(db, 'publicSurveys', surveyId)).catch(() => {});
  let count = 0;
  // 2. 原始回答以收據列出（即使在延後檢視期間也能刪除，不需讀取內容）
  const receipts = await getDocs(query(collection(db, 'receipts'), where('surveyId', '==', surveyId)));
  const ops = [];
  receipts.forEach((r) => { ops.push({ type: 'delete', col: 'responses', id: r.id }); });
  await batchUpdate(ops); count += ops.length; onProgress(count);
  await batchUpdate(receipts.docs.map((r) => ({ type: 'delete', col: 'receipts', id: r.id })));
  for (const col of SURVEY_COLS) {
    const qs = await getDocs(query(collection(db, col), where('surveyId', '==', surveyId)));
    await batchUpdate(qs.docs.map((d) => ({ type: 'delete', col, id: d.id })));
    count += qs.size; onProgress(count);
  }
  await deleteDoc(sRef);
  const g = await getDoc(doc(db, 'settings', 'global'));
  if (g.exists() && g.data().defaultSurveyId === surveyId) await setDefaultSurvey(null);
  await addDoc(collection(db, 'analysisLogs'), { surveyId: null, action: 'delete_survey', detail: { surveyId, title, documents: count }, actorUid: state.user.uid, at: serverTimestamp() });
  return count;
}

/* ---------- JSON 備份還原 ---------- */

function revive(v) {
  if (v && typeof v === 'object') {
    if (Object.keys(v).length === 1 && typeof v.__ts === 'number') return Timestamp.fromMillis(v.__ts);
    if (Array.isArray(v)) return v.map(revive);
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, revive(x)]));
  }
  return v;
}

const RESTORE_COLS = ['surveyVersions', 'responseAnnotations', 'meaningUnits', 'codes', 'codeAssignments', 'categories', 'themes', 'researchMemos', 'aiSuggestions'];

export async function restoreBackup(backup, overwrite, onProgress = () => {}) {
  if (!backup || backup.format !== 'lena-backup' || !backup.survey || !backup.survey.id) throw new Error('備份檔格式不正確。');
  const surveyId = backup.survey.id;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(surveyId)) throw new Error('備份檔格式不正確。');
  const sRef = doc(db, 'surveys', surveyId);
  const exists = (await getDoc(sRef)).exists();
  if (exists && !overwrite) throw new Error('資料庫中已有同一份問卷，若要覆蓋請勾選「覆蓋既有資料」。');
  const { id: _id, ...surveyData } = revive(backup.survey);
  delete surveyData.deletionRequested;
  // 啟動還原程序：安全規則僅在 restoring 標記存在時允許教師建立原始回答
  await setDoc(sRef, { ...surveyData, restoring: true }, { merge: true });
  let count = 1;
  const existing = new Set();
  if (exists) (await getDocs(query(collection(db, 'receipts'), where('surveyId', '==', surveyId)))).forEach((d) => existing.add(d.id));
  const cols = backup.collections || {};
  const ops = [];
  const ok = (x) => x && typeof x.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x.id) && x.surveyId === surveyId;
  for (const col of RESTORE_COLS) {
    (cols[col] || []).filter(ok).forEach(({ id, ...data }) => ops.push({ type: 'set', col, id, data: revive(data) }));
  }
  (cols.responses || []).filter(ok).filter((r) => !existing.has(r.id)).forEach((r) => {
    const { id, answeredCount: _a, totalChars: _t, ...data } = revive(r);
    ops.push({ type: 'set', col: 'responses', id, data });
    ops.push({ type: 'set', col: 'receipts', id, data: { surveyId, anonCode: data.anonCode, versionId: data.versionId } });
    ops.push({ type: 'set', col: 'anonCodes', id: data.anonCode, data: { surveyId, submissionId: id } });
    ops.push({ type: 'set', col: 'versionLocks', id: data.versionId, data: { surveyId, by: id } });
  });
  await batchUpdate(ops, (n) => onProgress(count + n));
  count += ops.length;
  await updateDoc(sRef, { restoring: false });
  await syncPublic(surveyId);
  await addDoc(collection(db, 'analysisLogs'), { surveyId, action: 'restore_backup', detail: { documents: count, overwrite: !!overwrite }, actorUid: state.user.uid, at: serverTimestamp() });
  return count;
}

/* ---------- 衍生資料 ---------- */

export const survey = () => state.surveys.find((s) => s.id === state.surveyId) || null;
export const currentVersion = () => {
  const s = survey();
  return s ? state.versions.find((v) => v.id === s.currentVersionId) || state.versions[state.versions.length - 1] : null;
};

/** 所有版本題目聯集（同一題於不同版本共用 id），依最新版本順序 */
export function allQuestions() {
  const map = new Map();
  [...state.versions].sort((a, b) => b.versionNo - a.versionNo).forEach((v) => {
    (v.questions || []).forEach((q) => { if (!map.has(q.id)) map.set(q.id, { ...q, versionNo: v.versionNo }); });
  });
  const cur = currentVersion();
  const order = cur ? cur.questions.map((q) => q.id) : [];
  return [...map.values()].sort((a, b) => {
    const ia = order.indexOf(a.id); const ib = order.indexOf(b.id);
    return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
  });
}
export function questionLabel(qid) {
  const qs = allQuestions();
  const i = qs.findIndex((q) => q.id === qid);
  return i >= 0 ? `Q${i + 1}` : qid;
}
export function questionText(qid) {
  const q = allQuestions().find((x) => x.id === qid);
  return q ? q.text : '';
}
export function questionsForResponse(r) {
  const v = state.versions.find((x) => x.id === r.versionId);
  return v ? v.questions : allQuestions();
}

export const codeById = (id) => state.codes.find((c) => c.id === id);
export const categoryById = (id) => state.categories.find((c) => c.id === id);
export const themeById = (id) => state.themes.find((t) => t.id === id);
export const responseById = (id) => state.responses.find((r) => r.id === id);

export function musFor(responseId, qid) {
  return state.meaningUnits.filter((m) => m.responseId === responseId && m.questionId === qid).sort((a, b) => a.start - b.start);
}
export function codesForMu(muId) {
  return state.assignments.filter((a) => a.meaningUnitId === muId).map((a) => codeById(a.codeId)).filter(Boolean);
}
export function codesForAnswer(responseId, qid) {
  const ids = new Set(state.assignments.filter((a) => a.responseId === responseId && a.questionId === qid).map((a) => a.codeId));
  return state.codes.filter((c) => ids.has(c.id));
}
/** 類別 → 次主題/主題（向上追溯） */
export function themeChain(categoryId) {
  const cat = categoryById(categoryId);
  if (!cat || !cat.themeId) return { subtheme: null, theme: null };
  const t = themeById(cat.themeId);
  if (!t) return { subtheme: null, theme: null };
  if (t.level === 'subtheme') return { subtheme: t, theme: themeById(t.parentId) || null };
  return { subtheme: null, theme: t };
}
export function categoriesForAnswer(responseId, qid) {
  const ids = new Set(codesForAnswer(responseId, qid).map((c) => c.categoryId).filter(Boolean));
  return state.categories.filter((c) => ids.has(c.id));
}
export function themesForAnswer(responseId, qid) {
  const set = new Map();
  categoriesForAnswer(responseId, qid).forEach((c) => {
    const { subtheme, theme } = themeChain(c.id);
    if (theme) set.set(theme.id, theme);
    if (subtheme) set.set(subtheme.id, subtheme);
  });
  return [...set.values()];
}
export function isAnswerCoded(responseId, qid) {
  return state.assignments.some((a) => a.responseId === responseId && a.questionId === qid);
}

/** 代碼統計：出現次數 vs 涉及問卷數 */
export function codeStats(codeId) {
  const as = state.assignments.filter((a) => a.codeId === codeId);
  return { occurrences: as.length, responses: new Set(as.map((a) => a.responseId)).size };
}
export function codesInCategory(catId) { return state.codes.filter((c) => c.categoryId === catId); }
export function categoriesInTheme(themeId) {
  const subs = state.themes.filter((t) => t.parentId === themeId).map((t) => t.id);
  return state.categories.filter((c) => c.themeId === themeId || subs.includes(c.themeId));
}
/** 主題/次主題/類別所涵蓋的 assignment（可追溯至原始問卷） */
export function assignmentsFor(kind, id) {
  let codeIds;
  if (kind === 'code') codeIds = [id];
  else if (kind === 'category') codeIds = codesInCategory(id).map((c) => c.id);
  else if (kind === 'subtheme') codeIds = state.categories.filter((c) => c.themeId === id).flatMap((c) => codesInCategory(c.id).map((x) => x.id));
  else codeIds = categoriesInTheme(id).flatMap((c) => codesInCategory(c.id).map((x) => x.id));
  const set = new Set(codeIds);
  return state.assignments.filter((a) => set.has(a.codeId));
}
export function statsFor(kind, id) {
  const as = assignmentsFor(kind, id);
  return { occurrences: as.length, responses: new Set(as.map((a) => a.responseId)).size, meaningUnits: new Set(as.map((a) => a.meaningUnitId)).size };
}

export function answerOf(r, qid) { return (r.answers && r.answers[qid]) || ''; }

export function questionStats() {
  const qs = allQuestions();
  const n = state.responses.length;
  return qs.map((q, i) => {
    const answered = state.responses.filter((r) => answerOf(r, q.id).trim());
    const chars = answered.map((r) => countChars(answerOf(r, q.id)));
    const coded = answered.filter((r) => isAnswerCoded(r.id, q.id)).length;
    return {
      q, label: `Q${i + 1}`, answered: answered.length, unanswered: n - answered.length,
      avgChars: chars.length ? Math.round(chars.reduce((a, b) => a + b, 0) / chars.length) : 0,
      coded, uncoded: answered.length - coded,
    };
  });
}

export function responseCodingProgress(r) {
  const qs = questionsForResponse(r).filter((q) => answerOf(r, q.id).trim());
  const coded = qs.filter((q) => isAnswerCoded(r.id, q.id)).length;
  return { coded, total: qs.length };
}

export function nextCodeNo() {
  return state.codes.reduce((m, c) => Math.max(m, c.codeNo || 0), 0) + 1;
}
export const codeNoLabel = (c) => `C${String(c.codeNo || 0).padStart(3, '0')}`;

/** 刪除一份問卷的所有分析物件時使用的批次工具 */
export async function batchUpdate(ops, onProgress) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach((op) => {
      const ref = doc(db, op.col, op.id);
      if (op.type === 'delete') b.delete(ref);
      else if (op.type === 'update') b.update(ref, op.data);
      else b.set(ref, op.data, op.col === 'responses' || op.col === 'receipts' || op.col === 'anonCodes' ? undefined : { merge: true });
    });
    await b.commit();
    if (onProgress) onProgress(Math.min(i + 400, ops.length));
  }
}
