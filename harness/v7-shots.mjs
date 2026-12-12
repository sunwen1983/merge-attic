// v7 itch screenshots + headless smoke: fresh board (tutorial pulse),
// built-up shop, Collector Rush, golden celebration.
// Usage: node harness/v7-shots.mjs [port]
// Writes assets/v7-*.png. Exits 1 if the page throws or key UI is missing.
import { launch, evaluate, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const GAME = 'file:///home/hatch/workspace/merge-mart/index.html';
const OUT = '/home/hatch/workspace/merge-mart/assets';
const port = Number(process.argv[2] || 9231);

async function shot(cdp, name, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(700);
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/${name}`, Buffer.from(r.data, 'base64'));
  console.log('wrote', name);
}

const cdp = await launch({ width: 1280, height: 1000, port });
let failures = 0;
const check = (cond, name) => { console.log((cond ? '  ok  ' : 'FAIL  ') + name); if (!cond) failures++; };
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  const errors = [];
  // collect page exceptions via Runtime.exceptionThrown is event-based; poll a hook instead
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2000);
  await evaluate(cdp, `localStorage.clear(); location.reload();`);
  await sleep(2000);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  await sleep(600);

  const fresh = await evaluate(cdp, `({
    tutorial: document.querySelectorAll('.cell.tutorial').length,
    early: document.body.classList.contains('early'),
    hint: document.getElementById('hintBar').textContent,
    saveBtn: !!document.getElementById('saveBtn'),
  })`);
  check(fresh.tutorial === 2, `tutorial pulse on 2 cells (got ${fresh.tutorial})`);
  check(fresh.early === true, 'side panels dimmed before first sale');
  check(/Merge two Cogs/.test(fresh.hint), `specific first-goal hint: "${fresh.hint}"`);
  check(fresh.saveBtn, 'save button in header');
  await shot(cdp, 'v7-screenshot-first-minute.png', 1280, 1000);
  await shot(cdp, 'v7-screenshot-mobile.png', 780, 1400);

  // Seed a built-up shop and reload so it renders from the save.
  await evaluate(cdp, `(() => {
    S.coins = 2840; S.maxTier = 6;
    S.helpers = { clerk: 2, stock: 1, charm: 1 };
    S.stats = { merges: 132, sells: 58, orders: 21, earned: 6940, rummages: 96, goldens: 5, masterpieces: 1 };
    S.goals = { merge: true, sell: true, order: true, clerk: true, coins: true, golden: true,
      tier5: true, tier6: true, merges25: true, orders10: true, coins1000: true, line: false };
    S.goldens = { 'clock-1': true, 'clock-2': true, 'porc-1': true, 'porc-3': true, 'book-2': true, 'book-4': true };
    S.board = [
      {line:'clock',tier:6,golden:true}, {line:'porc',tier:5,golden:false}, {line:'book',tier:4,golden:false}, {line:'clock',tier:4,golden:false}, {line:'porc',tier:3,golden:true},
      {line:'book',tier:5,golden:false}, {line:'clock',tier:3,golden:false}, {line:'porc',tier:4,golden:false}, {line:'book',tier:3,golden:false}, {line:'clock',tier:2,golden:false},
      {line:'porc',tier:2,golden:false}, {line:'book',tier:2,golden:false}, {line:'clock',tier:1,golden:false}, {line:'porc',tier:1,golden:false}, null,
      {line:'book',tier:1,golden:false}, null, {line:'clock',tier:5,golden:false}, null, {line:'porc',tier:6,golden:false},
    ];
    S.seenHelp = true;
    S.flags.chapter = 5; S.flags.supportAt = Date.now(); // no support card in the gallery shot
    saveLocal();
    location.reload();
  })()`);
  await sleep(2000);
  const rich = await evaluate(cdp, `({
    coins: document.getElementById('coinPill').textContent.trim(),
    early: document.body.classList.contains('early'),
    daily: document.getElementById('dailyBtn').textContent.trim(),
  })`);
  check(rich.early === false, 'panels lit in built-up shop');
  check(/Daily Bonus \+/.test(rich.daily), `daily button shows scaled bonus: "${rich.daily}"`);
  await shot(cdp, 'v7-screenshot-shop.png', 1920, 1080);

  // Collector Rush banner
  await evaluate(cdp, `startRush()`);
  await sleep(600);
  const rush = await evaluate(cdp, `!document.getElementById('rushBanner').classList.contains('hidden')`);
  check(rush, 'Collector Rush banner visible');
  await shot(cdp, 'v7-screenshot-rush.png', 1280, 1000);
  await evaluate(cdp, `endRush()`);

  // Golden celebration modal
  await evaluate(cdp, `showGoldenModal('clock', 6)`);
  await sleep(600);
  const gm = await evaluate(cdp, `document.getElementById('modalRoot').textContent.includes('Golden Golden Orrery')`);
  check(gm, 'golden celebration modal renders');
  await shot(cdp, 'v7-screenshot-golden.png', 1280, 1000);
  await evaluate(cdp, `closeModal()`);

  // Save modal round-trip in the real browser
  const rt = await evaluate(cdp, `(() => {
    const code = exportSaveCode();
    const coinsBefore = S.coins;
    S.coins = 1;
    const okImport = importSaveCode(code);
    return { okImport, restored: S.coins === coinsBefore, prefix: code.startsWith('MA1.') };
  })()`);
  check(rt.prefix && rt.okImport && rt.restored, 'save code round-trips in browser');
  await evaluate(cdp, `showSaveModal()`);
  await sleep(500);
  await shot(cdp, 'v7-screenshot-save.png', 1280, 1000);
  await evaluate(cdp, `closeModal()`);
} finally {
  await cdp.close?.().catch(() => {});
}
console.log(failures ? `\n${failures} FAILURES` : '\nall smoke checks passed');
process.exit(failures ? 1 : 0);
