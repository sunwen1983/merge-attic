# Merge Attic — Cozy Antique Shop

Grandma Rose left you her dusty attic. Merge matching antiques, fill
collectors' orders, and grow a cozy little shop.

- 🎮 **Play it:** [itch.io](https://sunwen1983.itch.io/merge-attic-cozy-antique-shop) · [CrazyGames](https://developer.crazygames.com/games/292a770d-6ab6-414b-8ae2-23609860a406) (submitted Nov 30, 2026 — awaiting review)
- 🧩 **How to play:** tap an item, tap a matching one to merge it into the next tier (or drag). 3 lines × 6 tiers (Clockwork, Porcelain, Books), 2% golden variants worth 5×, customer orders, idle helpers, Collector Rush, offline earnings (50%, up to 8h, first double each day free), a daily bonus that scales with your shop, save-code export/import. 12 goals + an 18-piece Golden Collection + a 6-chapter shop story.
- 🛠️ **Tech:** one self-contained `index.html` (~105 KB), zero backend — hand-drawn SVG art, procedural WebAudio music-box melody (B♭ pentatonic, 76 BPM, 3/4) + SFX, localStorage save. Open `index.html` in any browser and play.

---

# Merge Attic — M1 build report

**Date:** 2026-11-30
**Status:** M1 complete and verified in a headless browser. Submitted to CrazyGames Nov 30 (Game ID 192332, awaiting review) and published on itch.io Nov 30. This repo is the public source.

## Title decision

- Working title **"Merge Mart" is taken** — two commercial games already use it
  (Flare Star LLC's Merge Mart on APKPure, Kolpoverse's Merge Mart on Google
  Play/TapTap), plus Merge Market Tycoon (iOS) and Merge Supermarket (Android).
- Checked and rejected as taken/crowded: Merge Blooms (several small web
  games), Merge Donuts (Donut Merge xN, Merge Tasty Donuts, Merge Donut on
  Steam), Merge Boba / Boba Tea Merge (Ron Keren, released 16 Nov 2026 on
  A10 + mobile), Merge Toybox (toy-merge lane crowded; a 2048 clone uses the
  name on the web).
- **Final title: "Merge Attic — Cozy Antique Shop".** No same-name commercial
  game found. Same proven merge + idle shop mechanics, fresh skin: dusty
  finds merged into restored antiques, sold to collectors.

## Core loop (as built)

- 5x4 board. Tap an item, tap a matching item to merge into the next tier.
  3 lines x 6 tiers: Clockwork (Cog → Pocket Watch → Music Box →
  Grandfather Clock → Telescope → Golden Orrery), Porcelain (Chipped Cup →
  Teacup → Teapot → Vase → Porcelain Doll → Golden Vase), Books (Torn Page →
  Old Book → Storybook → Atlas → First Edition → Golden Tome).
- Sell values by tier: 2 / 6 / 15 / 35 / 80 / 180 coins. Golden variant = 5x.
- **Rummage** button stocks a random tier-1 item (first 3 free, then 5 coins).
  Board starts with 2 pre-placed pairs + 25 coins, so the first merge is
  immediate.
- **Customer orders** (3 slots): each asks for a line+tier, pays 1.5x sell
  value + 5 coins. Tap a green READY order to deliver. Slot refills 12s
  after a fill.
- **Golden hook:** every merge has a 2% chance (+1% per Lucky Charm level) to
  produce a golden variant worth 5x, tracked in an 18-piece Golden Collection
  (first discovery shows a modal). Two tier-6 items merge into a
  **Masterpiece**: a collector pays 250 coins.
- **Helpers (idle layer):** Clerk (auto-sells cheapest item every 8s/5s/3s;
  60/150/400), Stock Boy (free tier-1 every 25s/18s; 120/300), Lucky Charm
  (+1% golden chance per level; 80/200/500). Helper buttons are disabled
  while unaffordable.
- **Offline earnings:** 50% of estimated production rate, capped at 8h,
  welcome-back modal with a rewarded-ad "Double it" button.
- **Goals chain (6):** first merge / sell / order / hire Clerk / 300 coins /
  golden discovery, each with a coin bonus (+10/+10/+15/+25/+50/+100).
- 1 currency (coins). No paywalls, no blocking timers.
- Presentation: cozy attic palette (cream/wood/brass/dusty blue/sage),
  hand-drawn SVG icons only (18 item glyphs + UI icons), **zero emoji in
  the UI** (verified by scan), mobile-first single column, two-column on
  desktop, legible at 907x510 and 390px portrait.
- Tech: one self-contained `index.html` (~50 KB), CrazyGames SDK v3
  (init → loadingStop → gameplayStart, rewarded ads with simulated fallback
  off-platform), localStorage save `merge-attic-save-v1`, WebAudio
  procedural music (C–Am–F–G pad + pentatonic melody, 72 BPM) + SFX, all
  animation dt-based (frame-rate independent).

## Antastic's 6 lessons — baked in from the start

1. Preview videos are real gameplay to spec (see below).
2. WebAudio background music from the start (verified running after a real click).
3. First-minutes pacing (measured, see below).
4. Titled covers matching the real game (same palette/items as in-game).
5. SVG icons only, no emoji.
6. dt-based movement (dust motes verified: measured rate == vy).

## Measured pacing (headless Chrome, scripted player, fresh save)

Run 3 (final build): first order filled **5.2s**, first merge **6.3s**
(target <10s), first sale **9.3s** (target <30s), Clerk hired **5.8s**
— faster than the 60–90s target because all 3 opening orders were
immediately fillable and the +15 order-goal bonus landed at once; a casual
player will reach it in ~30–60s. Acceptable for M1 (early automation helps
the first-minutes feel); tune later with real play data if it feels too fast.
45s build-up run: 47 merges, 10 orders, tier 5 reached.

## Verification (harness/verify.mjs, headless Chrome)

- JS console errors (excluding network): **0** (SDK host is blocked in the
  VM, so the game falls back to simulated ads — same as Antastic).
- Fonts loaded: true. Load: instant (single file, no preloader).
- Save round-trip: set 12345 → reload → 12345. **OK.**
- Music: after a real mouse click, AudioContext running, scheduler stepping.
- Golden path (forced roll): golden tier-6 produced, collection entry added,
  modal shown. **OK.**
- Masterpiece: two tier-6s paid 300 coins (250 + 50 coins-goal bonus). **OK.**
- Dust motes: measured drift rate 0.0064/s vs vy 0.00636 — exact match,
  frame-rate independent. **OK.**
- Two bugs found by screenshot review and fixed: sound button rendered a
  function source string (missing `()` call); goal-bar check icon rendered
  at full size (missing CSS size rule). Both re-verified (speaker SVG present,
  check 20x20, 0 errors).

## Files

- `index.html` — the game (single file).
- `assets/cover-1920x1080.png`, `assets/cover-800x1200.png`,
  `assets/cover-800x800.png` — titled portal covers (AI flat-vector attic
  art + PIL wooden-sign title banner).
- `assets/preview-landscape.mp4` — 1920x1080, 19.1s, 0.67 MB, H.264,
  **no audio stream**; frame 0 = titled cover, rest = real gameplay.
- `assets/preview-portrait.mp4` — 1080x1620, 19.1s, 0.60 MB, H.264, no audio.
- `assets/screenshot-board.png`, `assets/screenshot-shop.png`,
  `assets/screenshot-shop-portrait.png`, `assets/screenshot-mobile.png` —
  real gameplay screenshots.
- `harness/` — `cdp.mjs` (CDP driver), `verify.mjs`, `record.mjs`,
  `assemble.sh`, `shots.mjs`, `add_cover_titles.py`.

## M2 audit + upgrade (2026-11-30) — five-dimension pass

User asked to "confirm this is the most attractive game" on visuals, gameplay,
story, music, SFX. Honest audit scores, before → after:

| Dimension | Before | After | What changed |
|---|---|---|---|
| Visuals | 3/5 | 4/5 | Merge particle burst (9 sparks), golden burst (16) + board flash, masterpiece screen shake, tier chips (T1–T6) on every tile, mobile layout fix (see bugs) |
| Gameplay | 3/5 | 4/5 | Goals 6 → 12 (tier 5/6, 25 merges, 10 orders, 1,000 coins, complete a golden line), always-visible next goal in the hint bar, daily bonus with streak (50–200 coins), sell-tier-1s board relief valve, clerk sales now count toward the Sell goal |
| Story | 1/5 | 4/5 | Grandma Rose intro frame, 6-chapter Shop Story panel unlocking with progress, 18 one-line lore entries for golden pieces (golden modal + tappable collection) |
| Music | 2/5 | 4/5 | Second progression (F–Dm–Bb–C, 6 bars A / 2 bars B), bass layer that fades in as the shop grows (measured 0.14 → 0.46), occasional sparkle notes |
| SFX | 3/5 | 4/5 | Distinct pick / denied / rummage / masterpiece sounds, ±2.5% detune on every blip so rapid repeats don't grate |

Nothing scores 5/5 yet: art is still procedural SVG (no squash-and-stretch or
merge travel animation); no meta-progression beyond the 12 goals + collection;
story is text-only framing; music is still procedural WebAudio with a
random-walk melody; SFX are simple oscillator blips. The remaining judgment
calls need a human eye/ear — Wen's own playtest.

### Bugs found and fixed during the audit
1. Clerk auto-sales never counted toward the "Sell an item" goal (goal could
   stay undone while the Clerk did all the selling).
2. Actions row (Rummage / Daily / Free stock) overflowed on mobile: the
   Free-stock button was clipped, and the non-wrapping buttons forced the
   whole left column wider than a 390px viewport, clipping the hint/goal bars.
   Fixed with `flex-wrap` + `flex-basis` (verified in `audit/after2-mobile.png`).
3. Harness bug (not a game bug): reused Chrome profile dirs in /tmp silently
   resurrected old saves, so "fresh load" checks lied (help modal, bass level,
   old-save test). `harness/cdp.mjs` now uses a unique profile per launch.
   Same root cause explained the first audit's `helpModalShown: false` and the
   old-save test initially loading live state (beforeunload re-saves on reload).

### M2 verification (fresh profile, headless Chrome)
- JS console errors: **0** (audit + verify + probe2).
- Pacing (verify.mjs): first merge **5.4s** (<10s), first sale **9.3s** (<30s).
- Save/load: 12345 round-trip OK; M1-format old save (no `daily` field)
  loads correctly — coins 777, maxTier 3, board item intact, daily defaults
  applied. Save key and format unchanged.
- Features: merge burst 9 particles / golden burst 16, daily claim +50
  (streak 1), lore modal shows its line, story chapters 1 → 6 unlock with
  progress, music reaches progression B with bass 0.14 → 0.46, masterpiece
  pays 250 (+ goal bonus) with shake.
- Screenshots: `audit/after-*.png` (before: `audit/before-*.png`,
  `audit/base-*.png`); fix confirmed in `audit/after2-mobile.png`.
- Harness: `harness/audit.mjs` (audit driver), `harness/probe2.mjs`
  (lore/masterpiece/music/daily targeted checks), `harness/debug-modal.mjs`.
- NOTE: `assets/preview-*.mp4` were recorded from the M1 build and are now
  slightly stale (no tier chips / story panel / daily button in frame). Still
  representative real gameplay; re-record before submission if pixel-accurate
  previews are wanted.

## V3 visuals + music (2026-11-30) — retro-ornate look, magical-forest music

User direction: visuals more retro-ornate/lavish, music like a magical forest in the
mood of MapleStory's Ellinia (魔法密林) scene music.

### Visuals (index.html only, still a single file, now ~78 KB)
- Dark walnut + candlelight surroundings: deep brown background with warm amber
  candlelight pools top corners + a fixed candlelight vignette (edges dim, centre
  bright). Parchment panels kept for readability, now in ornate gold double
  frames (1.5px brass border + gold outline + gold corner studs).
- Playfair Display serif for all display type (title, panel headings, modal
  titles, story chapters); gold-gradient title text. Header is dark walnut
  with a 2px gold rule.
- Tiles: glossy radial highlight + gilded rims that grow with tier (T4 thin
  brass, T5 heavier, T6 full gold rim + glow; golden items strongest).
- Dust motes are now warm gold; 6 of them are pulsing "fireflies" (glow +
  slow pulse) — the enchanted forest inside the attic.
- Covers re-tinted to match (harness/retint_covers.py): warm grade +
  candlelight vignette + double gold filigree frame with corner studs.
  Originals backed up to audit/cover-orig-*.png.

### Music (WebAudio, rewritten — original composition, NOT a transcription)
- Ellinia's described character only (mysterious strings, ethereal harmonies,
  wind/rustling leaves, "mysterious and peaceful"): **Bb major pentatonic,
  76 BPM, gentle 3/4 lilt**. A composed 12-bar melody (8 bars A + 4 bars B,
  alternate ending on odd cycles) played on a music-box tine timbre
  (sine + faint 3rd harmonic, fast attack, long ring), warm detuned pad
  (Bb–Gm–Eb–F / Eb–Cm–F–Bb), soft round bass (still grows with the shop:
  measured 0.14 → 0.46), firefly sparkle notes with occasional soft echo,
  and a faint looped forest-wind (brown noise, lowpass 320 Hz, slow LFO).
- Behaviour unchanged: starts after first user interaction, mute button works,
  SFX untouched, save key/format unchanged.

### Verification (headless Chrome, fresh profile each run)
- verify.mjs: **0 JS errors**; first merge 6.4s (<10s), first sale 10.1s
  (<30s); golden path, masterpiece (300), save round-trip 12345 all OK;
  music started/running, bass 0.34 mid-run; motes 28 (22 + 6 fireflies),
  drift rate matches vy (dt-based OK).
- audit.mjs (tag v3): **0 JS errors**; old M1-format save loads (777 coins,
  maxTier 3, board item intact, daily defaults); story chapters unlock;
  golden burst 25 particles. Screenshots: audit/v3-*.png (+ v3-tiers.png
  confirming T4/T5/T6 rims + golden frame, chips 6/6).
- probe2.mjs: music reaches **both progressions A and B** over a full loop
  (bar 6 A → bar 9 B → bar 12 A), bass 0.14 → 0.46. 0 JS errors.
- Mobile 390px (audit/v3-mobile.png): legible, no clipping.
- rAF 51.7 fps in headless shell (game renders fine).

### Videos re-recorded (new visuals)
- Full-res screencast in headless shell caps at ~13 fps (encoder-bound, not
  the game — rAF is 51.7 fps), so frames were captured at half resolution
  (960x540 / 540x810, ~28 fps) and upscaled to spec in ffmpeg at 25 fps.
  preview-landscape.mp4: 1920x1080, 19.08s, H.264, **no audio stream**,
  frame 0 = re-tinted cover, rest = real gameplay. preview-portrait.mp4:
  1080x1620, 17.36s, H.264, no audio. Mid-video frame visually confirmed
  (real merging, new look). Note: videos show the ~960px breakpoint layout
  (panels slightly narrower, e.g. "Helpers & Upgrades" wraps) — same game,
  same mechanics.
- Gallery screenshots refreshed via shots.mjs (built state reached maxTier 6,
  74 merges, 2 goldens found).

### Honest verdict
Visuals and music now feel premium for a procedural single-file game: the
dark walnut + gold + serif look reads as a luxury antique shop, and the
3/4 music-box melody with wind and fireflies is the closest a WebAudio
procedural track gets to the Ellinia mood. Still procedural at heart —
art is SVG (no painted textures), the melody is one 12-bar loop with an
alternate ending, and the wind is filtered noise. A human ear over a
10+ minute session (Wen's playtest) is still the final judge, and a real
instrumental recording would be the next step up if the music is ever the
bottleneck.

## What still needs Wen (nothing is submitted)

1. **Portal submissions** (CrazyGames first, then Poki / itch.io /
   GameDistribution): create the game entry, upload `index.html`, the 3
   covers, the 2 preview videos (+ screenshots for the gallery), pick
   category (Idle/Clicker on CG), tags (Idle / Incremental / Merge /
   Management / Collect), store description. Needs his portal login — same
   flow as the Antastic submissions.
2. **"Which tools did you use?"** on the CG form: same answer as Antastic —
   Other, "Muse (Meta AI assistant)".
3. **Playtest on his Mac/phone** (real-device feel, sound, portrait layout)
   — the VM checks are headless only.
4. Optional later: Tipalti is NOT needed until the game earns (same as Antastic — leave it). GitHub repo created Dec 1, 2026.
