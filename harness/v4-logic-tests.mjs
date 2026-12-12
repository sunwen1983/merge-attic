// Merge Attic v4 logic tests — free tile arrangement (drag to empty cell)
// + clerk description cleanup (no more "never touches your board").
// Loads the REAL inline <script> from index.html into a vm context with a
// minimal fake DOM, then drives the actual game functions (tryMerge, tryMove,
// resolveDrop, saleValue, sellSelected, loadLocal, pointer handlers).
// Also loads the v3 script (pinned to v3 commit c6ec8d1) to reproduce the
// reported gaps on the OLD code and prove the NEW code fixes them.
// Run: node harness/v4-logic-tests.mjs   (exit 1 on any failure)

import fs from "node:fs";
import vm from "node:vm";
import { execSync } from "node:child_process";

const ROOT = new URL("..", import.meta.url).pathname;
const html = fs.readFileSync(ROOT + "index.html", "utf8");
const scriptSrc = html.match(/<script>\n([\s\S]*)\n<\/script>/)[1];
const V3_COMMIT = "c6ec8d1"; // v3: drag-and-drop merging; before v4 free arrangement & clerk copy cleanup
const v3Html = execSync(`git -C ${ROOT} show ${V3_COMMIT}:index.html`, { encoding: "utf8" });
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
    body: new El("body"), // v7: refresh() toggles body.early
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
  offlineRatePerSec, goldenChance, HELPERS, SELL, LINES, GOALS,
  checkGoal, renderColl, showHelp, closeModal,
  tryMove: (typeof tryMove !== "undefined" ? tryMove : undefined),
  isRushActive: (typeof isRushActive !== "undefined" ? isRushActive : undefined),
  tickRush: (typeof tickRush !== "undefined" ? tickRush : undefined),
  renderRush: (typeof renderRush !== "undefined" ? renderRush : undefined),
  fmtClock: (typeof fmtClock !== "undefined" ? fmtClock : undefined),
  getRushState: () => ({ left: rushLeft, next: rushNext }),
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
console.log(`OLD CODE (v3, ${V3_COMMIT}) — reproducing the reported gaps:`);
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

/* ================= COLLECTOR RUSH ================= */
console.log("COLLECTOR RUSH (session-only timed event):");
test("Rush scheduling: first at 3 min (180s), 60s duration, then every 15 min (900s)", () => {
  const { T } = makeCtx(scriptSrc, V4_HOOK);
  ok(T.loop.toString().includes("tickRush"), "game loop drives tickRush");
  eq(T.isRushActive(), false, "inactive on load");
  eq(T.getRushState().next, 180, "first Rush scheduled for 3 min (180s)");
  T.tickRush(179);
  eq(T.isRushActive(), false, "still inactive at 179s");
  eq(T.getRushState().next, 1, "1s remaining before first Rush");
  T.tickRush(1); // t = 180s (3:00)
  eq(T.isRushActive(), true, "first Rush starts at 180s");
  eq(T.getRushState().left, 60, "Rush lasts 60s");
  T.tickRush(59); // t = 239s
  eq(T.isRushActive(), true, "still active at 59s elapsed");
  eq(T.getRushState().left, 1, "1s remaining in Rush");
  T.tickRush(1); // t = 240s (4:00)
  eq(T.isRushActive(), false, "first Rush ends after 60s");
  eq(T.getRushState().next, 840, "next Rush in 14 min (15 min start-to-start)");
  T.tickRush(839); // t = 1079s
  eq(T.isRushActive(), false, "still inactive 1s before second Rush");
  T.tickRush(1); // t = 1080s (18:00 = 3m + 15m)
  eq(T.isRushActive(), true, "second Rush starts 15 min after first");
  eq(T.getRushState().left, 60, "second Rush also lasts 60s");
  T.tickRush(900); // t = 1980s (33:00 = 18m + 15m)
  eq(T.isRushActive(), true, "third Rush starts 15 min after second");
  eq(T.getRushState().left, 60, "third Rush lasts 60s");
});
test("Rush banner, countdown (mm:ss), Next Rush hint, and board golden glow", () => {
  const { T, byId, wrap } = makeCtx(scriptSrc, V4_HOOK);
  T.refresh(true);
  eq(byId.rushBanner.classList.contains("hidden"), true, "banner hidden initially");
  eq(byId.rushHint.classList.contains("hidden"), false, "Next Rush hint visible initially");
  eq(byId.rushHint.textContent, "Next Rush in 03:00", "initial hint shows 03:00");
  eq(wrap.classList.contains("rush-active"), false, "no board glow initially");

  T.tickRush(65); // 115s left -> 01:55
  eq(byId.rushHint.textContent, "Next Rush in 01:55", "hint counts down in mm:ss");
  eq(byId.rushBanner.classList.contains("hidden"), true, "banner still hidden before Rush");

  T.tickRush(115); // Rush starts!
  eq(byId.rushBanner.classList.contains("hidden"), false, "banner visible when Rush starts");
  ok(byId.rushBanner.innerHTML.includes("Collector Rush!"), "banner reads 'Collector Rush!'");
  ok(byId.rushBanner.innerHTML.includes("01:00"), "banner countdown starts at 01:00");
  eq(byId.rushHint.classList.contains("hidden"), true, "Next Rush hint hidden during Rush");
  eq(wrap.classList.contains("rush-active"), true, "board gets golden glow class during Rush");

  T.tickRush(15); // 45s left
  ok(byId.rushBanner.innerHTML.includes("00:45"), "banner countdown updates to 00:45");
  T.tickRush(44.2); // 0.8s left -> ceil to 00:01
  eq(T.isRushActive(), true, "still active with 0.8s left");
  ok(byId.rushBanner.innerHTML.includes("00:01"), "banner countdown shows 00:01");

  T.tickRush(0.8); // Rush ends
  eq(byId.rushBanner.classList.contains("hidden"), true, "banner hides when Rush ends");
  eq(byId.rushHint.classList.contains("hidden"), false, "Next Rush hint reappears after Rush");
  eq(byId.rushHint.textContent, "Next Rush in 14:00", "hint shows 14:00 until next Rush");
  eq(wrap.classList.contains("rush-active"), false, "board glow removed when Rush ends");
});
test("Rush golden chance: 2% outside Rush, 10% during Rush (and merges obey it)", () => {
  const { T, ctx } = makeCtx(scriptSrc, V4_HOOK);
  setBoard(T, {
    0: { line: "clock", tier: 1, golden: false }, 1: { line: "clock", tier: 1, golden: false },
    2: { line: "porc", tier: 1, golden: false }, 3: { line: "porc", tier: 1, golden: false },
    4: { line: "book", tier: 1, golden: false }, 5: { line: "book", tier: 1, golden: false },
  });
  eq(T.goldenChance(), 0.02, "base golden chance is 2% outside Rush");
  // Roll 0.05 (between 2% and 10%): non-golden outside Rush, golden during Rush.
  vm.runInContext("Math.random = () => 0.05;", ctx);
  T.tryMerge(0, 1);
  eq(T.getS().board[1].golden, false, "roll 0.05 is NOT golden outside Rush (2%)");

  T.tickRush(180); // Rush active
  eq(T.goldenChance(), 0.10, "base golden chance jumps to 10% during Rush");
  T.tryMerge(2, 3);
  eq(T.getS().board[3].golden, true, "roll 0.05 IS golden during Rush (10%)");

  vm.runInContext("Math.random = () => 0.15;", ctx);
  T.tryMerge(4, 5);
  eq(T.getS().board[5].golden, false, "roll 0.15 is NOT golden during Rush (10%)");

  // Lucky Charm stacks on top of Rush base chance.
  const S = T.getS();
  S.helpers.charm = 2; T.setS(S);
  ok(Math.abs(T.goldenChance() - 0.12) < 1e-9, "Lucky Charm Lv2 + Rush = 12%");

  T.tickRush(60); // Rush ends
  ok(Math.abs(T.goldenChance() - 0.04) < 1e-9, "reverts to 2% + 2% charm = 4% after Rush");
  S.helpers.charm = 0; T.setS(S);
  eq(T.goldenChance(), 0.02, "reverts to 2% base after Rush");
});
test("Rush +25% sale bonus stacks additively with Clerk haggling bonus", () => {
  const { T, byId } = makeCtx(scriptSrc, V4_HOOK);
  const S = setBoard(T, {
    0: { line: "clock", tier: 5, golden: false },
    1: { line: "clock", tier: 1, golden: false },
    2: { line: "porc", tier: 1, golden: false },
  });
  S.coins = 0; T.setS(S);

  // Outside Rush: tier-5 base 80 -> Lv0 80, Lv1 88, Lv2 100, Lv3 120.
  for (const [lv, want] of [[0, 80], [1, 88], [2, 100], [3, 120]]) {
    S.helpers.clerk = lv; T.setS(S);
    eq(T.saleValue({ line: "clock", tier: 5, golden: false }), want, `outside Rush Clerk Lv${lv}`);
  }

  T.tickRush(180); // Rush starts (+25% additive)
  // During Rush: Lv0 +25% = 100, Lv1 +35% = 108, Lv2 +50% = 120, Lv3 +75% = 140.
  for (const [lv, want] of [[0, 100], [1, 108], [2, 120], [3, 140]]) {
    S.helpers.clerk = lv; T.setS(S);
    eq(T.saleValue({ line: "clock", tier: 5, golden: false }), want, `during Rush Clerk Lv${lv} (additive)`);
  }
  S.helpers.clerk = 2; T.setS(S);
  eq(T.saleValue({ line: "clock", tier: 2, golden: false }), 9, "tier-2 base 6 x 1.50 (Lv2 +25% + Rush +25%) = 9");
  eq(T.saleValue({ line: "clock", tier: 2, golden: true }), 45, "golden tier-2 base 30 x 1.50 = 45");

  // Selection bar reflects Rush bonus and sellSelected pockets it.
  T.setSelected(0);
  T.refresh(true);
  ok(byId.selBar.innerHTML.includes("Rush +25%"), "selection bar shows Rush +25%");
  T.sellSelected();
  eq(T.getS().coins, 120, "sellSelected pockets Clerk Lv2 (+25%) + Rush (+25%) = 120");

  // sellTierOnes also pockets Clerk + Rush bonus (2 x round(2 x 1.5) = 6).
  T.sellTierOnes();
  eq(T.getS().coins, 126, "sellTierOnes pockets +6 (2 x 3 coins)");

  // After Rush ends, sale value drops back to Clerk-only.
  T.tickRush(60);
  eq(T.saleValue({ line: "clock", tier: 5, golden: false }), 100, "reverts to Clerk Lv2 (100) after Rush");
});
test("Rush timing is session-only (not persisted in save, resets on reload)", () => {
  const c1 = makeCtx(scriptSrc, V4_HOOK);
  c1.T.tickRush(180);
  eq(c1.T.isRushActive(), true, "Rush active in session 1");
  c1.T.saveLocal();
  const raw = c1.localStorageStub.getItem("merge-attic-save-v1");
  ok(raw, "save written");
  const saved = JSON.parse(raw);
  eq("rushLeft" in saved, false, "rushLeft not persisted");
  eq("rushNext" in saved, false, "rushNext not persisted");
  eq("rush" in saved, false, "rush not persisted");

  // Simulate page reload in a fresh context with the same saved data.
  const c2 = makeCtx(scriptSrc, V4_HOOK);
  c2.localStorageStub.setItem("merge-attic-save-v1", raw);
  eq(c2.T.loadLocal(), true, "reloaded save succeeds");
  eq(c2.T.isRushActive(), false, "Rush resets to inactive on reload");
  eq(c2.T.getRushState().next, 180, "first Rush timer resets to 3 min on reload");
});
test("help modal explains Collector Rush (trigger, duration, effects)", () => {
  ok(scriptSrc.includes("Collector Rush"), "help modal names Collector Rush");
  ok(scriptSrc.includes("3 minutes") && scriptSrc.includes("15 minutes") && scriptSrc.includes("60 seconds"),
    "help text covers trigger and duration");
  ok(scriptSrc.includes("10%") && scriptSrc.includes("+25%"),
    "help text covers golden chance and sale bonus");
});

/* ================= ACHIEVEMENT CELEBRATION & SHARE ================= */
console.log("ACHIEVEMENT CELEBRATION & SHARE:");
test("completing a goal opens a celebration modal (goal text + bonus) with no toast", () => {
  const { T, byId } = makeCtx(scriptSrc, V4_HOOK);
  const S = T.freshState();
  S.board = new Array(20).fill(null);
  S.board[0] = { line: "clock", tier: 1, golden: false };
  S.board[1] = { line: "clock", tier: 1, golden: false };
  S.coins = 25;
  T.setS(S);
  T.refresh(true);
  byId.toast.textContent = "";
  byId.toast.classList.remove("show");
  byId.modalRoot.innerHTML = "";

  T.tryMerge(0, 1); // completes "merge" goal (+10 coins)
  eq(T.getS().goals.merge, true, "merge goal marked complete");
  eq(T.getS().coins, 35, "bonus +10 coins awarded");
  ok(byId.modalRoot.querySelector(".overlay"), "celebration overlay rendered");
  ok(byId.modalRoot.querySelector(".modal"), "celebration modal rendered");
  ok(byId.modalRoot.innerHTML.includes("Goal Complete!"), "modal heading is 'Goal Complete!'");
  ok(byId.modalRoot.innerHTML.includes("Merge your first pair"), "modal includes goal text");
  ok(byId.modalRoot.innerHTML.includes("+10 coins"), "modal includes coin bonus");
  ok(byId.modalRoot.innerHTML.includes("Keep Playing"), "modal includes Keep Playing button");
  ok(byId.modalRoot.innerHTML.includes("Share"), "modal includes Share button");
  eq(byId.toast.textContent, "", "no toast message shown for goal completion");
  eq(byId.toast.classList.contains("show"), false, "toast does not show for goal completion");

  // Re-checking the same goal is a no-op (no duplicate modal or coins).
  T.closeModal();
  T.checkGoal("merge");
  eq(byId.modalRoot.innerHTML, "", "completed goal does not reopen modal");
  eq(T.getS().coins, 35, "completed goal does not re-award coins");

  // Works for other goals too (e.g. coins -> 300 coins, +50 bonus).
  T.getS().coins = 300;
  T.checkGoal("coins");
  eq(T.getS().goals.coins, true, "coins goal marked complete");
  eq(T.getS().coins, 350, "coins goal awards +50 bonus");
  ok(byId.modalRoot.innerHTML.includes("Reach 300 coins"), "modal shows coins goal text");
  ok(byId.modalRoot.innerHTML.includes("+50 coins"), "modal shows coins goal bonus");
  eq(byId.toast.textContent, "", "still no toast for coins goal");
});
test("celebration modal dismisses via Keep Playing button and overlay background tap", () => {
  const { T, byId } = makeCtx(scriptSrc, V4_HOOK);
  T.checkGoal("sell");
  const overlay = byId.modalRoot.querySelector(".overlay");
  const modal = byId.modalRoot.querySelector(".modal");
  const keepBtn = byId.modalRoot.querySelector("#celebKeep");
  ok(overlay && modal && keepBtn, "overlay, modal, and #celebKeep exist");

  // Tapping inside the modal card does not dismiss it.
  fire(overlay, "click", { target: modal, currentTarget: overlay });
  ok(byId.modalRoot.innerHTML.length > 0, "clicking modal content keeps it open");

  // Clicking Keep Playing closes the modal.
  fire(keepBtn, "click", {});
  eq(byId.modalRoot.innerHTML, "", "Keep Playing closes the modal");

  // Reopen with another goal and tap the overlay background to dismiss.
  T.checkGoal("order");
  const overlay2 = byId.modalRoot.querySelector(".overlay");
  ok(overlay2, "second celebration modal opened");
  fire(overlay2, "click", { target: overlay2, currentTarget: overlay2 });
  eq(byId.modalRoot.innerHTML, "", "tapping overlay background closes the modal");
});
test("Share button uses navigator.share when available with formatted text and itch URL", () => {
  const shareCalls = [];
  const { T, byId } = makeCtx(scriptSrc, V4_HOOK, {
    navigator: {
      share(payload) {
        shareCalls.push(payload);
        return Promise.resolve();
      },
    },
  });
  const S = T.freshState();
  S.coins = 25;
  S.goldens = { "clock-1": true };
  T.setS(S);
  T.checkGoal("merge"); // +10 -> 35 coins

  const shareBtn = byId.modalRoot.querySelector("#celebShare");
  ok(shareBtn, "#celebShare button exists");
  fire(shareBtn, "click", {});

  eq(shareCalls.length, 1, "navigator.share called once");
  eq(shareCalls[0].title, "Merge Attic — Cozy Antique Shop", "share title");
  eq(shareCalls[0].url, "https://sunwen1983.itch.io/merge-attic-cozy-antique-shop", "share url");
  eq(
    shareCalls[0].text,
    "I just completed 'Merge your first pair' in Merge Attic — Cozy Antique Shop! 35 coins, 1 golden treasures found. Play free: https://sunwen1983.itch.io/merge-attic-cozy-antique-shop",
    "goal share text matches spec"
  );
  eq(/[\p{Extended_Pictographic}]/u.test(shareCalls[0].text), false, "no emoji in share text");
  eq(byId.toast.textContent, "", "no clipboard fallback toast when navigator.share succeeds");
});
test("Share button falls back to clipboard copy + toast when navigator.share is unavailable", () => {
  const copied = [];
  const { T, byId } = makeCtx(scriptSrc, V4_HOOK, {
    navigator: {
      clipboard: {
        writeText(text) {
          copied.push(text);
          return Promise.resolve();
        },
      },
    },
  });
  const S = T.freshState();
  S.coins = 120;
  S.goldens = { "clock-1": true, "porc-2": true };
  T.setS(S);
  T.checkGoal("merge"); // +10 -> 130 coins

  const shareBtn = byId.modalRoot.querySelector("#celebShare");
  ok(shareBtn, "#celebShare button exists");
  fire(shareBtn, "click", {});

  eq(copied.length, 1, "clipboard.writeText called once");
  eq(
    copied[0],
    "I just completed 'Merge your first pair' in Merge Attic — Cozy Antique Shop! 130 coins, 2 golden treasures found. Play free: https://sunwen1983.itch.io/merge-attic-cozy-antique-shop",
    "clipboard text matches spec"
  );
  eq(byId.toast.textContent, "Copied to clipboard — share your attic!", "clipboard confirmation toast shown");
  eq(byId.toast.classList.contains("show"), true, "toast is visible");
});
test("full golden collection (18/18) opens grand celebration modal once (collDone guard)", () => {
  const copied = [];
  const { T, byId } = makeCtx(scriptSrc, V4_HOOK, {
    navigator: {
      clipboard: {
        writeText(text) {
          copied.push(text);
          return Promise.resolve();
        },
      },
    },
  });
  const S = T.freshState();
  S.coins = 500;
  for (const line of T.LINES) {
    for (let t = 1; t <= 6; t++) S.goldens[`${line.id}-${t}`] = true;
  }
  T.setS(S);
  byId.toast.textContent = "";
  byId.toast.classList.remove("show");
  byId.modalRoot.innerHTML = "";

  T.renderColl();
  eq(T.getS().flags.collDone, true, "collDone flag set to true");
  ok(byId.modalRoot.innerHTML.includes("Golden Collection Complete!"), "grand heading shown");
  ok(
    byId.modalRoot.innerHTML.includes("All 18 treasures found — the attic holds no more secrets."),
    "grand description shown"
  );
  ok(byId.modalRoot.innerHTML.includes("Keep Playing"), "Keep Playing button present");
  ok(byId.modalRoot.innerHTML.includes("Share"), "Share button present");
  eq(byId.toast.textContent, "", "no toast shown for full collection");

  // Share from collection modal uses the collection share text.
  const shareBtn = byId.modalRoot.querySelector("#celebShare");
  ok(shareBtn, "#celebShare button exists in collection modal");
  fire(shareBtn, "click", {});
  eq(copied.length, 1, "collection share copied to clipboard");
  eq(
    copied[0],
    "I found all 18 golden treasures in Merge Attic — Cozy Antique Shop! 500 coins, 18 golden treasures found. Play free: https://sunwen1983.itch.io/merge-attic-cozy-antique-shop",
    "collection share text matches spec"
  );
  eq(/[\p{Extended_Pictographic}]/u.test(copied[0]), false, "no emoji in collection share text");

  // Dismiss and verify collDone prevents re-showing on subsequent renderColl calls.
  fire(byId.modalRoot.querySelector("#celebKeep"), "click", {});
  eq(byId.modalRoot.innerHTML, "", "collection modal dismissed");
  T.renderColl();
  eq(byId.modalRoot.innerHTML, "", "collDone guard prevents modal from reopening");
});
test("help modal mentions goal celebration + sharing and save format is unchanged", () => {
  const { T, byId } = makeCtx(scriptSrc, V4_HOOK);
  T.showHelp();
  const helpHtml = byId.modalRoot.innerHTML.toLowerCase();
  ok(helpHtml.includes("goal") && helpHtml.includes("celebration") && helpHtml.includes("share"),
    "help modal explains that completing a goal shows a celebration you can share");
  const S = T.freshState();
  // v7 added chapter/supportAt/doubleDate (defaulted on load; old saves still load — see v7 tests).
  eq(Object.keys(S.flags).sort().join(","), "chapter,collDone,doubleDate,rateAsked,supportAt", "persisted flags = v6 set + v7 additions");
});

/* ---------- summary ---------- */
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) { console.log("failures:\n- " + failures.join("\n- ")); process.exit(1); }
