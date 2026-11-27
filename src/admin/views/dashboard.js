import { Chart, BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend } from 'chart.js';
import { el, mount } from '../../lib/dom.js';
import { surveyOpenState } from '../../lib/util.js';
import { state, survey, questionStats, submittedCount } from '../store.js';
import { pageHead, stat, empty, blocked } from '../ui.js';

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);
let chart;

export function render(root, { go }) {
  const s = survey();
  if (!s) {
    mount(root, pageHead('管理儀表板', '尚未建立任何問卷。'),
      el('div', { class: 'card' }, empty('請先到「問卷管理」建立問卷。', 'survey'),
        el('div', { class: 'row', style: { justifyContent: 'center' } }, el('button', { class: 'btn primary', type: 'button', onclick: () => go('#/surveys') }, '前往問卷管理'))));
    return;
  }
  const st = surveyOpenState(s);
  const total = submittedCount();
  const qst = state.responsesBlocked ? [] : questionStats();
  const answeredItems = qst.reduce((a, x) => a + x.answered, 0);
  const coded = qst.reduce((a, x) => a + x.coded, 0);
  const themesMain = state.themes.filter((t) => t.level !== 'subtheme').length;
  const subthemes = state.themes.filter((t) => t.level === 'subtheme').length;

  const cards = el('div', { class: 'grid stats' },
    stat('已提交問卷總數', total, '份', 'accent'),
    stat('問卷狀態', st.label, null, st.open ? 'accent' : 'gold'),
    s.expectedCount > 0 ? stat('問卷回收率', `${Math.round((total / s.expectedCount) * 1000) / 10}%`, `（${total}／${s.expectedCount}）`) : null,
    stat('已填答題目總數', state.responsesBlocked ? '—' : answeredItems, '題次'),
    stat('已完成質性編碼的回答', state.responsesBlocked ? '—' : coded, '則'),
    stat('尚未編碼的回答', state.responsesBlocked ? '—' : answeredItems - coded, '則'),
    stat('已建立代碼數', state.codes.length, '個', 'gold'),
    stat('已建立類別數', state.categories.length, '個', 'gold'),
    stat('已建立主題數', themesMain, subthemes ? `個（另有次主題 ${subthemes}）` : '個', 'gold'));

  const canvas = el('canvas', { 'aria-label': '每題有效回答人數長條圖', role: 'img' });
  const table = el('div', { class: 'tbl-wrap' }, el('table', { class: 'tbl' },
    el('thead', null, el('tr', null, ['題號', '題目', '有效回答', '未回答', '平均回答字數', '已編碼', '未編碼'].map((h, i) => el('th', { class: i >= 2 ? 'num' : '' }, h)))),
    el('tbody', null, qst.map((x) => el('tr', null,
      el('td', null, el('a', { href: `#/byq/${x.q.id}` }, x.label)),
      el('td', { style: { minWidth: '260px' } }, x.q.text),
      el('td', { class: 'num' }, x.answered), el('td', { class: 'num' }, x.unanswered),
      el('td', { class: 'num' }, x.avgChars), el('td', { class: 'num' }, x.coded), el('td', { class: 'num' }, x.uncoded))))));

  mount(root,
    pageHead('管理儀表板', `${s.title}${s.semester ? `｜${s.semester}` : ''}`),
    cards,
    state.responsesBlocked ? el('div', { style: { marginTop: '16px' } }, blocked(survey())) : null,
    !state.responsesBlocked && el('div', { class: 'grid two', style: { marginTop: '18px' } },
      el('div', { class: 'card' }, el('h3', { class: 'section-title' }, '每題有效回答人數'),
        total ? el('div', { class: 'chart-box' }, canvas) : empty('尚無提交資料')),
      el('div', { class: 'card' }, el('h3', { class: 'section-title' }, '說明'),
        el('ul', { class: 'small', style: { paddingLeft: '20px', margin: 0 } },
          el('li', null, '「有效回答」指該題有填寫任何文字的問卷份數。'),
          el('li', null, '回答字數僅為描述性資訊，不代表學習投入程度或資料品質，請勿據此推論。'),
          el('li', null, '「已編碼」指該題回答已有至少一個意義單元被指定代碼。'),
          el('li', null, s.expectedCount > 0 ? '回收率以「系統設定」中的預計填答人數計算。' : '若於「系統設定」輸入預計填答人數，即會顯示回收率。')))),
    !state.responsesBlocked && el('div', { style: { marginTop: '18px' } }, el('h3', { class: 'section-title' }, '各題回答概況'), table));

  if (chart) { chart.destroy(); chart = null; }
  if (total && !state.responsesBlocked) {
    requestAnimationFrame(() => {
      if (!canvas.isConnected) return;
      chart = new Chart(canvas, {
        type: 'bar',
        data: {
          labels: qst.map((x) => x.label),
          datasets: [
            { label: '有效回答', data: qst.map((x) => x.answered), backgroundColor: '#187B80', borderRadius: 4, maxBarThickness: 38 },
            { label: '未回答', data: qst.map((x) => x.unanswered), backgroundColor: '#d3d9e2', borderRadius: 4, maxBarThickness: 38 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false, animation: false,
          scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } },
          plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { title: (it) => qst[it[0].dataIndex].q.text.slice(0, 40) } } },
        },
      });
    });
  }
}
