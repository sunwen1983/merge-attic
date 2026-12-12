// Decisive probe: does the help modal appear after removeItem + location.reload()?
import { launch, evaluate, sleep, waitFor } from './cdp.mjs';

const GAME = 'file:///home/hatch/workspace/merge-mart/gd/merge-attic-gd.html';
const cdp = await launch({ width: 1280, height: 800, port: 9227 });
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(3000);
  console.log('fresh load:', JSON.stringify(await evaluate(cdp, `({
    helpOk: !!document.getElementById('helpOk'),
    seenHelp: S.seenHelp,
    readyState: document.readyState,
  })`)));
  const r = await evaluate(cdp, `(() => { localStorage.removeItem('merge-attic-save-v1'); location.reload(); return 'reloading'; })()`);
  console.log('reload call returned:', r);
  for (let i = 0; i < 10; i++) {
    await sleep(2000);
    try {
      console.log(`t+${(i + 1) * 2}s:`, JSON.stringify(await evaluate(cdp, `({
        helpOk: !!document.getElementById('helpOk'),
        seenHelp: typeof S !== 'undefined' ? S.seenHelp : 'S-undefined',
        readyState: document.readyState,
        modalLen: (document.getElementById('modalRoot') || {}).innerHTML
          ? document.getElementById('modalRoot').innerHTML.length : 0,
      })`)));
    } catch (e) { console.log(`t+${(i + 1) * 2}s: evaluate failed:`, String(e).slice(0, 120)); }
  }
} finally {
  await cdp.close();
}
