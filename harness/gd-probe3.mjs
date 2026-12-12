import { launch, evaluate, sleep, consoleErrors } from './cdp.mjs';
const cdp = await launch({ width: 1280, height: 800, port: 9228 });
try {
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable'); await cdp.send('Log.enable');
  await cdp.send('Page.navigate', { url: 'file:///home/hatch/workspace/merge-mart/gd/merge-attic-gd.html' });
  await sleep(3000);
  const r = await evaluate(cdp, `(() => {
    const b = document.createElement('button'); b.id = 'wbOk'; document.body.appendChild(b);
    b.click(); b.remove();
    return { clicked: true, errorsSoFar: 0 };
  })()`);
  await sleep(500);
  const errs = consoleErrors(cdp).filter((e) => !JSON.stringify(e).includes('ERR_TUNNEL') && !JSON.stringify(e).includes('fonts.g'));
  console.log(JSON.stringify({ ...r, jsErrors: errs.length }));
} finally { await cdp.close(); }
