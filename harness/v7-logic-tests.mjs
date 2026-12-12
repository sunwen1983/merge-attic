// Merge Attic v7 logic tests — save export/import + backup slot, donation
// moment card, daily-bonus rescale + free offline double, first-minute guide.
// Loads the REAL inline <script> from index.html into a vm context with a
// minimal fake DOM (same harness as v4), then drives the actual functions.
// Run: node harness/v7-logic-tests.mjs   (exit 1 on any failure)

import fs from "node:fs";
import vm from "node:vm";

const ROOT = new URL("..", import.meta.url).pathname;
const html = fs.readFileSync(ROOT + "index.html", "utf8");
const scriptSrc = html.match(/<script>\n([\s\S]*)\n<\/script>/)[1];

/* ---------- minimal fake DOM ---------- */
class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parent = null;
    this.dataset = {};
    this.style = { setProperty(k, v) { this[k] = v; } };
    this._class = new Set();
    this._html = "";
    this.textContent = "";
    this.listeners = {};
    this._rect = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 };
    this.disabled = false;
  }
  get className() { return [...this._class].join(" "); }
  set className(v) { this._class = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get innerHTML() { return this._html; }
  set innerHTML(v) {
    this._html = v;
    this.children = [];
    if (v) parseHTML(this, v);
  }
  get classList() {
    const self = this;
    return {
      add: (...c) => c.forEach((x) => self._class.add(x)),
      remove: (...c) => c.forEach((x) => self._class.delete(x)),
      toggle: (c, f) => { if (f === undefined) f = !self._class.has(c); f ? self._class.add(c) : self._class.delete(c); },
      contains: (c) => self._class.has(c),
    };
  }
  addEventListener(t, fn, opts) { (this.listeners[t] ||= []).push({ fn, once: !!(opts && opts.once) }); }
  removeEventListener(t, fn) { if (this.listeners[t]) this.listeners[t] = this.listeners[t].filter((l) => l.fn !== fn); }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  remove() { if (this.parent) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent = null; } }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (el) => { for (const ch of el.children) { if (matches(ch, sel)) out.push(ch); walk(ch); } };
    walk(this);
    return out;
  }
  getBoundingClientRect() { return { ...this._rect }; }
  closest(sel) { let el = this; while (el) { if (matches(el, sel)) return el; el = el.parent; } return null; }
}
function matches(el, sel) {
  if (sel === "i") return el.tagName === "I";
  if (sel.startsWith("#")) return el._id === sel.slice(1);
  const m = sel.match(/^\.([\w-]+)(?:\[data-i="(\d+)"\])?$/);
  if (m) return el._class.has(m[1]) && (m[2] === undefined || String(el.dataset.i) === m[2]);
  return false;
}
/* Minimal innerHTML parser: enough for the game's template strings
   (div/span/button/i/svg/path/circle/rect, class/id/data-* attributes).
   Text nodes are dropped — tests only need structure, classes and ids. */
function parseHTML(parent, html) {
  const stack = [parent];
  const tagRe = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = tagRe.exec(html))) {
    const [full, tag, attrs, selfClose] = m;
    if (full.startsWith("</")) { if (stack.length > 1) stack.pop(); continue; }
    const el = new El(tag);
    const attrRe = /([\w-]+)="([^"]*)"/g;
    let am;
    while ((am = attrRe.exec(attrs))) {
      const [, k, v] = am;
      if (k === "class") el.className = v;
      else if (k === "id") el._id = v;
      else if (k.startsWith("data-")) el.dataset[k.slice(5)] = v;
      // style and other attrs: not needed by tests, skipped
    }
    stack[stack.length - 1].appendChild(el);
    if (!selfClose) stack.push(el);
  }
}
function fire(el, type, ev = {}) {
  const list = (el.listeners[type] || []).slice();
  for (const l of list) {
    l.fn(ev);
    if (l.once) el.removeEventListener(type, l.fn);
  }
}

function makeCtx(src, hook, opts = {}) {
  const byId = {};
  const wrap = new El("div");
  wrap.className = "board-wrap panel";
  wrap._rect = { left: 0, top: 0, width: 535, height: 428, right: 535, bottom: 428 };
  const board = new El("div");
  board._rect = { left: 0, top: 0, width: 535, height: 428, right: 535, bottom: 428 };
  wrap.appendChild(board);
  byId.board = board;
  const collBar = new El("div");
  collBar.appendChild(new El("i"));
  byId.collBar = collBar;
  byId.toast = new El("div");
  byId.modalRoot = new El("div");
  const localStorageStub = {
    _m: new Map(),
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null; },
    setItem(k, v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  };
  const winListeners = {};
  const windowStub = {
    addEventListener(t, fn, opts) { (winListeners[t] ||= []).push({ fn, once: !!(opts && opts.once) }); },
    removeEventListener(t, fn) { if (winListeners[t]) winListeners[t] = winListeners[t].filter((l) => l.fn !== fn); },
    open: () => {},
    AudioContext: undefined,
    webkitAudioContext: undefined,
    CrazyGames: undefined,
  };
  function findByIdInTrees(id) {
    const walk = (el) => {
      for (const ch of el.children) {
        if (ch._id === id) return ch;
        const hit = walk(ch);
        if (hit) return hit;
      }
      return null;
    };
    for (const root of Object.values(byId)) {
      const hit = walk(root);
      if (hit) return hit;
    }
    return null;
  }
  const documentStub = {
    body: new El("body"),
    getElementById: (id) => findByIdInTrees(id) || (byId[id] ||= new El("div")),
    querySelector: (sel) => {
      if (sel === ".board-wrap") return wrap;
      if (sel.startsWith(".cell")) return board.querySelector(sel);
      return null;
    },
    querySelectorAll: (sel) => (sel === ".cell" ? board.querySelectorAll(sel) : []),
    createElement: (tag) => new El(tag),
    addEventListener: () => {},
    elementFromPoint: (x, y) => {
      for (const cell of board.children) {
        const r = cell._rect;
        if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return cell;
      }
      return null;
    },
  };
  const ctx = vm.createContext({
    console, window: windowStub, document: documentStub, localStorage: localStorageStub,
    navigator: opts.navigator || {},
    btoa, atob, escape, unescape,
    requestAnimationFrame: () => {}, performance: { now: () => Date.now() },
    setTimeout, clearTimeout, setInterval, clearInterval,
  });
  vm.runInContext(src + "\n;globalThis.__T = (" + hook + ");", ctx);
  vm.runInContext("Math.random = () => 0.5;", ctx); // deterministic: never golden
  const T = ctx.__T;
  const fireWin = (t, ev = {}) => {
    const list = (winListeners[t] || []).slice();
    for (const l of list) {
      l.fn(ev);
      if (l.once) windowStub.removeEventListener(t, l.fn);
    }
  };
  return { T, ctx, byId, board, wrap, localStorageStub, winListeners, fireWin };
}

const HOOK = `{
  getS: () => S, setS: (v) => { S = v; },
  freshState, loadLocal, saveLocal, refresh, tryMerge, sellSelected,
  exportSaveCode, importSaveCode, applySave,
  dailyScale, nextDailyReward, claimDaily, dailyClaimable, todayStr,
  showWelcomeBack, firstMergePair, renderBoard, renderHint,
  checkChapterAdvance, queueSupportCard, showSupportCard, closeModal,
  getPendingSupport: () => pendingSupport,
  getRestored: () => restoredFromBackup,
  SAVE_KEY, SAVE_BACKUP_KEY,
}`;

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log("  ok  " + name); }
  else { fail++; console.log("FAIL  " + name); }
}
function fresh() {
  const env = makeCtx(scriptSrc, HOOK);
  env.T.setS(env.T.freshState());
  env.T.refresh(true);
  return env;
}

console.log("== save export/import round-trip ==");
{
  const { T } = fresh();
  const S = T.getS();
  S.coins = 1234; S.maxTier = 4; S.helpers.clerk = 2;
  S.board[7] = { line: "book", tier: 3, golden: true };
  S.goldens["book-3"] = true; S.stats.merges = 42;
  const code = T.exportSaveCode();
  ok(code.startsWith("MA1."), "export code has MA1. prefix");
  // wipe to a brand-new shop, then import
  T.setS(T.freshState());
  ok(T.getS().coins === 25, "state wiped before import");
  ok(T.importSaveCode(code) === true, "import accepts exported code");
  const R = T.getS();
  ok(R.coins === 1234 && R.maxTier === 4 && R.helpers.clerk === 2, "coins/tier/helpers restored");
  ok(R.board[7] && R.board[7].line === "book" && R.board[7].golden === true, "board item restored");
  ok(R.goldens["book-3"] === true && R.stats.merges === 42, "collection/stats restored");
  ok(T.importSaveCode("  " + code + "\n") === true, "import tolerates surrounding whitespace");
  ok(T.importSaveCode(code.slice(4)) === true, "import tolerates missing prefix");
  ok(T.importSaveCode("MA1.not-base64!!!") === false, "garbage code rejected");
  ok(T.importSaveCode("") === false, "empty code rejected");
  ok(T.getS().coins === 1234, "failed imports leave state untouched");
}

console.log("== old saves still load (backward compat) ==");
{
  const { T, localStorageStub } = fresh();
  // A pre-v7 save: no chapter/supportAt/doubleDate flags at all.
  const old = T.freshState();
  old.coins = 777;
  old.flags = { collDone: false, rateAsked: true };
  localStorageStub.setItem(T.SAVE_KEY, JSON.stringify(old));
  ok(T.loadLocal() === true, "pre-v7 save loads");
  ok(T.getS().coins === 777, "pre-v7 coins intact");
  ok(T.getS().flags.chapter === null && T.getS().flags.supportAt === 0 && T.getS().flags.doubleDate === "",
    "new flags defaulted, not undefined");
  T.refresh(true); // must not throw with defaulted flags
  ok(T.getS().flags.chapter === 0, "chapter recorded silently on first refresh");
}

console.log("== backup slot rotation + restore ==");
{
  const { T, localStorageStub } = fresh();
  T.getS().coins = 100;
  T.saveLocal();                       // main = 100 (no prev, no backup yet)
  ok(!localStorageStub.getItem(T.SAVE_BACKUP_KEY), "no backup before first overwrite");
  T.getS().coins = 200;
  T.saveLocal();                       // prev (100) rotates into backup
  const bak = JSON.parse(localStorageStub.getItem(T.SAVE_BACKUP_KEY));
  ok(bak.coins === 100, "previous save rotated into backup slot");
  ok(JSON.parse(localStorageStub.getItem(T.SAVE_KEY)).coins === 200, "main save updated");
  // corrupt the main slot -> load falls back to backup
  localStorageStub.setItem(T.SAVE_KEY, "{corrupted!!");
  ok(T.loadLocal() === true, "load survives corrupted main slot");
  ok(T.getS().coins === 100, "restored from backup");
  ok(T.getRestored() === true, "restoredFromBackup flagged for the toast");
}

console.log("== daily bonus rescale ==");
{
  const { T } = fresh();
  ok(T.dailyScale() === 1, "fresh shop scale = 1");
  ok(T.nextDailyReward().reward === 50, "fresh day-1 reward unchanged (50)");
  const S = T.getS();
  S.maxTier = 4; S.helpers.clerk = 2; S.helpers.stock = 1; S.helpers.charm = 1;
  ok(T.dailyScale() === 6, "mid-game scale = 1+3+2 = 6");
  ok(T.nextDailyReward().reward === 300, "mid-game day-1 reward = 50x6");
  S.maxTier = 6; S.helpers.clerk = 3; S.helpers.stock = 2; S.helpers.charm = 3;
  ok(T.dailyScale() === 10, "late-game scale capped at 10");
  S.daily.last = new Date(Date.now() - 86400000).toDateString();
  S.daily.streak = 6;
  const r = T.nextDailyReward();
  ok(r.streak === 7 && r.reward === 2000, "day-7 late-game reward = 200x10");
  S.goals.coins = true; S.goals.coins1000 = true; // isolate from goal bonuses
  const before = S.coins;
  T.claimDaily();
  ok(S.coins === before + 2000, "claimDaily pays the scaled reward");
  ok(!T.dailyClaimable(), "second claim same day blocked");
}

console.log("== free offline double once a day ==");
{
  const { T, byId } = fresh();
  const S = T.getS();
  S.coins = 0;
  T.showWelcomeBack(100);
  const btn = byId.modalRoot.querySelector("#wbDouble");
  ok(btn && /free today/.test(btn.innerHTML || btn.textContent || "") || btn, "welcome-back modal rendered");
  fire(btn, "click", { currentTarget: btn });
  ok(S.coins === 200, "free double pays 2x immediately (no ad)");
  ok(S.flags.doubleDate === T.todayStr(), "free double marked used today");
  // second welcome-back same day: button must offer the ad path, not free
  S.coins = 0;
  T.showWelcomeBack(100);
  ok(byId.modalRoot.innerHTML.includes("Double it (ad)") && !byId.modalRoot.innerHTML.includes("free today"),
    "second double same day goes through ad");
}

console.log("== donation moment card ==");
{
  const { T, byId } = fresh();
  const S = T.getS();
  T.refresh(true);
  ok(S.flags.chapter === 0, "chapter baseline recorded");
  ok(!byId.modalRoot.innerHTML.includes("Enjoying the attic"), "no card at game start");
  // jump to chapter 4 territory (maxTier 5) -> card queues/shows
  S.maxTier = 5;
  T.checkChapterAdvance();
  ok(byId.modalRoot.innerHTML.includes("Enjoying the attic"), "card shows on chapter 4 unlock");
  ok(S.flags.supportAt > 0, "supportAt stamped");
  T.closeModal();
  // within 7 days: no repeat even on further advance
  S.stats.masterpieces = 1; // chapter 6
  T.checkChapterAdvance();
  ok(!byId.modalRoot.innerHTML.includes("Enjoying the attic"), "no repeat within 7 days");
  // after 8 days + another trigger: shows again
  S.flags.supportAt = Date.now() - 8 * 86400000;
  T.queueSupportCard();
  ok(byId.modalRoot.innerHTML.includes("Enjoying the attic"), "card returns after a week");
  T.closeModal();
  // while a modal is open, card defers instead of stomping it
  S.flags.supportAt = 0;
  byId.modalRoot.innerHTML = '<div class="overlay"><div class="modal">busy</div></div>';
  T.queueSupportCard();
  ok(T.getPendingSupport() === true, "card defers while another modal is open");
  ok(byId.modalRoot.innerHTML.includes("busy"), "open modal not stomped");
}

console.log("== first-60-seconds guide ==");
{
  const { T, board, byId } = fresh();
  const pair = T.firstMergePair();
  ok(pair && pair[0] === 0 && pair[1] === 1, "first pair = the two starting Cogs");
  T.renderBoard();
  ok(board.children[0].classList.contains("tutorial") && board.children[1].classList.contains("tutorial"),
    "tutorial pulse on the first pair");
  ok(!board.children[2].classList.contains("tutorial"), "no pulse elsewhere");
  T.renderHint();
  ok(byId.hintBar.innerHTML.includes("Merge two Cogs"), "hint names the first goal specifically");
  // after first merge: pulse gone
  T.tryMerge(0, 1);
  T.renderBoard();
  ok(!board.children.some((c) => c.classList.contains("tutorial")), "pulse stops after first merge");
  // early dimming until first sale
  const { T: T2, ctx } = fresh();
  T2.refresh(true);
  ok(ctx.document.body.classList.contains("early"), "side panels dimmed before first sale");
  T2.getS().goals.sell = true;
  T2.refresh(true);
  ok(!ctx.document.body.classList.contains("early"), "panels light up after first sale");
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
