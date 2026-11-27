#!/usr/bin/env node
// 授權教師帳號（寫入 admins/{uid}）。此工具為選用，亦可直接在 Firebase Console 手動建立（見 docs/SETUP.md）。
//教師須先於 Firebase Console → Authentication 建立帳號。
// 用法：
//   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/add-admin.mjs teacher@school.edu.tw
//   GOOGLE_APPLICATION_CREDENTIALS=./service-account.json node scripts/add-admin.mjs teacher@school.edu.tw --disable
// 服務帳戶金鑰屬於高度機密，請勿提交至 GitHub；使用完畢建議刪除金鑰檔。
import admin from 'firebase-admin';

const [email, flag] = process.argv.slice(2);
if (!email || !email.includes('@')) {
  console.error('用法：node scripts/add-admin.mjs <教師電子郵件> [--disable]');
  process.exit(1);
}
if (!process.env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.FIRESTORE_EMULATOR_HOST) {
  console.error('請先設定 GOOGLE_APPLICATION_CREDENTIALS 指向服務帳戶金鑰檔（見 docs/SETUP.md）。');
  process.exit(1);
}
admin.initializeApp();
try {
  const user = await admin.auth().getUserByEmail(email);
  const active = flag !== '--disable';
  await admin.firestore().doc(`admins/${user.uid}`).set({ email, active, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  console.log(`${active ? '已授權' : '已停用'}教師帳號：${email}（UID: ${user.uid}）`);
} catch (e) {
  if (e.code === 'auth/user-not-found') console.error(`找不到帳號 ${email}，請先於 Firebase Console → Authentication → 新增使用者。`);
  else console.error(e.message);
  process.exit(1);
}
process.exit(0);
