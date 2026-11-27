// 單元測試（不需 Firebase）：node --test tests/unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { toCsv, neutralizeFormula, countChars as feCount, surveyOpenState as feOpen } from '../src/lib/util.js';
import { DEFAULT_QUESTIONS, DEFAULT_INTRO } from '../src/lib/defaultSurvey.js';
import * as core from '../src/lib/core.js';
import * as ai from '../src/lib/aiPrompt.js';

test('匿名編號格式正確，且不使用易混淆字元', () => {
  for (let i = 0; i < 2000; i++) {
    const c = core.generateAnonCode();
    assert.match(c, /^S-[A-Z2-9]{4}$/);
    assert.ok(!/[01OIL]/.test(c.slice(2)), c);
    assert.ok(core.isAnonCode(c));
  }
});

test('匿名編號隨機分布（10,000 次產生之重複率合理）', () => {
  const set = new Set();
  for (let i = 0; i < 10000; i++) set.add(core.generateAnonCode());
  // 31^4 = 923,521 種組合；10,000 次的期望重複約 54 次。唯一性最終由資料庫交易保證。
  assert.ok(set.size > 9800, `unique=${set.size}`);
});

test('整理回答：空白題不送出、檢查必填與長度上限', () => {
  const qs = [{ id: 'q1', required: false }, { id: 'q2', required: true }, { id: 'q3' }];
  const r = core.prepareAnswers({ q1: '   ', q2: '  有內容\r\n第二行 ', q9: '不在題目中' }, qs);
  assert.deepEqual(r, { q2: '有內容\n第二行' });
  assert.throws(() => core.prepareAnswers({ q1: 'x' }, qs), /required_missing/);
  assert.throws(() => core.prepareAnswers({ q2: 'x'.repeat(20001) }, qs), /answer_too_long/);
});

test('控制字元會被移除，但中文、標點與換行完整保留', () => {
  assert.equal(core.cleanText('理論\u0000很抽象，\t但有幫助！\n😊'), '理論很抽象，\t但有幫助！\n😊');
});

test('字數計算：去除空白，以 Unicode 字元計', () => {
  assert.equal(feCount('我 覺得\n很難 😊'), 6);
});

test('問卷開放狀態判斷', () => {
  const now = Date.parse('2026-11-27T10:00:00Z');
  assert.equal(feOpen({ status: 'open' }, now).open, true);
  assert.equal(feOpen({ status: 'closed' }, now).open, false);
  assert.equal(feOpen({ status: 'open', archived: true }, now).label, '已封存');
  assert.equal(feOpen({ status: 'open', openAt: new Date(now + 60000) }, now).label, '尚未開始');
  assert.equal(feOpen({ status: 'open', closeAt: new Date(now - 1) }, now).label, '已截止');
});

test('只記錄日期，不記錄精確時間', () => {
  assert.match(core.dayStamp(new Date('2026-11-27T20:30:00Z')), /^2026-11-28$/);
});

test('CSV：UTF-8 BOM、跳脫與公式注入防護', () => {
  const csv = toCsv(['匿名編號', '回答'], [['S-K7M2', '=HYPERLINK("x")'], ['S-P4X9', '有逗號,與"引號"\n換行'], ['S-R8A3', '-1+2'], ['S-AB12', '@SUM(A1)']]);
  assert.ok(csv.startsWith('﻿'));
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(csv.includes('"有逗號,與""引號""\n換行"'));
  assert.ok(csv.includes("'-1+2"));
  assert.ok(csv.includes("'@SUM(A1)"));
  assert.equal(neutralizeFormula('一般文字'), '一般文字');
});

test('正式問卷 9 題完整保留且無預設範例', () => {
  assert.equal(DEFAULT_QUESTIONS.length, 9);
  assert.equal(DEFAULT_QUESTIONS[2].text, '在學習本課程的過程中，您覺得哪些內容比較難以理解？為什麼？');
  assert.ok(DEFAULT_QUESTIONS.every((q) => q.required === false));
  assert.ok(DEFAULT_INTRO.includes('問卷共9題'));
});

test('AI 引文逐字比對：可追溯者標記 verified，虛構者標記為未驗證', () => {
  const items = [{ anonCode: 'S-K7M2', questionId: 'q3', text: '我覺得學習理論的部分比較抽象，需要更多例子。' }];
  const out = ai.verifyResult({
    quotes: [
      { anonCode: 'S-K7M2', questionId: 'q3', quote: '學習理論的部分比較抽象' },
      { anonCode: 'S-K7M2', questionId: 'q3', quote: '老師講太快' },
      { anonCode: 'S-ZZZZ', questionId: 'q3', quote: '學習理論的部分比較抽象' },
    ],
    codes: [{ name: 'x', evidence: [{ anonCode: 'S-K7M2', questionId: 'q3', quote: '「需要更多例子」' }] }],
  }, items);
  assert.deepEqual(out.quotes.map((q) => q.verified), [true, false, false]);
  assert.equal(out.codes[0].evidence[0].verified, true);
  assert.equal(out.summary, '');
});

test('AI 回覆解析：可處理前後說明文字與 ```json 區塊', () => {
  assert.deepEqual(ai.extractJson('好的，以下是結果：\n```json\n{"summary":"x"}\n```'), { summary: 'x' });
  assert.deepEqual(ai.extractJson('前言 {"a":1} 結尾'), { a: 1 });
  assert.throws(() => ai.extractJson('沒有 JSON'));
});

test('AI 提示詞包含歸納式原則且不預設理論代碼', () => {
  const p = ai.buildPrompt({ questions: [{ id: 'q1', text: '題目' }], items: [{ anonCode: 'S-AAAA', questionId: 'q1', text: '回答' }], tasks: ['codes'] });
  assert.match(p.system, /歸納式/);
  assert.match(p.system, /不得虛構學生回答/);
  assert.ok(!/認知負荷|學習動機不足/.test(p.system + p.user));
});
