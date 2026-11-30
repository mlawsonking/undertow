# Milestone 4: finish and settings

M3 is the game. M4 finishes it: a second arena with a different water character and its own boss, a pause menu with a settings card, and a frame-time readout so the first real-GPU play reports numbers (DECISIONS.md items 34 to 36). Unchanged: hull 4, dashing through enemies is safe, no phone support, and the M2 defaults for dash, drift, wake and damage. Nothing beyond that.

## Scope

1. **Second arena, the Millrace.** Picked from the title next to the first arena (the Still Basin, which stays exactly as it is).
   - A steady cross-current runs left to right through the middle of the arena, done in the fluid solver: a body force that balances the solver's own velocity decay, so the steady state is the current profile and the player's wake adds on top of it. The water is periodic left to right (it passes through grates at both ends; bodies do not). The current is slow enough that by itself it never hurts anything.
   - The player's body is carried by the current (it never samples the GPU flow, so its own wake cannot carry it); enemies are carried by the real sampled flow.
   - Its own rock rules: two piers in the race (one upstream, one downstream of the start) and one or two smaller rocks on the slack banks, from the run seed.
   - A second boss on every fifth wave, the Holdfast. It holds its station against the current and only water running against the current (upstream, faster than a threshold, for a few ticks in a row) hurts it. Flow downstream, whirl eyes, shear, walls, rocks and crashes do nothing. Telegraphed as clearly as the Maw: a 2 s amber spawn warning, a banner naming the weakness, amber chevrons behind it pointing upstream, and the current's streamers turning amber while it lives.
   - Top 5 and best score kept per arena.
2. **Pause menu** (Esc, P or gamepad Start): resume, settings, quit to title. The engine and the fluid do not advance while it is open.
   **Settings card** (from the pause menu, or the title): sound volume; quality, automatic or pinned to one of the six levels; reduced shake and flashes. Kept in `localStorage`, every access in try/catch.
3. **Frame-time readout in the T panel**: median and 95th-percentile frame time per quality level (measured frames only), and a "copy numbers" button that puts a short text summary on the clipboard and fails quietly when the clipboard is blocked.

## Bots / automated tests can verify

1. `node test/smoke.test.mjs` passes, with new engine tests for:
   a. the Basin is unchanged: a run created without an arena and one created as the Basin are identical, and Basin rocks are the M3 layout for the same seed;
   b. the Millrace rock rules over 200 seeds (two piers in the race band, one upstream and one downstream of the start, one or two bank rocks, all clear of the edges, the start and each other);
   c. the current profile (full in the middle, slack on the banks, zero in the Basin), and the player is carried downstream in the Millrace and not in the Basin;
   d. the bare current is safe: 600 ticks of a pure current flow hurt no enemy of any type;
   e. the Holdfast: wave 5 in the Millrace brings it first; downstream flow, a whirl eye, shear, a wall, a rock and a crash do not hurt it; upstream water above the threshold does and kills it; the Maw stays the Basin's boss;
   f. calm pressure in the Millrace measures stirring on top of the current, not the current itself;
   g. determinism over 2,400 ticks in the Millrace with a recorded flow sequence, the Holdfast and picks;
   h. settings: defaults, validation and clamping, a save and load round trip, and blocked or broken storage falling back to defaults without throwing;
   i. pause: the fixed-step loop runs no ticks while paused (the engine tick does not move) and resumes cleanly.
2. `node test/m1-checks.mjs`, `node test/m2-checks.mjs` and `node test/m3-checks.mjs` still pass, unchanged.
3. `node test/m4-checks.mjs` (Playwright Chromium) passes:
   a. the cross-current is measurably present in the readback flow grid with no input: in the race band the mean downstream speed is above 60% of the nominal current at every sampled column (including both ends, through the grates), the banks are slower than half of it, and the Basin's grid is still water (below 1 unit/s) in a control run;
   a2. the bare current is safe in the browser: 600 ticks of the Millrace with waves spawning and no dashing hurt nothing, and the peak water stress anywhere stays under the damage threshold (and the peak whirl eye under the eye threshold);
   b. 0 GL errors over 1,800 frames in the Millrace with rocks, the Holdfast and the other types on screen;
   c. the Holdfast is beaten by its weakness and not otherwise: a bot dashing upstream past it kills it (cause `upstream`); the same number of dashes downstream through it, which also drive it into the downstream grate, leave it at full health;
   d. pause freezes the engine: with the live loop running, Esc opens the menu and the engine tick and the dye do not change for 1.5 s; Esc resumes and the tick advances; P and gamepad Start toggle it too;
   e. settings persist across a reload (volume, pinned quality, reduced shake and flashes, chosen arena), and with `localStorage` throwing the page still starts, the settings card still works for the session and nothing logs an error;
   f. pinned quality holds: pinned to level 2, injected 40 ms and then 8 ms frame times leave the level at 2; set back to automatic, the same injection steps it;
   g. the T panel shows per-level median and 95th-percentile frame times, and "copy numbers" puts that summary on the clipboard; with the clipboard blocked it fails quietly (a short note, no error);
   h. 0 console errors and 0 page errors.
4. The engine (`src/engine.js`) still holds all game logic, now including the second arena, its current profile and the Holdfast; it reads the fluid only through the sampled flow grid.
5. Screenshots at 1920x1080 in `shots/`: `arena2`, `boss2`, `pause`, `settings`, `panel-frametimes`.

Headless Chromium uses SwiftShader: any frame times measured there mean nothing and are not reported as performance.

## Only Michael can judge, by playing

6. Does the Millrace feel different from the Basin in a good way: is the current something to use (ride it, let it carry them into the grate) and fight (holding station, dashing upstream), or just a nuisance?
7. Is the Holdfast's weakness clear from the telegraphing (banner, chevrons, amber streamers), and does beating it by dashing upstream feel earned?
8. Real-GPU frame times on the workstation and laptop: open T, play a few minutes in each arena, press "copy numbers" and paste them back.
9. Do the pause menu and settings card feel natural with mouse, keyboard and a real gamepad, and does "reduced shake and flashes" go far enough?
10. Does the dash still feel the way it did in M2, in both arenas?
