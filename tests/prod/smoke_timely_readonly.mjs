// 本番 smoke（読み取り専用）：timely.html を GitHub Pages から開き、起動・購読（サーバー確定受信・TL_READY 3種）・JSエラー0・版を確認する。
// ★ Firestore の書き込み関数（setDoc / updateDoc / deleteDoc / addDoc / writeBatch / runTransaction）を SDK の層で
//   無効化するので、本番に1バイトも書かない（smoke_board_readonly.mjs と同じ仕組み。10/27 の再着信事故の再発防止）。
//   読みは本物（匿名認証・onSnapshot）。遮った書き込み（端末台帳・名簿発行など）は window.__sfBlocked に記録して最後に出す。
// 使い方: node tests/prod/smoke_timely_readonly.mjs <期待する SF_APP_VER>
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const VER = process.argv[2];
if (!VER) { console.error('usage: smoke_timely_readonly.mjs <SF_APP_VER>'); process.exit(2); }
const URL = 'https://meative.github.io/strawberry-field/apps/timely.html';
const FS_URL = 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';
const WRAPPER = `
import * as real from '${FS_URL}?sfreal=1';
export * from '${FS_URL}?sfreal=1';
const S = (window.__sfBlocked = window.__sfBlocked || []);
const p = (r) => (r && (r.path || (r._key && r._key.path && r._key.path.toString()))) || String(r);
export function setDoc(ref) { S.push('set ' + p(ref)); return Promise.resolve(); }
export function updateDoc(ref) { S.push('update ' + p(ref)); return Promise.resolve(); }
export function deleteDoc(ref) { S.push('delete ' + p(ref)); return Promise.resolve(); }
export function addDoc(ref) { S.push('add ' + p(ref)); return Promise.resolve({ id: 'blocked' }); }
export function runTransaction() { S.push('transaction'); return Promise.resolve(); }
export function writeBatch() {
  const ops = [];
  return { set(r) { ops.push('batch.set ' + p(r)); }, update(r) { ops.push('batch.update ' + p(r)); }, delete(r) { ops.push('batch.delete ' + p(r)); },
           commit() { ops.forEach((o) => S.push(o)); return Promise.resolve(); } };
}
`;
const browser = await chromium.launch();
const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' });
const page = await ctx.newPage();
await page.route((u) => u.href === FS_URL, (route) => route.fulfill({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: WRAPPER }));
const errors = [], cerr = [];
page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
page.on('console', (m) => { if (m.type() === 'error') cerr.push(m.text()); });
await page.addInitScript(() => { try { localStorage.setItem('sf_verreload_at_v1', String(Date.now())); } catch (e) {} });   // 版違いの自動再読込を止める
const t0 = Date.now();
await page.goto(URL + '?v=' + Date.now(), { waitUntil: 'load' });
let ok = false;
try { await page.waitForFunction(() => window.__sfWakeLastSnap > 0 && typeof TL_READY === 'object' && TL_READY.visits && TL_READY.customers && TL_READY.students, null, { timeout: 30000 }); ok = true; } catch (e) {}
const r = await page.evaluate(() => ({ ver: window.SF_APP_VER, srvAt: window.__sfWakeLastSnap || 0, mode: window.__sfCacheMode, ready: (typeof TL_READY === 'object') ? TL_READY : null,
  visits: (window.DATA && Array.isArray(DATA.visits)) ? DATA.visits.length : -1,
  blocked: (window.__sfBlocked || []).length, blockedSample: (window.__sfBlocked || []).slice(0, 4),
  feat: ['sfActCsvDownload', 'sfActCsvBuild', 'sfActCsvInit'].filter((k) => typeof window[k] === 'function'),
  ui: { sel: !!document.getElementById('actCsvBranch'), mon: !!document.getElementById('actCsvMonth'), btn: (document.getElementById('actCsvBtn') || {}).textContent?.trim() } }));
const good = ok && r.ver === VER && errors.length === 0 && cerr.length === 0 && r.feat.length === 3 && r.ui.sel && r.ui.mon;
console.log((good ? 'PASS ' : 'FAIL ') + 'timely.html ' + JSON.stringify({ ...r, ms: Date.now() - t0, errors, cerr: cerr.slice(0, 3) }));
await ctx.close(); await browser.close();
console.log(good ? 'SMOKE ALL PASS (read-only)' : '1 FAIL');
process.exit(good ? 0 : 1);
