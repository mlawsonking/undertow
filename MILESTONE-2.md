# Milestone 2: a polished vertical slice

M1 proved the dash and the fluid. M2 is the actual game, short and polished: enemies carried by the flow, the damage rule, hull, waves, calm pressure, a full run loop, sound, and near-final look. Nothing beyond that (no meta progression, no extra modes, no phone support).

## Bots / automated tests can verify

1. `node test/smoke.test.mjs` passes, including engine tests for:
   a. an enemy in zero flow takes no flow damage (still water is safe);
   b. flow above the damage threshold damages it; a whirl eye (rotation without strain) kills a heavy;
   c. a fast wall impact damages it; a slow one does not;
   d. enemy contact costs one hull pip, followed by invulnerability; dashing through is safe; hull 0 ends the run;
   e. waves progress (wave n+1 starts after wave n is cleared) and calm water makes the next enemies arrive sooner than violent water;
   f. the engine is deterministic given a recorded flow sequence (same inputs + same flow = identical state).
2. `node test/m1-checks.mjs` still passes (all M1 hooks kept).
3. `node test/m2-checks.mjs` (Playwright Chromium) passes:
   a. still water: with spawning on and no dashing, enemies take zero damage over 10 s (600 ticks);
   b. a scripted dash past a placed enemy damages or kills it;
   c. 0 GL errors over 1,800 frames with enemies on screen;
   d. flow readback cost per tick is measured and reported (marked meaningless on software GL);
   e. 0 console errors and 0 page errors.
4. The engine (`src/engine.js`) holds all game logic (enemies, hull, waves, score, spawn timing) and reads the fluid only through the sampled flow grid passed in each tick; no DOM, GPU, clock or `Math.random`.
5. Best score persists in `localStorage` and the game still runs when storage throws.
6. Screenshots at 1920x1080 exist in `shots/`: title, midfight, kill, gameover, panel.

## Only Michael can judge

7. Does it land in three seconds over a shoulder: a stranger sees "he is stirring water and the water is killing them"?
8. Is the rule learnable by watching: enemies sit safe in still water, crack and flash in fast water, heavies only break in a whirl's eye?
9. Does the calm pressure (edges dimming, enemies arriving faster) push him to keep cutting through the pack without feeling unfair?
10. Is the painting sharp and filament-like enough, and do kills leave satisfying marks in it?
11. Sound: whoosh, whirl hum, hits and kills: pleasant, informative, not tiring.
12. Difficulty and pacing of waves 1 to 5; hull size; dash and enemy tuning (use the T panel).
13. Is it close enough to the expected finish that he is not imagining the end point?
