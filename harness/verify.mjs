// Scripted playthrough: measures first-minutes pacing with real wall-clock time.
// Strategy: merge the two pre-placed pairs immediately, fill READY orders,
// rummage while free/cheap, sell when the board fills, buy the Clerk ASAP.
// Prints a JSON event log + functional checks.
// Usage: node verify.mjs [capSeconds] [port]
import { launch, evaluate, consoleErrors, sleep } from './cdp.mjs';

const GAME = 'file:///home/hatch/workspace/merge-mart/index.html';
const capSec = Number(process.argv[2] || 150);
const port = Number(process.argv[3] || 9223);

const cdp = await launch({ width: 1920, height: 1080, port });
const events = [];
const t0 = Date.now();
const mark = (name) => events.push({ t: +((Date.now() - t0) / 1000).toFixed(1), name });
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2500);
  await evaluate(cdp, `localStorage.removeItem('merge-attic-save-v1'); location.reload();`);
  await sleep(2500);
  mark('loaded');
  // Dismiss the first-run help modal if it appeared.
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  console.log('fonts loaded:', await evaluate(cdp, `document.fonts.check('700 20px Fredoka')`));
  console.log('SDK present:', await evaluate(cdp, `typeof window.CrazyGames !== 'undefined'`));

  const seen = new Set();
  const note = (k, label) => { if (!seen.has(k)) { seen.add(k); mark(label); } };
  let lastState = null;
  const end = Date.now() + capSec * 1000;
  while (Date.now() < end) {
    const st = await evaluate(cdp, `(() => {
      const clickCell = (i) => { const el = document.querySelectorAll('.cell')[i]; if (el) el.click(); };
      const cells = () => Array.from(document.querySelectorAll('.cell'));
      // 1) Fill any READY order first (bonus coins).
      const ready = document.querySelector('.order.ready');
      if (ready) { ready.click(); return { acted: 'order', ...snap() }; }
      // 2) Merge any matching pair on the board.
      const map = {};
      let pair = null;
      S.board.forEach((it, i) => {
        if (!it) return;
        const k = it.line + '-' + it.tier;
        if (map[k] !== undefined) pair = [map[k], i];
        else map[k] = i;
      });
      if (pair) { clickCell(pair[0]); clickCell(pair[1]); return { acted: 'merge', ...snap() }; }
      // 3) Buy the Clerk as soon as affordable (save for it: don't spend below 60).
      const clerkBtn = document.querySelector('[data-h="clerk"]');
      if (clerkBtn && !clerkBtn.disabled) { clerkBtn.click(); return { acted: 'clerk', ...snap() }; }
      // 4) Rummage while free, or once the Clerk is hired / coins are safely above 60.
      const rb = document.getElementById('rummageBtn');
      const savingForClerk = S.helpers.clerk < 1 && S.coins < 70;
      if (rb && !rb.disabled && (!savingForClerk || S.stats.rummages < 3)) { rb.click(); return { acted: 'rummage', ...snap() }; }
      // 5) Sell the cheapest item to make room / earn coins.
      let cheapest = -1, best = Infinity;
      S.board.forEach((it, i) => {
        if (!it || it.golden) return;
        const v = SELL[it.tier];
        if (v < best) { best = v; cheapest = i; }
      });
      if (cheapest >= 0) {
        clickCell(cheapest);
        const sb = document.getElementById('sellBtn');
        if (sb) sb.click();
        return { acted: 'sell', ...snap() };
      }
      return { acted: 'idle', ...snap() };
      function snap() {
        return { coins: Math.floor(S.coins), merges: S.stats.merges, sells: S.stats.sells,
          orders: S.stats.orders, clerk: S.helpers.clerk, board: S.board.filter(Boolean).length,
          goldens: S.stats.goldens, maxTier: S.maxTier };
      }
    })()`);
    lastState = st;
    if (st.merges >= 1) note('m1', 'first merge');
    if (st.sells >= 1) note('s1', 'first sale');
    if (st.orders >= 1) note('o1', 'first order filled');
    if (st.clerk >= 1) note('c1', 'Clerk hired');
    if (st.goldens >= 1) note('g1', 'first golden treasure');
    if (seen.has('m1') && seen.has('s1') && seen.has('o1') && seen.has('c1')) break;
    await sleep(200);
  }
  console.log('EVENTS', JSON.stringify(events, null, 2));
  console.log('FINAL', JSON.stringify(lastState));

  // --- Functional checks (state injection, not pacing claims) ---
  const fx = {};
  // Golden path: force the roll, merge two tier-5s, expect a golden tier-6 + collection entry.
  fx.golden = await evaluate(cdp, `(() => {
    const before = S.stats.goldens;
    S.board = S.board.map(() => null);
    S.board[0] = { line: 'book', tier: 5, golden: false };
    S.board[1] = { line: 'book', tier: 5, golden: false };
    const realRandom = Math.random;
    Math.random = () => 0.001; // force golden roll
    document.querySelectorAll('.cell')[0].click();
    document.querySelectorAll('.cell')[1].click();
    Math.random = realRandom;
    const got = S.board[1];
    const modal = document.querySelector('.modal');
    const okBtn = document.getElementById('gmOk');
    if (okBtn) okBtn.click();
    return { golden: got && got.golden, tier: got && got.tier, coll: !!S.goldens['book-6'],
      gained: S.stats.goldens - before, modalShown: !!modal };
  })()`);
  // Masterpiece: two tier-6s merge into a 250-coin collector sale.
  fx.masterpiece = await evaluate(cdp, `(() => {
    const before = S.coins;
    S.board = S.board.map(() => null);
    S.board[0] = { line: 'clock', tier: 6, golden: false };
    S.board[1] = { line: 'clock', tier: 6, golden: false };
    document.querySelectorAll('.cell')[0].click();
    document.querySelectorAll('.cell')[1].click();
    return { paid: Math.floor(S.coins - before), masterpieces: S.stats.masterpieces };
  })()`);
  // Save round-trip.
  fx.save = await evaluate(cdp, `(() => {
    S.coins = 12345; saveLocal();
    return localStorage.getItem('merge-attic-save-v1').includes('"coins":12345');
  })()`);
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2500);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  fx.saveReload = await evaluate(cdp, `Math.floor(S.coins)`);
  // Music: real mouse gesture, then check AudioContext + scheduler.
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 600, y: 300, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 600, y: 300, button: 'left', clickCount: 1 });
  await sleep(1500);
  fx.music = await evaluate(cdp, `(() => {
    if (typeof Music === 'undefined') return { present: false };
    return { present: true, ...Music.debug() };
  })()`);
  // Dust motes frame-rate independence: measure a mid-board mote's y-rate over 2 s
  // (a mote near the edge may wrap mid-measurement, which would corrupt the rate).
  fx.motes = await evaluate(cdp, `new Promise((res) => {
    const m = motes.find((x) => x.y > 0.3 && x.y < 0.7) || motes[0];
    if (!m) return res({ motes: 0 });
    const y1 = m.y, n1 = performance.now();
    setTimeout(() => res({ motes: motes.length,
      ratePerSec: +Math.abs((m.y - y1) / ((performance.now() - n1) / 1000)).toFixed(4),
      vy: Math.abs(m.vy) }), 2000);
  })`);
  console.log('FUNCTIONAL', JSON.stringify(fx, null, 2));

  const errs = consoleErrors(cdp).filter((e) => {
    const txt = JSON.stringify(e);
    return !txt.includes('ERR_TUNNEL') && !txt.includes('fonts.g') && !txt.includes('sdk.crazygames');
  });
  console.log('JS CONSOLE ERRORS (excluding network):', errs.length);
  errs.forEach((e) => console.log(JSON.stringify(e).slice(0, 800)));
} finally {
  await cdp.close();
}
