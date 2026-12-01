// Audio dead-state repro: start() with NO user gesture, then real trusted clicks.
// Deliberately launches Chromium WITHOUT --autoplay-policy=no-user-gesture-required,
// so the browser enforces the real autoplay policy like a user's browser.
// Run: node audio-repro.mjs
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell`;
const port = 9233;
const profile = `/tmp/audio-repro-${port}-${Date.now()}`;
const proc = spawn(CHROME, [
  '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--window-size=1280,1000', '--hide-scrollbars', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });
let stderr = '';
proc.stderr.on('data', (d) => { stderr += d.toString(); });

const base = `http://127.0.0.1:${port}`;
let targets = null;
for (let i = 0; i < 100; i++) {
  try { const res = await fetch(`${base}/json/list`); if (res.ok) { targets = await res.json(); break; } } catch {}
  await sleep(200);
}
if (!targets) { console.log('no devtools', stderr.slice(-2000)); process.exit(1); }
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0; const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { resolve, reject } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++msgId; pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});
const evl = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 1000));
  return r.result.value;
};
const click = async (x, y) => {
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
};

await send('Runtime.enable'); await send('Page.enable');
await send('Page.navigate', { url: 'file:///home/hatch/workspace/merge-mart/index.html' });
await sleep(2500);
console.log('fresh:', JSON.stringify(await evl('Music.debug()')));
// Simulate a start attempt with NO user gesture.
await evl('Music.start()');
await sleep(600);
console.log('after no-gesture start():', JSON.stringify(await evl('Music.debug()')));
// Real trusted click 1 (dismisses help modal if present) — counts as a user gesture.
await click(640, 400);
await sleep(800);
console.log('after real click 1:', JSON.stringify(await evl('Music.debug()')));
// Real trusted click 2 on the board area (triggers a pick SFX in a gesture).
await click(500, 350);
await sleep(800);
console.log('after real click 2:', JSON.stringify(await evl('Music.debug()')));
console.log('sfx ctx state:', await evl('SoundFX.ctx() ? SoundFX.ctx().state : "none"'));
ws.close(); proc.kill();
process.exit(0);
