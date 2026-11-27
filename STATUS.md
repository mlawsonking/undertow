# Status: Milestone 2 build (polished vertical slice)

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
