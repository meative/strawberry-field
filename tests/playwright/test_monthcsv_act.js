// SF-MONTHCSV-ACT-20261215（timely）：日報の「この月の預かり表（実績）CSV」。
// 3日分の来園記録を種まき → 該当セルが合う／内部生（早朝・延長）が年齢列・合計・うち自園に入り うちサロン経由には入らない／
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
const HEAD = '日付,曜日,時間帯,0歳,1歳,2歳,3歳〜,合計,うちサロン経由,うち自園（早朝/延長）';

let fails = 0;
function check(name, ok, extra) {
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (!ok && extra !== undefined ? '  [' + String(extra).slice(0, 400) + ']' : ''));
  if (!ok) fails++;
}
const J = (x) => JSON.stringify(x);

const cust = (id, y, m) => ({ id, childName: 'C' + id, childKana: '', parentName: 'P', branch: BRANCH, birthY: y, birthM: m, birthD: 1, phone: '', createdAt: '2026-01-01T00:00:00.000Z' });
const CUSTOMERS = [cust('C1', 2026, 6), cust('C2', 2025, 3), cust('C3', 2024, 12), cust('C4', 2022, 1), cust('C5', 2025, 12)];
const vis = (id, o) => Object.assign({ id, customerId: null, studentId: null, className: '', branch: BRANCH, createdAt: '2026-12-01T00:00:00.000Z', visitDate: '2026-12-03',
  visitStart: '09:00', visitEnd: '', usageType: 'temporary', items: [], agreed: true, paymentStatus: 'paid', updatedAt: '2026-12-01T00:00:00.000Z' }, o);
const VISITS = [
  // 12/3：A 一般 C1（2026-06 生 → 6ヶ月 = 0歳）9:00〜11:00、B WOODSTOCK C2（2025-03 生 → 21ヶ月 = 1歳）10:00〜10:45
  vis('V_A', { customerId: 'C1', childName: 'あ', visitStart: '09:00', actualEnd: '11:00', totalAmount: 2000 }),
  vis('V_B', { customerId: 'C2', childName: 'い', salon: 'woodstock', visitStart: '10:00', actualEnd: '10:45', totalAmount: 0 }),
  // 12/5：V_del 削除済み（墓石）、E JANIS（割引から判定・salon 無し）C4（3歳〜）13:00〜14:00、F 一般 C3（2024-12 → 24ヶ月 = 2歳）13:30〜15:00、
  //       D 延長（内部生・名簿 2022-04 → 3歳〜）19:00〜19:30 会計済み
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
  // 11月（過去月）：N1 一般 C2（2025-06 → 17ヶ月 = 1歳）11/20 10:00〜11:00
  vis('V_N1', { customerId: 'C2', childName: 'け', visitDate: '2026-11-20', visitStart: '10:00', actualEnd: '11:00', totalAmount: 1000 }),
];
const TOMBS = [{ id: 'V_del', kind: 'visits', deletedAt: '2026-12-06T00:00:00.000Z', by: 'test' }];
const ROSTER = [{ name: 'さい', birthY: 2024, birthM: 6, monthlyAm: false, monthlyPm: false }, { name: 'え', birthY: 2022, birthM: 4, monthlyAm: false, monthlyPm: false }];

function parseCsv(text) {
  const bom = text.charCodeAt(0) === 0xFEFF;
  const body = bom ? text.slice(1) : text;
  const crlf = /\r\n/.test(body) && !/[^\r]\n/.test(body);
  const lines = body.split('\r\n');
  const head = lines[0];
  const rows = {}, daily = {};
  let i = 1;
  for (; i < lines.length && lines[i] !== ''; i++) { const c = lines[i].split(','); rows[c[0] + ' ' + c[2]] = { wd: c[1], v: c.slice(3).map(Number) }; }
  const blank = lines[i] === '', title = lines[i + 1], dhead = lines[i + 2];
  let j = i + 3;
  for (; j < lines.length && lines[j] !== ''; j++) { const c = lines[j].split(','); daily[c[0]] = { wd: c[1], nobe: Number(c[2]), peak: Number(c[3]) }; }
  const notes = lines.slice(j + 1).filter(Boolean);
  return { bom, crlf, head, rows, n: i - 1, blank, title, dhead, daily, notes, trailingCrlf: body.endsWith('\r\n') };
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
  const w0 = await page.evaluate(() => window.__fs.writes.length);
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
  check('[3] 同期後：visits 12件のうち墓石の V_del は掃除済み（11件）。同期で起きた書き込みは墓石の削除し直し・端末台帳・名簿発行だけ（CSV 以前）', sw.ready && sw.n === 11 && !sw.del && sw.tomb && sw.writes.every(w => /^delete:sf_visits\/V_del$|^set:sf_devices\/|^set:sf_roster\/all$/.test(w)), J(sw));
  const w1 = await page.evaluate(() => window.__fs.writes.length);   // ここから先（CSV）は書き込みゼロのはず

  // ---- 12月・月寒：ダウンロード ----
  const [dl, ret] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => sfActCsvDownload())]);
  const text = fs.readFileSync(await dl.path(), 'utf8');
  const csv = parseCsv(text);
  check('[4] ファイル名 預かり表_実績_月寒_2026-12.csv・BOM・CRLF・見出し10列（SF-MONTHCSV2 と同じ）', dl.suggestedFilename() === '預かり表_実績_月寒_2026-12.csv' && csv.bom && csv.crlf && csv.trailingCrlf && csv.head === HEAD, J({ name: dl.suggestedFilename(), bom: csv.bom, crlf: csv.crlf, head: csv.head }));
  check('[5] 戻り値＝ファイル。count=8（A,B,E,F,D,G,I,T；V_del 墓石・V_H 他園・V_S 時刻なし は除く）・お迎え未記録 2', ret && ret.name === dl.suggestedFilename() && ret.text === text.replace(/^﻿/, '') && ret.count === 8 && ret.noEnd === 2, J({ count: ret && ret.count, noEnd: ret && ret.noEnd }));
  check('[6] 行数 31日×26枠=806・最初 12/1 火 07:00-07:30・最後 12/31 木 19:30-20:00', csv.n === 806 && csv.rows['2026-12-01 07:00-07:30'].wd === '火' && csv.rows['2026-12-31 19:30-20:00'].wd === '木', J({ n: csv.n }));
  const r = (k) => (csv.rows[k] || {}).v;
  check('[7] 12/3 09:00-09:30 → 0歳1 合計1（A）', J(r('2026-12-03 09:00-09:30')) === '[1,0,0,0,1,0,0]', J(r('2026-12-03 09:00-09:30')));
  check('[8] 12/3 10:00-10:30 → 0歳1 1歳1 合計2 うちサロン1（A＋B WOODSTOCK）', J(r('2026-12-03 10:00-10:30')) === '[1,1,0,0,2,1,0]', J(r('2026-12-03 10:00-10:30')));
  check('[9] 12/3 10:30-11:00 → 2（B は 10:45 まで＝一部でもかかれば1人）、11:00-11:30 → 0（A は 11:00 ちょうど）', J(r('2026-12-03 10:30-11:00')) === '[1,1,0,0,2,1,0]' && J(r('2026-12-03 11:00-11:30')) === '[0,0,0,0,0,0,0]', J([r('2026-12-03 10:30-11:00'), r('2026-12-03 11:00-11:30')]));
  check('[10] 12/5 09:00-09:30 → 0（墓石の V_del は除外）', J(r('2026-12-05 09:00-09:30')) === '[0,0,0,0,0,0,0]', J(r('2026-12-05 09:00-09:30')));
  check('[11] 12/5 13:00-13:30 → 3歳〜1 合計1 うちサロン1（E：salon 無し・割引 JANIS → sfZoneKey が janis）', J(r('2026-12-05 13:00-13:30')) === '[0,0,0,1,1,1,0]', J(r('2026-12-05 13:00-13:30')));
  check('[12] 12/5 13:30-14:00 → 2歳1 3歳〜1 合計2 うちサロン1（E＋F：F は 2024-12 生 → 12/5 時点 24ヶ月 = 2歳）', J(r('2026-12-05 13:30-14:00')) === '[0,0,1,1,2,1,0]', J(r('2026-12-05 13:30-14:00')));
  check('[13] 12/5 19:00-19:30 → 3歳〜1 合計1 うち自園1（延長 D：名簿 2022-04 → 56ヶ月）、19:30-20:00 → 0（お迎え 19:30）', J(r('2026-12-05 19:00-19:30')) === '[0,0,0,1,1,0,1]' && J(r('2026-12-05 19:30-20:00')) === '[0,0,0,0,0,0,0]', J([r('2026-12-05 19:00-19:30'), r('2026-12-05 19:30-20:00')]));
  check('[14] 12/10 07:30-08:00 → 2歳1 合計1 うち自園1（早朝 I：会計待ち・未記録 → 早朝の終わり 08:00 まで）、08:00-08:30 → 0', J(r('2026-12-10 07:30-08:00')) === '[0,0,1,0,1,0,1]' && J(r('2026-12-10 08:00-08:30')) === '[0,0,0,0,0,0,0]', J([r('2026-12-10 07:30-08:00'), r('2026-12-10 08:00-08:30')]));
  check('[15] 12/10 10:00-10:30 → 1歳1 合計1（G：2025-12 生 → 12ヶ月 = 1歳。他園 H・時刻なし S は出ない）、19:30-20:00 → まだ 1（お迎え未記録 → 20:00 まで）', J(r('2026-12-10 10:00-10:30')) === '[0,1,0,0,1,0,0]' && J(r('2026-12-10 19:30-20:00')) === '[0,1,0,0,1,0,0]', J([r('2026-12-10 10:00-10:30'), r('2026-12-10 19:30-20:00')]));
  check('[16] 12/10 15:00-15:30 → 0歳1（T 見学会）＋1歳1（G） 合計2 うちサロン0 うち自園0（見学会はどちらの「うち」にも入らない）', J(r('2026-12-10 15:00-15:30')) === '[1,1,0,0,2,0,0]', J(r('2026-12-10 15:00-15:30')));
  check('[17] 12/10 09:30-10:00 → 0（G は 10:00 から・I は 08:00 まで）', J(r('2026-12-10 09:30-10:00')) === '[0,0,0,0,0,0,0]', J(r('2026-12-10 09:30-10:00')));
  check('[18] 日別合計：空行・「日別合計」・見出し・31行。12/3 木 2/2、12/5 土 3/2、12/10 木 3/2（G＋T 15:00〜16:00 が重なる）、12/1 火 0/0', csv.blank && csv.title === '日別合計' && csv.dhead === '日付,曜日,延べ人数,最大同時人数' && Object.keys(csv.daily).length === 31
    && J([csv.daily['2026-12-03'], csv.daily['2026-12-05'], csv.daily['2026-12-10'], csv.daily['2026-12-01']]) === J([{ wd: '木', nobe: 2, peak: 2 }, { wd: '土', nobe: 3, peak: 2 }, { wd: '木', nobe: 3, peak: 2 }, { wd: '火', nobe: 0, peak: 0 }]), J([csv.daily['2026-12-03'], csv.daily['2026-12-05'], csv.daily['2026-12-10'], csv.daily['2026-12-01']]));
  check('[19] 備考：「お迎え未記録 2 件」（G・I）と「受付時刻なし 1 件」（S）', csv.notes[0] === '備考' && /^お迎え未記録 2 件/.test(csv.notes[1] || '') && /^受付時刻なし 1 件/.test(csv.notes[2] || ''), J(csv.notes));
  const consistent = Object.values(csv.rows).every(x => x.v.length === 7 && x.v[4] >= x.v[0] + x.v[1] + x.v[2] + x.v[3] && x.v[5] + x.v[6] <= x.v[4]);
  check('[20] 全行：7列・合計 >= 年齢列の和・うちサロン＋うち自園 <= 合計', consistent);
  let st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, writes: window.__fs.writes.length, toast: window.__toasts[window.__toasts.length - 1] }));
  check('[21] getDocs なし・書き込みなし・完了の案内（件数とお迎え未記録）', st.getDocs === 0 && st.writes === w1 && /✓ 預かり表_実績_月寒_2026-12\.csv/.test(st.toast) && /来園記録 8 件・お迎え未記録 2 件/.test(st.toast), J(st));

  // ---- 11月（過去月）：visits は全件購読なので getDocs なしで出る ----
  const [dl2, ret2] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => { document.getElementById('actCsvMonth').value = '2026-11'; return sfActCsvDownload(); })]);
  const csv2 = parseCsv(fs.readFileSync(await dl2.path(), 'utf8'));
  st = await page.evaluate(() => ({ getDocs: window.__fs.calls.filter(c => c[0] === 'getDocs').length, writes: window.__fs.writes.length }));
  check('[22] 11月：ファイル名 _2026-11.csv・780行・count=1（N1）・11/20 金 10:00-10:30 → 1歳1（2025-06 生 → 17ヶ月）・getDocs なし', dl2.suggestedFilename() === '預かり表_実績_月寒_2026-11.csv' && csv2.n === 780 && ret2 && ret2.count === 1 && ret2.noEnd === 0 && J((csv2.rows['2026-11-20 10:00-10:30'] || {}).v) === '[0,1,0,0,1,0,0]' && csv2.rows['2026-11-20 10:00-10:30'].wd === '金' && csv2.daily['2026-11-20'].nobe === 1 && st.getDocs === 0 && st.writes === w1, J({ name: dl2.suggestedFilename(), n: csv2.n, count: ret2 && ret2.count, cell: (csv2.rows['2026-11-20 10:00-10:30'] || {}).v, st }));
  check('[23] 11月の備考：お迎え未記録 0 件・受付時刻なしの行は出ない', /^お迎え未記録 0 件/.test(csv2.notes[1] || '') && csv2.notes.length === 2, J(csv2.notes));

  // ---- 園を白石園に切り替え：H だけ出る ----
  const [dl3, ret3] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => { document.getElementById('actCsvBranch').value = '白石園'; document.getElementById('actCsvMonth').value = '2026-12'; return sfActCsvDownload(); })]);
  const csv3 = parseCsv(fs.readFileSync(await dl3.path(), 'utf8'));
  check('[24] 白石園：ファイル名 預かり表_実績_白石_2026-12.csv・count=1（H）・12/10 10:00-10:30 → 0歳1', dl3.suggestedFilename() === '預かり表_実績_白石_2026-12.csv' && ret3 && ret3.count === 1 && J((csv3.rows['2026-12-10 10:00-10:30'] || {}).v) === '[1,0,0,0,1,0,0]', J({ name: dl3.suggestedFilename(), count: ret3 && ret3.count }));

  // ---- 月を空にして押すと、初期値（日報の日付の月）が入り直して作られる（欄が空のまま作ることはない） ----
  const [dl4, r4] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.evaluate(() => { document.getElementById('actCsvMonth').value = ''; const r = sfActCsvDownload(); return { r: r && r.name, mon: document.getElementById('actCsvMonth').value }; })]);
  check('[25] 月を空にして押す：日報の日付の月（2026-12）が入り直して白石園の 12月が出る', r4.mon === '2026-12' && r4.r === '預かり表_実績_白石_2026-12.csv' && dl4.suggestedFilename() === r4.r, J(r4));

  // ---- 既存の日報は従来どおり（会計済みのみ・墓石除外） ----
  const daily = await page.evaluate(() => { document.getElementById('reportDate').value = '2026-12-03'; renderDailyReport(); return document.getElementById('dailyReportBody').textContent; });
  check('[26] 日報 12/3 は従来どおり描ける（あ・い が出る）', /あ/.test(daily) && /い/.test(daily), daily.slice(0, 120));
  st = await page.evaluate(() => ({ writes: window.__fs.writes.length }));
  check('[27] CSV を作ってから最後まで Firestore への書き込みゼロ', st.writes === w1, J(st));
  check('[28] JS エラー 0', errors.length === 0, errors.join(' | '));

  await ctx.close();
  await browser.close();
  console.log(fails ? '\n' + fails + ' FAIL' : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
