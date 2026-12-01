// Debug: fresh load — does the help modal appear? What is S / Music.debug() at boot?
import { launch, evaluate, sleep, waitFor } from './cdp.mjs';

const GAME = 'file:///home/hatch/workspace/merge-mart/index.html';
const cdp = await launch({ width: 1280, height: 1000, port: 9241 });
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(3000);
  console.log('t=3s modal:', await evaluate(cdp, `!!document.querySelector('.modal')`));
  console.log('t=3s seenHelp:', await evaluate(cdp, `S.seenHelp`));
  console.log('t=3s modalRoot len:', await evaluate(cdp, `document.getElementById('modalRoot').innerHTML.length`));
  console.log('t=3s S:', await evaluate(cdp, `({ coins: S.coins, maxTier: S.maxTier, helpers: S.helpers })`));
  // Click somewhere neutral (header logo area) to start music, then probe.
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 100, y: 20, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 100, y: 20, button: 'left', clickCount: 1 });
  await sleep(1500);
  console.log('music debug:', await evaluate(cdp, `Music.debug()`));
  console.log('bassLevel direct:', await evaluate(cdp, `({ helpers: S.helpers, maxTier: S.maxTier })`));
  // Now the reload path the audit uses.
  await evaluate(cdp, `localStorage.removeItem('merge-attic-save-v1'); location.reload();`);
  await sleep(3000);
  console.log('after reload t=3s modal:', await evaluate(cdp, `!!document.querySelector('.modal')`));
  console.log('after reload seenHelp:', await evaluate(cdp, `S.seenHelp`));
} finally {
  await cdp.close();
}
