// One-off: plant tier 4/5/6 + golden items and screenshot the board (tier rims/gloss check).
import { launch, evaluate, sleep } from './cdp.mjs';
import { writeFileSync } from 'node:fs';

const GAME = 'file:///home/hatch/workspace/merge-mart/index.html';
const cdp = await launch({ width: 1280, height: 1000, port: 9228 });
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(2500);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  await evaluate(cdp, `(() => {
    S.board = S.board.map(() => null);
    S.board[0] = { line: 'clock', tier: 4, golden: false };
    S.board[1] = { line: 'clock', tier: 5, golden: false };
    S.board[2] = { line: 'clock', tier: 6, golden: false };
    S.board[5] = { line: 'porc', tier: 6, golden: true };
    S.board[6] = { line: 'book', tier: 5, golden: false };
    S.board[7] = { line: 'porc', tier: 4, golden: false };
    refresh(true);
    const tiles = Array.from(document.querySelectorAll('.cell .tile')).map((t) => t.className);
    return { tiles, chips: document.querySelectorAll('.tchip').length };
  })()`).then((r) => console.log('TILES', JSON.stringify(r)));
  await sleep(600);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('/home/hatch/workspace/merge-mart/audit/v3-tiers.png', Buffer.from(r.data, 'base64'));
  console.log('wrote v3-tiers.png');
} finally {
  await cdp.close();
}
