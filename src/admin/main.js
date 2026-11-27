import '@fontsource/noto-sans-tc/400.css';
import '@fontsource/noto-sans-tc/500.css';
import '@fontsource/noto-sans-tc/700.css';
import '../styles/base.css';
import '../styles/student.css';
import '../styles/admin.css';
import { getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'firebase/auth';
import { isConfigured, app, USE_EMULATORS, errorMessage } from '../lib/firebase.js';
import { el, mount, icon, toast } from '../lib/dom.js';
import { surveyOpenState } from '../lib/util.js';

const root = document.getElementById('app');

if (!isConfigured) {
  mount(root, el('div', { class: 'login-wrap' }, el('div', { class: 'login-card' },
    el('h1', { style: { fontSize: '20px' } }, '尚未設定 Firebase'),
    el('p', null, '請依 README.md 的說明建立 .env.local（本機）或 GitHub Repository Variables（部署），填入 Firebase 網頁應用程式設定值後重新建置。'))));
} else {
  start();
}

async function start() {
  const auth = getAuth(app);
  if (USE_EMULATORS) connectAuthEmulator(auth, `http://${location.hostname}:9099`, { disableWarnings: true });
  const store = await import('./store.js');
  const { state, startGlobal, stopAll, onChange, selectSurvey, getDoc, doc, firestore } = store;

  onAuthStateChanged(auth, async (user) => {
    stopAll();
    if (!user) { state.user = null; renderLogin(auth); return; }
    let ok = false;
    let reason = '';
    try {
      const snap = await getDoc(doc(firestore, 'admins', user.uid));
      if (!snap.exists()) reason = '找不到 admins 文件（文件 ID 需與 UID 完全相同）。';
      else if (snap.data().active === false) reason = 'admins 文件中的 active 為 false。';
      else ok = true;
    } catch (e) {
      console.error('admin check failed', e);
      reason = `讀取 admins 時發生錯誤：${e.code || ''} ${e.message || e}`;
    }
    if (!ok) { renderUnauthorized(auth, user, reason); return; }
    state.user = { uid: user.uid, email: user.email };
    startGlobal();
    renderShell(auth, store);
  });

  function renderShell(authObj, s) {
    const routes = [
      ['dashboard', '管理儀表板', 'dashboard', () => import('./views/dashboard.js')],
      ['surveys', '問卷管理', 'survey', () => import('./views/surveys.js')],
      ['responses', '個別回答', 'person', () => import('./views/responses.js')],
      ['byq', '逐題彙整', 'list', () => import('./views/byQuestion.js')],
      ['coding', '質性編碼', 'code', () => import('./views/coding.js')],
      ['themes', '類別與主題分析', 'theme', () => import('./views/themes.js')],
      ['ai', 'AI輔助分析（選配）', 'ai', () => import('./views/ai.js'), () => s.state.settings.aiEnabled === true],
      ['export', '資料匯出', 'export', () => import('./views/exportView.js')],
      ['qr', 'QR Code分享', 'qr', () => import('./views/qr.js')],
      ['settings', '系統設定', 'settings', () => import('./views/settings.js')],
    ];
    const nav = el('nav', { class: 'side-nav', 'aria-label': '主選單' });
    const sidebar = el('aside', { class: 'sidebar' },
      el('div', { class: 'side-brand' },
        el('div', { class: 't' }, '質性研究資料管理與分析中心'),
        el('div', { class: 'st' }, 'LEARNING EXPERIENCE & NEEDS')),
      nav,
      el('div', { class: 'side-foot' },
        el('div', { class: 'muted tiny' }, '已登入'),
        el('div', { class: 'email' }, s.state.user.email),
        el('button', { class: 'btn sm ghost', style: { marginTop: '10px', color: '#fff', borderColor: 'rgba(255,255,255,.25)' }, type: 'button', onclick: () => signOut(authObj) }, icon('logout'), '登出')));
    const titleEl = el('h1', null, '');
    const surveySel = el('select', { class: 'input', 'aria-label': '目前問卷' });
    surveySel.addEventListener('change', () => s.selectSurvey(surveySel.value));
    const statusBadge = el('span', { class: 'badge' });
    const content = el('div', { class: 'content', id: 'content', tabindex: '-1' });
    const topbar = el('header', { class: 'topbar' },
      el('button', { class: 'btn sm icon-only menu-btn', type: 'button', 'aria-label': '開啟選單', onclick: () => sidebar.classList.toggle('open') }, icon('menu')),
      titleEl,
      el('div', { class: 'survey-pick' }, el('span', { class: 'small muted' }, '目前問卷'), surveySel, statusBadge));
    mount(root, el('div', { class: 'shell' }, sidebar, el('div', { class: 'main' }, topbar, el('main', null, content))));

    let current = null;
    let pending = false;
    let renderSeq = 0;

    function parseHash() {
      const [name, ...args] = location.hash.replace(/^#\/?/, '').split('/');
      const r = routes.find((x) => x[0] === name && (!x[4] || x[4]())) || routes[0];
      return { r, args: args.map(decodeURIComponent) };
    }

    function renderNav() {
      const { r } = parseHash();
      mount(nav, routes.filter((x) => !x[4] || x[4]()).map(([key, label, ic]) =>
        el('a', { href: `#/${key}`, class: key === r[0] ? 'active' : '', 'aria-current': key === r[0] ? 'page' : null, onclick: () => sidebar.classList.remove('open') }, icon(ic), label)));
      const surveys = s.state.surveys;
      mount(surveySel, surveys.length ? surveys.map((x) => el('option', { value: x.id, selected: x.id === s.state.surveyId }, `${x.archived ? '［封存］' : ''}${x.title}${x.semester ? `（${x.semester}）` : ''}`))
        : el('option', { value: '' }, '尚未建立問卷'));
      const cur = s.survey();
      const st = surveyOpenState(cur);
      statusBadge.textContent = cur ? st.label : '—';
      statusBadge.className = `badge ${st.open ? 'teal' : ''}`;
    }

    async function render(force) {
      // 使用者正在輸入時不重新繪製，避免打斷輸入；離開欄位後再更新
      const a = document.activeElement;
      const typing = a && (a.tagName === 'TEXTAREA' || a.isContentEditable || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(a.type)));
      if (!force && typing && content.contains(a)) {
        pending = true;
        return;
      }
      if (!force && document.querySelector('dialog[open]')) { pending = true; return; }
      pending = false;
      renderNav();
      const { r, args } = parseHash();
      titleEl.textContent = r[1];
      document.title = `${r[1]}｜質性研究資料管理與分析中心`;
      const seq = ++renderSeq;
      const mod = await r[3]();
      if (seq !== renderSeq) return;
      const scrollY = window.scrollY;
      const node = el('div');
      try {
        await mod.render(node, { args, rerender: () => render(true), go: (h) => { location.hash = h; } });
      } catch (e) {
        console.error(e);
        mount(node, el('div', { class: 'notice danger' }, `畫面載入失敗：${errorMessage(e)}`));
      }
      if (seq !== renderSeq) return;
      mount(content, node);
      if (current === r[0]) window.scrollTo(0, scrollY); else window.scrollTo(0, 0);
      current = r[0];
    }

    content.addEventListener('focusout', () => setTimeout(() => {
      if (pending && !content.contains(document.activeElement)) render();
    }, 150));
    document.addEventListener('close', () => { if (pending) setTimeout(() => render(), 50); }, true);
    window.addEventListener('hashchange', () => render(true));
    onChange(() => render());
    render(true);
  }
}

function renderLogin(auth) {
  const email = el('input', { class: 'input', type: 'email', autocomplete: 'username', required: true, id: 'email' });
  const pw = el('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true, id: 'pw' });
  const msg = el('div', { 'aria-live': 'assertive', class: 'small', style: { color: 'var(--danger)', minHeight: '22px', marginTop: '10px' } });
  const btn = el('button', { class: 'btn primary', type: 'submit', style: { width: '100%', marginTop: '6px' } }, '登入');
  const form = el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      btn.disabled = true;
      msg.textContent = '';
      try { await signInWithEmailAndPassword(auth, email.value.trim(), pw.value); }
      catch (err) { msg.textContent = errorMessage(err); btn.disabled = false; }
    },
  },
  el('label', { class: 'field' }, el('span', { class: 'field-label' }, '電子郵件'), email),
  el('label', { class: 'field' }, el('span', { class: 'field-label' }, '密碼'), pw),
  msg, btn,
  el('button', {
    class: 'btn-link small', type: 'button', style: { marginTop: '12px' },
    onclick: async () => {
      if (!email.value.trim()) { msg.textContent = '請先輸入電子郵件。'; return; }
      try { await sendPasswordResetEmail(auth, email.value.trim()); toast('若此帳號存在，重設密碼信已寄出。', 'ok'); }
      catch (err) { msg.textContent = errorMessage(err); }
    },
  }, '忘記密碼'));
  document.body.classList.add('admin');
  mount(root, el('div', { class: 'login-wrap' }, el('div', { class: 'login-card' },
    el('div', { class: 'login-brand' }, el('div', { class: 's-mark' }, 'LE'),
      el('div', null, el('h1', null, '質性研究資料管理與分析中心'), el('small', null, '醫護教育與數位學習理論－學習經驗與需求調查'))),
    form,
    el('p', { class: 'tiny muted', style: { marginTop: '20px', marginBottom: 0 } }, '僅限授權教師登入。學生填答請使用問卷網址或 QR Code，不需登入。'))));
  email.focus();
}

function renderUnauthorized(auth, user, reason) {
  mount(root, el('div', { class: 'login-wrap' }, el('div', { class: 'login-card' },
    el('h1', { style: { fontSize: '19px' } }, '此帳號尚未獲得管理權限'),
    el('p', { class: 'small' }, `帳號：${user.email}`),
    el('p', { class: 'small muted' }, `請由系統管理者依「教師帳號建立教學」將此帳號加入 admins 集合。UID：${user.uid}`),
    reason ? el('p', { class: 'small', style: { color: 'var(--danger)', overflowWrap: 'anywhere' } }, `診斷：${reason}`) : null,
    el('button', {
      class: 'btn', type: 'button', style: { width: '100%', marginBottom: '10px' },
      onclick: async (e) => {
        try { await navigator.clipboard.writeText(user.uid); e.currentTarget.textContent = '✓ 已複製 UID，請到 Firestore 貼上為文件 ID'; }
        catch { window.prompt('請按 Ctrl + C 複製下方 UID', user.uid); }
      },
    }, '複製我的 UID（貼到 admins 的文件 ID）'),
    el('button', { class: 'btn primary', type: 'button', style: { marginRight: '8px' }, onclick: () => location.reload() }, '重新檢查'),
    el('button', { class: 'btn', type: 'button', onclick: () => signOut(auth) }, '登出'))));
}
