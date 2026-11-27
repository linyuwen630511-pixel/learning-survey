// 僅供開發測試：以測試夾具（fixture）資料渲染教師後台各畫面，檢查是否有執行期錯誤。不會被建置到正式網站。
import '../../src/styles/base.css';
import '../../src/styles/student.css';
import '../../src/styles/admin.css';
import { el, mount } from '../../src/lib/dom.js';
import { state } from '../../src/admin/store.js';
import { DEFAULT_QUESTIONS } from '../../src/lib/defaultSurvey.js';

const sid = 'SURVEYTEST';
state.user = { uid: 'u1', email: 'teacher@example.edu' };
state.surveys = [{ id: sid, title: '醫護教育與數位學習理論－學習經驗與需求調查', semester: '114-2', intro: '說明文字', mode: 'paged', status: 'open', responseCount: 3, expectedCount: 5, currentVersionId: 'v1' }];
state.surveyId = sid;
state.settings = { defaultSurveyId: sid, aiEnabled: true };
state.versions = [{ id: 'v1', surveyId: sid, versionNo: 1, locked: true, questions: DEFAULT_QUESTIONS }];
const A = (o) => Object.fromEntries(DEFAULT_QUESTIONS.map((q) => [q.id, o[q.id] || '']));
state.responses = [
  { id: 'r1', surveyId: sid, versionId: 'v1', versionNo: 1, anonCode: 'S-K7M2', answeredCount: 3, totalChars: 60, answers: A({ q1: '<script>alert(1)</script>測試XSS文字', q3: '理論部分比較抽象，\n需要更多實例。'.repeat(8), q8: '=HYPERLINK("x")' }) },
  { id: 'r2', surveyId: sid, versionId: 'v1', versionNo: 1, anonCode: 'S-P4X9', answeredCount: 2, totalChars: 30, answers: A({ q1: '收穫很多', q3: '數位學習理論的名詞較難' }) },
  { id: 'r3', surveyId: sid, versionId: 'v1', versionNo: 1, anonCode: 'S-R8A3', answeredCount: 1, totalChars: 10, answers: A({ q2: '案例討論容易理解' }) },
];
state.annotations = { r1: { id: 'r1', note: '備註', important: true, starred: { q3: true }, qNotes: { q3: '逐題備註' }, editedAnswers: { q3: { text: '去識別化副本', updatedAtMs: Date.now() } } } };
state.meaningUnits = [
  { id: 'm1', surveyId: sid, responseId: 'r1', anonCode: 'S-K7M2', questionId: 'q3', start: 0, end: 8, text: '理論部分比較抽象', quote: true, divergent: false, note: 'n' },
  { id: 'm2', surveyId: sid, responseId: 'r2', anonCode: 'S-P4X9', questionId: 'q3', start: 0, end: 11, text: '數位學習理論的名詞較難', quote: false, divergent: true },
];
state.codes = [{ id: 'c1', codeNo: 1, name: '內容抽象', definition: '定義', categoryId: 'k1' }, { id: 'c2', codeNo: 2, name: '專有名詞', categoryId: null }];
state.assignments = [{ id: 'a1', codeId: 'c1', meaningUnitId: 'm1', responseId: 'r1', questionId: 'q3', anonCode: 'S-K7M2' }, { id: 'a2', codeId: 'c2', meaningUnitId: 'm2', responseId: 'r2', questionId: 'q3', anonCode: 'S-P4X9' }];
state.categories = [{ id: 'k1', name: '理解困難', themeId: 's1' }];
state.themes = [{ id: 't1', name: '學習挑戰', level: 'theme' }, { id: 's1', name: '概念理解', level: 'subtheme', parentId: 't1' }];
state.memos = [{ id: 'mm1', kind: '分析決策', text: '合併相近代碼', createdAtMs: Date.now() }];
state.ai = [{ id: 'ai1', status: 'pending', model: 'test', scope: { questionIds: ['q3'], itemCount: 2, anonCodes: null }, createdAt: { seconds: Date.now() / 1000 },
  result: { summary: '摘要', codes: [{ name: '抽象', definition: 'd', evidence: [{ anonCode: 'S-K7M2', questionId: 'q3', quote: '理論部分', verified: true }, { anonCode: 'S-K7M2', questionId: 'q3', quote: '捏造', verified: false }] }], quotes: [], divergent: [], themes: [], needs: [], similar: [], categories: [], meaningUnits: [] } }];

const view = new URLSearchParams(location.search).get('view') || 'dashboard';
const args = (new URLSearchParams(location.search).get('args') || '').split(',').filter(Boolean);
const mods = {
  dashboard: () => import('../../src/admin/views/dashboard.js'), surveys: () => import('../../src/admin/views/surveys.js'),
  responses: () => import('../../src/admin/views/responses.js'), byq: () => import('../../src/admin/views/byQuestion.js'),
  coding: () => import('../../src/admin/views/coding.js'), themes: () => import('../../src/admin/views/themes.js'),
  ai: () => import('../../src/admin/views/ai.js'), export: () => import('../../src/admin/views/exportView.js'),
  qr: () => import('../../src/admin/views/qr.js'), settings: () => import('../../src/admin/views/settings.js'),
};
const content = el('div', { class: 'content', id: 'content' });
mount(document.getElementById('app'), el('div', { style: { maxWidth: '1400px' } }, content));
const m = await mods[view]();
const node = el('div');
const ctx = { args, rerender: () => { const n = el('div'); m.render(n, ctx); mount(content, n); }, go: (h) => { window.__go = h; } };
await m.render(node, ctx);
mount(content, node);
window.__ready = true;
window.__exporters = () => import('../../src/lib/exporters.js');
