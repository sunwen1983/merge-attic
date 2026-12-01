// Audit driver: play the game headless, capture screenshots, probe audio/story state.
// Usage: node audit.mjs [port]
// Writes screenshots to ../audit/ and prints a JSON audit summary.
import { launch, evaluate, sleep, consoleErrors, waitFor } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const GAME = 'file:///home/hatch/workspace/merge-mart/index.html';
const OUT = '/home/hatch/workspace/merge-mart/audit';
const port = Number(process.argv[2] || 9229);
const tag = process.argv[3] || 'after';

async function shot(cdp, name, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/${name}`, Buffer.from(r.data, 'base64'));
  console.log('wrote', name);
}

const cdp = await launch({ width: 1280, height: 1000, port });
const audit = {};
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2500);
  // Fresh profile per launch (cdp.mjs) guarantees a clean save — do NOT
  // removeItem+reload here: the old page's beforeunload would re-save the
  // live state (seenHelp=true) and the "fresh" check would lie.
  // First-run help modal visible? (wait up to 5s — it appears 600ms after boot)
  audit.helpModalShown = await waitFor(cdp, async () => await evaluate(cdp, `!!document.querySelector('.modal')`), 5000);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  await sleep(500);
  // Audio structure probe (before any gesture, ctx is null; start music via a real click).
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 300, y: 300, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 300, y: 300, button: 'left', clickCount: 1 });
  await sleep(1500);
  audit.music = await evaluate(cdp, `(() => {
    if (typeof Music === 'undefined') return { present: false };
    const d = Music.debug();
    return { present: true, ...d, sfxFns: Object.keys(SoundFX).filter(k => typeof SoundFX[k] === 'function') };
  })()`);
  // Fresh board shot.
  await shot(cdp, `${tag}-board.png`, 1280, 1000);

  // Play ~40s: merge pairs, fill orders, rummage, hire clerk.
  const end = Date.now() + 40000;
  while (Date.now() < end) {
    await evaluate(cdp, `(() => {
      const clickCell = (i) => { const el = document.querySelectorAll('.cell')[i]; if (el) el.click(); };
      const ready = document.querySelector('.order.ready');
      if (ready) { ready.click(); return; }
      const map = {};
      let pair = null;
      S.board.forEach((it, i) => {
        if (!it) return;
        const k = it.line + '-' + it.tier;
        if (map[k] !== undefined) pair = [map[k], i];
        else map[k] = i;
      });
      if (pair) { clickCell(pair[0]); clickCell(pair[1]); return; }
      const clerkBtn = document.querySelector('[data-h="clerk"]');
      if (clerkBtn && !clerkBtn.disabled) { clerkBtn.click(); return; }
      const rb = document.getElementById('rummageBtn');
      if (rb && !rb.disabled) { rb.click(); return; }
      let cheapest = -1, best = Infinity;
      S.board.forEach((it, i) => {
        if (!it || it.golden) return;
        const v = SELL[it.tier];
        if (v < best) { best = v; cheapest = i; }
      });
      if (cheapest >= 0) { clickCell(cheapest); const sb = document.getElementById('sellBtn'); if (sb) sb.click(); }
    })()`);
    await sleep(200);
  }
  await evaluate(cdp, `(() => { const b = document.getElementById('gmOk'); if (b) b.click(); })()`);
  await sleep(400);
  audit.builtState = await evaluate(cdp, `({ coins: Math.floor(S.coins), merges: S.stats.merges, orders: S.stats.orders, clerk: S.helpers.clerk, maxTier: S.maxTier, goalsDone: GOALS.filter(g => S.goals[g.id]).length, goalsTotal: GOALS.length })`);
  // Story / daily / lore presence probe.
  audit.story = await evaluate(cdp, `({
    storyPanel: !!document.getElementById('storyPanel'),
    storyText: (document.getElementById('storyText') || {}).textContent || null,
    dailyBtn: !!document.getElementById('dailyBtn'),
    dailyAvailable: !!(document.getElementById('dailyBtn') && !document.getElementById('dailyBtn').disabled),
    loreShown: typeof LORE !== 'undefined' ? Object.keys(LORE).length : 0,
    hintText: (document.getElementById('hintBar') || {}).textContent || null,
    goalText: (document.getElementById('goalBar') || {}).textContent || null
  })`);
  await shot(cdp, `${tag}-shop.png`, 1280, 1000);
  await shot(cdp, `${tag}-mobile.png`, 390, 844);

  // New-feature probe: tier chips, merge burst, daily claim, lore modal, story chapter.
  audit.features = await evaluate(cdp, `(() => {
    const chips = document.querySelectorAll('.tchip').length;
    const cells = document.querySelectorAll('.cell');
    const map = {};
    let pair = null;
    S.board.forEach((it, i) => {
      if (!it) return;
      const k = it.line + '-' + it.tier;
      if (map[k] !== undefined) pair = [map[k], i];
      else map[k] = i;
    });
    if (!pair) {
      // No natural pair on the board: plant one so the burst is actually exercised.
      const empt = [];
      S.board.forEach((it, i) => { if (!it) empt.push(i); });
      if (empt.length >= 2) {
        S.board[empt[0]] = { line: 'clock', tier: 1, golden: false };
        S.board[empt[1]] = { line: 'clock', tier: 1, golden: false };
        refresh(true);
        pair = [empt[0], empt[1]];
      }
    }
    let burstCount = -1;
    if (pair) { cells[pair[0]].click(); cells[pair[1]].click(); burstCount = document.querySelectorAll('.burst-particle').length; }
    const before = Math.floor(S.coins);
    const db = document.getElementById('dailyBtn');
    const dailyWasAvailable = !!(db && !db.disabled);
    if (dailyWasAvailable) db.click();
    const after = Math.floor(S.coins);
    const got = document.querySelector('.coll .citem.got');
    if (got) got.click();
    const loreModal = (document.querySelector('.modal') || {}).textContent || '';
    const lm = document.getElementById('lmOk'); if (lm) lm.click();
    return { chips, burstCount, dailyWasAvailable, dailyGain: after - before,
      loreModalShown: loreModal.length > 40, loreHasQuote: loreModal.includes('\\u201c') || loreModal.includes('"'),
      storyCh: (document.getElementById('storyCh') || {}).textContent || null,
      goalsTotal: GOALS.length, goalsDone: GOALS.filter((g) => S.goals[g.id]).length };
  })()`);

  // Golden burst: force a golden merge and check for particle elements + modal.
  audit.golden = await evaluate(cdp, `(() => {
    S.board = S.board.map(() => null);
    S.board[0] = { line: 'clock', tier: 5, golden: false };
    S.board[1] = { line: 'clock', tier: 5, golden: false };
    const realRandom = Math.random;
    Math.random = () => 0.001;
    document.querySelectorAll('.cell')[0].click();
    document.querySelectorAll('.cell')[1].click();
    Math.random = realRandom;
    return {
      golden: !!(S.board[1] && S.board[1].golden),
      particles: document.querySelectorAll('.burst-particle').length,
      modal: !!document.querySelector('.modal'),
      modalText: (document.querySelector('.modal') || {}).textContent?.slice(0, 300) || null
    };
  })()`);
  await sleep(300);
  await shot(cdp, `${tag}-golden.png`, 1280, 1000);
  await evaluate(cdp, `(() => { const b = document.getElementById('gmOk'); if (b) b.click(); })()`);

  // Old-save compatibility: write an M1-format save (no new fields), reload, confirm load.
  // NOTE: neutralize the old page's saves first — its beforeunload handler and
  // autosave would otherwise overwrite the crafted save with live state on navigation.
  audit.oldSave = await evaluate(cdp, `(() => {
    window.removeEventListener('beforeunload', saveLocal);
    saveLocal = function() {};
    const old = { v: 1, coins: 777, board: new Array(20).fill(null), helpers: { clerk: 1, stock: 0, charm: 0 }, goldens: { 'clock-3': true }, orders: [null, null, null], orderTimers: [0, 0, 0], stats: { merges: 12, sells: 5, orders: 3, earned: 500, rummages: 3, goldens: 1, masterpieces: 0 }, goals: { merge: true, sell: true, order: true, clerk: true, coins: false, golden: true }, maxTier: 3, lastSeen: Date.now(), sound: true, ads: { stock: 0 }, seenHelp: true };
    old.board[0] = { line: 'clock', tier: 2, golden: false };
    localStorage.setItem('merge-attic-save-v1', JSON.stringify(old));
    return 'written';
  })()`);
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2500);
  audit.oldSaveLoaded = await evaluate(cdp, `({ coins: Math.floor(S.coins), maxTier: S.maxTier, board0: S.board[0], goalsTotal: GOALS.length, daily: S.daily || null, storyCh: (document.getElementById('storyCh') || {}).textContent || null })`);

  const errs = consoleErrors(cdp).filter((e) => {
    const txt = JSON.stringify(e);
    return !txt.includes('ERR_TUNNEL') && !txt.includes('fonts.g') && !txt.includes('sdk.crazygames');
  });
  audit.jsErrors = errs.length;
  audit.jsErrorDetail = errs.slice(0, 3).map((e) => JSON.stringify(e).slice(0, 400));
  console.log('AUDIT', JSON.stringify(audit, null, 2));
} finally {
  await cdp.close();
}
