# Fluid arena, Milestone 2 (working title held in src/config.js)

A short, polished vertical slice. The whole screen is a GPU fluid; you have no gun. Dash to stir it. Enemies are carried by the water and are hurt only by fast or shearing water, by crashing into walls or each other at speed, and by the eye of a strong whirl. Still water keeps them safe, and the calmer the water, the faster more of them arrive. Enemy contact costs a hull pip; four hits end the run.

Static site, plain ES modules, no build step, no dependencies, no assets (sound is synthesized). Needs WebGL2 with float render targets (workstation or laptop); otherwise the page shows a message.

- Run: `python3 -m http.server` in this folder, then open http://localhost:8000/
- Controls: aim with the pointer, click or Space to dash. Gamepad: left stick aims, A or right trigger dashes (A or Start also starts and restarts). T opens the tuning panel, M mutes.
- Enemies: lime drifters (light, fast, die in any rough water), orange heavies (barely notice fast water; break them in a whirl's eye or a hard crash), magenta splitters (split into two drifters).
- Engine tests: `node test/smoke.test.mjs`
- Browser checks (Playwright Chromium): `node test/m1-checks.mjs` (results in `test/m1-results.json`) and `node test/m2-checks.mjs` (results in `test/m2-results.json`, screenshots in `shots/`; add `--no-shots` to skip them). The M2 run takes several minutes on software GL.

See DESIGN.md, MILESTONE-2.md, STATUS.md.
