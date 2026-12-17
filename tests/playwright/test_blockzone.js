// SF-BLOCKZONE-20261217 : board 5本。時間帯制限（_blocks）の人数に早朝・延長（ext_am / ext_pm）を数えない。
// 3歳〜 16:00〜17:00 同時1名の制限がある日：延長の子だけ → 新しい3歳の 16:00〜17:00 は通る／一時預かりの子 → 止まる／キャンセルは数えない。
const path = require('path');
const { chromium } = require('playwright');
const { installStubs } = require('./stubs');
const APPS = path.resolve(process.env.SF_APPS || path.join(__dirname, '..', '..', 'apps'));
const FILES = ['board.html', 'board_sp_tsukisamu.html', 'board_sp_shiraishi.html', 'board_sp_factory.html', 'board_sp_shiseikan.html'];
let fails = 0;
const check = (f, n, ok, x) => { console.log((ok ? '  PASS ' : '  FAIL ') + f + ' : ' + n + (!ok && x ? '  [' + x + ']' : '')); if (!ok) fails++; };
(async () => {
  const browser = await chromium.launch();
  for (const file of FILES) {
    const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' });
    const page = await ctx.newPage(); const errors = [];
    page.on('pageerror', e => errors.push(String(e.message || e)));
    await installStubs(page);
    await page.clock.install({ time: new Date('2026-12-17T10:00:00+09:00') });
    await page.goto('file://' + path.join(APPS, file));
    await page.waitForFunction(() => window.__fs && window.__fs.listeners.some(l => l.name === 'sf_capacity'), null, { timeout: 15000 });
    const r = await page.evaluate(() => {
      const g = CURRENT_GARDEN, D = '2026-12-20', day = { id: D }; day[g] = { _blocks: [{ from: '16:00', to: '17:00', ages: [3], limit: 1 }] };
      window.__emit('sf_capacity', [{ id: 'base' }, day], false);
      const mk = (id, salon, extra) => Object.assign({ id, gardenId: g, salon, name: id, date: D, start: '16:30', end: '19:30', age: '3', months: null, birthY: 2022, birthM: 1 }, extra || {});
      const run = (rows) => { window.sfLoad = () => rows; return sfCapFull('3', '16:00', '17:00', D, null); };
      return {
        ext: run([mk('e1', 'ext_pm', { affiliation: 'youchisha' })]),
        temp: run([mk('t1', 'temp')]),
        cxl: run([mk('t2', 'temp', { cancelled: true })]),
        none: run([]),
      };
    });
    check(file, '延長の子だけなら制限に当たらない', r.ext === false, JSON.stringify(r));
    check(file, '一時預かりの子がいれば制限に当たる', r.temp === true, JSON.stringify(r));
    check(file, 'キャンセルは数えない', r.cxl === false && r.none === false, JSON.stringify(r));
    check(file, 'JS エラー 0', errors.length === 0, errors.join('|').slice(0, 200));
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS'); process.exit(fails ? 1 : 0);
})();
