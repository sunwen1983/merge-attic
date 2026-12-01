// Take gameplay screenshots: a fresh board and a built-up shop (for covers/gallery).
// Usage: node shots.mjs [port]
// Writes to /home/hatch/workspace/merge-mart/assets/screenshot-*.png
import { launch, evaluate, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const GAME = 'file:///home/hatch/workspace/merge-mart/index.html';
const OUT = '/home/hatch/workspace/merge-mart/assets';
const port = Number(process.argv[2] || 9227);

async function shot(cdp, name, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(600);
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/${name}`, Buffer.from(r.data, 'base64'));
  console.log('wrote', name);
}

const cdp = await launch({ width: 1920, height: 1080, port });
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2500);
  await evaluate(cdp, `localStorage.removeItem('merge-attic-save-v1'); location.reload();`);
  await sleep(2500);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  await sleep(800);
  // Fresh board shot (portrait-ish crop via metrics).
  await shot(cdp, 'screenshot-board.png', 1280, 1000);
  // Build up a rich shop: rummage + merge + fill orders for ~45s, then shoot.
  const end = Date.now() + 45000;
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
      const rb = document.getElementById('rummageBtn');
      if (rb && !rb.disabled) { rb.click(); return; }
      const clerkBtn = document.querySelector('[data-h="clerk"]');
      if (clerkBtn && !clerkBtn.disabled) clerkBtn.click();
    })()`);
    await sleep(200);
  }
  await evaluate(cdp, `(() => { const b = document.getElementById('gmOk'); if (b) b.click(); })()`);
  await sleep(500);
  const state = await evaluate(cdp, `({ coins: Math.floor(S.coins), merges: S.stats.merges, orders: S.stats.orders, clerk: S.helpers.clerk, maxTier: S.maxTier })`);
  console.log('BUILT STATE', JSON.stringify(state));
  await shot(cdp, 'screenshot-shop.png', 1920, 1080);
  await shot(cdp, 'screenshot-shop-portrait.png', 1080, 1620);
} finally {
  await cdp.close();
}
