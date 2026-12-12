// Focused probe: why didn't the pre-roll flag flip on helpOk click?
import { launch, evaluate, sleep } from './cdp.mjs';

const GAME = 'file:///home/hatch/workspace/merge-mart/gd/merge-attic-gd.html';
const cdp = await launch({ width: 1280, height: 800, port: 9226 });
try {
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.navigate', { url: GAME });
  await sleep(3000);
  console.log('state@3s:', JSON.stringify(await evaluate(cdp, `(() => {
    const b = document.getElementById('helpOk');
    const modal = document.getElementById('modalRoot');
    return {
      helpOkExists: !!b,
      helpOkText: b ? b.textContent : null,
      modalHtml: modal ? modal.innerHTML.length : 0,
      seenHelp: S.seenHelp,
      preRollShown: gdPreRollShown,
    };
  })()`)));
  // Instrument: record every document click target.
  await evaluate(cdp, `window.__probeClicks = [];
    document.addEventListener('click', (e) => {
      window.__probeClicks.push({ target: e.target && e.target.id, closest: e.target && e.target.closest ? !!e.target.closest('#helpOk') : null });
    });`);
  await evaluate(cdp, `(() => { const b = document.getElementById('helpOk'); if (b) b.click(); })()`);
  await sleep(500);
  console.log('after click:', JSON.stringify(await evaluate(cdp, `({
    probeClicks: window.__probeClicks,
    preRollShown: gdPreRollShown,
    helpOkStillThere: !!document.getElementById('helpOk'),
  })`)));
} finally {
  await cdp.close();
}
