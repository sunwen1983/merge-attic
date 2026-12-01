// Targeted checks: lore modal via collection click, music progression over time,
// masterpiece fanfare distinctness, sell-tier-1s, denied sound wiring.
// Usage: node probe2.mjs [port]
import { launch, evaluate, sleep, consoleErrors } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const GAME = 'file:///home/hatch/workspace/merge-mart/index.html';
const OUT = '/home/hatch/workspace/merge-mart/audit';
const port = Number(process.argv[2] || 9253);

async function shot(cdp, name, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(600);
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/${name}`, Buffer.from(r.data, 'base64'));
  console.log('wrote', name);
}

const cdp = await launch({ width: 1280, height: 1000, port });
const res = {};
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2500);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  // 1) Lore modal: force two goldens into the collection, click one.
  res.lore = await evaluate(cdp, `(() => {
    S.goldens['clock-1'] = true;
    S.goldens['book-6'] = true;
    refresh(true);
    const items = document.querySelectorAll('.coll .citem.got');
    if (!items.length) return { gotCount: 0 };
    items[0].click();
    const m = document.querySelector('.modal');
    const txt = m ? m.textContent : '';
    const ok = document.getElementById('lmOk');
    if (ok) ok.click();
    return { gotCount: items.length, modalShown: !!m, hasLore: txt.includes('lighthouse') || txt.includes('midnight'), hasPrice: txt.includes('coins') };
  })()`);
  // 2) Sell tier-1s: plant three tier-1s, click the button.
  res.sellOnes = await evaluate(cdp, `(() => {
    S.board = S.board.map(() => null);
    S.board[0] = { line: 'clock', tier: 1, golden: false };
    S.board[1] = { line: 'porc', tier: 1, golden: false };
    S.board[2] = { line: 'book', tier: 1, golden: false };
    S.board[3] = { line: 'clock', tier: 3, golden: false };
    const before = Math.floor(S.coins);
    refresh(true);
    const btn = document.getElementById('sellOnesBtn');
    const enabled = btn && !btn.disabled;
    if (enabled) btn.click();
    return { enabled, gained: Math.floor(S.coins) - before, remaining: S.board.filter(Boolean).length };
  })()`);
  // 3) Music progression: run ~40s and sample the progression + bass as the shop grows.
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 100, y: 20, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 100, y: 20, button: 'left', clickCount: 1 });
  const samples = [];
  for (let i = 0; i < 5; i++) {
    await sleep(8000);
    samples.push(await evaluate(cdp, `Music.debug()`));
    // Grow the shop a bit between samples so the bass level can move.
    await evaluate(cdp, `(() => { S.helpers.clerk = Math.min(3, S.helpers.clerk + 1); S.maxTier = Math.min(6, S.maxTier + 1); })()`);
  }
  res.musicSamples = samples;
  res.musicProgressions = [...new Set(samples.map((s) => s.progression))];
  res.bassRange = [Math.min(...samples.map((s) => s.bass)), Math.max(...samples.map((s) => s.bass))];
  // 4) Masterpiece: two tier-6s merge -> fanfare + shake class present.
  res.masterpiece = await evaluate(cdp, `(() => {
    S.board = S.board.map(() => null);
    S.board[0] = { line: 'porc', tier: 6, golden: false };
    S.board[1] = { line: 'porc', tier: 6, golden: false };
    const before = Math.floor(S.coins);
    document.querySelectorAll('.cell')[0].click();
    document.querySelectorAll('.cell')[1].click();
    return { paid: Math.floor(S.coins) - before,
      shake: document.querySelector('.board-wrap').classList.contains('shake'),
      toast: document.getElementById('toast').textContent };
  })()`);
  // 5) Mobile re-shoot after the actions-row fix.
  await shot(cdp, 'after2-mobile.png', 390, 844);
  await shot(cdp, 'after2-board.png', 1280, 1000);
  const errs = consoleErrors(cdp).filter((e) => {
    const txt = JSON.stringify(e);
    return !txt.includes('ERR_TUNNEL') && !txt.includes('fonts.g') && !txt.includes('sdk.crazygames');
  });
  res.jsErrors = errs.length;
  console.log('PROBE2', JSON.stringify(res, null, 2));
} finally {
  await cdp.close();
}
