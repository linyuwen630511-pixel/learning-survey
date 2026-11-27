// 學生填答介面（學生端與教師端「預覽」共用）
import { el, mount, icon } from '../lib/dom.js';
import { countChars, uuid, debounce, local } from '../lib/util.js';
import { PRIVACY_NOTE } from '../lib/defaultSurvey.js';

/**
 * @param {HTMLElement} root
 * @param {{surveyId, versionId, title, intro, mode:'paged'|'all', questions:[{id,text,required}]}} survey
 * @param {{preview?:boolean, newAnonCode?:()=>string, submit?:(payload)=>Promise<{anonCode}>}} opts
 */
export function mountSurvey(root, survey, opts = {}) {
  const preview = !!opts.preview;
  const draftKey = `lena:draft:${survey.surveyId}:${survey.versionId}`;
  const doneKey = `lena:done:${survey.surveyId}`;
  const qs = survey.questions;
  const total = qs.length;

  let draft = (!preview && local.get(draftKey)) || {};
  draft.answers = draft.answers || {};
  draft.submissionId = draft.submissionId || uuid();
  let view = 'intro';
  let step = Number.isInteger(draft.step) ? Math.min(draft.step, total - 1) : 0;
  let submitting = false;
  let lastSavedAt = null;

  const persist = () => {
    if (preview) return;
    draft.step = step;
    if (local.set(draftKey, draft)) lastSavedAt = new Date();
  };
  const persistSoon = debounce(() => { persist(); updateSavedHint(); }, 500);

  function updateSavedHint() {
    root.querySelectorAll('[data-saved]').forEach((n) => {
      n.textContent = lastSavedAt ? `已自動暫存於此瀏覽器（${lastSavedAt.toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' })}）` : '';
    });
  }

  function go(v) {
    view = v;
    render();
    window.scrollTo({ top: 0 });
    const h = root.querySelector('[data-focus]');
    if (h) h.focus({ preventScroll: true });
  }

  /* ---------- 首頁 ---------- */
  function renderIntro() {
    const done = !preview && local.get(doneKey);
    const hasDraft = Object.values(draft.answers).some((v) => v && v.trim());
    const consent = el('input', { type: 'checkbox', id: 'consent' });
    const startBtn = el('button', { class: 'btn primary', type: 'button', disabled: true, onclick: start }, hasDraft ? '繼續填寫問卷' : '開始填寫問卷');
    consent.addEventListener('change', () => { startBtn.disabled = !consent.checked; });

    async function start() {
      if (!consent.checked) return;
      // 開始填答時以隨機亂數產生匿名編號；送出時由資料庫確認唯一（若重複會自動換一組）
      if (!preview && !draft.anonCode && opts.newAnonCode) {
        draft.anonCode = opts.newAnonCode();
        persist();
      }
      go(survey.mode === 'all' ? 'all' : 'paged');
    }

    return el('div', null,
      done && el('div', { class: 's-card notice teal', role: 'status' },
        el('strong', null, '此瀏覽器已完成本問卷的填答。'),
        el('div', null, `匿名編號：${done.anonCode}　感謝您的分享，無須重複填寫。`),
        el('div', { class: 'tiny muted', style: { marginTop: '6px' } }, '若此裝置為多人共用，下一位同學仍可依下方說明填答。')),
      el('section', { class: 's-card', style: done ? { marginTop: '16px' } : null },
        el('h1', { class: 's-title', tabindex: '-1', 'data-focus': '' }, survey.title),
        el('div', { class: 's-intro pre' }, survey.intro),
        el('div', { class: 'consent' },
          el('label', { class: 'check', for: 'consent' }, consent, el('span', null, '我已閱讀上述說明，並自願參與填答'))),
        el('div', { class: 's-actions' },
          el('button', { class: 'btn', type: 'button', onclick: () => go('declined') }, '暫不參與'),
          startBtn),
        el('details', { class: 'privacy' }, el('summary', null, '隱私與資料使用說明'), el('p', { class: 'pre' }, PRIVACY_NOTE)))
    );
  }

  /* ---------- 題目輸入 ---------- */
  function questionCard(q, i) {
    const ta = el('textarea', {
      class: 'input q-input', id: `ans-${q.id}`, rows: 8, value: draft.answers[q.id] || '',
      'aria-describedby': `cnt-${q.id}`, lang: 'zh-Hant', autocomplete: 'off', spellcheck: 'false',
    });
    const counter = el('span', { id: `cnt-${q.id}`, 'aria-live': 'off' }, `目前字數：${countChars(ta.value)}`);
    ta.addEventListener('input', () => {
      draft.answers[q.id] = ta.value;
      counter.textContent = `目前字數：${countChars(ta.value)}`;
      persistSoon();
    });
    // 中文輸入法組字完成後也確保暫存
    ta.addEventListener('compositionend', () => { draft.answers[q.id] = ta.value; persistSoon(); });
    return el('div', { class: 'q-card' },
      el('div', { class: 'q-num' }, `第${i + 1}題／共${total}題`),
      el('label', { class: 'q-text', for: `ans-${q.id}`, style: { display: 'block' } }, q.text,
        q.required ? el('span', { class: 'q-req' }, '（必填）') : null),
      ta,
      el('div', { class: 'q-meta' }, counter, el('span', { class: 'saved-hint', 'data-saved': '' })));
  }

  function progress(current) {
    const answered = qs.filter((q) => (draft.answers[q.id] || '').trim()).length;
    const pct = current === null ? (answered / total) * 100 : ((current + 1) / total) * 100;
    return el('div', { class: 'progress' },
      el('div', { class: 'progress-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': current === null ? answered : current + 1 },
        el('div', { class: 'progress-fill', style: { width: `${pct}%` } })),
      el('div', { class: 'progress-text' },
        el('span', null, current === null ? `已填寫 ${answered}／${total} 題` : `第${current + 1}題／共${total}題`),
        draft.anonCode ? el('span', null, `匿名編號 ${draft.anonCode}`) : el('span', null, '匿名填答')));
  }

  function renderPaged() {
    const q = qs[step];
    return el('div', null,
      progress(step),
      el('h2', { class: 'sr-only', tabindex: '-1', 'data-focus': '' }, `第${step + 1}題`),
      questionCard(q, step),
      el('div', { class: 'nav-bar' },
        el('button', { class: 'btn', type: 'button', onclick: () => { if (step === 0) go('intro'); else { step--; persist(); go('paged'); } } },
          icon('chevL'), step === 0 ? '回說明頁' : '上一題'),
        el('button', { class: 'btn primary', type: 'button', onclick: () => { persist(); if (step < total - 1) { step++; persist(); go('paged'); } else go('review'); } },
          step < total - 1 ? '下一題' : '檢查並送出', icon('chevR'))),
      el('p', { class: 'tiny muted center', style: { marginTop: '14px' } }, '每題皆可跳過；尚未送出前，答案只會暫存在您目前使用的瀏覽器。'));
  }

  function renderAll() {
    return el('div', null,
      progress(null),
      el('h2', { class: 'sr-only', tabindex: '-1', 'data-focus': '' }, '問卷題目'),
      qs.map(questionCard),
      el('div', { class: 'nav-bar' },
        el('button', { class: 'btn', type: 'button', onclick: () => go('intro') }, '回說明頁'),
        el('button', { class: 'btn primary', type: 'button', onclick: () => { persist(); go('review'); } }, '檢查並送出問卷')));
  }

  /* ---------- 送出前預覽 ---------- */
  function renderReview(errorMsg) {
    const empty = qs.filter((q) => !(draft.answers[q.id] || '').trim());
    const missingRequired = empty.filter((q) => q.required);
    const statusBox = el('div', { 'aria-live': 'assertive' });
    if (errorMsg) {
      statusBox.append(el('div', { class: 'status-box error', role: 'alert' },
        el('div', null, el('strong', null, '問卷尚未送出。'), el('div', null, errorMsg),
          el('div', { class: 'tiny' }, '您的回答仍完整保留在此瀏覽器，可稍後再按「確認送出」。'))));
    }
    const submitBtn = el('button', { class: 'btn primary', type: 'button', disabled: missingRequired.length > 0, onclick: doSubmit }, '確認送出');

    async function doSubmit() {
      if (submitting) return; // 防止連續點擊
      submitting = true;
      submitBtn.disabled = true;
      backBtn.disabled = true;
      mount(statusBox, el('div', { class: 'status-box loading' }, el('span', { class: 'spinner dark' }), '資料上傳中，請勿關閉頁面…'));
      if (preview) {
        await new Promise((r) => setTimeout(r, 400));
        submitting = false;
        doneCode = '（預覽模式，未送出）';
        go('done');
        return;
      }
      if (!navigator.onLine) {
        submitting = false;
        renderReviewWith('目前沒有網路連線，請連線後再送出。');
        return;
      }
      try {
        const answers = {};
        qs.forEach((q) => { answers[q.id] = draft.answers[q.id] || ''; });
        const res = await opts.submit({
          surveyId: survey.surveyId,
          versionId: survey.versionId,
          submissionId: draft.submissionId,
          anonCode: draft.anonCode || null,
          answers,
        });
        // 雲端資料庫確認寫入後才清除暫存並顯示完成畫面
        doneCode = res.anonCode;
        local.del(draftKey);
        local.set(doneKey, { anonCode: res.anonCode });
        submitting = false;
        go('done');
      } catch (e) {
        submitting = false;
        renderReviewWith(opts.errorMessage ? opts.errorMessage(e) : String(e.message || e));
      }
    }

    const backBtn = el('button', { class: 'btn', type: 'button', onclick: () => go(survey.mode === 'all' ? 'all' : 'paged') }, icon('chevL'), '返回修改');

    return el('div', null,
      el('section', { class: 's-card' },
        el('h1', { class: 's-title', tabindex: '-1', 'data-focus': '' }, '送出前確認'),
        empty.length
          ? el('div', { class: 'notice', role: 'note' }, `您有 ${empty.length} 題尚未填答（第${empty.map((q) => qs.indexOf(q) + 1).join('、')}題）。`,
              missingRequired.length ? el('div', { class: 'review-empty' }, `其中第${missingRequired.map((q) => qs.indexOf(q) + 1).join('、')}題為必填，請返回填寫。`)
                : el('div', null, '未填答的題目可以直接送出，也可以返回補充。'))
          : el('div', { class: 'notice teal' }, '全部題目皆已填寫。'),
        el('div', { style: { marginTop: '12px' } },
          qs.map((q, i) => {
            const a = (draft.answers[q.id] || '').trim();
            return el('div', { class: 'review-item' },
              el('div', { class: 'review-q' }, `${i + 1}. ${q.text}`),
              a ? el('div', { class: 'review-a pre' }, a) : el('div', { class: 'review-empty' }, '（未填答）'),
              el('button', { class: 'btn-link small', type: 'button', onclick: () => { step = i; go(survey.mode === 'all' ? 'all' : 'paged'); } }, '修改此題'));
          })),
        statusBox,
        el('div', { class: 's-actions' }, backBtn, submitBtn)));
  }
  let reviewError = null;
  function renderReviewWith(msg) { reviewError = msg; render(); }

  /* ---------- 完成 / 暫不參與 ---------- */
  let doneCode = '';
  function renderDone() {
    return el('section', { class: 's-card center' },
      el('div', { class: 'done-mark' }, icon('check', 32)),
      el('h1', { class: 's-title', tabindex: '-1', 'data-focus': '' }, '感謝您的填答與分享！'),
      el('p', null, '您的問卷已成功送出，您的意見將作為未來課程改善之參考。'),
      el('div', { class: 'muted small' }, '您的匿名編號'),
      el('div', { class: 'anon-code' }, doneCode),
      el('p', { class: 'tiny muted', style: { marginTop: '18px' } }, '您可以直接關閉此頁面。'));
  }
  function renderDeclined() {
    return el('section', { class: 's-card center' },
      el('h1', { class: 's-title', tabindex: '-1', 'data-focus': '' }, '感謝您的考慮'),
      el('p', null, '您選擇暫不參與本問卷，這不會對您造成任何影響。您可以直接關閉此頁面。'),
      el('button', { class: 'btn', type: 'button', onclick: () => go('intro') }, '回到問卷說明'));
  }

  function render() {
    const views = { intro: renderIntro, paged: renderPaged, all: renderAll, done: renderDone, declined: renderDeclined };
    if (view === 'review') { mount(root, renderReview(reviewError)); reviewError = null; }
    else mount(root, views[view]());
    updateSavedHint();
  }

  render();
}

export function renderMessage(root, title, message) {
  mount(root, el('section', { class: 's-card center' },
    el('h1', { class: 's-title' }, title),
    el('p', { class: 'pre' }, message)));
}
