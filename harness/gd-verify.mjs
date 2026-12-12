// GD verification for ~/workspace/merge-mart/gd/merge-attic-gd.html
// Usage: node gd-verify.mjs [--blocked]
//   --blocked : resolve the GD CDN host to 127.0.0.1 so the SDK script fails
//               to load; the game must still play with 0 JS errors.
// Checks: GD_OPTIONS present, SDK network requests + events fired,
// pre-roll flag, first merge, first sale, save round-trip, rewarded-ad
// fallback (simulated break grants the reward), pause/resume wiring.
import { launch, evaluate, consoleErrors, sleep } from './cdp.mjs';

const GAME = 'file:///home/hatch/workspace/merge-mart/gd/merge-attic-gd.html';
const blocked = process.argv.includes('--blocked');
const port = blocked ? 9225 : 9224;

const cdp = await launch({
  width: 1920, height: 1080, port,
  extraArgs: blocked
    ? ['--host-resolver-rules=MAP html5.api.gamedistribution.com 127.0.0.1']
    : [],
});
const out = { mode: blocked ? 'blocked-cdn' : 'online' };
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(4000); // let SDK script load + game boot + help modal appear

  const gdState = () => evaluate(cdp, `(() => ({
    gdOptions: typeof window.GD_OPTIONS !== 'undefined'
      ? { gameId: window.GD_OPTIONS.gameId, hasOnEvent: typeof window.GD_OPTIONS.onEvent === 'function' }
      : null,
    gdEvents: (window.__gdEvents || []).map((e) => e.name),
    gdReady: typeof gdReady !== 'undefined' ? gdReady : 'n/a',
    gdsdk: typeof window.gdsdk,
    gdFailed: !!window.__gdFailed,
    gdPaused: !!window.__gdPaused,
    preRollShown: typeof gdPreRollShown !== 'undefined' ? gdPreRollShown : 'n/a',
  }))()`);
  out.sdkAfterLoad = await gdState();
  out.gdRequests = cdp.events
    .filter((e) => e.method === 'Network.requestWillBeSent')
    .map((e) => e.params.request.url)
    .filter((u) => u.includes('gamedistribution'));
  out.gdFailedRequests = cdp.events
    .filter((e) => e.method === 'Network.loadingFailed')
    .map((e) => ({ url: cdp.events.find((x) => x.method === 'Network.requestWillBeSent' && x.params.requestId === e.params.requestId)?.params.request.url, error: e.params.errorText }))
    .filter((x) => x.url && x.url.includes('gamedistribution'));

  // First load on a fresh profile: the first-run help modal appears.
  // (Do NOT clear-then-reload here: the game's beforeunload handler
  // re-saves on navigation, so a reload resurrects seenHelp=true and the
  // modal legitimately does not reappear. Fresh profile == fresh state.)
  const { waitFor } = await import('./cdp.mjs');
  const helpAppeared = await waitFor(cdp, async () => {
    try { return await evaluate(cdp, `!!document.getElementById('helpOk')`); } catch { return false; }
  }, 60000);
  out.helpAppeared = helpAppeared;
  out.fontsLoaded = await evaluate(cdp, `document.fonts.check('700 20px Fredoka')`);
  out.allFailedRequests = cdp.events
    .filter((e) => e.method === 'Network.loadingFailed')
    .map((e) => ({
      url: (cdp.events.find((x) => x.method === 'Network.requestWillBeSent' && x.params.requestId === e.params.requestId) || {}).params?.request.url,
      error: e.params.errorText,
    }))
    .filter((x) => x.url);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  await sleep(500);
  out.afterHelpOk = await gdState();

  // Scripted play: merge the two pre-placed pairs, then sell one item.
  const play = await evaluate(cdp, `(() => {
    const clickCell = (i) => { const el = document.querySelectorAll('.cell')[i]; if (el) el.click(); };
    const map = {};
    let pair = null;
    S.board.forEach((it, i) => {
      if (!it) return;
      const k = it.line + '-' + it.tier;
      if (map[k] !== undefined) pair = [map[k], i];
      else map[k] = i;
    });
    if (pair) { clickCell(pair[0]); clickCell(pair[1]); }
    const merges = S.stats.merges;
    // Sell the cheapest non-golden item.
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
    }
    return { merges, sells: S.stats.sells, coins: Math.floor(S.coins) };
  })()`);
  out.play = play;

  // Save round-trip.
  out.save = await evaluate(cdp, `(() => {
    S.coins = 12345; saveLocal();
    return localStorage.getItem('merge-attic-save-v1').includes('"coins":12345');
  })()`);
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(3000);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  out.saveReloadCoins = await evaluate(cdp, `Math.floor(S.coins)`);

  // Rewarded-ad fallback: click the free-stock ad button. With the
  // placeholder gameId the SDK cannot serve a real ad, so the simulated
  // break must run and grant the reward (3 free items, S.ads.stock set).
  const before = await evaluate(cdp, `({ board: S.board.filter(Boolean).length, stock: S.ads.stock || 0 })`);
  await evaluate(cdp, `(() => { const b = document.getElementById('adStockBtn'); if (b) b.click(); })()`);
  await sleep(4500);
  const after = await evaluate(cdp, `({ board: S.board.filter(Boolean).length, stock: S.ads.stock || 0, playing: !!document.getElementById('adStockBtn').dataset.playing })`);
  out.rewardedFallback = { before, after, granted: after.stock > before.stock };

  // Pause/resume wiring: dispatch the SDK events directly (as the SDK would).
  out.pauseResume = await evaluate(cdp, `(() => {
    const musicBefore = (typeof Music !== 'undefined') ? Music.debug().started : 'n/a';
    window.__gdHandleEvent({ name: 'SDK_GAME_PAUSE' });
    const paused = !!window.__gdPaused;
    const musicPaused = (typeof Music !== 'undefined') ? Music.debug().started : 'n/a';
    window.__gdHandleEvent({ name: 'SDK_GAME_START' });
    const resumed = !window.__gdPaused;
    return { musicBefore, paused, musicPaused, resumed };
  })()`);
  // Rewarded-complete wiring: arm a pending reward, then complete it.
  out.rewardWire = await evaluate(cdp, `(() => {
    let granted = false;
    gdPendingReward = { grant: () => { granted = true; }, abort: () => {} };
    window.__gdHandleEvent({ name: 'SDK_REWARDED_WATCH_COMPLETE' });
    return { granted };
  })()`);

  // Console errors: network noise (fonts / proxy) excluded, same as verify.mjs,
  // but GD-related failures are reported separately above and must be zero here.
  const errs = consoleErrors(cdp).filter((e) => {
    const txt = JSON.stringify(e);
    return !txt.includes('ERR_TUNNEL') && !txt.includes('fonts.g');
  });
  out.jsErrors = errs.length;
  out.jsErrorDetails = errs.map((e) => JSON.stringify(e).slice(0, 500));

  console.log(JSON.stringify(out, null, 2));
} finally {
  await cdp.close();
}
