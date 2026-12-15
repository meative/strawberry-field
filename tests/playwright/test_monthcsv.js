// SF-MONTHCSV-20261215 / SF-MONTHCSV2-20261215 / SF-MONTHCSV3-20261215 : board 5本。カレンダーの「この月の預かり表 CSV」。
// 3日分の予約を種まき → CSV の該当セルが合う／キャンセル・他園が除外される／
// MONTHCSV2：自園生徒の早朝・延長（ext_am / ext_pm）が年齢列・合計・「うち自園」に数えられ「うちサロン経由」には入らない／
// MONTHCSV3：年齢列が 0/1/2/3/4/5歳〜 に分かれ、3歳・4歳・5歳が別々の列に入る。末尾に「園児別」ブロック（日付, 曜日, 氏名, 年齢, 区分, 開始, 終了）／
// 年齢はその日の実年齢（生年月あり・幼稚舎は名簿）・保存 age/months（生年月なし）／枠に一部でもかかれば1人／
// 日別合計（延べ・最大同時）／BOM・CRLF・ファイル名／窓外の月は getDocs 1回だけ（2回目はキャッシュ）／
// 読み込み失敗は案内だけ／Firestore への書き込みゼロ／JS エラー 0。
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { installStubs } = require('./stubs');

const APPS = path.resolve(process.env.SF_APPS || path.join(__dirname, '..', '..', 'apps'));
const FILES = ['board.html', 'board_sp_tsukisamu.html', 'board_sp_shiraishi.html', 'board_sp_factory.html', 'board_sp_shiseikan.html'];
const NOW = '2026-12-15T10:00:00+09:00';   // 窓 = 2026-12-01
const SHORT = { tsukisamu: '月寒', shiraishi: '白石', factory: 'サッポロファクトリー', shiseikan: '資生館' };
const HEAD = '日付,曜日,時間帯,0歳,1歳,2歳,3歳,4歳,5歳〜,合計,うちサロン経由,うち自園（早朝/延長）';
const KHEAD = '日付,曜日,氏名,年齢,区分,開始,終了';

let fails = 0;
function check(file, name, ok, extra) {
  console.log((ok ? '  PASS ' : '  FAIL ') + file + ' : ' + name + (!ok && extra ? '  [' + extra + ']' : ''));
  if (!ok) fails++;
}
const tick = (page, ms) => page.waitForTimeout(ms || 30);
const J = (x) => JSON.stringify(x);

function seed(g) {
  const other = (g === 'tsukisamu') ? 'shiraishi' : 'tsukisamu';
  const base = { fromBoard: true, provisional: false, kana: '' };
  // 窓内（12月）：写しに流す
  const live = [
    // 12/3：A 0歳（2026-06 生 → 6ヶ月）9:00-11:00 temp、B 1歳（2025-03 生 → 21ヶ月）10:00-10:45 woodstock、
    //       J 3歳（2023-10 生 → 38ヶ月）14:00-15:00 temp、K 5歳〜（2021-05 生 → 67ヶ月）14:30-15:30 temp
    { ...base, id: 'A', gardenId: g, salon: 'temp',      name: 'あ', date: '2026-12-03', start: '09:00', end: '11:00', birthY: 2026, birthM: 6, age: '0', months: 6 },
    { ...base, id: 'B', gardenId: g, salon: 'woodstock', name: 'い', date: '2026-12-03', start: '10:00', end: '10:45', birthY: 2025, birthM: 3, age: '1', months: 9 },
    { ...base, id: 'J', gardenId: g, salon: 'temp',      name: 'じ', date: '2026-12-03', start: '14:00', end: '15:00', birthY: 2023, birthM: 10, age: '3', months: null },
    { ...base, id: 'K', gardenId: g, salon: 'temp',      name: 'こう', date: '2026-12-03', start: '14:30', end: '15:30', birthY: 2021, birthM: 5, age: '3', months: null },
    // 12/5：C キャンセル、D 延長（ext_pm・幼稚舎・生年月は名簿 2022-04 → 56ヶ月 = 4歳）16:30-19:30、
    //       E 生年月なし・保存 age '3'（→ 3歳の列・表記「3歳〜」）janis 13:00-14:00、F 2歳（2024-12 生 → 24ヶ月）temp 13:30-15:00
    { ...base, id: 'C', gardenId: g, salon: 'temp',      name: 'う', date: '2026-12-05', start: '09:00', end: '12:00', birthY: 2026, birthM: 1, cancelled: true, cancelledAt: 1 },
    { ...base, id: 'D', gardenId: g, salon: 'ext_pm',    name: 'え', date: '2026-12-05', start: '16:30', end: '19:30', affiliation: 'youchisha', age: '3' },
    { ...base, id: 'E', gardenId: g, salon: 'janis',     name: 'お', date: '2026-12-05', start: '13:00', end: '14:00', age: '3', months: null },
    { ...base, id: 'F', gardenId: g, salon: 'temp',      name: 'か', date: '2026-12-05', start: '13:30', end: '15:00', birthY: 2024, birthM: 12, age: '1', months: 11 },
    // 12/10：G 生年月 2025-12 → 12/10 時点で 12ヶ月 = 1歳（保存は 0歳11ヶ月のまま）temp 10:00-10:30、H 他園、
    //        I 早朝（ext_am）幼稚舎・生年月は予約に無く名簿（2024-06 生 → 30ヶ月 = 2歳）07:30-08:30
    { ...base, id: 'G', gardenId: g, salon: 'temp',      name: 'き', date: '2026-12-10', start: '10:00', end: '10:30', birthY: 2025, birthM: 12, age: '0', months: 11 },
    { ...base, id: 'H', gardenId: other, salon: 'temp',  name: 'く', date: '2026-12-10', start: '10:00', end: '11:00', birthY: 2025, birthM: 1 },
    { ...base, id: 'I', gardenId: g, salon: 'ext_am',    name: 'さい', date: '2026-12-10', start: '07:30', end: '08:30', affiliation: 'youchisha', age: '3' },
  ];
  // 窓外（11月）：getDocs でだけ届く
  const nov = [
    { ...base, id: 'N1', gardenId: g, salon: 'temp',    name: 'け', date: '2026-11-20', start: '10:00', end: '11:00', birthY: 2025, birthM: 6 },   // 17ヶ月 → 1歳
    { ...base, id: 'N2', gardenId: g, salon: 'temp',    name: 'こ', date: '2026-11-20', start: '10:00', end: '11:00', birthY: 2025, birthM: 6, cancelled: true, cancelledAt: 1 },
    { ...base, id: 'N3', gardenId: g, salon: 'ext_am',  name: 'さ', date: '2026-11-20', start: '07:00', end: '08:30', affiliation: 'youchisha', age: '3' },   // 自園・名簿 2021-01 → 70ヶ月 = 5歳〜
    { ...base, id: 'N4', gardenId: other, salon: 'temp', name: 'し', date: '2026-11-20', start: '10:00', end: '11:00', birthY: 2025, birthM: 6 },
  ];
  return { live, cloud: nov.concat(live) };
}

async function boot(browser, file, dir) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  await installStubs(page);
  await page.clock.install({ time: new Date(NOW) });
  await page.goto('file://' + path.join(dir, file));
  await page.waitForFunction(() => window.__fs && window.__fs.listeners.some(l => l.name === 'sf_bookings'), null, { timeout: 15000 });
  const g = await page.evaluate(() => CURRENT_GARDEN);
  const s = seed(g);
  await page.evaluate((s) => {
    window.__cloud = { sf_bookings: s.cloud };
    window.KINDER_ROSTER = [{ name: 'さい', birthY: 2024, birthM: 6 }, { name: 'え', birthY: 2022, birthM: 4 }, { name: 'さ', birthY: 2021, birthM: 1 }];   // 幼稚舎名簿（実年齢）
    window.__alerts = []; window.sfAlert = (m) => { window.__alerts.push(m); return Promise.resolve(); }; window.sfConfirm = () => Promise.resolve(true);
  }, s);
  await page.evaluate((rows) => window.__emit('sf_bookings', rows, false), s.live);
  await tick(page);
  return { ctx, page, errors, g, s };
}

// CSV → { head, rows:{'date slot'->{wd, v:[9 numbers]}}, n, blocks:{title->{head, rows:[string[]]}} }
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
  return { bom, crlf, trailingCrlf, head: main[0], rows, n: main.length - 1, blocks, order, daily, kids: (blocks['園児別'] || {}).rows || [], khead: (blocks['園児別'] || {}).head };
}

(async () => {
  const browser = await chromium.launch();
  for (const file of FILES) {
    const { ctx, page, errors, g } = await boot(browser, file, APPS);
    const w0 = await page.evaluate(() => window.__fs.writes.length);
    const zn = await page.evaluate(() => ({ w: zoneEn('woodstock'), j: zoneEn('janis') }));   // 園別の表示名（白石は BUDDY BROWN / JANIS白石）

    // ---- 配線：カレンダーにボタンがある ----
    const wiring = await page.evaluate(() => { toggleCalendar(); const b = document.getElementById('calMonthCsvBtn'); return { has: !!b, text: b && b.textContent.trim(), inBox: !!(b && b.closest('.cal-box')), title: document.getElementById('calTitle').textContent, disabled: b && b.disabled }; });
    check(file, 'calendar has the CSV button (この月の預かり表 CSV) inside .cal-box, December shown', wiring.has && wiring.text === 'この月の預かり表 CSV' && wiring.inBox && /12月/.test(wiring.title) && !wiring.disabled, J(wiring));

    // ---- 12月（窓内）：ボタンを押す → ダウンロード（getDocs なし） ----
    const [dl, ret] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfMonthCsvDownload())]);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    const csv = parseCsv(text);
    const expName = '預かり表_' + SHORT[g] + '_2026-12.csv';
    check(file, 'download: filename 預かり表_<園>_2026-12.csv, BOM, CRLF, header 12 columns (0/1/2/3/4/5歳〜)', dl.suggestedFilename() === expName && csv.bom && csv.crlf && csv.trailingCrlf && csv.head === HEAD, J({ name: dl.suggestedFilename(), exp: expName, bom: csv.bom, crlf: csv.crlf, head: csv.head }));
    check(file, 'return value matches the file (name, text) and count=9 (A,B,J,K,D,E,F,G,I; C cancelled, H other garden)', ret && ret.name === expName && ret.text === text.replace(/^﻿/, '') && ret.count === 9, J({ name: ret && ret.name, count: ret && ret.count }));
    check(file, 'rows: 31 days × 26 slots (07:00-20:00 / 30min) = 806 rows, first 2026-12-01 07:00-07:30 (火), last 2026-12-31 19:30-20:00 (木); blocks in order 日別合計 → 園児別', csv.n === 806 && csv.rows['2026-12-01 07:00-07:30'] && csv.rows['2026-12-01 07:00-07:30'].wd === '火' && csv.rows['2026-12-31 19:30-20:00'] && csv.rows['2026-12-31 19:30-20:00'].wd === '木' && csv.order.join() === '日別合計,園児別', J({ n: csv.n, order: csv.order }));
    const r = (k) => (csv.rows[k] || {}).v;
    // 12/3：A（0歳 9:00-11:00 temp）・B（1歳 10:00-10:45 woodstock）・J（3歳 14:00-15:00）・K（5歳〜 14:30-15:30）
    check(file, '12/3 09:00-09:30 → 0歳1 合計1 (A only)', J(r('2026-12-03 09:00-09:30')) === '[1,0,0,0,0,0,1,0,0]', J(r('2026-12-03 09:00-09:30')));
    check(file, '12/3 10:00-10:30 → 0歳1 1歳1 合計2 サロン1 (A+B, B is woodstock)', J(r('2026-12-03 10:00-10:30')) === '[1,1,0,0,0,0,2,1,0]', J(r('2026-12-03 10:00-10:30')));
    check(file, '12/3 10:30-11:00 → still 2 (B ends 10:45: partial overlap counts)', J(r('2026-12-03 10:30-11:00')) === '[1,1,0,0,0,0,2,1,0]', J(r('2026-12-03 10:30-11:00')));
    check(file, '12/3 11:00-11:30 → 0 (A ends 11:00 exactly: no overlap)', J(r('2026-12-03 11:00-11:30')) === '[0,0,0,0,0,0,0,0,0]', J(r('2026-12-03 11:00-11:30')));
    check(file, '12/3 14:00-14:30 → 3歳1 (J born 2023-10 = 38 months; MONTHCSV3 separate column)', J(r('2026-12-03 14:00-14:30')) === '[0,0,0,1,0,0,1,0,0]', J(r('2026-12-03 14:00-14:30')));
    check(file, '12/3 14:30-15:00 → 3歳1 5歳〜1 合計2 (J+K; K born 2021-05 = 67 months → 5歳〜)', J(r('2026-12-03 14:30-15:00')) === '[0,0,0,1,0,1,2,0,0]', J(r('2026-12-03 14:30-15:00')));
    check(file, '12/3 15:00-15:30 → 5歳〜1 (K only), 15:30-16:00 → 0', J(r('2026-12-03 15:00-15:30')) === '[0,0,0,0,0,1,1,0,0]' && J(r('2026-12-03 15:30-16:00')) === '[0,0,0,0,0,0,0,0,0]', J([r('2026-12-03 15:00-15:30'), r('2026-12-03 15:30-16:00')]));
    // 12/5：C キャンセル除外。E 保存 age 3 janis 13:00-14:00、F 2歳 temp 13:30-15:00、D ext_pm 16:30-19:30（名簿 → 4歳）
    check(file, '12/5 09:00-09:30 → 0 (cancelled C excluded)', J(r('2026-12-05 09:00-09:30')) === '[0,0,0,0,0,0,0,0,0]', J(r('2026-12-05 09:00-09:30')));
    check(file, '12/5 13:00-13:30 → 3歳1 合計1 サロン1 (E janis, stored age 3 without birth → 3歳 column)', J(r('2026-12-05 13:00-13:30')) === '[0,0,0,1,0,0,1,1,0]', J(r('2026-12-05 13:00-13:30')));
    check(file, '12/5 13:30-14:00 → 2歳1 3歳1 合計2 サロン1 (E+F; F born 2024-12 = 24 months = 2歳)', J(r('2026-12-05 13:30-14:00')) === '[0,0,1,1,0,0,2,1,0]', J(r('2026-12-05 13:30-14:00')));
    check(file, '12/5 14:30-15:00 → 2歳1 合計1 (F only)', J(r('2026-12-05 14:30-15:00')) === '[0,0,1,0,0,0,1,0,0]', J(r('2026-12-05 14:30-15:00')));
    check(file, '12/5 16:00-16:30 → 0 (D starts 16:30)', J(r('2026-12-05 16:00-16:30')) === '[0,0,0,0,0,0,0,0,0]', J(r('2026-12-05 16:00-16:30')));
    check(file, '12/5 17:00-17:30 → 4歳1 合計1 自園1 (ext_pm D: age from KINDER_ROSTER 2022-04 = 56 months → 4歳 column; MONTHCSV2/3)', J(r('2026-12-05 17:00-17:30')) === '[0,0,0,0,1,0,1,0,1]', J(r('2026-12-05 17:00-17:30')));
    check(file, '12/5 19:00-19:30 → D still counted (ends 19:30), 19:30-20:00 → 0', J(r('2026-12-05 19:00-19:30')) === '[0,0,0,0,1,0,1,0,1]' && J(r('2026-12-05 19:30-20:00')) === '[0,0,0,0,0,0,0,0,0]', J([r('2026-12-05 19:00-19:30'), r('2026-12-05 19:30-20:00')]));
    // 12/10：G 保存 0歳11ヶ月だが 12/10 時点 12ヶ月 → 1歳。H 他園は除外。I ext_am 名簿 2024-06 → 2歳（自園）
    check(file, '12/10 10:00-10:30 → 1歳1 合計1 (G real age on that day = 12 months; other-garden H excluded)', J(r('2026-12-10 10:00-10:30')) === '[0,1,0,0,0,0,1,0,0]', J(r('2026-12-10 10:00-10:30')));
    check(file, '12/10 10:30-11:00 → 0 (G ended 10:30, H other garden)', J(r('2026-12-10 10:30-11:00')) === '[0,0,0,0,0,0,0,0,0]', J(r('2026-12-10 10:30-11:00')));
    check(file, '12/10 07:30-08:00 / 08:00-08:30 → 2歳1 合計1 自園1 (ext_am I: age from KINDER_ROSTER 2024-06 = 30 months), 08:30-09:00 → 0', J(r('2026-12-10 07:30-08:00')) === '[0,0,1,0,0,0,1,0,1]' && J(r('2026-12-10 08:00-08:30')) === '[0,0,1,0,0,0,1,0,1]' && J(r('2026-12-10 08:30-09:00')) === '[0,0,0,0,0,0,0,0,0]', J([r('2026-12-10 07:30-08:00'), r('2026-12-10 08:00-08:30'), r('2026-12-10 08:30-09:00')]));
    // 日別合計
    check(file, 'daily block: header 日付,曜日,延べ人数,最大同時人数, 31 rows', csv.blocks['日別合計'] && csv.blocks['日別合計'].head === '日付,曜日,延べ人数,最大同時人数' && Object.keys(csv.daily).length === 31, J({ head: (csv.blocks['日別合計'] || {}).head, n: Object.keys(csv.daily).length }));
    const dExp = [{ wd: '木', nobe: 4, peak: 2 }, { wd: '土', nobe: 3, peak: 2 }, { wd: '木', nobe: 2, peak: 1 }, { wd: '火', nobe: 0, peak: 0 }];
    const dGot = [csv.daily['2026-12-03'], csv.daily['2026-12-05'], csv.daily['2026-12-10'], csv.daily['2026-12-01']];
    check(file, 'daily 12/3 木: 延べ4(A,B,J,K) 最大同時2 / 12/5 土: 延べ3(E,F,D) 最大同時2 / 12/10 木: 延べ2(G,I) 最大同時1 / 12/1 火: 0 0', J(dGot) === J(dExp), J(dGot));
    // 園児別（MONTHCSV3）
    const kExp = [
      ['2026-12-03', '木', 'あ', '0歳6ヶ月', '一般', '09:00', '11:00'],
      ['2026-12-03', '木', 'い', '1歳9ヶ月', zn.w, '10:00', '10:45'],
      ['2026-12-03', '木', 'じ', '3歳2ヶ月', '一般', '14:00', '15:00'],
      ['2026-12-03', '木', 'こう', '5歳7ヶ月', '一般', '14:30', '15:30'],
      ['2026-12-05', '土', 'お', '3歳〜', zn.j, '13:00', '14:00'],
      ['2026-12-05', '土', 'か', '2歳0ヶ月', '一般', '13:30', '15:00'],
      ['2026-12-05', '土', 'え', '4歳8ヶ月', '自園延長', '16:30', '19:30'],
      ['2026-12-10', '木', 'さい', '2歳6ヶ月', '自園早朝', '07:30', '08:30'],
      ['2026-12-10', '木', 'き', '1歳0ヶ月', '一般', '10:00', '10:30'],
    ];
    check(file, '園児別 block: header 日付,曜日,氏名,年齢,区分,開始,終了 and 9 rows (date → start order) with 画面と同じ氏名・年齢（例 4歳8ヶ月／保存 age 3 は 3歳〜）・区分（一般/' + zn.w + '/' + zn.j + '/自園早朝/自園延長）', csv.khead === KHEAD && J(csv.kids) === J(kExp), J({ head: csv.khead, kids: csv.kids }));
    // 合計の整合：全行で 合計 == 年齢列の和、サロン＋自園 <= 合計
    const consistent = Object.values(csv.rows).every(x => x.v.length === 9 && x.v[6] === x.v[0] + x.v[1] + x.v[2] + x.v[3] + x.v[4] + x.v[5] && x.v[7] + x.v[8] <= x.v[6]);
    check(file, 'every row: 9 numeric columns, 合計 == sum of 6 age columns, うちサロン経由 + うち自園 <= 合計', consistent);
    let st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, writes: window.__fs.writes.length, btn: document.getElementById('calMonthCsvBtn').textContent.trim(), dis: document.getElementById('calMonthCsvBtn').disabled, alerts: window.__alerts.length }));
    check(file, 'December (window): no getDocs, no writes, button restored, no alert', st.getDocs === 0 && st.writes === w0 && st.btn === 'この月の預かり表 CSV' && !st.dis && st.alerts === 0, J(st));

    // ---- 11月（窓外）：getDocs 1回（date 範囲）→ CSV。もう一度押しても増えない ----
    await page.evaluate(() => { calShiftMonth(-1); });
    const [dl2, ret2] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfMonthCsvDownload())]);
    const csv2 = parseCsv(fs.readFileSync(await dl2.path(), 'utf8'));
    st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').map(c => c[2]), fetches: window.__sfArchiveFetchCount || 0, mirror: SF_MIRROR.map(r => r.id).sort().join(), arch: Object.keys(SF_ARCHIVE).join(), state: SF_ARCHIVE_STATE['2026-11'], writes: window.__fs.writes.length }));
    check(file, 'November (outside window): exactly one getDocs on date range 2026-11-01..31, archive cached, SF_MIRROR unchanged, no writes', st.getDocs.length === 1 && st.getDocs[0] === 'date>=2026-11-01&date<=2026-11-31' && st.fetches === 1 && st.state === 'loaded' && st.arch === '2026-11' && st.mirror === 'A,B,C,D,E,F,G,H,I,J,K' && st.writes === w0, J(st));
    check(file, 'November CSV: filename ..._2026-11.csv, 30 days × 26 = 780 rows, count=2 (N1 + N3 ext_am; N2 cancelled, N4 other garden excluded)', dl2.suggestedFilename() === '預かり表_' + SHORT[g] + '_2026-11.csv' && csv2.n === 780 && ret2 && ret2.count === 2, J({ name: dl2.suggestedFilename(), n: csv2.n, count: ret2 && ret2.count }));
    const r2 = (k) => (csv2.rows[k] || {}).v;
    check(file, '11/20 金 10:00-10:30 → 1歳1 (N1 17 months), 07:00-07:30 → 5歳〜1 合計1 自園1 (ext_am N3: roster 2021-01 = 70 months → 5歳〜), daily 延べ2 最大同時1', J(r2('2026-11-20 10:00-10:30')) === '[0,1,0,0,0,0,1,0,0]' && csv2.rows['2026-11-20 10:00-10:30'].wd === '金' && J(r2('2026-11-20 07:00-07:30')) === '[0,0,0,0,0,1,1,0,1]' && csv2.daily['2026-11-20'].nobe === 2 && csv2.daily['2026-11-20'].peak === 1, J({ a: r2('2026-11-20 10:00-10:30'), b: r2('2026-11-20 07:00-07:30'), d: csv2.daily['2026-11-20'] }));
    check(file, 'November 園児別: 2 rows (さ 5歳10ヶ月 自園早朝 07:00-08:30, け 1歳5ヶ月 一般 10:00-11:00)', J(csv2.kids) === J([['2026-11-20', '金', 'さ', '5歳10ヶ月', '自園早朝', '07:00', '08:30'], ['2026-11-20', '金', 'け', '1歳5ヶ月', '一般', '10:00', '11:00']]), J(csv2.kids));
    const [dl3] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfMonthCsvDownload())]);
    st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, fetches: window.__sfArchiveFetchCount || 0 }));
    check(file, 'November again: cached (still 1 getDocs), file produced', st.getDocs === 1 && st.fetches === 1 && dl3.suggestedFilename().endsWith('_2026-11.csv'), J(st));

    // ---- 10月（窓外・読み込み失敗）：案内だけ・ダウンロードなし → 復旧後は読める ----
    await page.evaluate(() => { calShiftMonth(-1); window.__cloudFail = true; });
    let dlFail = false;
    const once = () => { dlFail = true; };
    page.once('download', once);
    const retF = await page.evaluate(() => sfMonthCsvDownload());
    await tick(page, 100);
    page.off('download', once);
    st = await page.evaluate(() => ({ alerts: window.__alerts.slice(), state: SF_ARCHIVE_STATE['2026-10'], getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, btn: document.getElementById('calMonthCsvBtn').textContent.trim(), dis: document.getElementById('calMonthCsvBtn').disabled }));
    check(file, 'October fetch fails: alert 読み込めませんでした, no download, null return, state error, button restored', retF === null && !dlFail && st.alerts.length === 1 && /読み込めませんでした/.test(st.alerts[0]) && st.state === 'error' && st.getDocs === 2 && st.btn === 'この月の預かり表 CSV' && !st.dis, J(st));
    await page.evaluate(() => { window.__cloudFail = false; });
    const [dl4, ret4] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfMonthCsvDownload())]);
    st = await page.evaluate(() => ({ state: SF_ARCHIVE_STATE['2026-10'], getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length }));
    const csv4 = parseCsv(fs.readFileSync(await dl4.path(), 'utf8'));
    check(file, 'October retry after recovery: one more getDocs, loaded, empty-month CSV (count 0, 31×26 rows, 園児別 header only)', st.state === 'loaded' && st.getDocs === 3 && ret4 && ret4.count === 0 && dl4.suggestedFilename().endsWith('_2026-10.csv') && csv4.n === 806 && csv4.khead === KHEAD && csv4.kids.length === 0, J({ st, count: ret4 && ret4.count, kids: csv4.kids.length }));

    // ---- 盤面は従来どおり（CSV が盤面に影響しない） ----
    const after = await page.evaluate(() => { closeCalendar(); return { date: boardDateStr(), band: document.getElementById('sfArchiveBand').style.display, mode: sfArchiveMode(), writes: window.__fs.writes.length }; });
    check(file, 'board untouched: still today, no archive band, live mode, zero writes in total', after.date === '2026-12-15' && after.band === 'none' && after.mode === 'live' && after.writes === w0, J(after));
    check(file, 'no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
