// SF-EXTUNPAID-20261202（timely）
// 早朝・延長の「未会計」一覧（当日・前日）と、ワンタップで受付→お会計へ進む導線。
// 11/9 月寒：延長 19:30 お迎え（月極なし）の ¥700 が、受付 visit が作られていなかったため立たなかった。
// Firebase は stubs.js の偽物なので本番には触れない。
const path = require('path');
const { chromium } = require('playwright');
const { installStubs } = require('./stubs');
const FILE = 'file://' + path.resolve(process.env.SF_APPS || path.join(__dirname, '..', '..', 'apps'), 'timely.html');
const BRANCH = '月寒園';
const TODAY = '2026-12-02', YDAY = '2026-12-01', OLD = '2026-11-30';

let fails = 0;
function check(name, ok, extra) {
  console.log((ok ? '  PASS ' : '  FAIL ') + name + (extra !== undefined ? '  [' + String(extra).slice(0, 300) + ']' : ''));
  if (!ok) fails++;
}
const bk = (id, date, salon, start, end, name, extra) => Object.assign({ id, gardenId: 'tsukisamu', date, start, end, salon, affiliation: 'youchisha', name, kana: '', fromBoard: true, provisional: false }, extra || {});
const BOOKINGS = [
  bk('y_pm_late', YDAY, 'ext_pm', '16:30', '19:30', 'テスト 都度'),          // 前日・延長 19:30・月極なし → 未会計
  bk('y_pm_early', YDAY, 'ext_pm', '16:30', '18:00', 'テスト 早帰'),         // 19:05 まで → ¥0 なので出さない
  bk('y_pm_monthly', YDAY, 'ext_pm', '16:30', '19:30', 'テスト 月極'),       // 延長月極 → 出さない
  bk('y_pm_cxl', YDAY, 'ext_pm', '16:30', '19:30', 'テスト 取消', { cancelled: true }),
  bk('y_am_paidband', YDAY, 'ext_am', '07:30', '08:00', 'テスト 早朝'),      // 早朝・有料帯・月極なし → 未会計
  bk('y_am_free', YDAY, 'ext_am', '08:15', '08:30', 'テスト 八時'),          // 8時以降 → 出さない
  bk('y_am_monthly', YDAY, 'ext_am', '07:00', '08:00', 'テスト 朝月極'),     // 早朝月極 → 出さない
  bk('y_pm_unknown', YDAY, 'ext_pm', '16:30', '20:00', 'テスト 名簿外'),     // 名簿に無い → 月極なし扱いで出す
  bk('y_pm_paid', YDAY, 'ext_pm', '16:30', '19:30', 'テスト 済'),            // 会計済み visit あり → 出さない
  bk('y_pm_pending', YDAY, 'ext_pm', '16:30', '19:30', 'テスト 待'),         // 会計待ち visit あり → 「会計へ」
  bk('y_pm_manual', YDAY, 'ext_pm', '16:30', '19:30', 'テスト 手入力'),      // 手入力（sfId 無し）で会計済み → 出さない
  bk('t_pm_late', TODAY, 'ext_pm', '16:30', '19:30', 'テスト 本日'),         // 当日・延長 → 19:06 を過ぎてから
  bk('t_am', TODAY, 'ext_am', '07:30', '08:00', 'テスト 本日朝'),            // 当日・早朝 → 開始後なので出す
  bk('o_pm_late', OLD, 'ext_pm', '16:30', '19:30', 'テスト 一昨日'),         // 2日前 → 対象外
  bk('x_other', YDAY, 'ext_pm', '16:30', '19:30', 'テスト 他園', { gardenId: 'factory' }),
  bk('x_temp', YDAY, 'temp', '16:30', '19:30', 'テスト 一時', { affiliation: 'tsukisamu' }),
];
const ROSTER = [
  { name: 'テスト 都度', monthlyAm: false, monthlyPm: false }, { name: 'テスト 早帰', monthlyAm: false, monthlyPm: false },
  { name: 'テスト 月極', monthlyAm: false, monthlyPm: true }, { name: 'テスト 取消', monthlyAm: false, monthlyPm: false },
  { name: 'テスト 早朝', monthlyAm: false, monthlyPm: false }, { name: 'テスト 八時', monthlyAm: false, monthlyPm: false },
  { name: 'テスト 朝月極', monthlyAm: true, monthlyPm: false }, { name: 'テスト 済', monthlyAm: false, monthlyPm: false },
  { name: 'テスト 待', monthlyAm: false, monthlyPm: false }, { name: 'テスト 手入力', monthlyAm: false, monthlyPm: false },
  { name: 'テスト 本日', monthlyAm: false, monthlyPm: false }, { name: 'テスト 本日朝', monthlyAm: false, monthlyPm: false },
  { name: 'テスト 一昨日', monthlyAm: false, monthlyPm: false }, { name: 'テスト 他園', monthlyAm: false, monthlyPm: false },
];
const vis = (id, o) => Object.assign({ id, customerId: null, studentId: null, className: '', branch: BRANCH, createdAt: YDAY + 'T10:00:00.000Z', visitDate: YDAY,
  visitStart: '19:00', visitEnd: '20:00', usageType: 'extension', items: [], agreed: true, paymentStatus: 'pending', updatedAt: YDAY + 'T10:00:00.000Z' }, o);
const VISITS = [
  vis('V_paid', { childName: 'テスト 済', sfId: 'y_pm_paid', paymentStatus: 'paid', actualEnd: '19:30', totalAmount: 700, paidAt: YDAY + 'T10:30:00.000Z' }),
  vis('V_pending', { childName: 'テスト 待', sfId: 'y_pm_pending' }),
  vis('V_manual', { childName: 'テスト 手入力', paymentStatus: 'paid', actualEnd: '19:30', totalAmount: 700, paidAt: YDAY + 'T10:30:00.000Z' }),
];

async function open(browser, now) {
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  await installStubs(page);
  await page.clock.install({ time: new Date(now) });
  await page.addInitScript((seed) => {
    localStorage.setItem('timely_school_data_v1', JSON.stringify(seed));
    localStorage.setItem('timely_school_branch_v1', seed.settings.branch);
  }, { customers: [], visits: [], students: [], settings: { branch: BRANCH, staff: ['テスト'] }, reservations: [] });
  await page.goto(FILE);
  await page.waitForFunction(() => window.__fs && window.__fs.listeners.some(l => l.name === 'sf_bookings'), null, { timeout: 15000 });
  return { ctx, page, errors };
}
const ids = (page) => page.evaluate(() => sfExtUnpaidRows().map(r => r.id + ':' + r.state));

(async () => {
  const browser = await chromium.launch();

  // ---------- A：12/2 10:08（延長の当日分はまだ出ない時間）
  {
    const { ctx, page, errors } = await open(browser, TODAY + 'T10:08:00+09:00');
    // 未同期の間は何も出さない
    await page.evaluate((rows) => { window.__emit('sf_bookings', rows, false); }, BOOKINGS);
    check('[1] visits 未同期・名簿未着の間は0件（誤表示しない）', (await ids(page)).length === 0);
    await page.evaluate((v) => { window.__emit('sf_customers', [], false); window.__emit('sf_visits', v, false); window.__emit('sf_students', [], false); }, VISITS);
    check('[2] visits が届いても幼稚舎名簿が未着なら0件（月極の子を誤って出さない）', (await ids(page)).length === 0);
    await page.evaluate((r) => { window.KINDER_ROSTER = r; }, ROSTER);
    let v = await ids(page);
    const exp = ['y_am_paidband:none', 'y_pm_late:none', 'y_pm_pending:pending', 'y_pm_unknown:none', 't_am:none'];
    check('[3] 未会計は5件：前日の早朝(有料帯)・延長19:30・会計待ち・名簿外／当日の早朝。月極・19:05まで・8時以降・キャンセル・会計済み・手入力済み・他園・一時預かり・2日前・当日延長(19:06前)は出ない',
      v.length === exp.length && exp.every(x => v.indexOf(x) !== -1), v.join(','));
    check('[4] 並びは 前日 → 当日', v.indexOf('t_am:none') === v.length - 1, v.join(','));

    // 内部生タブ・日報の表示
    await page.evaluate(() => { navigate('internal'); });
    await page.waitForTimeout(100);
    v = await page.evaluate(() => { const c = document.getElementById('extUnpaidInternalCard'), b = document.getElementById('extUnpaidInternal');
      return { shown: c.style.display !== 'none', n: b.querySelectorAll('.sf-extunpaid-row').length, txt: b.textContent, btns: Array.from(b.querySelectorAll('button')).map(x => x.textContent) }; });
    check('[5] 内部生タブに未会計カード（5行・「受付して会計へ」4＋「会計へ」1・前日／本日・¥700・名簿に無し）', v.shown && v.n === 5
      && v.btns.filter(x => x === '受付して会計へ').length === 4 && v.btns.filter(x => x === '会計へ').length === 1
      && v.txt.indexOf('前日 12/1／延長 16:30〜19:30／¥700') !== -1 && v.txt.indexOf('本日 12/2／早朝 07:30〜08:00') !== -1 && v.txt.indexOf('名簿に無し') !== -1 && v.txt.indexOf('受付なし') !== -1, JSON.stringify(v).slice(0, 280));
    await page.evaluate(() => { navigate('report'); });
    await page.waitForTimeout(100);
    v = await page.evaluate(() => { const d = document.getElementById('extUnpaidDaily'); if (typeof renderDailyReport === 'function') renderDailyReport();
      return { shown: d.style.display !== 'none', n: d.querySelectorAll('.sf-extunpaid-row').length, head: d.textContent.slice(0, 30) }; });
    check('[6] 日報の上部にも同じ5件と見出し', v.shown && v.n === 5 && v.head.indexOf('早朝・延長の未会計 5件') === 0, JSON.stringify(v));

    // ワンタップ：受付 → お会計
    await page.evaluate(() => { window.__fs.writes.length = 0; sfExtUnpaidGo('y_pm_late'); });
    await page.waitForTimeout(150);
    v = await page.evaluate(() => {
      const vv = (DATA.visits || []).find(x => x.sfId === 'y_pm_late');
      const w = window.__fs.writes.map(x => x.op + ' ' + x.path.split('/')[0] + (x.path.indexOf('y_pm_late') !== -1 ? '/y_pm_late' : ''));
      return { visit: vv ? { date: vv.visitDate, usage: vv.usageType, st: vv.paymentStatus, name: vv.childName, km: vv.kinderMonthly } : null,
        cur: currentPaymentVisit ? currentPaymentVisit.sfId : '', screen: _currentScreen, actual: getActualEndValue(), w,
        amt: currentPaymentVisit ? calcInternalAmount('extension', currentPaymentVisit.visitStart, getActualEndValue(), currentPaymentVisit).total : -1 };
    });
    check('[7] 「受付して会計へ」→ 前日付の延長 visit が1件作られ（月極なしを控える）、お会計画面が開く', v.visit && v.visit.date === YDAY && v.visit.usage === 'extension' && v.visit.st === 'pending' && v.visit.km === false
      && v.cur === 'y_pm_late' && v.screen === 'payment', JSON.stringify(v));
    check('[8] 書き込みは visit の set 1件＋予約への受付証跡 patch 1件だけ', v.w.filter(x => x.indexOf('sf_visits') !== -1).length === 1 && v.w.filter(x => x.indexOf('sf_bookings') !== -1).length === 1 && v.w.length === 2, v.w.join(' | '));
    check('[9] お迎え時刻の初期値は予約の終了 19:30・金額は ¥700', v.actual === '19:30' && v.amt === 700, v.actual + ' ' + v.amt);
    v = await ids(page);
    check('[10] 受付後は「会計待ち」に変わる（二重に受付しない）', v.indexOf('y_pm_late:pending') !== -1 && v.length === 5, v.join(','));
    await page.evaluate(() => { window.__fs.writes.length = 0; navigate('home'); sfExtUnpaidGo('y_pm_late'); });
    await page.waitForTimeout(100);
    v = await page.evaluate(() => ({ n: (DATA.visits || []).filter(x => x.sfId === 'y_pm_late').length, w: window.__fs.writes.length, screen: _currentScreen }));
    check('[11] もう一度押しても visit は増えず書き込みゼロでお会計へ', v.n === 1 && v.w === 0 && v.screen === 'payment', JSON.stringify(v));

    // 会計待ちの子は「会計へ」で既存 visit のまま
    await page.evaluate(() => { window.__fs.writes.length = 0; navigate('home'); sfExtUnpaidGo('y_pm_pending'); });
    await page.waitForTimeout(100);
    v = await page.evaluate(() => ({ cur: currentPaymentVisit && currentPaymentVisit.id, w: window.__fs.writes.length, screen: _currentScreen }));
    check('[12] 会計待ちの子は書き込みなしで既存の visit のお会計へ', v.cur === 'V_pending' && v.w === 0 && v.screen === 'payment', JSON.stringify(v));

    // 会計が済めば一覧から消える（他端末の会計が snapshot で届いた場合）
    await page.evaluate((vs) => { const cur = DATA.visits.map(x => Object.assign({}, x)); cur.forEach(x => { if (x.sfId === 'y_pm_late') { x.paymentStatus = 'paid'; x.totalAmount = 700; x.actualEnd = '19:30'; } });
      window.__emit('sf_visits', cur, false); }, null);
    v = await ids(page);
    check('[13] 会計済みになったら一覧から消える（4件）', v.length === 4 && !v.some(x => x.indexOf('y_pm_late') === 0), v.join(','));
    // 予約がキャンセル・削除されたら消える
    await page.evaluate((rows) => { window.__emit('sf_bookings', rows.filter(r => r.id !== 'y_am_paidband'), false); }, BOOKINGS);
    v = await ids(page);
    check('[14] 予約が消えたら一覧からも消える（3件）', v.length === 3 && !v.some(x => x.indexOf('y_am_paidband') === 0), v.join(','));
    check('[A] ページエラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ---------- B：12/2 19:10（当日の延長が出る）／ C：0件のときは隠れる
  {
    const { ctx, page, errors } = await open(browser, TODAY + 'T19:10:00+09:00');
    await page.evaluate(({ rows, v, r }) => { window.KINDER_ROSTER = r; window.__emit('sf_customers', [], false); window.__emit('sf_visits', v, false);
      window.__emit('sf_students', [], false); window.__emit('sf_bookings', rows, false); }, { rows: BOOKINGS, v: VISITS, r: ROSTER });
    let v = await ids(page);
    check('[15] 19:06 を過ぎたら当日の延長（19:30 終了・月極なし）も出る（6件）', v.length === 6 && v.indexOf('t_pm_late:none') !== -1, v.join(','));
    await page.evaluate((rows) => { window.__emit('sf_bookings', rows.filter(r => r.id === 'y_pm_monthly' || r.id === 'y_pm_early'), false); navigate('internal'); }, BOOKINGS);
    await page.waitForTimeout(100);
    v = await page.evaluate(() => ({ card: document.getElementById('extUnpaidInternalCard').style.display, daily: document.getElementById('extUnpaidDaily').style.display, n: sfExtUnpaidRows().length }));
    check('[16] 月極と早帰りだけの日は0件で、カードも日報の帯も隠れる', v.n === 0 && v.card === 'none' && v.daily === 'none', JSON.stringify(v));
    check('[B] ページエラーなし', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  await browser.close();
  console.log(fails ? `\nFAIL ${fails} 件` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
