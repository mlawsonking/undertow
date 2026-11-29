# Milestone 3: depth and replay

M2 is the game. M3 gives it depth and replay without touching the feel: rocks the water must wrap around, two new enemy types that each need a different use of the water, a boss every fifth wave, a small upgrade draft between waves, an automatic quality scaler, and a local top 5. The M2 defaults for dash, drift, wake and damage stay as they are. Nothing beyond that: no meta progression, no modes, no phone support (DECISIONS.md items 24 to 27).

## Bots / automated tests can verify

1. `node test/smoke.test.mjs` passes, including engine tests for:
   a. rocks: each run has 3 or 4 seeded rocks (same seed, same layout; different seeds, different layouts), clear of the centre and the spawn edges; the player cannot end a tick inside one, even when dashing at it; an enemy that hits a rock fast is hurt (cause `rock`) and a slow one is not;
   b. still water is safe for every type, the new ones and the boss included (600 ticks of zero flow, full hp);
   c. ribbon: fast water and a pure whirl eye do not hurt it; shear does;
   d. anchor: holds still in water below the unmooring speed and is immune to all damage while anchored; water above that speed for a few ticks tears it loose; loose, a rock or wall impact kills it; it re-anchors when the water calms;
   e. boss: wave 5 (and every fifth wave) is a boss wave; flow, whirl eye, walls and crashes do not hurt the boss; a fast rock impact breaks one plate; four plates kill it;
   f. draft: clearing a wave offers three distinct upgrades; the offer is the same for the same seed and flow; each upgrade has its stated effect (wider wake segments, shorter cooldown, an extra hull pip, a stronger vortex, gentler calm pressure); the draft never blocks the next wave;
   g. determinism over 2,400 ticks with a recorded flow sequence, with rocks, new types and picks.
2. `node test/m1-checks.mjs` and `node test/m2-checks.mjs` still pass unchanged.
3. `node test/m3-checks.mjs` (Playwright Chromium) passes:
   a. water flows around a rock: sampled velocity inside the rock is near zero while the water beside and behind it moves, and there is rotation (shed eddies) in the wake behind it;
   b. 0 GL errors over 1,800 frames with rocks and the new enemy types on screen;
   c. after a wave is cleared the draft appears, and choosing with key 2 applies that upgrade;
   d. the quality scaler steps down when frame time is forced high through a test hook, and back up to level 0 when it is forced low; the engine's flow grid stays 64x36 at every level;
   e. 0 console errors and 0 page errors.
4. The engine (`src/engine.js`) still holds all game logic, now including rocks, the new types, the boss, the draft and upgrades; it reads the fluid only through the sampled flow grid and knows the rocks as data.
5. Top 5 scores persist in `localStorage`, show on the game-over screen, and the game still runs when storage throws.
6. Screenshots at 1920x1080 in `shots/`: rocks, new-enemies, boss, draft, gameover-top5.

## Only Michael can judge

7. Do the rocks make the water more interesting (eddies, channels, places to aim at), or just clutter the arena?
8. Can he tell the ribbon (shear only) and the anchor (must be torn loose, then smashed) apart at a glance, and learn their counterplay by watching?
9. Is the boss's weakness (drive it into a rock) clear from the telegraphing, and does beating it feel earned rather than fiddly?
10. Are the upgrades worth choosing between, and does the draft interrupt the flow too much?
11. Real-GPU frame time on the workstation and laptop, and whether the quality scaler's steps are invisible enough (headless frame times mean nothing).
12. Does the dash still feel the way it did in M2?
