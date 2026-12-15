// SF-MONTHCSV-ACT-20261215 / SF-MONTHCSV3-20261215（timely）：日報の「この月の預かり表（実績）CSV」。
// 3日分の来園記録を種まき → 該当セルが合う／内部生（早朝・延長）が年齢列・合計・うち自園に入り うちサロン経由には入らない／
// MONTHCSV3：3歳・4歳・5歳〜 が別々の列に入り、末尾に「園児別」ブロック（日付, 曜日, 氏名, 年齢, 区分, 開始, 終了）→ 備考 の順／
// 削除済み（墓石）が除外される／お迎え未記録（会計待ち）が 20:00 まで数えられ備考に出る（早朝は 08:00 まで）／
// 見学会（tour）はどちらの「うち」にも入らない／他園は出ない・園を切り替えると出る／過去月（11月）も getDocs なしで出る／
// 同期前は作らない／書き込みゼロ／JS エラー 0。Firebase は stubs.js の偽物なので本番には触れない。
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { installStubs } = require('./stubs');
const FILE = 'file://' + path.resolve(process.env.SF_APPS || path.join(__dirname, '..', '..', 'apps'), 'timely.html');
const BRANCH = '月寒園', OTHER = '白石園';
const NOW = '2026-12-15T10:00:00+09:00';
const HEAD = '日付,曜日,時間帯,0歳,1歳,2歳,3歳,4歳,5歳〜,合計,うちサロン経由,うち自園（早朝/延長）';
const KHEAD = '日付,曜日,氏名,年齢,区分,開始,終了';

let fails = 0;
function check(name, ok, extra) {
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (!ok && extra !== undefined ? '  [' + String(extra).slice(0, 500) + ']' : ''));
  if (!ok) fails++;
}
const J = (x) => JSON.stringify(x);

const cust = (id, y, m) => ({ id, childName: 'C' + id, childKana: '', parentName: 'P', branch: BRANCH, birthY: y, birthM: m, birthD: 1, phone: '', createdAt: '2026-01-01T00:00:00.000Z' });
const CUSTOMERS = [cust('C1', 2026, 6), cust('C2', 2025, 3), cust('C3', 2024, 12), cust('C4', 2022, 1), cust('C5', 2025, 12), cust('C6', 2021, 3), cust('C7', 2023, 6)];
const vis = (id, o) => Object.assign({ id, customerId: null, studentId: null, className: '', branch: BRANCH, createdAt: '2026-12-01T00:00:00.000Z', visitDate: '2026-12-03',
  visitStart: '09:00', visitEnd: '', usageType: 'temporary', items: [], agreed: true, paymentStatus: 'paid', updatedAt: '2026-12-01T00:00:00.000Z' }, o);
const VISITS = [
  // 12/3：A 一般 C1（2026-06 → 6ヶ月 = 0歳）9:00〜11:00、B WOODSTOCK C2（2025-03 → 21ヶ月 = 1歳）10:00〜10:45、
  //       K 一般 C6（2021-03 → 69ヶ月 = 5歳〜）14:00〜15:00、J 一般 C7（2023-06 → 42ヶ月 = 3歳）14:30〜15:30
  vis('V_A', { customerId: 'C1', childName: 'あ', visitStart: '09:00', actualEnd: '11:00', totalAmount: 2000 }),
  vis('V_B', { customerId: 'C2', childName: 'い', salon: 'woodstock', visitStart: '10:00', actualEnd: '10:45', totalAmount: 0 }),
  vis('V_K', { customerId: 'C6', childName: 'こう', visitStart: '14:00', actualEnd: '15:00', totalAmount: 1000 }),
  vis('V_J', { customerId: 'C7', childName: 'じ', visitStart: '14:30', actualEnd: '15:30', totalAmount: 1000 }),
  // 12/5：V_del 削除済み（墓石）、E JANIS（割引から判定・salon 無し）C4（2022-01 → 59ヶ月 = 4歳）13:00〜14:00、F 一般 C3（2024-12 → 24ヶ月 = 2歳）13:30〜15:00、
  //       D 延長（内部生・名簿 2022-04 → 56ヶ月 = 4歳）19:00〜19:30 会計済み
  vis('V_del', { customerId: 'C1', childName: 'う', visitDate: '2026-12-05', visitStart: '09:00', actualEnd: '12:00', totalAmount: 3000 }),
  vis('V_E', { customerId: 'C4', childName: 'お', discountType: 'janis', visitDate: '2026-12-05', visitStart: '13:00', actualEnd: '14:00', totalAmount: 0 }),
  vis('V_F', { customerId: 'C3', childName: 'か', visitDate: '2026-12-05', visitStart: '13:30', actualEnd: '15:00', totalAmount: 1500 }),
  vis('V_D', { childName: 'え', usageType: 'extension', visitDate: '2026-12-05', visitStart: '19:00', visitEnd: '20:00', actualEnd: '19:30', totalAmount: 700 }),
  // 12/10：G 一般 C5（2025-12 → 12ヶ月 = 1歳）10:00 会計待ち・お迎え未記録 → 20:00 まで、I 早朝（内部生・名簿 2024-06 → 2歳）07:30 会計待ち・未記録 → 08:00 まで、
  //        T 見学会 C1 15:00〜16:00（どちらの「うち」にも入らない）、H 他園、S 受付時刻なし（数えない）
  vis('V_G', { customerId: 'C5', childName: 'き', visitDate: '2026-12-10', visitStart: '10:00', paymentStatus: 'pending' }),
  vis('V_I', { childName: 'さい', usageType: 'morning', visitDate: '2026-12-10', visitStart: '07:30', visitEnd: '08:00', paymentStatus: 'pending' }),
  vis('V_T', { customerId: 'C1', childName: 'と', discountType: 'tour', visitDate: '2026-12-10', visitStart: '15:00', actualEnd: '16:00', totalAmount: 0 }),
  vis('V_H', { customerId: 'C1', childName: 'く', branch: OTHER, visitDate: '2026-12-10', visitStart: '10:00', actualEnd: '11:00', totalAmount: 1000 }),
  vis('V_S', { customerId: 'C1', childName: 'す', visitDate: '2026-12-10', visitStart: '', actualEnd: '11:00', totalAmount: 1000 }),
  // 11月（過去月）：N1 一般 C2（2025-03 → 20ヶ月 = 1歳）11/20 10:00〜11:00
  vis('V_N1', { customerId: 'C2', childName: 'け', visitDate: '2026-11-20', visitStart: '10:00', actualEnd: '11:00', totalAmount: 1000 }),
];
const TOMBS = [{ id: 'V_del', kind: 'visits', deletedAt: '2026-12-06T00:00:00.000Z', by: 'test' }];
const ROSTER = [{ name: 'さい', birthY: 2024, birthM: 6, monthlyAm: false, monthlyPm: false }, { name: 'え', birthY: 2022, birthM: 4, monthlyAm: false, monthlyPm: false }];

// CSV → { head, rows, n, blocks (title → {head, rows}), order, daily, kids, khead, notes }
function parseCsv(text) {
  const bom = text.charCodeAt(0) === 0xFEFF;
  const body = bom ? text.slice(1) : text;
  const crlf = /\r\n/.test(body) && !/[^\r]\n/.test(body);
  const trailingCrlf = body.endsWith('\r\n');
  const lines = body.replace(/\r\n$/, '').split('\r\n');
  const segs = []; let cur = [];
  lines.forEach(l => { if (l === '') { segs.push(cur); cur = []; } else cur.push(l); });
  segs.push(cur);
  const main = segs[0];
  const rows = {};
  main.slice(1).forEach(l => { const c = l.split(','); rows[c[0] + ' ' + c[2]] = { wd: c[1], v: c.slice(3).map(Number) }; });
  const blocks = {}; const order = [];
  segs.slice(1).forEach(sg => { if (!sg.length) return; blocks[sg[0]] = { head: sg[1], rows: sg.slice(2).map(l => l.split(',')) }; order.push(sg[0]); });
  const daily = {};
  ((blocks['日別合計'] || {}).rows || []).forEach(c => { daily[c[0]] = { wd: c[1], nobe: Number(c[2]), peak: Number(c[3]) }; });
  const notesSeg = segs.find(sg => sg[0] === '備考') || [];
  return { bom, crlf, trailingCrlf, head: main[0], rows, n: main.length - 1, blocks, order, daily, kids: (blocks['園児別'] || {}).rows || [], khead: (blocks['園児別'] || {}).head, notes: notesSeg };
}

async function open(browser) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  await installStubs(page);
  await page.clock.install({ time: new Date(NOW) });
  await page.addInitScript((seed) => {
    localStorage.setItem('timely_school_data_v1', JSON.stringify(seed));
    localStorage.setItem('timely_school_branch_v1', seed.settings.branch);
  }, { customers: [], visits: [], students: [], settings: { branch: BRANCH, staff: ['テスト'] }, reservations: [] });
  await page.goto(FILE);
  await page.waitForFunction(() => window.__fs && window.__fs.listeners.some(l => l.name === 'sf_visits') && window.__fs.listeners.some(l => l.name === 'sf_tombstones'), null, { timeout: 15000 });
  return { ctx, page, errors };
}

(async () => {
  const browser = await chromium.launch();
  const { ctx, page, errors } = await open(browser);
  await page.evaluate((r) => { window.KINDER_ROSTER = r; window.__toasts = []; const _t = window.toast; window.toast = function (m, e) { window.__toasts.push((e ? '!' : '') + m); try { return _t.apply(this, arguments); } catch (x) {} }; }, ROSTER);
  await page.evaluate(() => { window.__emit('sf_bookings', [], false); });

  // ---- 配線：日報に 園セレクト・月・ボタン。日報を描くと初期値（現在の園・日報の日付の月） ----
  let ui = await page.evaluate(() => { document.getElementById('reportDate').value = '2026-12-15'; renderDailyReport();
    const sel = document.getElementById('actCsvBranch'), mon = document.getElementById('actCsvMonth'), btn = document.getElementById('actCsvBtn');
    return { opts: Array.from(sel.options).map(o => o.value), sel: sel.value, mon: mon.value, btn: btn && btn.textContent.trim(), inDaily: !!(btn && btn.closest('#reportTabDaily')) }; });
  check('[1] 日報に 園セレクト（4園・既定は現在の園）・月（日報の日付の月）・ボタン「この月の預かり表（実績）CSV」', ui.opts.join() === '月寒園,白石園,サッポロファクトリー園,資生館園' && ui.sel === BRANCH && ui.mon === '2026-12' && ui.btn === 'この月の預かり表（実績）CSV' && ui.inDaily, J(ui));

  // ---- 同期前は作らない ----
  let r0 = await page.evaluate(() => sfActCsvDownload());
  let t0 = await page.evaluate(() => window.__toasts.slice());
  check('[2] visits / customers の初回同期前は作らない（同期中の案内）', r0 === null && t0.length === 1 && /同期中/.test(t0[0]), J(t0));

  // ---- 同期：customers → visits → students → tombstones ----
  await page.evaluate(({ c, v, t }) => { window.__emit('sf_customers', c, false); window.__emit('sf_visits', v, false); window.__emit('sf_students', [], false); window.__emit('sf_tombstones', t, false); }, { c: CUSTOMERS, v: VISITS, t: TOMBS });
  await page.waitForTimeout(50);
  const sw = await page.evaluate(() => ({ ready: TL_READY.visits && TL_READY.customers && TL_READY.students, n: DATA.visits.length, del: DATA.visits.some(v => v.id === 'V_del'), tomb: !!TL_TOMB['V_del'], writes: window.__fs.writes.map(w => w.op + ':' + w.path) }));
  check('[3] 同期後：visits 14件のうち墓石の V_del は掃除済み（13件）。同期で起きた書き込みは墓石の削除し直し・端末台帳・名簿発行だけ（CSV 以前）', sw.ready && sw.n === 13 && !sw.del && sw.tomb && sw.writes.every(w => /^delete:sf_visits\/V_del$|^set:sf_devices\/|^set:sf_roster\/all$/.test(w)), J(sw));
  const w1 = await page.evaluate(() => window.__fs.writes.length);   // ここから先（CSV）は書き込みゼロのはず

  // ---- 12月・月寒：ダウンロード ----
  const [dl, ret] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfActCsvDownload())]);
  const text = fs.readFileSync(await dl.path(), 'utf8');
  const csv = parseCsv(text);
  check('[4] ファイル名 預かり表_実績_月寒_2026-12.csv・BOM・CRLF・見出し12列（SF-MONTHCSV3 と同じ）・ブロック順 日別合計 → 園児別 → 備考', dl.suggestedFilename() === '預かり表_実績_月寒_2026-12.csv' && csv.bom && csv.crlf && csv.trailingCrlf && csv.head === HEAD && csv.order.join() === '日別合計,園児別,備考', J({ name: dl.suggestedFilename(), bom: csv.bom, crlf: csv.crlf, head: csv.head, order: csv.order }));
  check('[5] 戻り値＝ファイル。count=10（A,B,K,J,E,F,D,G,I,T；V_del 墓石・V_H 他園・V_S 時刻なし は除く）・お迎え未記録 2', ret && ret.name === dl.suggestedFilename() && ret.text === text.replace(/^﻿/, '') && ret.count === 10 && ret.noEnd === 2, J({ count: ret && ret.count, noEnd: ret && ret.noEnd }));
  check('[6] 行数 31日×26枠=806・最初 12/1 火 07:00-07:30・最後 12/31 木 19:30-20:00', csv.n === 806 && csv.rows['2026-12-01 07:00-07:30'].wd === '火' && csv.rows['2026-12-31 19:30-20:00'].wd === '木', J({ n: csv.n }));
  const r = (k) => (csv.rows[k] || {}).v;
  check('[7] 12/3 09:00-09:30 → 0歳1 合計1（A）', J(r('2026-12-03 09:00-09:30')) === '[1,0,0,0,0,0,1,0,0]', J(r('2026-12-03 09:00-09:30')));
  check('[8] 12/3 10:00-10:30 → 0歳1 1歳1 合計2 うちサロン1（A＋B WOODSTOCK）', J(r('2026-12-03 10:00-10:30')) === '[1,1,0,0,0,0,2,1,0]', J(r('2026-12-03 10:00-10:30')));
  check('[9] 12/3 10:30-11:00 → 2（B は 10:45 まで＝一部でもかかれば1人）、11:00-11:30 → 0（A は 11:00 ちょうど）', J(r('2026-12-03 10:30-11:00')) === '[1,1,0,0,0,0,2,1,0]' && J(r('2026-12-03 11:00-11:30')) === '[0,0,0,0,0,0,0,0,0]', J([r('2026-12-03 10:30-11:00'), r('2026-12-03 11:00-11:30')]));
  check('[10] 12/3 14:00-14:30 → 5歳〜1（K：2021-03 → 69ヶ月）、14:30-15:00 → 3歳1 5歳〜1 合計2（J：2023-06 → 42ヶ月）、15:00-15:30 → 3歳1（MONTHCSV3：3歳と5歳〜が別の列）', J(r('2026-12-03 14:00-14:30')) === '[0,0,0,0,0,1,1,0,0]' && J(r('2026-12-03 14:30-15:00')) === '[0,0,0,1,0,1,2,0,0]' && J(r('2026-12-03 15:00-15:30')) === '[0,0,0,1,0,0,1,0,0]', J([r('2026-12-03 14:00-14:30'), r('2026-12-03 14:30-15:00'), r('2026-12-03 15:00-15:30')]));
  check('[11] 12/5 09:00-09:30 → 0（墓石の V_del は除外）', J(r('2026-12-05 09:00-09:30')) === '[0,0,0,0,0,0,0,0,0]', J(r('2026-12-05 09:00-09:30')));
  check('[12] 12/5 13:00-13:30 → 4歳1 合計1 うちサロン1（E：2022-01 → 59ヶ月 = 4歳の列。salon 無し・割引 JANIS → janis）', J(r('2026-12-05 13:00-13:30')) === '[0,0,0,0,1,0,1,1,0]', J(r('2026-12-05 13:00-13:30')));
  check('[13] 12/5 13:30-14:00 → 2歳1 4歳1 合計2 うちサロン1（E＋F：F は 2024-12 → 24ヶ月 = 2歳）', J(r('2026-12-05 13:30-14:00')) === '[0,0,1,0,1,0,2,1,0]', J(r('2026-12-05 13:30-14:00')));
  check('[14] 12/5 19:00-19:30 → 4歳1 合計1 うち自園1（延長 D：名簿 2022-04 → 56ヶ月 = 4歳）、19:30-20:00 → 0（お迎え 19:30）', J(r('2026-12-05 19:00-19:30')) === '[0,0,0,0,1,0,1,0,1]' && J(r('2026-12-05 19:30-20:00')) === '[0,0,0,0,0,0,0,0,0]', J([r('2026-12-05 19:00-19:30'), r('2026-12-05 19:30-20:00')]));
  check('[15] 12/10 07:30-08:00 → 2歳1 合計1 うち自園1（早朝 I：会計待ち・未記録 → 早朝の終わり 08:00 まで）、08:00-08:30 → 0', J(r('2026-12-10 07:30-08:00')) === '[0,0,1,0,0,0,1,0,1]' && J(r('2026-12-10 08:00-08:30')) === '[0,0,0,0,0,0,0,0,0]', J([r('2026-12-10 07:30-08:00'), r('2026-12-10 08:00-08:30')]));
  check('[16] 12/10 10:00-10:30 → 1歳1 合計1（G：2025-12 → 12ヶ月。他園 H・時刻なし S は出ない）、19:30-20:00 → まだ 1（お迎え未記録 → 20:00 まで）', J(r('2026-12-10 10:00-10:30')) === '[0,1,0,0,0,0,1,0,0]' && J(r('2026-12-10 19:30-20:00')) === '[0,1,0,0,0,0,1,0,0]', J([r('2026-12-10 10:00-10:30'), r('2026-12-10 19:30-20:00')]));
  check('[17] 12/10 15:00-15:30 → 0歳1（T 見学会）＋1歳1（G） 合計2 うちサロン0 うち自園0（見学会はどちらの「うち」にも入らない）、09:30-10:00 → 0', J(r('2026-12-10 15:00-15:30')) === '[1,1,0,0,0,0,2,0,0]' && J(r('2026-12-10 09:30-10:00')) === '[0,0,0,0,0,0,0,0,0]', J([r('2026-12-10 15:00-15:30'), r('2026-12-10 09:30-10:00')]));
  check('[18] 日別合計：見出し・31行。12/3 木 4/2（A,B,K,J）、12/5 土 3/2、12/10 木 3/2（G＋T 15:00〜16:00 が重なる）、12/1 火 0/0', csv.blocks['日別合計'].head === '日付,曜日,延べ人数,最大同時人数' && Object.keys(csv.daily).length === 31
    && J([csv.daily['2026-12-03'], csv.daily['2026-12-05'], csv.daily['2026-12-10'], csv.daily['2026-12-01']]) === J([{ wd: '木', nobe: 4, peak: 2 }, { wd: '土', nobe: 3, peak: 2 }, { wd: '木', nobe: 3, peak: 2 }, { wd: '火', nobe: 0, peak: 0 }]), J([csv.daily['2026-12-03'], csv.daily['2026-12-05'], csv.daily['2026-12-10'], csv.daily['2026-12-01']]));
  const kExp = [
    ['2026-12-03', '木', 'あ', '0歳6ヶ月', '一般', '09:00', '11:00'],
    ['2026-12-03', '木', 'い', '1歳9ヶ月', 'WOODSTOCK', '10:00', '10:45'],
    ['2026-12-03', '木', 'こう', '5歳9ヶ月', '一般', '14:00', '15:00'],
    ['2026-12-03', '木', 'じ', '3歳6ヶ月', '一般', '14:30', '15:30'],
    ['2026-12-05', '土', 'お', '4歳11ヶ月', 'JANIS', '13:00', '14:00'],
    ['2026-12-05', '土', 'か', '2歳0ヶ月', '一般', '13:30', '15:00'],
    ['2026-12-05', '土', 'え', '4歳8ヶ月', '自園延長', '19:00', '19:30'],
    ['2026-12-10', '木', 'さい', '2歳6ヶ月', '自園早朝', '07:30', '08:00（お迎え未記録）'],
    ['2026-12-10', '木', 'き', '1歳0ヶ月', '一般', '10:00', '20:00（お迎え未記録）'],
    ['2026-12-10', '木', 'と', '0歳6ヶ月', '見学会', '15:00', '16:00'],
  ];
  check('[19] 園児別：見出し 日付,曜日,氏名,年齢,区分,開始,終了・10行（日付→受付時刻順）・氏名は画面と同じ・年齢は「4歳11ヶ月」形式・区分（一般/WOODSTOCK/JANIS/自園早朝/自園延長/見学会）・お迎え未記録は終了に添える', csv.khead === KHEAD && J(csv.kids) === J(kExp), J({ head: csv.khead, kids: csv.kids }));
  check('[20] 備考：「お迎え未記録 2 件」（G・I）と「受付時刻なし 1 件」（S）', csv.notes[0] === '備考' && /^お迎え未記録 2 件/.test(csv.notes[1] || '') && /^受付時刻なし 1 件/.test(csv.notes[2] || ''), J(csv.notes));
  const consistent = Object.values(csv.rows).every(x => x.v.length === 9 && x.v[6] >= x.v[0] + x.v[1] + x.v[2] + x.v[3] + x.v[4] + x.v[5] && x.v[7] + x.v[8] <= x.v[6]);
  check('[21] 全行：9列・合計 >= 6つの年齢列の和・うちサロン＋うち自園 <= 合計', consistent);
  let st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, writes: window.__fs.writes.length, toast: window.__toasts[window.__toasts.length - 1] }));
  check('[22] getDocs なし・書き込みなし・完了の案内（件数とお迎え未記録）', st.getDocs === 0 && st.writes === w1 && /✓ 預かり表_実績_月寒_2026-12\.csv/.test(st.toast) && /来園記録 10 件・お迎え未記録 2 件/.test(st.toast), J(st));

  // ---- 11月（過去月）：visits は全件購読なので getDocs なしで出る ----
  const [dl2, ret2] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => { document.getElementById('actCsvMonth').value = '2026-11'; return sfActCsvDownload(); })]);
  const csv2 = parseCsv(fs.readFileSync(await dl2.path(), 'utf8'));
  st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, writes: window.__fs.writes.length }));
  check('[23] 11月：ファイル名 _2026-11.csv・780行・count=1（N1）・11/20 金 10:00-10:30 → 1歳1（C2 2025-03 → 20ヶ月）・園児別 1行（け 1歳8ヶ月 一般）・getDocs なし', dl2.suggestedFilename() === '預かり表_実績_月寒_2026-11.csv' && csv2.n === 780 && ret2 && ret2.count === 1 && ret2.noEnd === 0 && J((csv2.rows['2026-11-20 10:00-10:30'] || {}).v) === '[0,1,0,0,0,0,1,0,0]' && csv2.rows['2026-11-20 10:00-10:30'].wd === '金' && csv2.daily['2026-11-20'].nobe === 1 && J(csv2.kids) === J([['2026-11-20', '金', 'け', '1歳8ヶ月', '一般', '10:00', '11:00']]) && st.getDocs === 0 && st.writes === w1, J({ name: dl2.suggestedFilename(), n: csv2.n, count: ret2 && ret2.count, cell: (csv2.rows['2026-11-20 10:00-10:30'] || {}).v, kids: csv2.kids, st }));
  check('[24] 11月の備考：お迎え未記録 0 件・受付時刻なしの行は出ない', /^お迎え未記録 0 件/.test(csv2.notes[1] || '') && csv2.notes.length === 2, J(csv2.notes));

  // ---- 園を白石園に切り替え：H だけ出る ----
  const [dl3, ret3] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => { document.getElementById('actCsvBranch').value = '白石園'; document.getElementById('actCsvMonth').value = '2026-12'; return sfActCsvDownload(); })]);
  const csv3 = parseCsv(fs.readFileSync(await dl3.path(), 'utf8'));
  check('[25] 白石園：ファイル名 預かり表_実績_白石_2026-12.csv・count=1（H）・12/10 10:00-10:30 → 0歳1・園児別 1行（く 0歳6ヶ月 一般）', dl3.suggestedFilename() === '預かり表_実績_白石_2026-12.csv' && ret3 && ret3.count === 1 && J((csv3.rows['2026-12-10 10:00-10:30'] || {}).v) === '[1,0,0,0,0,0,1,0,0]' && J(csv3.kids) === J([['2026-12-10', '木', 'く', '0歳6ヶ月', '一般', '10:00', '11:00']]), J({ name: dl3.suggestedFilename(), count: ret3 && ret3.count, kids: csv3.kids }));

  // ---- 月を空にして押すと、初期値（日報の日付の月）が入り直して作られる（欄が空のまま作ることはない） ----
  const [dl4, r4] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => { document.getElementById('actCsvMonth').value = ''; const r = sfActCsvDownload(); return { r: r && r.name, mon: document.getElementById('actCsvMonth').value }; })]);
  check('[26] 月を空にして押す：日報の日付の月（2026-12）が入り直して白石園の 12月が出る', r4.mon === '2026-12' && r4.r === '預かり表_実績_白石_2026-12.csv' && dl4.suggestedFilename() === r4.r, J(r4));

  // ---- 既存の日報は従来どおり ----
  const daily = await page.evaluate(() => { document.getElementById('reportDate').value = '2026-12-03'; renderDailyReport(); return document.getElementById('dailyReportBody').textContent; });
  check('[27] 日報 12/3 は従来どおり描ける（あ・い が出る）', /あ/.test(daily) && /い/.test(daily), daily.slice(0, 120));
  st = await page.evaluate(() => ({ writes: window.__fs.writes.length }));
  check('[28] CSV を作ってから最後まで Firestore への書き込みゼロ', st.writes === w1, J(st));
  check('[29] JS エラー 0', errors.length === 0, errors.join(' | '));

  await ctx.close();
  await browser.close();
  console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
