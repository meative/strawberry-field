// SF-MONTHCSV-20261215 : board 5本。カレンダーの「この月の預かり表 CSV」。
// 3日分の予約を種まき → CSV の該当セルが合う／キャンセル・早朝延長・他園が除外される／
// 年齢はその日の実年齢（生年月あり）・保存 age/months（生年月なし）／枠に一部でもかかれば1人／
// 日別合計（延べ・最大同時）／BOM・CRLF・ファイル名／窓外の月は getDocs 1回だけ（2回目はキャッシュ）／
// 読み込み失敗は案内だけ／Firestore への書き込みゼロ／JS エラー 0。
const path = require('path');
const fs = require('fs');
const os = require('os');
const { chromium } = require('playwright');
const { installStubs } = require('./stubs');

const APPS = path.resolve(process.env.SF_APPS || path.join(__dirname, '..', '..', 'apps'));
const FILES = ['board.html', 'board_sp_tsukisamu.html', 'board_sp_shiraishi.html', 'board_sp_factory.html', 'board_sp_shiseikan.html'];
const NOW = '2026-12-15T10:00:00+09:00';   // 窓 = 2026-12-01
const SHORT = { tsukisamu: '月寒', shiraishi: '白石', factory: 'サッポロファクトリー', shiseikan: '資生館' };

let fails = 0;
function check(file, name, ok, extra) {
  console.log((ok ? '  PASS ' : '  FAIL ') + file + ' : ' + name + (!ok && extra ? '  [' + extra + ']' : ''));
  if (!ok) fails++;
}
const tick = (page, ms) => page.waitForTimeout(ms || 30);

function seed(g) {
  const other = (g === 'tsukisamu') ? 'shiraishi' : 'tsukisamu';
  const base = { fromBoard: true, provisional: false, kana: '' };
  // 窓内（12月）：写しに流す
  const live = [
    // 12/3：A 0歳（2026-06 生 → 6ヶ月）9:00-11:00 temp、B 1歳（2025-03 生 → 21ヶ月）10:00-10:45 woodstock
    { ...base, id: 'A', gardenId: g, salon: 'temp',      name: 'あ', date: '2026-12-03', start: '09:00', end: '11:00', birthY: 2026, birthM: 6, age: '0', months: 6 },
    { ...base, id: 'B', gardenId: g, salon: 'woodstock', name: 'い', date: '2026-12-03', start: '10:00', end: '10:45', birthY: 2025, birthM: 3, age: '1', months: 9 },
    // 12/5：C キャンセル、D 延長（ext_pm）、E 3歳〜（生年月なし・保存 age '3'）janis 13:00-14:00、F 2歳（2024-12 生 → 24ヶ月）temp 13:30-15:00
    { ...base, id: 'C', gardenId: g, salon: 'temp',      name: 'う', date: '2026-12-05', start: '09:00', end: '12:00', birthY: 2026, birthM: 1, cancelled: true, cancelledAt: 1 },
    { ...base, id: 'D', gardenId: g, salon: 'ext_pm',    name: 'え', date: '2026-12-05', start: '16:30', end: '19:30', affiliation: 'youchisha', age: '3' },
    { ...base, id: 'E', gardenId: g, salon: 'janis',     name: 'お', date: '2026-12-05', start: '13:00', end: '14:00', age: '3', months: null },
    { ...base, id: 'F', gardenId: g, salon: 'temp',      name: 'か', date: '2026-12-05', start: '13:30', end: '15:00', birthY: 2024, birthM: 12, age: '1', months: 11 },
    // 12/10：G 生年月 2025-12 → 12/10 時点で 12ヶ月 = 1歳（保存は 0歳11ヶ月のまま）temp 10:00-10:30、H 他園
    { ...base, id: 'G', gardenId: g, salon: 'temp',      name: 'き', date: '2026-12-10', start: '10:00', end: '10:30', birthY: 2025, birthM: 12, age: '0', months: 11 },
    { ...base, id: 'H', gardenId: other, salon: 'temp',  name: 'く', date: '2026-12-10', start: '10:00', end: '11:00', birthY: 2025, birthM: 1 },
  ];
  // 窓外（11月）：getDocs でだけ届く
  const nov = [
    { ...base, id: 'N1', gardenId: g, salon: 'temp',    name: 'け', date: '2026-11-20', start: '10:00', end: '11:00', birthY: 2025, birthM: 6 },   // 17ヶ月 → 1歳
    { ...base, id: 'N2', gardenId: g, salon: 'temp',    name: 'こ', date: '2026-11-20', start: '10:00', end: '11:00', birthY: 2025, birthM: 6, cancelled: true, cancelledAt: 1 },
    { ...base, id: 'N3', gardenId: g, salon: 'ext_am',  name: 'さ', date: '2026-11-20', start: '07:00', end: '08:30', affiliation: 'youchisha', age: '3' },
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
  await page.evaluate((s) => { window.__cloud = { sf_bookings: s.cloud }; window.__alerts = []; window.sfAlert = (m) => { window.__alerts.push(m); return Promise.resolve(); }; window.sfConfirm = () => Promise.resolve(true); }, s);
  await page.evaluate((rows) => window.__emit('sf_bookings', rows, false), s.live);
  await tick(page);
  return { ctx, page, errors, g, s };
}

// CSV 文字列 → { head, rows: {date, wd, slot -> [0,1,2,3,total,salon]}, daily: {date -> [wd, nobe, peak]} }
function parseCsv(text) {
  const bom = text.charCodeAt(0) === 0xFEFF;
  const body = bom ? text.slice(1) : text;
  const crlf = /\r\n/.test(body) && !/[^\r]\n/.test(body);
  const lines = body.split('\r\n');
  const head = lines[0];
  const rows = {}, daily = {};
  let i = 1;
  for (; i < lines.length && lines[i] !== ''; i++) {
    const c = lines[i].split(',');
    rows[c[0] + ' ' + c[2]] = { wd: c[1], v: c.slice(3).map(Number) };
  }
  const blank = lines[i] === '';
  const title = lines[i + 1], dhead = lines[i + 2];
  for (let j = i + 3; j < lines.length; j++) {
    if (!lines[j]) continue;
    const c = lines[j].split(',');
    daily[c[0]] = { wd: c[1], nobe: Number(c[2]), peak: Number(c[3]) };
  }
  return { bom, crlf, head, rows, n: i - 1, blank, title, dhead, daily, trailingCrlf: body.endsWith('\r\n') };
}

(async () => {
  const browser = await chromium.launch();
  for (const file of FILES) {
    const { ctx, page, errors, g } = await boot(browser, file, APPS);
    const w0 = await page.evaluate(() => window.__fs.writes.length);

    // ---- 配線：カレンダーにボタンがある・押すと download が起きる ----
    const wiring = await page.evaluate(() => { toggleCalendar(); const b = document.getElementById('calMonthCsvBtn'); return { has: !!b, text: b && b.textContent.trim(), inBox: !!(b && b.closest('.cal-box')), title: document.getElementById('calTitle').textContent, disabled: b && b.disabled }; });
    check(file, 'calendar has the CSV button (この月の預かり表 CSV) inside .cal-box, December shown', wiring.has && wiring.text === 'この月の預かり表 CSV' && wiring.inBox && /12月/.test(wiring.title) && !wiring.disabled, JSON.stringify(wiring));

    // ---- 12月（窓内）：ボタンを押す → ダウンロード（getDocs なし） ----
    const [dl, ret] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }),
      page.evaluate(() => sfMonthCsvDownload()),
    ]);
    const dlPath = await dl.path();
    const text = fs.readFileSync(dlPath, 'utf8');
    const csv = parseCsv(text);
    const expName = '預かり表_' + SHORT[g] + '_2026-12.csv';
    check(file, 'download: filename 預かり表_<園>_2026-12.csv, BOM, CRLF, header 9 columns', dl.suggestedFilename() === expName && csv.bom && csv.crlf && csv.trailingCrlf && csv.head === '日付,曜日,時間帯,0歳,1歳,2歳,3歳〜,合計,うちサロン経由', JSON.stringify({ name: dl.suggestedFilename(), exp: expName, bom: csv.bom, crlf: csv.crlf, head: csv.head }));
    check(file, 'return value matches the file (name, text) and count=5 (A,B,E,F,G; C cancelled, D ext_pm, H other garden)', ret && ret.name === expName && ret.text === text.replace(/^﻿/, '') && ret.count === 5, JSON.stringify({ name: ret && ret.name, count: ret && ret.count, same: ret && ret.text === text.replace(/^﻿/, '') }));
    check(file, 'rows: 31 days × 26 slots (07:00-20:00 / 30min) = 806 rows, first 2026-12-01 07:00-07:30 (火), last 2026-12-31 19:30-20:00', csv.n === 806 && csv.rows['2026-12-01 07:00-07:30'] && csv.rows['2026-12-01 07:00-07:30'].wd === '火' && csv.rows['2026-12-31 19:30-20:00'] && csv.rows['2026-12-31 19:30-20:00'].wd === '木', JSON.stringify({ n: csv.n, first: csv.rows['2026-12-01 07:00-07:30'], last: csv.rows['2026-12-31 19:30-20:00'] }));
    const r = (k) => (csv.rows[k] || {}).v;
    // 12/3：A（0歳 9:00-11:00 temp）・B（1歳 10:00-10:45 woodstock）
    check(file, '12/3 09:00-09:30 → 0歳1 合計1 サロン0 (A only)', JSON.stringify(r('2026-12-03 09:00-09:30')) === '[1,0,0,0,1,0]', JSON.stringify(r('2026-12-03 09:00-09:30')));
    check(file, '12/3 10:00-10:30 → 0歳1 1歳1 合計2 サロン1 (A+B, B is woodstock)', JSON.stringify(r('2026-12-03 10:00-10:30')) === '[1,1,0,0,2,1]', JSON.stringify(r('2026-12-03 10:00-10:30')));
    check(file, '12/3 10:30-11:00 → still 2 (B ends 10:45: partial overlap counts)', JSON.stringify(r('2026-12-03 10:30-11:00')) === '[1,1,0,0,2,1]', JSON.stringify(r('2026-12-03 10:30-11:00')));
    check(file, '12/3 11:00-11:30 → 0 (A ends 11:00 exactly: no overlap)', JSON.stringify(r('2026-12-03 11:00-11:30')) === '[0,0,0,0,0,0]', JSON.stringify(r('2026-12-03 11:00-11:30')));
    check(file, '12/3 08:30-09:00 → 0 (before A starts)', JSON.stringify(r('2026-12-03 08:30-09:00')) === '[0,0,0,0,0,0]', JSON.stringify(r('2026-12-03 08:30-09:00')));
    // 12/5：C キャンセル・D ext_pm は除外。E 3歳〜 janis 13:00-14:00、F 2歳 temp 13:30-15:00
    check(file, '12/5 09:00-09:30 → 0 (cancelled C excluded)', JSON.stringify(r('2026-12-05 09:00-09:30')) === '[0,0,0,0,0,0]', JSON.stringify(r('2026-12-05 09:00-09:30')));
    check(file, '12/5 17:00-17:30 → 0 (ext_pm D excluded)', JSON.stringify(r('2026-12-05 17:00-17:30')) === '[0,0,0,0,0,0]', JSON.stringify(r('2026-12-05 17:00-17:30')));
    check(file, '12/5 13:00-13:30 → 3歳〜1 合計1 サロン1 (E janis, stored age 3 without birth)', JSON.stringify(r('2026-12-05 13:00-13:30')) === '[0,0,0,1,1,1]', JSON.stringify(r('2026-12-05 13:00-13:30')));
    check(file, '12/5 13:30-14:00 → 2歳1 3歳〜1 合計2 サロン1 (E+F; F born 2024-12 = 24 months on that day = 2歳)', JSON.stringify(r('2026-12-05 13:30-14:00')) === '[0,0,1,1,2,1]', JSON.stringify(r('2026-12-05 13:30-14:00')));
    check(file, '12/5 14:30-15:00 → 2歳1 合計1 サロン0 (F only)', JSON.stringify(r('2026-12-05 14:30-15:00')) === '[0,0,1,0,1,0]', JSON.stringify(r('2026-12-05 14:30-15:00')));
    // 12/10：G は保存 0歳11ヶ月だが 12/10 時点 12ヶ月 → 1歳。H 他園は除外
    check(file, '12/10 10:00-10:30 → 1歳1 合計1 (G real age on that day = 12 months, stored age 0 ignored; other-garden H excluded)', JSON.stringify(r('2026-12-10 10:00-10:30')) === '[0,1,0,0,1,0]', JSON.stringify(r('2026-12-10 10:00-10:30')));
    check(file, '12/10 10:30-11:00 → 0 (G ended 10:30, H other garden)', JSON.stringify(r('2026-12-10 10:30-11:00')) === '[0,0,0,0,0,0]', JSON.stringify(r('2026-12-10 10:30-11:00')));
    // 日別合計
    check(file, 'daily block: blank line, title 日別合計, header 日付,曜日,延べ人数,最大同時人数, 31 rows', csv.blank && csv.title === '日別合計' && csv.dhead === '日付,曜日,延べ人数,最大同時人数' && Object.keys(csv.daily).length === 31, JSON.stringify({ blank: csv.blank, title: csv.title, dhead: csv.dhead, n: Object.keys(csv.daily).length }));
    check(file, 'daily 12/3 木: 延べ2 最大同時2 / 12/5 土: 延べ2 最大同時2 / 12/10 木: 延べ1 最大同時1 / 12/1 火: 0 0', JSON.stringify([csv.daily['2026-12-03'], csv.daily['2026-12-05'], csv.daily['2026-12-10'], csv.daily['2026-12-01']]) === JSON.stringify([{ wd: '木', nobe: 2, peak: 2 }, { wd: '土', nobe: 2, peak: 2 }, { wd: '木', nobe: 1, peak: 1 }, { wd: '火', nobe: 0, peak: 0 }]), JSON.stringify([csv.daily['2026-12-03'], csv.daily['2026-12-05'], csv.daily['2026-12-10'], csv.daily['2026-12-01']]));
    // 合計の整合：全行で 合計 == 年齢列の和（年齢不明なし）、サロン <= 合計
    const consistent = Object.values(csv.rows).every(x => x.v[4] === x.v[0] + x.v[1] + x.v[2] + x.v[3] && x.v[5] <= x.v[4]);
    check(file, 'every row: 合計 == sum of age columns and うちサロン経由 <= 合計', consistent);
    let st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, writes: window.__fs.writes.length, btn: document.getElementById('calMonthCsvBtn').textContent.trim(), dis: document.getElementById('calMonthCsvBtn').disabled, alerts: window.__alerts.length }));
    check(file, 'December (window): no getDocs, no writes, button restored, no alert', st.getDocs === 0 && st.writes === w0 && st.btn === 'この月の預かり表 CSV' && !st.dis && st.alerts === 0, JSON.stringify(st));

    // ---- 11月（窓外）：getDocs 1回（date 範囲）→ CSV。もう一度押しても増えない ----
    await page.evaluate(() => { calShiftMonth(-1); });
    const [dl2, ret2] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfMonthCsvDownload())]);
    const csv2 = parseCsv(fs.readFileSync(await dl2.path(), 'utf8'));
    st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').map(c => c[2]), fetches: window.__sfArchiveFetchCount || 0, mirror: SF_MIRROR.map(r => r.id).sort().join(), arch: Object.keys(SF_ARCHIVE).join(), state: SF_ARCHIVE_STATE['2026-11'], writes: window.__fs.writes.length }));
    check(file, 'November (outside window): exactly one getDocs on date range 2026-11-01..31, archive cached, SF_MIRROR unchanged, no writes', st.getDocs.length === 1 && st.getDocs[0] === 'date>=2026-11-01&date<=2026-11-31' && st.fetches === 1 && st.state === 'loaded' && st.arch === '2026-11' && st.mirror === 'A,B,C,D,E,F,G,H' && st.writes === w0, JSON.stringify(st));
    check(file, 'November CSV: filename ..._2026-11.csv, 30 days × 26 = 780 rows, count=1 (N1 only; N2 cancelled, N3 ext_am, N4 other garden excluded)', dl2.suggestedFilename() === '預かり表_' + SHORT[g] + '_2026-11.csv' && csv2.n === 780 && ret2 && ret2.count === 1, JSON.stringify({ name: dl2.suggestedFilename(), n: csv2.n, count: ret2 && ret2.count }));
    const r2 = (k) => (csv2.rows[k] || {}).v;
    check(file, '11/20 金 10:00-10:30 → 1歳1 合計1 サロン0 (N1 born 2025-06 = 17 months → 1歳; N2/N3/N4 excluded), 07:00-07:30 → 0 (ext_am N3 excluded)', JSON.stringify(r2('2026-11-20 10:00-10:30')) === '[0,1,0,0,1,0]' && csv2.rows['2026-11-20 10:00-10:30'].wd === '金' && JSON.stringify(r2('2026-11-20 07:00-07:30')) === '[0,0,0,0,0,0]' && csv2.daily['2026-11-20'].nobe === 1 && csv2.daily['2026-11-20'].peak === 1, JSON.stringify({ a: r2('2026-11-20 10:00-10:30'), b: r2('2026-11-20 07:00-07:30'), d: csv2.daily['2026-11-20'] }));
    const [dl3] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfMonthCsvDownload())]);
    st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, fetches: window.__sfArchiveFetchCount || 0 }));
    check(file, 'November again: cached (still 1 getDocs), file produced', st.getDocs === 1 && st.fetches === 1 && dl3.suggestedFilename().endsWith('_2026-11.csv'), JSON.stringify(st));

    // ---- 10月（窓外・読み込み失敗）：案内だけ・ダウンロードなし → 復旧後は読める ----
    await page.evaluate(() => { calShiftMonth(-1); window.__cloudFail = true; });
    let dlFail = false;
    const once = () => { dlFail = true; };
    page.once('download', once);
    const retF = await page.evaluate(() => sfMonthCsvDownload());
    await tick(page, 100);
    page.off('download', once);
    st = await page.evaluate(() => ({ alerts: window.__alerts.slice(), state: SF_ARCHIVE_STATE['2026-10'], getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, btn: document.getElementById('calMonthCsvBtn').textContent.trim(), dis: document.getElementById('calMonthCsvBtn').disabled }));
    check(file, 'October fetch fails: alert 読み込めませんでした, no download, null return, state error, button restored', retF === null && !dlFail && st.alerts.length === 1 && /読み込めませんでした/.test(st.alerts[0]) && st.state === 'error' && st.getDocs === 2 && st.btn === 'この月の預かり表 CSV' && !st.dis, JSON.stringify(st));
    await page.evaluate(() => { window.__cloudFail = false; });
    const [dl4, ret4] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfMonthCsvDownload())]);
    st = await page.evaluate(() => ({ state: SF_ARCHIVE_STATE['2026-10'], getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length }));
    check(file, 'October retry after recovery: one more getDocs, loaded, empty-month CSV (count 0, 31×26 rows)', st.state === 'loaded' && st.getDocs === 3 && ret4 && ret4.count === 0 && dl4.suggestedFilename().endsWith('_2026-10.csv') && parseCsv(fs.readFileSync(await dl4.path(), 'utf8')).n === 806, JSON.stringify({ st, count: ret4 && ret4.count }));

    // ---- 窓内の表示・帯は従来どおり（CSV が盤面に影響しない） ----
    const after = await page.evaluate(() => { closeCalendar(); return { date: boardDateStr(), band: document.getElementById('sfArchiveBand').style.display, mode: sfArchiveMode(), writes: window.__fs.writes.length }; });
    check(file, 'board untouched: still today, no archive band, live mode, zero writes in total', after.date === '2026-12-15' && after.band === 'none' && after.mode === 'live' && after.writes === w0, JSON.stringify(after));
    check(file, 'no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
