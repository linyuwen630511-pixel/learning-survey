// 整合測試（免費版）：於 Firebase Emulator 上實際驗證安全規則、資料寫入與讀取。
// 執行：npm run test:rules（需安裝 Java 11+）
import test from 'node:test';
import assert from 'node:assert/strict';
import admin from 'firebase-admin';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, collection, doc, addDoc, getDoc, getDocs, updateDoc, deleteDoc, setDoc, query, where, Timestamp, writeBatch,
} from 'firebase/firestore';
import { getAuth, connectAuthEmulator, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { generateAnonCode, dayStamp } from '../src/lib/core.js';

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-lena';
admin.initializeApp({ projectId: PROJECT });
const adb = admin.firestore();

let n = 0;
function client() {
  const app = initializeApp({ apiKey: 'demo', projectId: PROJECT, authDomain: `${PROJECT}.firebaseapp.com`, appId: '1:1:web:1' }, `c${n++}`);
  const db = getFirestore(app);
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  return { app, db, auth };
}
const uuid = () => crypto.randomUUID();
const denied = (p) => assert.rejects(p, (e) => /permission|PERMISSION/i.test(String(e.code || e.message)));

const T = client(); // 教師
const S = client(); // 學生（未登入）
const X = client(); // 已登入但未授權者
let surveyId; let versionId;
const QUESTIONS = Array.from({ length: 9 }, (_, i) => ({ id: `q${i + 1}`, text: `第${i + 1}題`, required: false }));

async function publish(overrides = {}) {
  const s = (await getDoc(doc(T.db, 'surveys', surveyId))).data();
  const v = (await getDoc(doc(T.db, 'surveyVersions', s.currentVersionId))).data();
  await setDoc(doc(T.db, 'publicSurveys', surveyId), {
    title: s.title, intro: s.intro, mode: 'paged', status: s.status, archived: false, openAt: s.openAt || null, closeAt: s.closeAt || null,
    versionId: s.currentVersionId, versionNo: v.versionNo, questions: v.questions,
    questionIds: v.questions.map((q) => q.id), requiredIds: v.questions.filter((q) => q.required).map((q) => q.id), ...overrides,
  });
}

/** 模擬學生端送出（與 src/student/main.js 相同的批次寫入） */
function submission(db, { rid = uuid(), code = generateAnonCode(), answers = { q1: '回答' }, vid = versionId, vno = 1, omit = [], extra = {} } = {}) {
  const b = writeBatch(db);
  if (!omit.includes('responses')) b.set(doc(db, 'responses', rid), { surveyId, versionId: vid, versionNo: vno, anonCode: code, answers, submittedDay: dayStamp(), schema: 1, ...extra });
  if (!omit.includes('anonCodes')) b.set(doc(db, 'anonCodes', code), { surveyId, submissionId: rid });
  if (!omit.includes('receipts')) b.set(doc(db, 'receipts', rid), { surveyId, anonCode: code, versionId: vid });
  if (!omit.includes('versionLocks')) b.set(doc(db, 'versionLocks', vid), { surveyId, by: rid });
  return { rid, code, commit: () => b.commit() };
}

test('建立教師帳號（admins 集合）', async () => {
  const u = await admin.auth().createUser({ email: 'teacher@example.edu', password: 'teacher-pass-123' });
  await adb.doc(`admins/${u.uid}`).set({ email: 'teacher@example.edu', active: true });
  await signInWithEmailAndPassword(T.auth, 'teacher@example.edu', 'teacher-pass-123');
  await createUserWithEmailAndPassword(X.auth, 'stranger@example.com', 'stranger-pass-123');
  assert.ok((await getDoc(doc(T.db, 'admins', T.auth.currentUser.uid))).exists());
});

test('教師可建立問卷與版本；未授權者不可', async () => {
  const s = await addDoc(collection(T.db, 'surveys'), { title: '測試問卷', intro: '說明', mode: 'paged', status: 'closed', archived: false, revealAfter: null, createdAtMs: Date.now() });
  surveyId = s.id;
  versionId = (await addDoc(collection(T.db, 'surveyVersions'), { surveyId, versionNo: 1, questions: QUESTIONS })).id;
  await updateDoc(s, { currentVersionId: versionId });
  await publish();
  await setDoc(doc(T.db, 'publicConfig', 'main'), { defaultSurveyId: surveyId });
  await denied(addDoc(collection(X.db, 'surveys'), { title: 'x' }));
  await denied(setDoc(doc(X.db, 'publicSurveys', surveyId), { status: 'open' }));
  await denied(setDoc(doc(S.db, 'publicConfig', 'main'), { defaultSurveyId: 'x' }));
});

test('學生可讀取公開問卷，但不可讀取或列出其他資料', async () => {
  assert.equal((await getDoc(doc(S.db, 'publicConfig', 'main'))).data().defaultSurveyId, surveyId);
  assert.equal((await getDoc(doc(S.db, 'publicSurveys', surveyId))).data().questions.length, 9);
  await denied(getDocs(collection(S.db, 'publicSurveys')));
  await denied(getDoc(doc(S.db, 'surveys', surveyId)));
  await denied(getDoc(doc(S.db, 'surveyVersions', versionId)));
});

test('關閉中的問卷不可提交', async () => {
  await denied(submission(S.db).commit());
});

let first;
test('開放後可匿名提交；收據可查；重送同一份不會重複寫入', async () => {
  await updateDoc(doc(T.db, 'surveys', surveyId), { status: 'open' });
  await publish();
  first = submission(S.db, { answers: { q1: '理論部分比較抽象。\n希望有更多案例。', q3: '=HYPERLINK("x")' } });
  await first.commit();
  const r = await getDoc(doc(S.db, 'receipts', first.rid));
  assert.equal(r.data().anonCode, first.code);
  const again = submission(S.db, { rid: first.rid, code: first.code, answers: { q1: '改過的內容' } });
  await denied(again.commit());
  const snap = await adb.doc(`responses/${first.rid}`).get();
  assert.equal(snap.get('answers').q1, '理論部分比較抽象。\n希望有更多案例。');
  assert.equal(Object.keys(snap.data()).some((k) => /ip|agent|email|name|time/i.test(k)), false);
});

test('匿名編號由資料庫保證唯一：重複的編號整批被拒絕', async () => {
  await denied(submission(S.db, { code: first.code }).commit());
  assert.equal((await adb.collection('responses').where('anonCode', '==', first.code).get()).size, 1);
});

test('不完整或竄改的提交皆被拒絕', async () => {
  await denied(submission(S.db, { omit: ['anonCodes'] }).commit());
  await denied(submission(S.db, { omit: ['receipts'] }).commit());
  await denied(submission(S.db, { omit: ['versionLocks'] }).commit());
  await denied(submission(S.db, { answers: { q99: 'x' } }).commit()); // 未知題目
  await denied(submission(S.db, { extra: { email: 'a@b.c' } }).commit()); // 額外欄位
  await denied(submission(S.db, { rid: 'not-a-uuid' }).commit());
  await denied(submission(S.db, { code: 'BAD-CODE' }).commit());
  await denied(submission(S.db, { vno: 2 }).commit());
  // 單獨偽造 anonCodes／versionLocks 文件（指向既有回答）
  await denied(setDoc(doc(S.db, 'anonCodes', 'S-ZZZZ'), { surveyId, submissionId: first.rid }));
  await denied(setDoc(doc(S.db, 'versionLocks', versionId), { surveyId, by: first.rid }));
  await denied(setDoc(doc(S.db, 'receipts', uuid()), { surveyId, anonCode: 'S-ZZZZ', versionId }));
});

test('多位學生同時填答：30 份並行提交全部成功且編號唯一', async () => {
  const subs = Array.from({ length: 30 }, (_, i) => submission(S.db, { answers: { q2: `回答 ${i}` } }));
  const codes = new Set(subs.map((x) => x.code));
  assert.equal(codes.size, 30, '測試產生的編號恰好重複，請重新執行');
  await Promise.all(subs.map((x) => x.commit()));
  const all = await adb.collection('responses').where('surveyId', '==', surveyId).get();
  assert.equal(all.size, 31);
  assert.equal(new Set(all.docs.map((d) => d.get('anonCode'))).size, 31);
});

test('權限：學生與未授權者不可讀取任何研究資料', async () => {
  await denied(getDocs(query(collection(S.db, 'responses'), where('surveyId', '==', surveyId))));
  await denied(getDocs(query(collection(X.db, 'responses'), where('surveyId', '==', surveyId))));
  await denied(getDocs(query(collection(S.db, 'receipts'), where('surveyId', '==', surveyId))));
  await denied(getDoc(doc(S.db, 'anonCodes', first.code)));
  await denied(getDocs(query(collection(X.db, 'codes'), where('surveyId', '==', surveyId))));
});

test('權限：教師可讀取回答，但不可修改、刪除或自行新增原始回答', async () => {
  const qs = await getDocs(query(collection(T.db, 'responses'), where('surveyId', '==', surveyId)));
  assert.equal(qs.size, 31);
  await denied(updateDoc(qs.docs[0].ref, { answers: { q1: '被竄改' } }));
  await denied(deleteDoc(qs.docs[0].ref));
  await denied(submission(T.db, { extra: { restored: true }, omit: ['anonCodes', 'receipts', 'versionLocks'] }).commit());
});

test('版本管理：已收件版本不可修改，須建立新版本', async () => {
  await denied(updateDoc(doc(T.db, 'surveyVersions', versionId), { questions: [] }));
  const v2 = await addDoc(collection(T.db, 'surveyVersions'), { surveyId, versionNo: 2, questions: [{ id: 'q1', text: '第1題', required: true }, { id: 'qnew', text: '新題目', required: false }] });
  await updateDoc(v2, { questions: [{ id: 'q1', text: '第1題', required: true }, { id: 'qnew', text: '新題目（修訂）', required: false }] }); // 未收件可改
  await updateDoc(doc(T.db, 'surveys', surveyId), { currentVersionId: v2.id });
  await publish();
  await denied(submission(S.db).commit()); // 舊版本被拒
  await denied(submission(S.db, { vid: v2.id, vno: 2, answers: { qnew: 'x' } }).commit()); // 必填未填
  await submission(S.db, { vid: v2.id, vno: 2, answers: { q1: '必填', qnew: '新題回答' } }).commit();
  await denied(updateDoc(v2, { questions: [] })); // 收件後鎖定
  assert.equal((await getDoc(doc(T.db, 'surveyVersions', versionId))).data().questions.length, 9);
});

test('質性編碼資料：教師可建立並追溯；未授權者不可', async () => {
  const mu = await addDoc(collection(T.db, 'meaningUnits'), { surveyId, responseId: first.rid, anonCode: first.code, questionId: 'q1', start: 0, end: 8, text: '理論部分比較抽象' });
  const code = await addDoc(collection(T.db, 'codes'), { surveyId, codeNo: 1, name: '內容抽象' });
  await addDoc(collection(T.db, 'codeAssignments'), { surveyId, codeId: code.id, meaningUnitId: mu.id, responseId: first.rid, questionId: 'q1', anonCode: first.code });
  assert.equal((await getDocs(query(collection(T.db, 'codeAssignments'), where('surveyId', '==', surveyId)))).docs[0].data().responseId, first.rid);
  await denied(addDoc(collection(X.db, 'codes'), { surveyId, name: 'x' }));
});

test('分析紀錄只可新增，不可修改或刪除', async () => {
  const l = await addDoc(collection(T.db, 'analysisLogs'), { surveyId, action: 'test', detail: {}, actorUid: T.auth.currentUser.uid, at: Timestamp.now() });
  await denied(updateDoc(l, { action: 'x' }));
  await denied(deleteDoc(l));
  await denied(addDoc(collection(T.db, 'analysisLogs'), { surveyId, action: 'x', actorUid: 'someone-else' }));
});

test('延後檢視：到期前無法讀取原始回答，且不可提前或取消', async () => {
  await updateDoc(doc(T.db, 'surveys', surveyId), { revealAfter: Timestamp.fromMillis(Date.now() + 86400000) });
  await denied(getDocs(query(collection(T.db, 'responses'), where('surveyId', '==', surveyId))));
  await denied(updateDoc(doc(T.db, 'surveys', surveyId), { revealAfter: null }));
  await denied(updateDoc(doc(T.db, 'surveys', surveyId), { revealAfter: Timestamp.fromMillis(Date.now() + 1000) }));
  await updateDoc(doc(T.db, 'surveys', surveyId), { revealAfter: Timestamp.fromMillis(Date.now() + 2 * 86400000) });
  assert.equal((await getDocs(query(collection(T.db, 'receipts'), where('surveyId', '==', surveyId)))).size, 32); // 份數仍可得知
  await adb.doc(`surveys/${surveyId}`).update({ revealAfter: null });
  assert.equal((await getDocs(query(collection(T.db, 'responses'), where('surveyId', '==', surveyId)))).size, 32);
});

test('問卷截止後禁止提交', async () => {
  await publish({ closeAt: Timestamp.fromMillis(Date.now() - 1000) });
  const v = (await getDoc(doc(T.db, 'surveys', surveyId))).data().currentVersionId;
  await denied(submission(S.db, { vid: v, vno: 2, answers: { q1: 'x' } }).commit());
  await publish({ status: 'closed' });
  await denied(submission(S.db, { vid: v, vno: 2, answers: { q1: 'x' } }).commit());
});

test('刪除需先啟動刪除程序；還原需先啟動還原程序', async () => {
  const rs = await getDocs(query(collection(T.db, 'receipts'), where('surveyId', '==', surveyId)));
  await denied(deleteDoc(doc(T.db, 'responses', rs.docs[0].id)));
  await denied(deleteDoc(doc(T.db, 'surveys', surveyId)));
  await denied(deleteDoc(doc(X.db, 'responses', rs.docs[0].id)));
  await updateDoc(doc(T.db, 'surveys', surveyId), { deletionRequested: true });
  await denied(deleteDoc(doc(X.db, 'responses', rs.docs[0].id)));
  const b = writeBatch(T.db);
  rs.docs.forEach((r) => { b.delete(doc(T.db, 'responses', r.id)); b.delete(r.ref); });
  await b.commit();
  assert.equal((await adb.collection('responses').where('surveyId', '==', surveyId).get()).size, 0);
  // 還原
  await updateDoc(doc(T.db, 'surveys', surveyId), { deletionRequested: false, restoring: true });
  const rid = uuid();
  const rb = writeBatch(T.db);
  rb.set(doc(T.db, 'responses', rid), { surveyId, versionId, versionNo: 1, anonCode: 'S-RSTR', answers: { q1: '還原' }, submittedDay: '2026-11-27', schema: 1 });
  rb.set(doc(T.db, 'receipts', rid), { surveyId, anonCode: 'S-RSTR', versionId });
  await rb.commit();
  await updateDoc(doc(T.db, 'surveys', surveyId), { restoring: false });
  await denied(setDoc(doc(T.db, 'responses', uuid()), { surveyId, anonCode: 'S-X', answers: {} }));
  assert.equal((await getDoc(doc(T.db, 'responses', rid))).data().answers.q1, '還原');
});

test.after(async () => {
  for (const c of [T, S, X]) await deleteApp(c.app);
  await admin.app().delete();
});
