# Status: Milestone 3 build (depth and replay)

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
