# Fluid arena, Milestone 3 (working title held in src/config.js)

A short, polished vertical slice. The whole screen is a GPU fluid; you have no gun. Dash to stir it. Enemies are carried by the water and are hurt only by fast or shearing water, by crashing into walls or each other at speed, and by the eye of a strong whirl. Still water keeps them safe, and the calmer the water, the faster more of them arrive. Enemy contact costs a hull pip; four hits end the run.

Milestone 3 adds depth and replay: a few rocks per run that the water wraps around (and enemies crash into), two new enemy types, a boss every fifth wave, a draft of one of three upgrades between waves, an automatic quality scaler and a local top 5.

Static site, plain ES modules, no build step, no dependencies, no assets (sound is synthesized). Needs WebGL2 with float render targets (workstation or laptop); otherwise the page shows a message.

- Run: `python3 -m http.server` in this folder, then open http://localhost:8000/
- Controls: aim with the pointer, click or Space to dash. Gamepad: left stick aims, A or right trigger dashes (A or Start also starts and restarts). Between waves pick an upgrade with a click, keys 1 to 3, or gamepad X, Y, B. T opens the tuning panel (it also shows the current quality level), M mutes.
- Enemies: lime drifters (light, fast, die in any rough water), orange heavies (barely notice fast water; break them in a whirl's eye or a hard crash), magenta splitters (split into two drifters), blue ribbons (only shear hurts them: pass close beside them, or use the eddies behind a rock), teal anchors (grip the bottom in slow water and cannot be hurt; tear them loose with fast water, then sling them into a rock or wall). Every fifth wave brings the Maw, a crimson boss that only breaks when it crashes into a rock.
- Engine tests: `node test/smoke.test.mjs`
- Browser checks (Playwright Chromium): `node test/m1-checks.mjs` (results in `test/m1-results.json`) and `node test/m2-checks.mjs` (results in `test/m2-results.json`, screenshots in `shots/`; add `--no-shots` to skip them). The M2 run takes several minutes on software GL. `node test/m3-checks.mjs` (results in `test/m3-results.json`, screenshots `rocks`, `new-enemies`, `boss`, `draft`, `gameover-top5`; about 15 minutes on software GL; `--no-shots` and `--shots-only` work as in M2).

See DESIGN.md, MILESTONE-3.md, STATUS.md.
