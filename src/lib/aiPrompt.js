// AI 輔助分析（免費手動模式）：產生提示詞 → 教師自行貼到機構核可的 AI 工具 → 貼回結果 → 系統逐字核對引文
import { verifyQuote } from './core.js';

export const TASKS = {
  summary: '回答內容摘要',
  meaningUnits: '意義單元辨識建議',
  codes: '初始代碼建議',
  similar: '相似概念整理',
  categories: '類別歸納建議',
  themes: '潛在主題建議',
  divergent: '不同觀點及反例整理',
  quotes: '代表性引文建議',
  needs: '學習困難與需求彙整',
  draftReport: '教學現況與問題分析初稿',
};

export const SYSTEM = `你是協助大學教師進行質性研究資料分析的研究助理。請嚴格遵守：
1. 採開放式、歸納式分析，僅根據提供的學生回答內容。
2. 不預設學生具有特定學習問題，不預設任何教學介入措施。
3. 不強行將資料歸入既有教育理論；若無資料支持，不得提出。
4. 不得自行補充學生未提及的內容，不得虛構學生回答。
5. 引用學生原文時必須逐字複製，不得修改、潤飾或翻譯，並標明匿名編號（anonCode）與題號（questionId）。
6. 呈現不同觀點與反例，不只呈現多數意見；不得以出現頻率作為重要性的唯一依據。
7. 你的所有輸出僅為「AI分析建議，尚待研究者確認」，請使用繁體中文。
8. 只輸出一個 JSON 物件，不要輸出其他文字或 Markdown 標記。`;

const SCHEMA = `{
  "summary": "整體摘要",
  "meaningUnits": [{"anonCode":"S-XXXX","questionId":"q1","text":"逐字原文片段"}],
  "codes": [{"name":"代碼名稱","definition":"操作性定義","evidence":[{"anonCode":"","questionId":"","quote":"逐字原文"}]}],
  "similar": [{"concept":"概念","description":"說明","codes":["代碼名稱"]}],
  "categories": [{"name":"類別","description":"說明","codes":["代碼名稱"]}],
  "themes": [{"name":"主題","description":"說明","categories":["類別"],"evidence":[{"anonCode":"","questionId":"","quote":""}]}],
  "divergent": [{"description":"不同觀點或反例","evidence":[{"anonCode":"","questionId":"","quote":""}]}],
  "quotes": [{"anonCode":"","questionId":"","quote":"逐字原文","reason":"選擇理由"}],
  "needs": [{"item":"學習困難或需求","description":"說明","evidence":[{"anonCode":"","questionId":"","quote":""}]}],
  "draftReport": "教學現況與問題分析初稿"
}`;

export function buildPrompt({ questions, items, tasks }) {
  const wanted = tasks.map((t) => `- ${t}：${TASKS[t]}`).join('\n');
  const qText = questions.map((q) => `${q.id}：${q.text}`).join('\n');
  const data = items.map((it) => `[${it.anonCode}｜${it.questionId}] ${it.text}`).join('\n');
  const user = `請完成以下分析項目（未列出的欄位請輸出空陣列或空字串）：
${wanted}

輸出 JSON 結構：
${SCHEMA}

題目：
${qText}

學生匿名回答（格式：[匿名編號｜題號] 原文）：
${data}`;
  return { system: SYSTEM, user, combined: `${SYSTEM}\n\n${user}` };
}

/** 從 AI 回覆中取出 JSON（容許前後有說明文字或 ```json 區塊） */
export function extractJson(text) {
  const s = String(text || '').trim();
  try { return JSON.parse(s); } catch { /* continue */ }
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) { try { return JSON.parse(fenced[1]); } catch { /* continue */ } }
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
  throw new Error('無法辨識 JSON');
}

/** 檢查所有引文是否能在原始回答中逐字找到，並標記 verified */
export function verifyResult(result, items) {
  const index = new Map(items.map((it) => [`${it.anonCode}|${it.questionId}`, it.text]));
  const check = (ev) => {
    if (!ev || typeof ev !== 'object') return null;
    const src = index.get(`${ev.anonCode}|${ev.questionId}`);
    const quote = String(ev.quote || ev.text || '');
    return { anonCode: String(ev.anonCode || ''), questionId: String(ev.questionId || ''), quote, verified: verifyQuote(quote, src) };
  };
  const arr = (v) => (Array.isArray(v) ? v : []);
  return {
    summary: String(result.summary || ''),
    meaningUnits: arr(result.meaningUnits).map((m) => {
      const c = check({ ...m, quote: m.text });
      return c && { anonCode: c.anonCode, questionId: c.questionId, text: c.quote, verified: c.verified };
    }).filter(Boolean),
    codes: arr(result.codes).map((c) => ({ name: String(c.name || ''), definition: String(c.definition || ''), evidence: arr(c.evidence).map(check).filter(Boolean) })),
    similar: arr(result.similar).map((s) => ({ concept: String(s.concept || ''), description: String(s.description || ''), codes: arr(s.codes).map(String) })),
    categories: arr(result.categories).map((c) => ({ name: String(c.name || ''), description: String(c.description || ''), codes: arr(c.codes).map(String) })),
    themes: arr(result.themes).map((t) => ({ name: String(t.name || ''), description: String(t.description || ''), categories: arr(t.categories).map(String), evidence: arr(t.evidence).map(check).filter(Boolean) })),
    divergent: arr(result.divergent).map((x) => ({ description: String(x.description || ''), evidence: arr(x.evidence).map(check).filter(Boolean) })),
    quotes: arr(result.quotes).map((q) => { const c = check(q); return c && { ...c, reason: String(q.reason || '') }; }).filter(Boolean),
    needs: arr(result.needs).map((n) => ({ item: String(n.item || ''), description: String(n.description || ''), evidence: arr(n.evidence).map(check).filter(Boolean) })),
    draftReport: String(result.draftReport || ''),
  };
}
