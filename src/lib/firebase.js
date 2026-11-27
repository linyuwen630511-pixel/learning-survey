// Firebase 初始化（免費 Spark 方案：只使用 Firestore 與 Authentication，不使用 Cloud Functions）
// 設定值來自建置時的環境變數（VITE_*），不寫死於程式碼。
import { initializeApp } from 'firebase/app';

const env = import.meta.env;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const USE_EMULATORS = env.VITE_USE_EMULATORS === 'true';
export const isConfigured = Boolean(config.apiKey && config.projectId);
export const app = isConfigured ? initializeApp(config) : null;

if (app && env.VITE_APPCHECK_RECAPTCHA_SITE_KEY && !USE_EMULATORS) {
  import('firebase/app-check').then(({ initializeAppCheck, ReCaptchaV3Provider }) => {
    initializeAppCheck(app, { provider: new ReCaptchaV3Provider(env.VITE_APPCHECK_RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
  });
}

/** 將 Firebase 錯誤轉為中文訊息 */
export function errorMessage(err) {
  if (!err) return '發生未知錯誤。';
  const code = String(err.code || '').replace(/^(firestore|auth)\//, '');
  const map = {
    unavailable: '目前無法連線至伺服器，請確認網路後再試一次。',
    'deadline-exceeded': '連線逾時，請確認網路後再試一次。',
    timeout: '連線逾時，請確認網路後再試一次。',
    internal: '伺服器暫時發生錯誤，請稍後再試。',
    'network-request-failed': '網路連線失敗，請確認網路後再試一次。',
    'invalid-credential': '電子郵件或密碼不正確。',
    'wrong-password': '電子郵件或密碼不正確。',
    'user-not-found': '電子郵件或密碼不正確。',
    'too-many-requests': '嘗試次數過多，請稍後再試。',
    'permission-denied': '沒有權限執行此操作（資料庫安全規則拒絕）。',
    'resource-exhausted': '已達免費方案的每日使用上限，請明天再試或聯絡管理者。',
  };
  if (map[code]) return map[code];
  if (err.message && /[一-鿿]/.test(err.message)) return err.message;
  return err.message || '發生未知錯誤。';
}
