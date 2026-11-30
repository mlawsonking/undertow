# Fluid arena, Milestone 5 (working title held in src/config.js)

A short, polished vertical slice. The whole screen is a GPU fluid; you have no gun. Dash to stir it. Enemies are carried by the water and are hurt only by fast or shearing water, by crashing into walls or each other at speed, and by the eye of a strong whirl. Still water keeps them safe, and the calmer the water, the faster more of them arrive. Enemy contact costs a hull pip; four hits end the run.

Milestone 3 added depth and replay: a few rocks per run that the water wraps around (and enemies crash into), two new enemy types, a boss every fifth wave, a draft of one of three upgrades between waves, an automatic quality scaler and a local top 5.

Milestone 4 finishes it: a second arena, the Millrace, where a steady current runs through the screen (ride it or fight it) with its own boss, the Holdfast; a pause menu and a settings card (volume, quality automatic or pinned, reduced shake and flashes); and a frame-time readout on the T panel with a "copy numbers" button. Top 5 scores are kept per arena.

Milestone 5 polishes it: the game pauses itself when the tab or window loses focus; every menu, the arena pick and the upgrade draft work from a gamepad with a visible focus ring; big kills land with a short hit-stop; the wave banner moves out of the boss's way; "reduced shake and flashes" covers every effect; and the sounds are levelled so nothing clips and the volume setting scales everything.

Static site, plain ES modules, no build step, no dependencies, no assets (sound is synthesized). Needs WebGL2 with float render targets (workstation or laptop); otherwise the page shows a message.

- Run: `python3 -m http.server` in this folder, then open http://localhost:8000/
- Controls: pick the arena on the title (click a card, or arrows, d-pad or stick, then click, Enter or A; down reaches "settings"). Aim with the pointer, click or Space to dash. Gamepad: left stick aims, A or right trigger dashes (A or Start also starts and restarts). Between waves pick an upgrade with a click, keys 1 to 3, or gamepad X, Y, B (or move the ring with the d-pad or arrow keys and press up or Enter). Esc, P or gamepad Start pauses (Resume, Settings, Quit to title; d-pad or stick moves, A chooses, B backs out); leaving the tab or window pauses too; Esc on the title opens the settings. T opens the tuning panel (quality level, and median and 95th-percentile frame times per quality level with "Copy numbers"), M mutes.
- First play on a real GPU: open T after a few minutes in each arena, press "Copy numbers" and paste the text back.
- Enemies: lime drifters (light, fast, die in any rough water), orange heavies (barely notice fast water; break them in a whirl's eye or a hard crash), magenta splitters (split into two drifters), blue ribbons (only shear hurts them: pass close beside them, or use the eddies behind a rock), teal anchors (grip the bottom in slow water and cannot be hurt; tear them loose with fast water, then sling them into a rock or wall). Every fifth wave brings the Maw, a crimson boss that only breaks when it crashes into a rock. In the Millrace the fifth wave brings the Holdfast instead, an amber boss that holds its station against the current: only water running against the current (dash upstream through or beside it) hurts it.
- Engine tests: `node test/smoke.test.mjs`
- Browser checks (Playwright Chromium): `node test/m1-checks.mjs` (results in `test/m1-results.json`) and `node test/m2-checks.mjs` (results in `test/m2-results.json`, screenshots in `shots/`; add `--no-shots` to skip them). The M2 run takes several minutes on software GL. `node test/m3-checks.mjs` (results in `test/m3-results.json`, screenshots `rocks`, `new-enemies`, `boss`, `draft`, `gameover-top5`; about 15 minutes on software GL; `--no-shots` and `--shots-only` work as in M2).

- `node test/m4-checks.mjs` (results in `test/m4-results.json`, screenshots `arena2`, `boss2`, `pause`, `settings`, `panel-frametimes`; about 15 minutes on software GL; `--no-shots` and `--shots-only` as above).

- `node test/m5-checks.mjs` (results in `test/m5-results.json`: auto-pause, gamepad navigation, hit-stop determinism, banner placement, the audio level table, reduced effects; screenshots `gamepad-focus`, `autopause`, `boss-banner`; about 20 minutes on software GL; `--no-shots` and `--shots-only` as above).

See DESIGN.md, MILESTONE-5.md, STATUS.md.
