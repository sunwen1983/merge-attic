// Minimal CDP driver for headless Chromium (no external deps; Node 24 has global WebSocket).
// Usage: import { launch, sleep } from './cdp.mjs'
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

export { sleep };

const CHROME = process.env.CHROME_BIN ||
  `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell`;

export async function launch({ width = 1920, height = 1080, port = 9222, extraArgs = [] } = {}) {
  // Unique profile per launch: localStorage for file:// is shared per profile,
  // and a reused profile dir silently resurrects old saves (seenHelp=true,
  // stale coins), which made "fresh load" checks lie. Fresh dir every run.
  const profile = `/tmp/antastic-chrome-${port}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const proxy = process.env.https_proxy || process.env.HTTPS_PROXY || '';
  const args = [
    '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    '--autoplay-policy=no-user-gesture-required',
    '--hide-scrollbars',
    ...(proxy ? [`--proxy-server=${proxy}`] : []),
    ...extraArgs,
    'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); });

  // Wait for DevTools HTTP endpoint.
  const base = `http://127.0.0.1:${port}`;
  let targets = null;
  for (let i = 0; i < 100; i++) {
    try {
      const res = await fetch(`${base}/json/list`);
      if (res.ok) { targets = await res.json(); break; }
    } catch { /* not up yet */ }
    await sleep(200);
  }
  if (!targets) {
    proc.kill();
    throw new Error('DevTools endpoint never came up. stderr tail:\n' + stderr.slice(-2000));
  }
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve; ws.onerror = (e) => reject(new Error('WS error: ' + e.message));
  });
  let msgId = 0;
  const pending = new Map();
  const events = [];
  const handlers = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) reject(new Error(JSON.stringify(m.error)));
      else resolve(m.result);
    } else if (m.method) {
      events.push(m);
      const h = handlers.get(m.method);
      if (h) { try { h(m.params); } catch (e) { console.error('handler error', e); } }
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return {
    proc, send, events,
    on(method, fn) { handlers.set(method, fn); },
    async close() {
      try { ws.close(); } catch {}
      proc.kill();
      await sleep(300);
    },
  };
}

export async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    throw new Error('evaluate failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 2000));
  }
  return r.result.value;
}

export function consoleErrors(cdp) {
  return cdp.events.filter((e) =>
    (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') ||
    (e.method === 'Runtime.exceptionThrown') ||
    (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
}

export async function waitFor(cdp, fn, timeoutMs = 30000, pollMs = 250) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { if (await fn()) return true; } catch {}
    await sleep(pollMs);
  }
  return false;
}
