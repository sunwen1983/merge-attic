// Record a real-gameplay preview video via CDP screencast.
// Usage: node record.mjs <landscape|portrait> [playSeconds] [port]
// Writes frames to /tmp/merge-attic-frames/<kind>/; mp4 assembly via assemble.sh.
import { launch, evaluate, sleep } from './cdp.mjs';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';

const kind = process.argv[2] || 'landscape';
const playSec = Number(process.argv[3] || 16);
const port = Number(process.argv[4] || 9226);
const W = kind === 'portrait' ? 1080 : 1920;
const H = kind === 'portrait' ? 1620 : 1080;
const GAME = 'file:///home/hatch/workspace/merge-mart/index.html';
const FRAME_DIR = `/tmp/merge-attic-frames/${kind}`;
rmSync(FRAME_DIR, { recursive: true, force: true });
mkdirSync(FRAME_DIR, { recursive: true });

const cdp = await launch({ width: W, height: H, port });
let frames = 0;
let lastTs = 0;
cdp.on('Page.screencastFrame', async (p) => {
  frames++;
  const n = String(frames).padStart(4, '0');
  writeFileSync(`${FRAME_DIR}/frame-${n}.jpg`, Buffer.from(p.data, 'base64'));
  lastTs = p.metadata.timestamp;
  await cdp.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
});
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2500);
  await evaluate(cdp, `localStorage.removeItem('merge-attic-save-v1'); location.reload();`);
  await sleep(2500);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 78, everyNthFrame: 1, maxWidth: W, maxHeight: H });
  const t0 = Date.now();
  let goldenClosedAt = 0;
  while (Date.now() - t0 < playSec * 1000) {
    const elapsed = (Date.now() - t0) / 1000;
    const st = await evaluate(cdp, `(() => {
      const clickCell = (i) => { const el = document.querySelectorAll('.cell')[i]; if (el) el.click(); };
      const ready = document.querySelector('.order.ready');
      if (ready) { ready.click(); return { acted: 'order' }; }
      const map = {};
      let pair = null;
      S.board.forEach((it, i) => {
        if (!it) return;
        const k = it.line + '-' + it.tier;
        if (map[k] !== undefined) pair = [map[k], i];
        else map[k] = i;
      });
      if (pair) { clickCell(pair[0]); clickCell(pair[1]); return { acted: 'merge' }; }
      const rb = document.getElementById('rummageBtn');
      if (rb && !rb.disabled) { rb.click(); return { acted: 'rummage' }; }
      return { acted: 'idle',
        goldenModal: !!document.getElementById('gmOk') };
    })()`);
    // Close a golden modal ~1.5s after it appears.
    if (st.goldenModal && !goldenClosedAt) goldenClosedAt = Date.now();
    if (goldenClosedAt && Date.now() - goldenClosedAt > 1500) {
      await evaluate(cdp, `document.getElementById('gmOk').click()`);
      goldenClosedAt = 0;
    }
    // Portrait: scroll down mid-video so the shop/orders are visible too.
    if (kind === 'portrait' && elapsed > 8 && elapsed < 13) {
      await evaluate(cdp, `window.scrollTo(0, 300)`);
    } else if (kind === 'portrait' && elapsed >= 13) {
      await evaluate(cdp, `window.scrollTo(0, 0)`);
    }
    await sleep(180);
  }
  await cdp.send('Page.stopScreencast');
  await sleep(500);
  console.log(`FRAMES ${kind}: ${frames} (lastTs ${lastTs})`);
} finally {
  await cdp.close();
}
