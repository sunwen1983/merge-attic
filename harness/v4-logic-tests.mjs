// Merge Attic v4 logic tests — free tile arrangement (drag to empty cell)
// + clerk description cleanup (no more "never touches your board").
// Loads the REAL inline <script> from index.html into a vm context with a
// minimal fake DOM, then drives the actual game functions (tryMerge, tryMove,
// resolveDrop, saleValue, sellSelected, loadLocal, pointer handlers).
// Also loads the v3 script (git HEAD) to reproduce the reported gaps on the
// OLD code and prove the NEW code fixes them.
// Run: node harness/v4-logic-tests.mjs   (exit 1 on any failure)

import fs from "node:fs";
import vm from "node:vm";
import { execSync } from "node:child_process";

const ROOT = new URL("..", import.meta.url).pathname;
const html = fs.readFileSync(ROOT + "index.html", "utf8");
const scriptSrc = html.match(/<script>\n([\s\S]*)\n<\/script>/)[1];
const v3Html = execSync("git -C " + ROOT + " show HEAD:index.html", { encoding: "utf8" });
const v3Src = v3Html.match(/<script>\n([\s\S]*)\n<\/script>/)[1];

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

function makeCtx(src, hook) {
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
  const documentStub = {
    getElementById: (id) => (byId[id] ||= new El("div")),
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

const V4_HOOK = `{
  getS: () => S, setS: (v) => { S = v; },
  getSelected: () => selected, setSelected: (v) => { selected = v; },
  freshState, tryMerge, canMerge, resolveDrop, saleValue, clerkMult,
  sellSelected, sellTierOnes, loadLocal, saveLocal, refresh, loop,
  offlineRatePerSec, HELPERS, SELL, LINES,
  tryMove: (typeof tryMove !== "undefined" ? tryMove : undefined),
}`;
const V3_HOOK = `{
  getS: () => S, setS: (v) => { S = v; },
  getSelected: () => selected, setSelected: (v) => { selected = v; },
  freshState, tryMerge, canMerge, resolveDrop, saleValue, clerkMult,
  sellSelected, sellTierOnes, loadLocal, saveLocal, refresh, loop,
  offlineRatePerSec, HELPERS, SELL, LINES,
}`;

// Board helpers: assign grid rects (5 cols x 4 rows, 100px cells + 7px gaps).
function layoutCells(board) {
  board.children.forEach((c, i) => {
    const col = i % 5, row = Math.floor(i / 5);
    c._rect = { left: col * 107, top: row * 107, width: 100, height: 100, right: col * 107 + 100, bottom: row * 107 + 100 };
  });
}
function cellCenter(board, i) {
  const r = board.children[i]._rect;
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
function setBoard(T, items) {
  const S = T.freshState();
  S.board = new Array(20).fill(null);
  for (const [i, it] of Object.entries(items)) S.board[+i] = { ...it };
  S.goals.sell = true; S.goals.merge = true; // isolate coin math from goal bonuses
  T.setS(S);
  return S;
}

/* ---------- tiny runner ---------- */
let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; console.log("  PASS " + name); }
  catch (e) { fail++; failures.push(name + ": " + e.message); console.log("  FAIL " + name + " — " + e.message); }
}
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg || "expected"} ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }
function ok(v, msg) { if (!v) throw new Error(msg || "expected truthy"); }

/* ================= v3 OLD-CODE REPRO ================= */
console.log("OLD CODE (v3, git HEAD) — reproducing the reported gaps:");
{
  const { T } = makeCtx(v3Src, V3_HOOK);
  test("v3 has no free arrangement: drag onto an empty cell leaves the tile put", () => {
    setBoard(T, { 0: { line: "clock", tier: 1, golden: false }, 1: { line: "clock", tier: 1, golden: false } });
    eq(T.resolveDrop(0, 5), "noop", "v3 resolveDrop says noop for an empty cell");
    eq(typeof T.tryMove, "undefined", "v3 has no tryMove at all");
  });
  test("v3 clerk description still references what the clerk used to do", () => {
    ok(T.HELPERS.clerk.desc(1).includes("never touches your board"), "hired text says 'she never touches your board'");
    ok(T.HELPERS.clerk.desc(0).includes("never auto-sells"), "hire text says 'she never auto-sells'");
    ok(v3Src.includes("never touches your board"), "phrase also in the hint text");
    ok(v3Src.includes("never auto-sells"), "phrase also in the help modal");
  });
}

/* ================= v4 NEW CODE ================= */
console.log("NEW CODE (v4, working tree):");
const { T, board, wrap, localStorageStub, winListeners, fireWin } = makeCtx(scriptSrc, V4_HOOK);
T.refresh(true);
layoutCells(board);

test("clerk auto-sell is fully gone (no function, no timer, no interval)", () => {
  eq(scriptSrc.includes("clerkSellOnce"), false, "clerkSellOnce must not exist");
  eq(scriptSrc.includes("clerkAcc"), false, "clerkAcc timer must not exist");
  eq("interval" in T.HELPERS.clerk, false, "clerk must have no interval");
  // The loop may still MENTION the clerk in a comment; assert it has no
  // clerk machinery: no auto-sell call and no clerk timer.
  const loopSrc = T.loop.toString();
  eq(loopSrc.includes("clerkSellOnce"), false, "loop must not call clerkSellOnce");
  eq(loopSrc.includes("clerkAcc"), false, "loop must not run a clerk timer");
});
test("canMerge: same line+tier yes; different line/tier/same cell/empty no", () => {
  setBoard(T, { 0: { line: "clock", tier: 2, golden: false }, 1: { line: "clock", tier: 2, golden: false }, 2: { line: "porc", tier: 2, golden: false }, 3: { line: "clock", tier: 3, golden: false } });
  eq(T.canMerge(0, 1), true, "same line+tier merges");
  eq(T.canMerge(0, 2), false, "different line");
  eq(T.canMerge(0, 3), false, "different tier");
  eq(T.canMerge(0, 0), false, "same cell");
  eq(T.canMerge(0, 4), false, "empty cell");
});
test("resolveDrop: merge / move / noop matrix", () => {
  setBoard(T, { 0: { line: "clock", tier: 2, golden: false }, 1: { line: "clock", tier: 2, golden: false }, 2: { line: "porc", tier: 2, golden: false } });
  eq(T.resolveDrop(0, 1), "merge", "pair -> merge");
  eq(T.resolveDrop(0, 2), "noop", "different line -> noop");
  eq(T.resolveDrop(0, 0), "noop", "same cell -> noop");
  eq(T.resolveDrop(0, -1), "noop", "not on a cell -> noop");
  eq(T.resolveDrop(0, 5), "move", "empty cell -> move");
  eq(T.resolveDrop(0, 19), "move", "any empty cell -> move");
  eq(T.resolveDrop(-1, 1), "noop", "no source -> noop");
  eq(T.resolveDrop(4, 5), "noop", "empty source -> noop");
});
test("tryMove: moves the tile as-is, no coins, no combo, no stats change", () => {
  const S = setBoard(T, { 0: { line: "clock", tier: 3, golden: false }, 1: { line: "porc", tier: 1, golden: false } });
  S.coins = 42; T.setS(S);
  eq(T.tryMove(0, 5), true, "move succeeds");
  const after = T.getS();
  eq(after.board[0], null, "source emptied");
  eq(after.board[5].line, "clock", "tile arrived");
  eq(after.board[5].tier, 3, "tier kept");
  eq(after.coins, 42, "no coins gained or spent");
  eq(after.stats.merges, 0, "no merge counted");
  eq(after.stats.sells, 0, "no sale counted");
  eq(after.stats.earned, 0, "nothing earned");
});
test("tryMove: a golden tile stays golden after the move", () => {
  setBoard(T, { 0: { line: "book", tier: 2, golden: true } });
  eq(T.tryMove(0, 7), true, "move succeeds");
  const after = T.getS();
  eq(after.board[7].golden, true, "still golden");
  eq(after.board[7].line, "book", "same line");
  ok(after.goldens["book-2"] === undefined, "moving does not (re)register a golden");
});
test("tryMove: invalid moves return false and leave the board untouched", () => {
  setBoard(T, { 0: { line: "clock", tier: 1, golden: false }, 1: { line: "porc", tier: 1, golden: false } });
  for (const [a, b, why] of [
    [0, 1, "occupied target"], [0, 0, "same cell"], [4, 5, "empty source"],
    [0, -1, "off-board target"], [-1, 5, "off-board source"], [0, 20, "past the last cell"],
  ]) {
    eq(T.tryMove(a, b), false, why + " must fail");
    const S = T.getS();
    eq(S.board[0].line, "clock", why + ": source kept");
    eq(S.board[1].line, "porc", why + ": target kept");
    eq(S.board[5], null, why + ": empty cell stayed empty");
  }
});
test("clerk description says only what she does now (no stale auto-sell wording)", () => {
  for (const lv of [0, 1, 2, 3]) {
    const d = T.HELPERS.clerk.desc(lv);
    eq(d.toLowerCase().includes("never"), false, `Lv${lv} must not say "never"`);
    eq(d.toLowerCase().includes("auto-sell"), false, `Lv${lv} must not mention auto-selling`);
    eq(d.toLowerCase().includes("touches"), false, `Lv${lv} must not mention touching the board`);
    ok(d.includes("haggling"), `Lv${lv} still names the haggling bonus`);
  }
  eq(T.HELPERS.clerk.desc(0), "Hire her: every sale you make earns +10% (haggling)", "Lv0 text");
  eq(T.HELPERS.clerk.desc(3), "Every sale you make earns +50% (haggling)", "Lv3 text");
  const lower = scriptSrc.toLowerCase();
  eq(lower.includes("never touches your board"), false, "stale phrase gone from the whole file");
  eq(lower.includes("never auto-sells"), false, "stale phrase gone from the whole file");
});
test("help modal teaches the move (drag onto an empty spot)", () => {
  ok(scriptSrc.includes("Drag a tile onto an empty spot to move it anywhere"),
    "help text must mention rearranging onto an empty spot");
});
test("drag onto same line+tier merges (mouse path, fake pointer events)", () => {
  setBoard(T, { 0: { line: "clock", tier: 1, golden: false }, 1: { line: "clock", tier: 1, golden: false } });
  T.refresh(true); layoutCells(board);
  const c0 = cellCenter(board, 0), c1 = cellCenter(board, 1);
  fire(board.children[0], "pointerdown", { pointerType: "mouse", button: 0, clientX: c0.x, clientY: c0.y });
  fireWin("pointermove", { clientX: c0.x + 20, clientY: c0.y }); // > 8px: drag starts
  ok(wrap.children.some((el) => el.className.includes("drag-ghost")), "ghost appears");
  ok(board.children[1].classList.contains("match"), "valid target glows green");
  fireWin("pointermove", { clientX: c1.x, clientY: c1.y });
  ok(board.children[1].classList.contains("drop-hover"), "hovered target glows gold");
  fireWin("pointerup", { clientX: c1.x, clientY: c1.y });
  const S = T.getS();
  eq(S.board[0], null, "source emptied");
  eq(S.board[1].tier, 2, "target merged to tier 2");
  eq(S.stats.merges, 1, "one merge counted");
  ok(!wrap.children.some((el) => el.className.includes("drag-ghost")), "ghost removed");
  ok(!board.children.some((el) => el.classList.contains("dragging")), "no dragging class left");
  // The click that fires under the pointer after a drag must be swallowed.
  fire(board.children[1], "click", {});
  eq(T.getSelected(), -1, "post-drag click suppressed, nothing selected");
});
test("drag onto a non-matching item is a no-op (board untouched)", () => {
  setBoard(T, { 0: { line: "clock", tier: 1, golden: false }, 1: { line: "porc", tier: 1, golden: false } });
  T.refresh(true); layoutCells(board);
  const c0 = cellCenter(board, 0), c1 = cellCenter(board, 1);
  fire(board.children[0], "pointerdown", { pointerType: "mouse", button: 0, clientX: c0.x, clientY: c0.y });
  fireWin("pointermove", { clientX: c0.x + 30, clientY: c0.y });
  fireWin("pointerup", { clientX: c1.x, clientY: c1.y });
  const S = T.getS();
  eq(S.board[0].line, "clock", "source still there");
  eq(S.board[1].line, "porc", "target still there");
  eq(S.stats.merges, 0, "no merge happened");
  ok(!wrap.children.some((el) => el.className.includes("drag-ghost")), "ghost removed");
});
test("drag onto an empty cell MOVES the tile there (mouse path, fake pointer events)", () => {
  setBoard(T, { 0: { line: "clock", tier: 1, golden: false }, 1: { line: "clock", tier: 1, golden: false } });
  T.refresh(true); layoutCells(board);
  const c0 = cellCenter(board, 0), c10 = cellCenter(board, 10);
  fire(board.children[0], "pointerdown", { pointerType: "mouse", button: 0, clientX: c0.x, clientY: c0.y });
  fireWin("pointermove", { clientX: c0.x + 20, clientY: c0.y }); // > 8px: drag starts
  ok(wrap.children.some((el) => el.className.includes("drag-ghost")), "ghost appears");
  fireWin("pointermove", { clientX: c10.x, clientY: c10.y });
  ok(board.children[10].classList.contains("drop-hover"), "hovered empty cell glows gold");
  ok(!board.children[10].classList.contains("match"), "empty cell is not a merge target");
  fireWin("pointerup", { clientX: c10.x, clientY: c10.y });
  const S = T.getS();
  eq(S.board[0], null, "source emptied");
  eq(S.board[10].line, "clock", "tile moved to the empty cell");
  eq(S.board[10].tier, 1, "same tier — no merge happened");
  eq(S.stats.merges, 0, "no merge counted");
  eq(S.coins, 25, "no coins changed");
  ok(!wrap.children.some((el) => el.className.includes("drag-ghost")), "ghost removed");
  ok(!board.children.some((el) => el.classList.contains("dragging")), "no dragging class left");
  // The click that fires under the pointer after a drag must be swallowed.
  fire(board.children[10], "click", {});
  eq(T.getSelected(), -1, "post-drag click suppressed, nothing selected");
});
test("drag a golden tile onto an empty cell keeps it golden (touch path)", () => {
  setBoard(T, { 0: { line: "book", tier: 2, golden: true }, 1: { line: "clock", tier: 1, golden: false } });
  T.refresh(true); layoutCells(board);
  const c0 = cellCenter(board, 0), c15 = cellCenter(board, 15);
  fire(board.children[0], "pointerdown", { pointerType: "touch", button: 0, clientX: c0.x, clientY: c0.y });
  fireWin("pointermove", { clientX: c0.x + 40, clientY: c0.y });
  fireWin("pointermove", { clientX: c15.x, clientY: c15.y });
  fireWin("pointerup", { clientX: c15.x, clientY: c15.y });
  const S = T.getS();
  eq(S.board[0], null, "source emptied");
  eq(S.board[15].golden, true, "still golden after the move");
  eq(S.board[15].tier, 2, "same tier");
  eq(S.stats.merges, 0, "no merge happened");
});
test("drag released off the board is a no-op (board untouched)", () => {
  setBoard(T, { 0: { line: "clock", tier: 1, golden: false }, 1: { line: "clock", tier: 1, golden: false } });
  T.refresh(true); layoutCells(board);
  const c0 = cellCenter(board, 0);
  fire(board.children[0], "pointerdown", { pointerType: "touch", button: 0, clientX: c0.x, clientY: c0.y });
  fireWin("pointermove", { clientX: c0.x + 40, clientY: c0.y + 200 });
  fireWin("pointerup", { clientX: 600, clientY: 500 }); // outside every cell rect
  const S = T.getS();
  ok(S.board[0] && S.board[1], "both items still there");
  eq(S.stats.merges, 0, "no merge happened");
  // The click that follows the pointerup lands off-board — swallowed.
  fire(board.children[10], "click", {});
  eq(T.getSelected(), -1, "post-drag click suppressed");
});
test("tap (small move) still works as click-to-merge", () => {
  setBoard(T, { 0: { line: "clock", tier: 1, golden: false }, 1: { line: "clock", tier: 1, golden: false } });
  T.refresh(true); layoutCells(board);
  const c0 = cellCenter(board, 0);
  fire(board.children[0], "pointerdown", { pointerType: "touch", button: 0, clientX: c0.x, clientY: c0.y });
  fireWin("pointermove", { clientX: c0.x + 3, clientY: c0.y }); // < 8px: still a tap
  fireWin("pointerup", { clientX: c0.x + 3, clientY: c0.y });
  fire(board.children[0], "click", {});
  eq(T.getSelected(), 0, "tap selects");
  fire(board.children[1], "click", {});
  const S = T.getS();
  eq(S.board[1].tier, 2, "tap-tap merges as before");
  eq(T.getSelected(), -1, "selection cleared after merge");
});
test("pointercancel snaps back with no state change", () => {
  setBoard(T, { 0: { line: "clock", tier: 1, golden: false }, 1: { line: "clock", tier: 1, golden: false } });
  T.refresh(true); layoutCells(board);
  const c0 = cellCenter(board, 0);
  fire(board.children[0], "pointerdown", { pointerType: "touch", button: 0, clientX: c0.x, clientY: c0.y });
  fireWin("pointermove", { clientX: c0.x + 50, clientY: c0.y });
  fireWin("pointercancel", {});
  const S = T.getS();
  ok(S.board[0] && S.board[1], "both items still there");
  eq(S.stats.merges, 0, "no merge happened");
  ok(!wrap.children.some((el) => el.className.includes("drag-ghost")), "ghost removed");
});
test("clerk haggling: saleValue grows with level, never shrinks (Lv0/1/2/3)", () => {
  const S = setBoard(T, {});
  // SELL = [0, 2, 6, 15, 35, 80, 180]: tier-2 base 6, tier-5 base 80.
  for (const [lv, want2, want5] of [[0, 6, 80], [1, 7, 88], [2, 8, 100], [3, 9, 120]]) {
    S.helpers.clerk = lv; T.setS(S);
    eq(T.saleValue({ line: "clock", tier: 2, golden: false }), want2, `tier-2 at Lv${lv}`);
    eq(T.saleValue({ line: "clock", tier: 5, golden: false }), want5, `tier-5 at Lv${lv}`);
  }
  S.helpers.clerk = 3; T.setS(S);
  eq(T.saleValue({ line: "clock", tier: 2, golden: true }), 45, "golden tier-2 at Lv3: 30 x 1.5");
});
test("sellSelected pockets the clerk bonus", () => {
  const S = setBoard(T, { 0: { line: "clock", tier: 2, golden: false } });
  S.helpers.clerk = 2; S.coins = 0; T.setS(S);
  T.setSelected(0);
  T.sellSelected();
  eq(T.getS().coins, 8, "tier-2 sale at Lv2 = round(6 x 1.25) = 8");
  eq(T.getS().stats.sells, 1, "one sale counted");
  eq(T.getS().board[0], null, "item gone");
});
test("sellTierOnes pockets the clerk bonus too", () => {
  const S = setBoard(T, {
    0: { line: "clock", tier: 1, golden: false },
    1: { line: "porc", tier: 1, golden: false },
    2: { line: "book", tier: 1, golden: false },
    3: { line: "clock", tier: 1, golden: true }, // golden tier-1: not bulk-sold
  });
  S.helpers.clerk = 3; S.coins = 0; T.setS(S);
  T.sellTierOnes();
  eq(T.getS().coins, 9, "3 x round(2 x 1.5) = 9");
  ok(T.getS().board[3], "golden tier-1 kept");
});
test("offline earnings unchanged vs v2 (clerk still minds the shop while away)", () => {
  const S = setBoard(T, {});
  for (const lv of [0, 1, 2, 3]) {
    S.helpers.clerk = lv; S.helpers.stock = 0; T.setS(S);
    eq(T.offlineRatePerSec(), [0.3, 1.05, 1.55, 2.1][lv], `offline rate at clerk Lv${lv}`);
  }
});
test("old v2 save loads: clerk level kept, new bonus applies, defaults filled", () => {
  const save = {
    v: 1, coins: 100,
    board: [{ line: "clock", tier: 2, golden: false }, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
    helpers: { clerk: 2, stock: 1, charm: 0 },
    goldens: {}, orders: [null, null, null], orderTimers: [0, 0, 0],
    stats: { merges: 5, sells: 2, orders: 1, earned: 50, rummages: 3, goldens: 0, masterpieces: 0 },
    goals: { merge: true }, daily: { last: "", streak: 0 },
    maxTier: 3, lastSeen: Date.now(), sound: true,
    flags: {}, ads: { stock: 0 }, seenHelp: true,
  };
  localStorageStub.setItem("merge-attic-save-v1", JSON.stringify(save));
  eq(T.loadLocal(), true, "loadLocal succeeds");
  const S = T.getS();
  eq(S.helpers.clerk, 2, "clerk level preserved");
  eq(T.saleValue({ line: "clock", tier: 2, golden: false }), 8, "Lv2 bonus applies to the loaded save");
  eq(S.flags.collDone, false, "missing flag defaulted");
  eq(S.board[0].tier, 2, "board item kept");
});
test("partial nested objects in an old save get defaults (not undefined)", () => {
  const save = {
    v: 1, coins: 25, board: new Array(20).fill(null),
    helpers: { clerk: 1 }, // stock/charm missing — must default to 0, not undefined
    goldens: {}, orders: [null, null, null], orderTimers: [0, 0, 0],
    stats: { merges: 1 }, goals: {}, daily: {}, flags: { collDone: true },
    ads: {}, maxTier: 1, lastSeen: Date.now(), sound: true, seenHelp: true,
  };
  localStorageStub.setItem("merge-attic-save-v1", JSON.stringify(save));
  eq(T.loadLocal(), true, "loadLocal succeeds");
  const S = T.getS();
  eq(S.helpers.clerk, 1, "clerk kept");
  eq(S.helpers.stock, 0, "stock defaulted");
  eq(S.helpers.charm, 0, "charm defaulted");
  eq(S.stats.sells, 0, "stats.sells defaulted");
  eq(S.flags.rateAsked, false, "flags.rateAsked defaulted");
  eq(S.flags.collDone, true, "flags.collDone kept");
  eq(S.ads.stock, 0, "ads.stock defaulted");
});
test("old save without flags/ads/daily fields loads with defaults", () => {
  const save = {
    v: 1, coins: 25,
    board: new Array(20).fill(null),
    helpers: { clerk: 0, stock: 0, charm: 0 },
    goldens: {}, orders: [null, null, null], orderTimers: [0, 0, 0],
    stats: {}, goals: {}, maxTier: 1, lastSeen: Date.now(), sound: true, seenHelp: true,
  };
  localStorageStub.setItem("merge-attic-save-v1", JSON.stringify(save));
  eq(T.loadLocal(), true, "loadLocal succeeds");
  const S = T.getS();
  eq(S.flags.rateAsked, false, "flags defaulted");
  eq(S.daily.streak, 0, "daily defaulted");
  eq(S.ads.stock, 0, "ads defaulted");
});

/* ---------- summary ---------- */
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log("failures:\n- " + failures.join("\n- ")); process.exit(1); }
