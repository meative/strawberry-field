// SF-CAPIMPORT-20261217 : board 5本。保育園管理設定の「一時預かり受入枠ファイルを取り込む」。
// 定員の受信前は取り込まない／園が違うファイルは取り込まない／形式違いは案内だけ／やめるを押せば書かない／
// 取り込むとファイルの日だけ・この園の分だけ sf_capacity/<日付> に書き、他園の例外は残す／既存の日別設定は置き換え（確認文に日数）／
// 時間帯制限の時刻が選択肢外（07:00）でも日別設定画面で保たれる／JS エラー 0。
const path = require('path');
const { chromium } = require('playwright');
const { installStubs } = require('./stubs');

const APPS = path.resolve(process.env.SF_APPS || path.join(__dirname, '..', '..', 'apps'));
const FILES = ['board.html', 'board_sp_tsukisamu.html', 'board_sp_shiraishi.html', 'board_sp_factory.html', 'board_sp_shiseikan.html'];
const NOW = '2026-12-17T10:00:00+09:00';
let fails = 0;
function check(file, name, ok, extra) {
  console.log((ok ? '  PASS ' : '  FAIL ') + file + ' : ' + name + (!ok && extra ? '  [' + extra + ']' : ''));
  if (!ok) fails++;
}
const tick = (page, ms) => page.waitForTimeout(ms || 50);
const capFile = (garden, days) => ({ name: 'board.json', mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ type: 'sf-ichiji-capacity', v: 1, garden, gardenName: 'x', ym: '2027-01', days })) });

(async () => {
  const browser = await chromium.launch();
  for (const file of FILES) {
    const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
    await installStubs(page);
    await page.clock.install({ time: new Date(NOW) });
    await page.goto('file://' + path.join(APPS, file));
    await page.waitForFunction(() => window.__fs && window.__fs.listeners.some(l => l.name === 'sf_capacity'), null, { timeout: 15000 });
    const g = await page.evaluate(() => CURRENT_GARDEN);
    const other = g === 'tsukisamu' ? 'shiraishi' : 'tsukisamu';
    await page.evaluate(() => {
      window.__alerts = []; window.__confirms = []; window.__answer = true;
      window.sfAlert = (m) => { window.__alerts.push(m); return Promise.resolve(); };
      window.sfConfirm = (m) => { window.__confirms.push(m); return Promise.resolve(window.__answer); };
    });
    const capWrites = () => page.evaluate(() => window.__fs.writes.filter(w => /^sf_capacity\//.test(w.path)));
    const days = {
      '2027-01-05': { '0': 2, '1': 3, '2': 3, '3': 6, _blocks: [{ from: '07:00', to: '09:00', ages: [0, 1], limit: 1 }, { from: '16:00', to: '17:00', ages: [3], limit: 0 }] },
      '2027-01-06': { '0': 0, '1': 0, '2': 0, '3': 0 },
    };
    const btn = await page.evaluate(() => !!document.querySelector('#capOverlay button[onclick="capImportPick()"]') && !!document.getElementById('capImportInput'));
    check(file, 'ボタンと file input がある', btn);

    // 1. 定員の受信前
    await page.setInputFiles('#capImportInput', capFile(g, days)); await tick(page);
    let a = await page.evaluate(() => window.__alerts.slice());
    check(file, '受信前は取り込まない（案内）', a.length === 1 && /読み込み中/.test(a[0]) && (await capWrites()).length === 0, a.join('|'));

    // 定員の snapshot
    await page.evaluate(([g, other]) => {
      const d5 = { id: '2027-01-05' }; d5[other] = { '0': 1 }; d5[g] = { '0': 9, '1': 9 };
      window.__emit('sf_capacity', [{ id: 'base' }, d5], false);
      window.__alerts.length = 0;
    }, [g, other]);
    await tick(page);

    // 2. 園違い
    await page.setInputFiles('#capImportInput', capFile(other, days)); await tick(page);
    a = await page.evaluate(() => window.__alerts.splice(0));
    check(file, '園が違うファイルは取り込まない', a.length === 1 && /取り込みませんでした/.test(a[0]) && (await capWrites()).length === 0, a.join('|'));

    // 3. 形式違い
    await page.setInputFiles('#capImportInput', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') }); await tick(page);
    a = await page.evaluate(() => window.__alerts.splice(0));
    check(file, '形式違いは案内だけ', a.length === 1 && /予約ボード用ファイル/.test(a[0]) && (await capWrites()).length === 0, a.join('|'));

    // 4. やめる
    await page.evaluate(() => { window.__answer = false; });
    await page.setInputFiles('#capImportInput', capFile(g, days)); await tick(page);
    const c1 = await page.evaluate(() => window.__confirms.splice(0));
    check(file, '確認文に日数・上書き日数・受け入れなしの日', c1.length === 1 && /2日分/.test(c1[0]) && /すでに日別設定がある 1日（1\/5）/.test(c1[0]) && /全年齢0名）：1\/6/.test(c1[0]) && /0歳：0〜2名/.test(c1[0]), c1.join('|'));
    check(file, 'やめるを押せば書かない', (await capWrites()).length === 0);

    // 5. 取り込む
    await page.evaluate(() => { window.__answer = true; });
    await page.setInputFiles('#capImportInput', capFile(g, days)); await tick(page);
    const w = await capWrites();
    const w5 = w.find(x => x.path === 'sf_capacity/2027-01-05'), w6 = w.find(x => x.path === 'sf_capacity/2027-01-06');
    check(file, 'ファイルの日だけ書く（2件）', w.length === 2 && w.every(x => x.op === 'set'), JSON.stringify(w.map(x => x.path)));
    check(file, '他園の例外は残す', w5 && w5.data[other] && w5.data[other]['0'] === 1);
    check(file, 'この園の分は置き換え（年齢・時間帯制限）', w5 && JSON.stringify(w5.data[g]) === JSON.stringify(days['2027-01-05']), w5 && JSON.stringify(w5.data[g]));
    check(file, '新しい日はこの園だけ', w6 && Object.keys(w6.data).filter(k => k !== '_w').join() === g && w6.data[g]['3'] === 0, w6 && JSON.stringify(w6.data));
    const others = await page.evaluate(() => window.__fs.writes.filter(x => !/^sf_capacity\//.test(x.path) && !/^sf_devices\//.test(x.path)).length);
    check(file, 'sf_bookings など他へは書かない', others === 0, String(others));

    // 6. 時間帯制限の時刻が選択肢外でも保たれる
    const opt = await page.evaluate(() => {
      const a = capBlockTimeOptions('07:00'), b = capBlockTimeOptions('11:00');
      const cnt = (s) => (s.match(/<option/g) || []).length;
      const div = document.createElement('div'); div.id = 'tmpBL'; document.body.appendChild(div);
      capBlockAdd({ from: '07:00', to: '09:00', ages: [0], limit: 1 }, 'tmpBL');
      const r = div.querySelector('.cb-from').value + '-' + div.querySelector('.cb-to').value; div.remove();
      return { a: cnt(a), b: cnt(b), first: /^<option value="07:00" selected>/.test(a), r };
    });
    check(file, '選択肢外の 07:00 を足して選ぶ', opt.first && opt.a === opt.b + 1 && opt.r === '07:00-09:00', JSON.stringify(opt));
    check(file, '選択肢内の時刻は従来どおり（18件）', opt.b === 18, String(opt.b));

    check(file, 'JS エラー 0', errors.length === 0, errors.join(' | ').slice(0, 300));
    await ctx.close();
  }
  await browser.close();
  console.log(fails ? `\n${fails} FAIL` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
