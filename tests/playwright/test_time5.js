// SF-TIME5-20261202（board 5本＋salon 3本＋timely）
// 開始・終了時刻の選択を5分刻みに（11/19 の SF-TIME10 の延長）。
//  board … 開始5分刻み・終了時刻セレクト（#mEnd）・長さタブと連動・編集時に長さを丸めない・定員計算は分の重なり
//  salon … SLOT_MIN=5・終了時刻セレクト（#wantEnd）→ 長さセレクトに足して選ぶ・判定は5分単位・候補は10分おき
//  timely … 分セレクト（来園・終了予定・予約・実お迎え）と ± が5分・延長判定（19:05まで¥0／19:06以降¥700）は不変
// Firebase は stubs.js の偽物なので本番には触れない。
const path = require('path');
const { chromium } = require('playwright');
const { installStubs } = require('./stubs');

const APPS = path.resolve(process.env.SF_APPS || path.join(__dirname, '..', '..', 'apps'));
const BOARDS = [
  { file: 'board.html', garden: 'tsukisamu' },
  { file: 'board_sp_tsukisamu.html', garden: 'tsukisamu' },
  { file: 'board_sp_shiraishi.html', garden: 'shiraishi' },
  { file: 'board_sp_factory.html', garden: 'factory' },
  { file: 'board_sp_shiseikan.html', garden: 'shiseikan' },
];
const SALONS = [
  { file: 'salon.html', q: '?garden=tsukisamu', garden: 'tsukisamu' },
  { file: 'salon_sp_tsukisamu.html', q: '', garden: 'tsukisamu' },
  { file: 'salon_sp_shiraishi.html', q: '', garden: 'shiraishi' },
];
const NOW = '2026-12-02T10:08:00+09:00';
const TODAY = '2026-12-02';

let fails = 0;
function check(file, name, ok, extra) {
  console.log((ok ? '  PASS ' : '  FAIL ') + file + ' : ' + name + (extra !== undefined ? '  [' + String(extra).slice(0, 260) + ']' : ''));
  if (!ok) fails++;
}
async function openPage(browser, file, q, waitName) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  await installStubs(page);
  await page.clock.install({ time: new Date(NOW) });
  await page.goto('file://' + path.join(APPS, file) + (q || ''));
  await page.waitForFunction((n) => window.__fs && window.__fs.listeners.some(l => l.name === n), waitName, { timeout: 15000 });
  return { ctx, page, errors };
}
const bkWrites = (page) => page.evaluate(() => window.__fs.writes
  .filter(w => w.op === 'set' && w.path.indexOf('sf_bookings/') === 0).map(w => ({ id: w.path.split('/')[1], date: w.data.date, start: w.data.start, end: w.data.end })));
const modal = (page) => page.evaluate(() => ({
  start: document.getElementById('mStart').value, end: document.getElementById('mEnd').value, dur: getDuration(),
  tab: (document.querySelector('#mDurTabs .dur-tab.active') || { dataset: {} }).dataset.dur || '',
  prev: document.getElementById('endPreview').textContent }));

(async () => {
  const browser = await chromium.launch();

  // ================= board =================
  for (const t of BOARDS) {
    console.log('== ' + t.file);
    const mk = (id, name, age, start, end, salon) => ({ id, gardenId: t.garden, salon: salon || 'temp', name, age, months: 6, birthY: 2024, birthM: 5, start, end, date: TODAY, fromBoard: true });
    const seed = [mk('q45', 'テスト 四五', '2', '16:30', '17:15'), mk('a1', 'テスト 甲', '1', '10:05', '11:35'), mk('a2', 'テスト 乙', '1', '11:35', '12:40')];
    const { ctx, page, errors } = await openPage(browser, t.file, '', 'sf_bookings');
    await page.evaluate((rows) => window.__emit('sf_bookings', rows, false), seed);
    await page.evaluate(() => { window.__fs.writes.length = 0; openModal(); });
    let v = await page.evaluate(() => ({ s: Array.from(document.getElementById('mStart').options).map(o => o.value), e: Array.from(document.getElementById('mEnd').options).map(o => o.value) }));
    check(t.file, '[B1] 開始は 07:00〜19:55 の5分刻み（156件）', v.s.length === 156 && v.s[0] === '07:00' && v.s[1] === '07:05' && v.s[155] === '19:55' && v.s.every(x => Number(x.slice(3)) % 5 === 0), v.s.length + ' ' + v.s.slice(0, 3));
    let m = await modal(page);
    check(t.file, '[B2] 終了セレクトは開始の5分後〜20:00・初期は開始＋1時間半（タブ 90 が選択）', v.e[0] === '10:05' && v.e[v.e.length - 1] === '20:00' && m.start === '10:00' && m.end === '11:30' && m.dur === 90 && m.tab === '90', JSON.stringify(m));

    await page.evaluate(() => { const E = document.getElementById('mEnd'); E.value = '11:05'; E.dispatchEvent(new Event('change')); });
    m = await modal(page);
    check(t.file, '[B3] 終了を 11:05 に → 長さ65分・タブは未選択・案内が 10:00〜11:05（1時間5分）', m.end === '11:05' && m.dur === 65 && m.tab === '' && m.prev.indexOf('10:00') !== -1 && m.prev.indexOf('11:05') !== -1 && m.prev.indexOf('1時間5分') !== -1, JSON.stringify(m));
    await page.evaluate(() => { const S = document.getElementById('mStart'); S.value = '10:35'; S.dispatchEvent(new Event('change')); });
    m = await modal(page);
    check(t.file, '[B4] 開始を 10:35 に → 長さを保って終了が 11:40', m.end === '11:40' && m.dur === 65, JSON.stringify(m));
    await page.evaluate(() => { document.querySelector('#mDurTabs .dur-tab[data-dur="60"]').click(); });
    m = await modal(page);
    check(t.file, '[B5] 長さタブ「1時間」→ 終了 11:35・タブ選択', m.end === '11:35' && m.dur === 60 && m.tab === '60', JSON.stringify(m));
    await page.evaluate(() => { const E = document.getElementById('mEnd'); E.value = '11:50'; E.dispatchEvent(new Event('change'));
      document.getElementById('mName').value = 'テスト 五分'; setBirthYM(2024, 5); saveBooking(); });
    await page.waitForTimeout(200);
    let w = await bkWrites(page);
    check(t.file, '[B6] 保存は 10:35〜11:50 の1件だけ', w.length === 1 && w[0].start === '10:35' && w[0].end === '11:50' && w[0].date === TODAY, JSON.stringify(w));

    // 編集：45分の予約は丸めない
    await page.evaluate(() => { window.__fs.writes.length = 0; onBarTap(bookings.findIndex(b => b.sfId === 'q45')); });
    m = await modal(page);
    check(t.file, '[B7] 16:30〜17:15（45分）を開くと終了 17:15 のまま（従来は最も近いタブ＝30分/1時間に丸めた）', m.start === '16:30' && m.end === '17:15' && m.dur === 45 && m.tab === '', JSON.stringify(m));
    await page.evaluate(() => { document.getElementById('mMemo').value = 'メモだけ変更'; saveBooking(); });
    await page.waitForTimeout(200);
    w = await bkWrites(page);
    check(t.file, '[B8] メモだけ直して保存しても時刻は 16:30〜17:15 のまま', w.length === 1 && w[0].id === 'q45' && w[0].start === '16:30' && w[0].end === '17:15', JSON.stringify(w));

    // 閉園超過は従来どおり止まる
    await page.evaluate(() => { window.__fs.writes.length = 0; closeModal(); openModal();
      const S = document.getElementById('mStart'); S.value = '19:30'; S.dispatchEvent(new Event('change'));
      document.getElementById('mName').value = 'テスト 閉園'; setBirthYM(2024, 5); });
    m = await modal(page);
    await page.evaluate(() => { saveBooking(); });
    await page.waitForTimeout(200);
    w = await bkWrites(page);
    check(t.file, '[B9] 19:30＋1時間半は終了 21:00 を正直に見せ、警告を出し、保存しない', m.end === '21:00' && m.prev.indexOf('閉園') !== -1 && w.length === 0, JSON.stringify({ m, w }));
    await page.evaluate(() => { const o = document.getElementById('sfdOverlay'); if (o) { const b = o.querySelector('.sfd-ok'); if (b) b.click(); } closeModal(); });

    // 定員計算・位置・重なり（5分の時刻）
    v = await page.evaluate(({ g, d }) => ({
      both: countReservations(g, '1', d, '11:30', '11:35'), next: countReservations(g, '1', d, '11:35', '11:40'),
      before: countReservations(g, '1', d, '10:00', '10:05'), at: countReservations(g, '1', d, '10:05', '10:10'), peak: countReservations(g, '1', d),
      si: slotIndex('10:05'), lane: findFreeLane('temp', '11:35', '12:00', -1), lane2: findFreeLane('temp', '12:40', '13:00', -1),
      bar: (() => { const b = bookings.find(x => x.sfId === 'a1'); const el = document.querySelector('.booking-bar[data-idx="' + bookings.indexOf(b) + '"]'); return el ? el.style.left : ''; })(),
    }), { g: t.garden, d: TODAY });
    check(t.file, '[B10] 定員は分の重なりで数える：10:05〜11:35 と 11:35〜12:40 は同時にならない（11:30-35=1, 11:35-40=1, ピーク1, 10:00-05=0, 10:05-10=1）',
      v.both === 1 && v.next === 1 && v.peak === 1 && v.before === 0 && v.at === 1, JSON.stringify(v));
    check(t.file, '[B11] 5分の時刻は小数位置（10:05=12.33）でバーが分どおりに描かれる', Math.abs(v.si - 185 / 15) < 1e-9 && Math.abs(parseFloat(v.bar) - (185 / 15) / 52 * 100) < 1e-3, v.si + ' ' + v.bar);
    check(t.file, '[B12] レーンの重なり判定も分：11:35〜12:00 は a2 と重なる／12:40〜 は重ならない', v.lane !== 0 && v.lane2 === 0, JSON.stringify(v));
    check(t.file, '[B] ページエラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ================= salon =================
  for (const t of SALONS) {
    console.log('== ' + t.file);
    const { ctx, page, errors } = await openPage(browser, t.file, t.q, 'sf_bookings');
    await page.evaluate(({ g, d }) => {
      // 2歳の同時定員1。ボード由来の 11:45〜14:35 が1件
      window.__emit('sf_bookings', [{ id: 'b1145', gardenId: g, salon: 'temp', name: 'テスト', age: '2', months: 6, birthY: 2024, birthM: 5,
        start: '11:45', end: '14:35', date: d, fromBoard: true }]);
      capApplySnapshot({ base: { [g]: { 0: 3, 1: 3, 2: 1, 3: 3 } } });
      const Y = document.getElementById('sBirthYear'), M = document.getElementById('sBirthMonth');
      Y.value = '2024'; onBirthChange(); M.value = '5'; onBirthChange();
    }, { g: t.garden, d: TODAY });
    let v = await page.evaluate(() => ({ s: Array.from(document.getElementById('wantStart').options).map(o => o.value), n: N, sm: SLOT_MIN,
      e: Array.from(document.getElementById('wantEnd').options).map(o => o.value), ev: document.getElementById('wantEnd').value, sv: document.getElementById('wantStart').value }));
    check(t.file, '[S1] SLOT_MIN=5・開始は 09:30〜16:00 の5分刻み（79件）', v.sm === 5 && v.n === 120 && v.s.length === 79 && v.s[1] === '09:35' && v.s[78] === '16:00', v.s.length + ' ' + v.n);
    check(t.file, '[S2] 終了セレクトは開始の5分後〜17:00・初期は開始＋1時間半', v.e[0] === '09:35' && v.e[v.e.length - 1] === '17:00' && v.sv === '09:30' && v.ev === '11:00', v.sv + ' ' + v.ev + ' ' + v.e.length);

    const pick = (start, end) => page.evaluate(({ start, end }) => {
      const S = document.getElementById('wantStart'), E = document.getElementById('wantEnd'), D = document.getElementById('wantDur');
      S.value = start; S.dispatchEvent(new Event('change')); E.value = end; E.dispatchEvent(new Event('change'));
      const btn = document.querySelector('#resultArea .book-btn');
      return { dur: D.value, durTxt: D.options[D.selectedIndex] ? D.options[D.selectedIndex].textContent : '', end: E.value,
        head: (document.querySelector('#resultArea .result-headline') || {}).textContent || '', book: !!btn, onclick: btn ? btn.getAttribute('onclick') : '',
        alts: Array.from(document.querySelectorAll('#resultArea .alt-chip')).map(e => e.textContent), nDur: D.options.length };
    }, { start, end });
    v = await pick('10:05', '11:10');
    check(t.file, '[S3] 10:05〜11:10 を選ぶ → 長さ「1時間5分」(65) が足されて選ばれ、空き判定・予約ボタンが 10:05〜11:10', v.dur === '65' && v.durTxt === '1時間5分' && v.end === '11:10' && v.head.indexOf('お預かりできます') !== -1 && v.onclick.indexOf("'10:05','11:10'") !== -1, JSON.stringify(v));
    v = await pick('10:40', '11:45');
    check(t.file, '[S4] 10:40〜11:45 は空き（11:45 開始の予約と境目ちょうど＝重ならない。10分枠では満員に見えていた）', v.head.indexOf('お預かりできます') !== -1 && v.book, JSON.stringify(v));
    v = await pick('10:40', '11:50');
    check(t.file, '[S5] 10:40〜11:50 は満員（5分だけ重なる）・候補は10分おきで重ならない', v.head === 'この時間は満員です' && !v.book && v.alts.length > 0
      && v.alts.every(a => { const s = a.slice(0, 5), e = a.slice(-5); return (e <= '11:45' || s >= '14:35') && Number(s.slice(3)) % 10 === 0; }), JSON.stringify(v));
    v = await pick('14:35', '15:20');
    check(t.file, '[S6] 14:35〜15:20 は空き（14:35 終了の直後）・長さセレクトは重複して増えない', v.head.indexOf('お預かりできます') !== -1 && v.dur === '45', JSON.stringify(v));
    const n1 = v.nDur; v = await pick('14:35', '15:20');
    check(t.file, '[S7] 同じ長さを選び直しても選択肢は増えない', v.nDur === n1, v.nDur + ' vs ' + n1);
    v = await page.evaluate(() => { const D = document.getElementById('wantDur'); D.value = '90'; D.dispatchEvent(new Event('change')); return document.getElementById('wantEnd').value; });
    check(t.file, '[S8] 長さセレクトを「1時間半」に戻すと終了は 16:05', v === '16:05', v);
    v = await page.evaluate(() => { rebuildUsed(); const u = (x) => used['2'][SLOTS.indexOf(x)]; return [u('11:40'), u('11:45'), u('14:30'), u('14:35')]; });
    check(t.file, '[S9] 占有は5分枠に正確（11:40=0, 11:45=1, 14:30=1, 14:35=0）', JSON.stringify(v) === '[0,1,1,0]', JSON.stringify(v));
    v = await page.evaluate(() => ({ a: sfT5DurJp(30), b: sfT5DurJp(90), c: sfT5DurJp(120), d: sfT5DurJp(65), e: sfT5DurJp(150), pf: /id="pfEnd"/.test(document.documentElement.innerHTML) || /pfEnd/.test(String(renderPartyPanel)) }));
    check(t.file, '[S10] 長さの表記（30分／1時間半／2時間／1時間5分／2時間半）・組パネルにも終了時刻', v.a === '30分' && v.b === '1時間半' && v.c === '2時間' && v.d === '1時間5分' && v.e === '2時間半' && v.pf, JSON.stringify(v));
    check(t.file, '[S] ページエラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ================= timely =================
  {
    const file = 'timely.html';
    console.log('== ' + file);
    const { ctx, page, errors } = await openPage(browser, file, '', 'sf_bookings');
    let v = await page.evaluate(() => {
      const mk = (id) => { let e = document.getElementById(id); if (!e) { e = document.createElement('select'); e.id = id; document.body.appendChild(e); } return e; };
      ['visitStartH', 'visitStartM', 'visitEndH', 'visitEndM', 'resStartH', 'resStartM', 'resEndH', 'resEndM', 'actualEndH', 'actualEndM'].forEach(mk);
      initVisitTimePickers(); initReservationTimePickers();
      const opts = (id) => Array.from(document.getElementById(id).options).map(o => Number(o.value));
      const out = { vs: opts('visitStartM'), ve: opts('visitEndM'), rs: opts('resStartM'), re: opts('resEndM'), curM: document.getElementById('visitStartM').value };
      initActualPickupPickers({ visitEnd: '17:15' }); out.ae = opts('actualEndM'); out.def1715 = getActualEndValue();
      initActualPickupPickers({ visitEnd: '19:05' }); out.def1905 = getActualEndValue();
      initActualPickupPickers({ visitEnd: '18:58' }); out.def1858 = getActualEndValue();
      return out;
    });
    const five = (a) => a.length === 12 && a.every((x, i) => x === i * 5);
    check(file, '[T1] 来園・終了予定・予約開始/終了・実お迎えの分セレクトが5分刻み（12件）', five(v.vs) && five(v.ve) && five(v.rs) && five(v.re) && five(v.ae), JSON.stringify([v.vs.length, v.rs.length, v.ae.length]));
    check(file, '[T2] 来園時刻の初期値は現在時刻を5分に切り捨て（10:08 → 05）', v.curM === '5', v.curM);
    check(file, '[T3] 実お迎えの初期値：17:15 は 17:15 のまま（従来は 17:20）・19:05 を選べる・18:58 は 18:55（時をまたがない丸め）', v.def1715 === '17:15' && v.def1905 === '19:05' && v.def1858 === '18:55', JSON.stringify(v));
    v = await page.evaluate(() => {
      const g = (p) => document.getElementById(p + 'H').value + ':' + document.getElementById(p + 'M').value;
      const set = (p, h, m) => { document.getElementById(p + 'H').value = h; document.getElementById(p + 'M').value = m; };
      const out = {};
      set('resStart', 9, 55); adjustResTime('start', 'min', 5); out.resUp = g('resStart');
      set('resEnd', 17, 0); adjustResTime('end', 'min', -5); out.resDown = g('resEnd');
      set('actualEnd', 19, 0); try { adjustActualPickup('min', 5); } catch (e) {} out.actUp = g('actualEnd');
      set('visitStart', 10, 55); try { adjustVisitTime('Start', 'min', 5); } catch (e) {} out.visUp = g('visitStart');
      out.btn = (document.documentElement.innerHTML.match(/'min', -?10\)/g) || []).length;
      return out;
    });
    check(file, '[T4] ± ボタンは5分で、繰り上げ・繰り下げも正しい（9:55→10:0／17:0→16:55／19:0→19:5／10:55→11:0）・10分のボタンは残っていない',
      v.resUp === '10:0' && v.resDown === '16:55' && v.actUp === '19:5' && v.visUp === '11:0' && v.btn === 0, JSON.stringify(v));
    v = await page.evaluate(() => {
      const nm = { kinderMonthly: false }, mo = { kinderMonthly: true };
      return { e1900: calcInternalAmount('extension', '19:00', '19:00', nm).total, e1905: calcInternalAmount('extension', '19:00', '19:05', nm).total,
        e1910: calcInternalAmount('extension', '19:00', '19:10', nm).total, e1930: calcInternalAmount('extension', '19:00', '19:30', nm).total,
        e2000: calcInternalAmount('extension', '19:00', '20:00', nm).total, m1930: calcInternalAmount('extension', '19:00', '19:30', mo).total,
        am: calcInternalAmount('morning', '07:00', '08:00', nm).total, amM: calcInternalAmount('morning', '07:00', '08:00', mo).total, cut: SF_EXT19_CUTOFF,
        h1: calcAmountFromTimes('10:00', '11:35', '11:35', 1000), h2: calcAmountFromTimes('10:05', '11:35', '11:40', 1000), h3: calcAmountFromTimes('10:05', '11:35', '11:45', 1000) };
    });
    check(file, '[T5] 延長判定は不変：19:00・19:05 は ¥0／19:10・19:30・20:00 は ¥700／月極は 19:30 でも ¥0／早朝 ¥700（月極 ¥0）／境目 19:06',
      v.e1900 === 0 && v.e1905 === 0 && v.e1910 === 700 && v.e1930 === 700 && v.e2000 === 700 && v.m1930 === 0 && v.am === 700 && v.amM === 0 && v.cut === '19:06', JSON.stringify(v));
    check(file, '[T6] 時間料金は分で計算（30分単位切り上げ・5分超過から延長）：95分=¥2,000／90分＋5分遅れ=延長なし／＋10分遅れ=延長あり',
      v.h1.base === 2000 && v.h1.extension === 0 && v.h2.base === 1500 && v.h2.extension === 0 && v.h3.base === 1500 && v.h3.extension > 0, JSON.stringify([v.h1, v.h2, v.h3]));
    check(file, '[T] ページエラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? `\nFAIL ${fails} 件` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
