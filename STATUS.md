# Status: Milestone 5 build (polish)

Scope and gates: `MILESTONE-5.md` (DECISIONS.md items 43 to 45). The engine (`src/engine.js`) is untouched; everything is in the render, input, sound and page layers. No git, publishing or deploying was done.

## QA pass 1 (branch qa/hostile-pass-1)
Browser-checked (Playwright Chromium, SwiftShader): m1 to m5 all pass with the engine fingerprints unchanged (dye hash 07f472a1, hit-stop trace b19b6518); m5 adds `h_short_windows` (1280x380 and 800x380). Two defects found in the browser and fixed: a restored graphics context never rebuilt the fluid (extensions are per context; `EXT_color_buffer_float` is now asked for again; smoke test and a faithful stub in `test/dom-stub.mjs`), and on 380 px tall windows the title and the score ran off the top and bottom (compact spacing under 560 px tall; screens start at the top if they still do not fit).
- Fixed: a lost graphics context (pauses, waits, rebuilds the fluid), held Space skipping the score, AZERTY digits and Tab + Enter in the draft, the hum in a hidden tab, junk stored scores, a second or unplugged gamepad, menus on short windows.
- Known, not fixed: on 50 Hz and 30 Hz displays the automatic quality scaler reads the refresh rate as a slow GPU and settles at the lowest level (pin the quality in Settings).

## Done
- **Auto-pause**: a hidden tab or a window blur during play opens the pause menu (through the same `openPause()` as Esc, so never on the title, in the beat before game over, or on the game-over screen). It does not auto-resume.
- **Full gamepad navigation** (`src/padnav.js`): d-pad and left stick (radial dead zone 0.5, repeat after 0.38 s then every 0.11 s) on the title (pick the water, down to "settings", A starts or opens), the pause menu, the settings card (slider, quality choice, checkbox, Back) and the draft (d-pad moves a ring across the cards, up takes it; X, Y, B still pick directly). A 2 px amber focus ring for pad and keyboard; the mouse clears it. Keyboard mirrors it (arrows on the title, in menus and in the draft).
- **Hit-stop** on big kills: splitter 40 ms, anchor 42, heavy 48, Holdfast 88, Maw 90 (40 + 1.6 ms per unit of radius over 14, capped at 90), Maw plate 70. The loop runs no ticks and keeps no backlog while held, so the engine runs the same ticks later. A smaller hold within 220 ms of the last is skipped. Off under reduced shake and flashes.
- **The wave banner never covers a boss** (`src/banner.js`): three slots (13%, 66%, 40% of the height), the current one kept while clear, avoiding the boss's keep-out box (2.6 radii + 12 px: body, halo, spawn ring, chevrons) and the open draft; re-placed every frame; its timer waits while paused (it used to run out behind the pause menu).
- **Reduced shake and flashes covers every effect** (table in DESIGN.md, Milestone 5): shake off, hit-stop off, red rim 30%, enemy white flash 30%, the invulnerability strobe becomes a steady dim, shock rings lose their bright centre and drop to 55%, the hurt wobble keeps its glow but not its jitter, eye/chevron/rock-rim pulses steady, title prompt steady. Unchanged on purpose: dye bursts, spawn warnings, calm vignette, streamers, dash glow, banner fade. With nothing stored, the setting follows `prefers-reduced-motion`.
- **Sound levels**: volume and mute now sit after the compressor, so the setting scales everything exactly (unchanged at 100%). Trims from the offline renders: heavy kill thump 0.5 -> 0.16, boss thump 0.5 -> 0.2 (the Holdfast now gets a thump and its own pitch; it fell back to a generic one), anchor-torn-loose x2.1, draft x1.3, pick x2.3, wave start x0.7, wave cleared x0.85, hurt tick x1.8, whirl hum 0.16 -> 0.1.
- **Consistency and rough edges**: "Millrace" without the article everywhere (card, top 5) next to "Still Basin"; title "Click, Enter or A to dive" matches game over; arena hint names arrows, d-pad and stick; pause note lists B; settings card says "Esc or B goes back"; "Wave n cleared" no longer repeats the draft header, which now carries input-aware hints ("keys 1, 2 or 3, or click" or "X, Y or B, or d-pad then up"); slider and checkbox in the game's blue. Input that acted twice: Enter or Space on a focused title card or "settings" also started the selected arena (now only the focused control acts); a mouse click left "sound"/"settings" focused for the next Enter; held Esc, P or Enter repeated; A with nothing focused closed the pause menu (now it puts the ring on the first control).
- **Layering**: the wave banner showed through the pause and settings cards (seen in `settings.png`); it is now hidden while a menu is open and comes back with its remaining time.
- **Hooks** (`window.__game`): `frameCount`, `dashCount`, `autoPauses`, `lastInput`, `setScript`, `traceStart`, `traceStop`, `stateHash`, `setHitStop`, `hitStop`, `resetHitStop`, `bannerInfo`, `lastView`, `setReduced`, `focusRing`, `draftRing`.
- **`node test/smoke.test.mjs`**: 51/51, file unchanged (Basin and Millrace fingerprints included).
- **`node test/m1-checks.mjs` to `m4-checks.mjs`**: scripts unchanged (md5 checked); all pass, 0 console and 0 page errors in each.
  - m1: GL errors 0 over 600 frames, vorticity rise 2,924, still fluid 0, **dye hash 07f472a1 twice** (the Basin fluid is bit-identical), mouse, Space and gamepad dash all work.
  - m2: still water 0 hurt events over 600 ticks; a dash kills a drifter; 0 GL errors over 1,800 frames; game over and quick restart.
  - m3: flow around a rock, 0 GL errors over 1,800 frames, the draft on key 2, the quality scaler 0-5-0, top 5 on game over.
  - m4: all ten checks (cross-current, bare current safe, 0 GL errors in the Millrace, the Holdfast's weakness, pause freezes the engine with Esc, P and pad Start, pinned quality, settings persistence and blocked storage, the T panel, copy numbers).
- **`node test/m5-checks.mjs`**: 8/8 pass, 0 console and 0 page errors (`test/m5-results.json`). SwiftShader: one fluid tick costs about 100 ms here, frame times mean nothing.
  - a. Auto-pause: hidden tab and blur each opened the menu and froze the tick (30 -> 30, 68 -> 68 over 6 frames); closing resumed; nothing on the title, in the game-over beat or on game over (2 auto-pauses in total, as intended).
  - b. Gamepad: 25 steps, all pass (title, settings card, pause menu, draft), ring a solid 2 px outline at every step; one held left gave 11 volume steps; resuming with a held A gave 0 dashes and 60 ticks.
  - c. Hit-stop: 660 ticks with scripted per-tick input, identical per-tick state hashes with it on and off (final b19b6518); on: 14 kills, 4 holds (anchor 42, splitter 40 x3), 1 skipped, 4 held frames; off: 0.
  - d. Reduced on: hit-stop disabled, 0 holds, same 660 hashes; hold table splitter 40 <= anchor 42 <= heavy 48 <= plate 70 <= Holdfast 88 <= Maw 90.
  - e. Banner: engine sweep of 40 seeds x with/without draft per arena, every tick from the spawn warning for 4.5 s, at 1920x1080 and 960x540: 86,400 checks, 0 intersections; live game (fluid, DOM rects) 12 runs, 80 samples, 0 intersections.
  - f. Audio (table below): loudest single peak -12.3 dBFS (the whirl hum at full); worst-case stack -7.7 dBFS; kills spread 5.6 dB; chain x8 vs x1 0.06 dB; chimes spread 3.1 dB; at 50% volume every peak is exactly 0.500 of full; silent at 0% and muted.
  - g. Reduced: shake 0 (asked-for amplitude 0, control 18), red rim 0.3 (control 1), enemy flash 0.3 (control 1), no strobe, pulses 0, prompt animation none, 0 holds (control 1).
  - Fix rounds: g, 1 round. The control half read zero shake because the test page is test-paused and a paused frame never shakes; the frame now reports the shake it asks for (`shakeAmp`), and an enemy-flash probe was added. The reduced half had passed already.

  | Sound | peak dBFS | RMS dBFS | loudest 100 ms |
  | --- | --- | --- | --- |
  | dash | -25.98 | -41.76 | -37.23 |
  | hit | -14.28 | -26.09 | -20.4 |
  | plate | -17.8 | -33.21 | -27.11 |
  | unmoor | -25.97 | -38.11 | -34.94 |
  | hurt | -47.69 | -59.81 | -67.17 |
  | over | -15.55 | -33.64 | -25.95 |
  | waveStart | -21.55 | -35.36 | -27.9 |
  | waveClear | -18.41 | -33.25 | -27.86 |
  | draft | -19.66 | -34.35 | -28.07 |
  | pick | -23.19 | -34.89 | -30.93 |
  | whirl hum (full) | -12.32 | -25.22 | -23.98 |
  | whirl hum (half) | -18.49 | -30.79 | -29.56 |
  | kill drifter | -19.02 | -35.43 | -30.9 |
  | kill heavy | -17.95 | -34.77 | -28.79 |
  | kill splitter | -19.29 | -35.43 | -30.91 |
  | kill ribbon | -18.52 | -35.44 | -30.91 |
  | kill anchor | -19.73 | -35.41 | -30.88 |
  | kill boss | -18.49 | -33.15 | -25.35 |
  | kill holdfast | -16.72 | -33.13 | -25.39 |
  | kill drifter chain x8 | -19.05 | -35.49 | -30.96 |
- **Screenshots** (1920x1080) in `shots/`: `gamepad-focus.png` (title, ring on the Millrace card), `autopause.png` (Millrace wave 3, the window lost focus), `boss-banner.png` (a Maw on the top edge, banner in the lower slot). The M2 to M4 shots were regenerated by their checks and looked at.

## Skipped
- Git, publishing and deploying (per instructions).
- Out of scope: more arenas, a current that changes direction, phone or touch support, meta progression, changes to the dash, drift, wake and damage defaults, any engine change.
- The Maw still spawns half off-screen on a side edge (an engine spawn rule; changing it would change the Basin fingerprints).

## Unverified
- **Real gamepad**: navigation was driven only by a shimmed `navigator.getGamepads` (standard mapping assumed: A 0, B 1, X 2, Y 3, Start 9, d-pad 12 to 15).
- **Hit-stop feel**: on SwiftShader a frame is about 400 ms, so each hold was a single frame; at 60 fps a hold is 3 to 6 frames. Only Michael can judge.
- **Sound on real speakers**: levels are measured, not listened to. The hurt tick is deliberately quiet (-47.7 dBFS peak).
- **Real-GPU frame times**: still none; the T panel records them.
- Auto-pause on a real alt-tab and on mobile-style visibility changes was simulated with dispatched events.

---

# Milestone 4 status (finish and settings, kept for reference)

Scope and gates: `MILESTONE-4.md` (DECISIONS.md items 34 to 36). The Basin is unchanged; hull 4, safe dash-through, no phone support and the M2 dash, drift, wake and damage defaults all stand.

## Done
- **Second arena, the Millrace**, picked from the title (two cards; arrows or d-pad switch, the choice is remembered).
  - Cross-current made in the fluid solver (`src/sim.js`): a body force that exactly balances the velocity decay, so the steady state is the profile (70 units/s in the race, 12% of that on the slack banks) and the player's wake adds on top. The water is periodic left to right and passes through grates at both ends; bodies bounce off them. Dye flows in clean at the upstream grate.
  - Engine (`src/engine.js`): the nominal profile is data (`currentAt`); it carries the player's body (60%), lets the Holdfast hold station, and makes calm measure stirring on top of the current. Enemies feel the current through the sampled flow.
  - Own rock rules (`makeRaceRocks`): two piers in the race, one each side of the start, plus one or two bank rocks.
  - **The Holdfast**, its boss every fifth wave: only water running upstream past it (faster than 150 units/s against the current, for 3 ticks in a row) hurts it, at 0.2 hp/s at twice that speed (4 hp). It enters from the top or bottom bank. Telegraph: 2 s amber spawn warning, banner "Only water running against the current hurts it", amber chevrons behind it pointing upstream, streamers turning amber while it lives.
  - Streamers (render layer only) make the current visible.
  - Top 5 and best score per arena (the Basin keeps the M3 keys, so existing scores stay).
- **Pause menu** (Esc, P, gamepad Start): Resume, Settings, Quit to title. The fixed-step loop (`src/loop.js`) runs no ticks while it is open. Menus work with mouse, keyboard (Tab, Enter, Space, Esc) and gamepad (d-pad, A, B, Start).
- **Settings card** (pause menu, or Esc / "settings" on the title): volume, quality automatic or pinned to level 0 to 5, reduced shake and flashes. `src/settings.js` validates every field; every storage access is in try/catch; with storage blocked the card says the settings last for the session.
- **Frame-time readout** on the T panel: median and p95 per quality level with frame counts, and "Copy numbers" (fails quietly with a note when the clipboard is blocked or missing). Frames over 1 s, paused or hidden frames, and the frames right after a level change are left out.
- **Known issues fixed**: the banner subtitle sits on a dark pill so it reads over bright dye; the game-over screen no longer draws enemies and has a darker backdrop and a panel behind the top 5.
- **Hooks** (`window.__game`): `reset(seed, arena)`, `arena`, `selectedArena`, `selectArena`, `currentAt`, `menu`, `openPause`, `openSettings`, `closeMenus`, `settings`, `frameTimes`, `frameTimeText`, `copyNumbers`, `liveTick`, `top5(arena)`.
- **Engine tests**: `node test/smoke.test.mjs` passes 51/51 (41 from M1-M3 unchanged, 10 new). The Basin test reruns two long M3 scenarios (2,400 ticks; and 9,000 ticks through the boss wave with drafts) and matches SHA-256 fingerprints taken with the M3 engine before any change. Others: Millrace rocks over 200 seeds, current profile and player carry, bare current safe for all seven types, Holdfast immunities (downstream, eye, shear, sideways, wall, rock, crash) and its weakness (including: below the threshold, and splashes shorter than 3 ticks, do nothing), calm on top of the current, Millrace determinism over 2,400 ticks, settings (validation, round trip, corrupt, blocked and throwing storage), and pause (no ticks and no state change over 600 paused frames; one tick after resuming, not a burst).
- **`node test/m1-checks.mjs`**: all pass, the same numbers as M3: GL errors 0, vorticity rise 2,924, still fluid 0, dye hash repeats 07f472a1 (the same hash as M3, so the Basin fluid is bit-identical), 0 console and page errors.
- **`node test/m2-checks.mjs`**: all pass (still water 0 hurt events over 600 ticks; a dash kills a drifter; 0 GL errors over 1,800 frames; game over, top 5 now titled "Top 5 · Still Basin", restart; 0 console errors).
- **`node test/m3-checks.mjs`**: all pass with the M3 numbers (rock: inside 0, beside 1,661.5, lee curl 15.73/s of both signs; 0 GL errors over 1,800 frames; draft key 2; scaler live down 18 s, up 71 s, ladder 0-5-0; 0 console errors).
- **`node test/m4-checks.mjs`**: all pass (`test/m4-results.json`). SwiftShader, so no frame time here is performance.
  - a. Cross-current in the readback grid with no input: race-band column means 63.1 to 70 units/s at all nine columns, both grates included (nominal 70; minimum 63.1 = 90%); banks 11.0; Basin control max 0.
  - a2. Bare current safe: 600 ticks with waves spawning and no dashing: 0 hurt events, peak stress 168 (threshold 200), peak whirl eye 2.3 (threshold 8).
  - b. 0 GL errors over 1,800 frames in the Millrace with rocks, the Holdfast, ribbons, anchors, heavies, drifters and splitters; the bot got shear, flow and wall kills and tore anchors loose 4 times.
  - c. Holdfast: 15 dashes upstream past it killed it (cause `upstream`); 15 dashes downstream through it (it was pinned on the downstream grate for 34 ticks) left it at full health with 0 hurt events.
  - d. Pause in the live loop: Esc, P and gamepad Start each opened the menu; the engine tick and the dye hash did not change over 1.0 to 1.5 s; each resume advanced the tick.
  - e. Settings changed through the card (volume 35%, quality pinned to 3, reduced on) and the arena (Millrace, by arrow key) all survived a reload, and a click on the title then started the Millrace. With `localStorage` throwing: the page started, the card applied volume and quality for the session and said storage is blocked, a run played to game over, 0 console and page errors.
  - f. Pinned to level 2: 30 s of injected 40 ms frames and 20 s of 8 ms frames left it at 2 (and 600 / 2,400 fed samples); back on Automatic the same 45 ms feed stepped it 2 -> 4 -> 5.
  - g. T panel: six level rows with median, p95 and frame counts (45 frames at level 0 here). "Copy numbers" put the summary on the clipboard (permission granted); with `writeText` rejecting, throwing, or the clipboard missing, it showed "The clipboard is blocked here..." and logged nothing.
  - h. 0 console errors and 0 page errors (warnings are Chrome readback performance notices).
- **Screenshots** (1920x1080, DSF 1) in `shots/`: `arena2.png`, `boss2.png`, `pause.png`, `settings.png`, `panel-frametimes.png` (and the M2/M3 shots, regenerated by their checks). Fixes after looking at them: the Holdfast spawned at the downstream grate, half off-screen, where you could not get downstream of it (it now enters from the top or bottom bank, mid-arena); the boss2 shot showed a contact hit and the boss under the banner (re-composed).
- **Fix rounds, as the gates found them**:
  - Current speed. At 105 units/s the water beside a pier reached a stress of about 245, over the damage threshold. At 80 it crept to 197. It is now 70.
  - Start-up transient. A new run filled the current through the previous run's rock mask, giving a stress of 248. Fixed by building the new mask first.
  - Holdfast balance. At 1.6 hp/s it died in 2 dashes; it is now 0.2 hp/s.
  - Holdfast splash. The downstream control once took a single-tick 0.0013 hp hit: the whirl at the end of a dash into the grate splashed water upstream for one tick. The weakness now needs 3 ticks in a row of upstream water (gate c: 2 rounds).
  - Frame-time readout. Frames over 250 ms were dropped, so a slow machine would have reported nothing; the cut is now 1 s (gate g: 1 round).

## Skipped
- Git, publishing and deploying (per instructions).
- Anything beyond M4 scope: more arenas, a current that changes direction, per-arena wave mixes, meta progression, phone or touch support.
- Auto-pause when the tab loses focus (the dt cap already keeps a tab switch from jumping the game).
- Holdfast difficulty tuning beyond the two changes above.

## Unverified
- **Real-GPU frame times.** Nothing in this build was measured on a real GPU. The T panel now records them: Michael should play a few minutes in each arena, open T and press "Copy numbers". The Millrace adds one full-grid pass per tick (the current force), which should be cheap.
- **Feel** (Michael only): whether the current is something to use and fight or just a nuisance; whether the Holdfast's weakness reads from its telegraph and beating it feels earned (untuned beyond the bot needing 15 upstream dashes; when it enters from the top bank the wave banner briefly overlaps it); whether reduced shake and flashes goes far enough; whether the dash still feels as in M2 in both arenas.
- **Gamepad menus** were driven only by a shimmed `navigator.getGamepads` (Start toggling pause); the d-pad and A/B navigation of the menus has not been tried on a real pad.
- **Clipboard** on real browsers: tested in headless Chromium with the permission granted, rejected, throwing and missing.
- Everything listed as unverified for M3 and M2 below still is.

---

# Milestone 3 status (kept for reference)

Scope and gates: `MILESTONE-3.md`. The M2 defaults for dash, drift, wake and damage are unchanged (no test showed a regression).

## Done
- **Rocks** (`makeRocks` in `src/engine.js`, mask in `src/sim.js`, look in `src/render.js`). 3 or 4 per run from the seed, clear of the centre, the spawn edges and each other. Engine: the player is pushed out and a dash glances off; enemies bounce and are hurt above 280 units/s (cause `rock`). Solver: a solid mask rasterized from the same circles; zero velocity inside, solid-aware divergence, Neumann pressure and gradient, and the readback leaves solid cells out. Drawn as basalt with a rim light and a contact shadow; rims pulse orange while a boss is alive.
- **Ribbon** (blue eel, only shear hurts it) and **anchor** (teal hexagon; grips in slow water and is immune, fast water tears it loose, then impacts break it; grips again after 2.5 s of calm).
- **Boss, the Maw**, every fifth wave: four plates, only a rock crash above 150 units/s breaks one. Telegraphed by a 2 s crimson warning, a banner naming the weakness, and pulsing rock rims.
- **Draft** after each cleared wave: three distinct upgrades from the game random stream (Wide wake, Quick turn, Hull pip, Deep whirl, Slack tide); click, keys 1-3 or gamepad X/Y/B. Never blocks: the gap is a fixed 6 s while an offer is open and an unpicked offer stays open. Upgrades live in `state.mods` and stack.
- **Quality scaler** (`src/main.js`, `setQuality` in `src/sim.js`): six levels (dye 1024 -> 768 -> 512, then 24 -> 14 -> 12 -> 10 pressure iterations, then grid 256 -> 192 -> 128), median of ~2 s windows against 16.7 ms, step-up after two headroom windows with back-off. The readback grid stays 64x36. Level in `__game.quality()` and on the T panel. Measured frame times are ignored on software GL.
- **Top 5** in `localStorage` (try/catch), shown on the game-over screen with this run highlighted.
- **Sound**: plate break, anchor torn loose, draft open, pick.
- **Hooks** (`window.__game`): `rocks`, `draft`, `pick`, `mods`, `jumpToWave`, `quality`, `injectFrameTime`, `feedFrameTimes`, `setQuality`, `enemyInfo`, `top5`.
- **Engine tests**: `node test/smoke.test.mjs` passes 41/41 (30 from M1/M2 unchanged, 11 new): seeded rock layouts (200 seeds checked for count, clearances and gaps), the player never inside a rock while dashing at it, rock impact damage (fast hurts, slow does not), still water safe for all six types next to rocks, ribbon (fast water and eye do nothing, shear kills), anchor (held and immune below the unmooring speed, torn loose, killed by a wall and by a rock, re-anchors), boss (immune to flow, eye, wall and crash; four rock crashes kill it; a slow one does nothing), wave 5 is a boss wave with the boss first, draft determinism and picks, upgrade effects, and determinism over 2,400 ticks with rocks, new types, a boss and picks under a recorded flow sequence.
- **`node test/m1-checks.mjs`**: all pass (GL errors 0, vorticity rise 2,924, still fluid 0, dye hash repeats 07f472a1, 0 console and page errors).
- **`node test/m2-checks.mjs`**: all pass (still water: 0 hurt events over 600 ticks; a dash kills a drifter; 0 GL errors over 1,800 frames; game over and restart). Its screenshots now show rocks.
- **`node test/m3-checks.mjs`**: all pass (`test/m3-results.json`). SwiftShader, so frame times mean nothing.
  - a. Flow around a rock (r 45): sampled speed inside the rock max 0; beside it 1662 units/s; in its lee 317 units/s with curl up to 15.7/s of both signs (shed eddies). Control run without the rock: 1903 units/s at the same point.
  - b. 0 GL errors over 1,800 frames with rocks, ribbons, anchors, a boss and older types. The bot got kills by shear (ribbons), a rock (anchor) and flow, tore anchors loose 7 times and broke one boss plate.
  - c. The draft appears after wave 1 (3 cards); key 2 applied the middle card (Slack tide: calm x0.75) and closed the offer.
  - d. Injected 40 ms frame times stepped the scaler down in the live loop (29 s), injected 8 ms brought it back to level 0 (107 s); the synchronous feed walked 0 -> 5 -> 0. The readback grid was 64x36 at every level and the engine still read flow at level 5.
  - e. 0 console errors and 0 page errors (warnings are Chrome readback performance notices).
- **Screenshots** (1920x1080, DSF 1) in `shots/`: `rocks.png`, `new-enemies.png`, `boss.png`, `draft.png`, `gameover-top5.png`. Fixes after looking at them: gripping anchors were too dark to read (now teal with bright claws), rocks looked like smooth planets (now flatter, grainier, with a slightly irregular outline, and no seam), the top-5 rows said "wave N" while the stats line said "waves cleared" (now both say waves cleared), and the draft cards did not appear when the game was stepped by the test hook (fixed in the hook).

## Skipped
- Git and publishing (per instructions).
- Anything beyond M3 scope: meta progression, modes, settings persistence for tuning, phone or touch support.
- Rock layouts changing between waves (they vary per run; restarting changes the seed).
- Non-circular rock physics (the drawn outline wobbles a few units; physics and the mask are circles).

## Unverified
- **Real-GPU frame time and the scaler's behaviour on real hardware.** On SwiftShader the measured frame times mean nothing, so the scaler was only driven by injected frame times. Whether level 0 holds 60 Hz on the workstation and laptop, whether the 18 ms / 17.2 ms thresholds behave with vsync, and whether the level steps are invisible enough, are unmeasured.
- **Feel** (Michael only): whether the dash still feels as it did in M2 with rocks in the way; whether rocks add play or clutter; whether the ribbon and anchor read at a glance and their counterplay is learnable; whether the boss's weakness is clear and beating it feels earned (the bot broke one plate in 1,800 frames, so it is possible, but the difficulty is untuned); whether the draft interrupts the flow; upgrade balance.
- **Sound** for the new events (plays without errors headless; nobody has heard it).
- Everything listed as unverified for M2 below still is.

---

# Milestone 2 status (kept for reference)

## Done
- **Flow readback for gameplay** (`src/sim.js`). Each tick, a shader averages 4x4 blocks of the 256x144 velocity grid into a 64x36 RGBA32F grid of (vx, vy, curl, strain). The grid is read into a PBO with `readPixels`, a fence is set, and the data is read back with `getBufferSubData` on the next tick. That gives a fixed one-tick latency (36,864 bytes per read), so the engine sees the same flow sequence regardless of timing. After a reset, the first read is discarded and the engine gets zero flow.
- **Engine** (`src/engine.js`, still pure and seeded). The fluid reaches it only through the `flow` argument to `step()`. It holds:
  - three enemy types, each advected by the local flow plus a weak seek toward the player, with per-type coupling;
  - the damage rule: water stress = max(speed, strain x 25) above a threshold; whirl eye = |curl| - strain above a threshold; wall impacts and enemy-enemy crashes above a closing speed; still water never hurts;
  - splitters splitting into two drifters on death;
  - a 4-pip hull with 1.4 s of invulnerability after a hit, and dashing through enemies is safe;
  - endless waves, with calm pressure (spawn timers run 1 + pressure x calm times faster);
  - score with a chain multiplier and wave bonuses;
  - events for sound and effects.
- **Run loop**:
  - The title screen shows an attract mode: a bot playing the real game behind the title.
  - Then play, then a game-over overlay with score, waves cleared, kills and best score (`localStorage`, every access in try/catch).
  - Restart with click, Enter or A after 0.6 s.
- **Look**:
  - Dye at 1024x576 with damped MacCormack advection, a thinner trail and a light unsharp mask.
  - Enemies drawn as an instanced sprite pass: a dark halo, white flash on damage, cracks as hp drops, wobble and glow while the water hurts them, and colour bleeding into the dye.
  - Kills leave a petalled dye burst and a ring.
  - Spawn warnings are dashed rings.
  - Screen shake and a red rim on hits.
  - Edges dim and desaturate as calm builds.
  - A minimal HTML HUD: hull pips, wave, score and chain, plus a wave banner.
- **Sound** (`src/audio.js`, synthesized WebAudio). Dash whoosh, a whirl hum whose gain, pitch and filter follow the strongest whirl eye, plus hurt ticks, hits, kills (pitch rises with the chain), wave chimes and game over. Sound starts on the first user gesture; M or the corner button mutes, and the setting is remembered.
- **Input**: gamepad kept; A or Start also starts and restarts.
- **Tuning panel**: T opens it, with 5 new sliders (enemy seek speed, damage threshold, whirl-eye threshold, spawn interval, calm pressure).
- **M2 tuning changes to M1 values**, each made from measurements:
  - wake radius 26 -> 36, because a 60-unit near-miss did not sling a drifter;
  - dye radius 18 -> 13, dye amount 0.6 -> 0.85 and dye half-life 30 -> 15 s, because heavy fights washed out to pastel.
- **Engine tests**: `node test/smoke.test.mjs` passes 30/30. The 17 M1 tests now run in sandbox mode (no spawns). The 13 new tests cover:
  - bilinear flow sampling;
  - zero flow is safe for every type, including 900 ticks of seeking with no crash damage;
  - flow and shear above the threshold hurt;
  - a heavy dies in a pure-rotation eye but not in a shear layer;
  - wall impact (fast hurts, slow does not) and enemy-enemy crashes;
  - hull hits, invulnerability, a safe dash-through and game over;
  - the player never hurts enemies directly;
  - wave progression;
  - calm pressure (still water spawns sooner, and the parameter speeds it up);
  - chain scoring and splitting;
  - determinism over 2,400 ticks with a recorded flow sequence.
- **`node test/m1-checks.mjs`**: all pass against the M2 build, with enemies active. GL errors 0; same-machine dye hash repeats (73a2ce73); console errors 0; page errors 0.
- **`node test/m2-checks.mjs`**: all pass. Results are in `test/m2-results.json`.
  - a. Still water: 600 ticks with waves on and no dashing. 4 enemies active, 0 hurt events, 0 kills, all at full hp.
  - b. A scripted dash past a drifter kills it (cause: flow).
  - c. 0 GL errors over 1,800 frames of a bot fight. The bot cleared wave 1 with 7 kills.
  - d. Readback cost measured on SwiftShader: request about 0.09 ms, take about 355 ms mean. This is meaningless here, because the take waits for the whole tick's software-rendered GPU work.
  - e. 0 console errors and 0 page errors. 257 warnings, all Chrome "GPU stall due to ReadPixels" or readback performance notices.
  - Game over shows the overlay and stores the best score; restart with Enter works.
- **Screenshots** at 1920x1080 in `shots/`: `title.png`, `midfight.png`, `kill.png`, `gameover.png`, `panel.png`. All were reviewed, and fixes were made for: blocky MacCormack artifacts, a washed-out painting, a stale wave banner, and the panel overlapping the HUD. `panel.png` replaces the M1 panel shot; the M1 `fluid.png` is kept.

## Skipped
- Git and publishing (per instructions).
- Anything beyond the M2 scope: meta progression, more enemy types, difficulty modes, a pause menu, settings persistence for tuning, and phone or touch support.
- A pointer-lock or aim reticle (the OS cursor is a crosshair).
- Hit-stop or slow motion on kills.

## Unverified
- **Readback cost on a real GPU.** The design expects well under 0.5 ms per tick, with the fence usually signalled by the next frame, but it was only measured on SwiftShader. Watch `__game.readbackStats()` on the workstation and laptop.
- **Frame time on real GPUs.** The dye grid went from 512x288 to 1024x576 with 3 advection passes. SwiftShader frame times say nothing about this.
- **Sound.** It plays without errors in headless Chromium, but nobody has heard it.
- **Heavy kills in live play.** The engine tests prove the eye rule, but the scripted browser attempt to land a whirl on a heavy did not hit (informational in check b).
- **Difficulty and pacing past wave 2**, and whether the calm pressure feels fair (Michael only).
- **Feel and look**: whether it lands in three seconds, whether the rule is learnable by watching, and the painting quality on a real display (Michael only).
- **Behaviour** on non-Chromium browsers, high-DPI screens and real gamepads.
