# Milestone 5: polish

M4 finished the game. M5 brings in the items shelved to keep earlier milestones small, and makes everything ring as intended (DECISIONS.md items 43 to 45). Still out: more arenas, a current that changes direction, phone or touch support, meta progression, and any change to the M2 defaults for dash, drift, wake and damage. The engine is not changed: the Basin and Millrace fingerprints stay as they are.

## Scope

1. **Shelved items brought in.**
   - **Auto-pause**: when the tab is hidden or the window loses focus during play, the pause menu opens. Never on the title, during the game-over beat, or on the game-over screen.
   - **Full gamepad navigation** of the title (arena pick, start, settings), the pause menu, the settings card (volume slider, quality choice, the checkbox, Back) and the upgrade draft, with a visible focus ring. D-pad and left stick both move, with a dead zone and hold-to-repeat.
   - **Hit-stop on big kills**: splitters, anchors, heavies, boss plates, and boss kills hold the picture for 40 to 90 ms, scaled by size. Render and timing only: the engine runs the same ticks, later. Off under "reduced shake and flashes".
   - **The wave banner never covers a boss**: it moves to a free slot, away from the boss.
2. **Consistency pass.**
   - "Reduced shake and flashes" covers every effect; each effect and its reduced form is listed in DESIGN.md.
   - Sound levels measured from audio rendered offline; nothing clips; similar events sit at similar loudness; the volume setting scales everything.
   - Text, labels and control hints read the same way in both arenas and every menu.
   - Rough edges found in screenshots, focus, double-acting input and layering are fixed.

## Bots / automated tests can verify

1. `node test/smoke.test.mjs` passes, unchanged, including the Basin and Millrace engine fingerprint tests.
2. `node test/m1-checks.mjs` to `node test/m4-checks.mjs` pass with their scripts unchanged; m1's dye hash stays `07f472a1`.
3. `node test/m5-checks.mjs` (Playwright Chromium) passes:
   a. **auto-pause**: in play, a `visibilitychange` to hidden opens the pause menu and freezes the engine tick; so does a window `blur`; on the title and on the game-over screen (and during the beat before it) neither opens a menu;
   b. **gamepad navigation** with a shimmed `navigator.getGamepads`, every step checked: on the title the d-pad and the stick (past the dead zone) pick the arena and a stick nudge inside the dead zone does nothing; down moves the ring to "settings" and A opens the card; on the card the ring moves through volume, quality, the checkbox and Back; left and right change the volume (holding repeats: at least 3 steps from one held press) and the quality; A toggles the checkbox; A on Back returns to the title; A on an arena card starts that arena; Start opens the pause menu with the ring on Resume; down and A open settings, B goes back to the pause menu, A on Resume resumes with no dash from the held A; in the draft the d-pad moves the ring across the cards and up takes the ringed card. A focus ring (a visible outline) is on the focused control at every step;
   c. **hit-stop is timing only**: the same seed and the same scripted per-tick inputs, run in the live loop, give an identical per-tick state hash sequence over at least 600 ticks with hit-stop on and off; with it on, at least one big kill held frames (held time > 0), with it off none did;
   d. **hit-stop is off under reduced shake and flashes** (same run, reduced on: no held frames, same hash sequence); every hold is between 40 and 90 ms and grows with the size of what died;
   e. **banner never covers a boss**: for at least 24 seeds in each arena, from the boss's spawn warning until the banner fades, the banner's rectangle never intersects the boss's keep-out box (its body, warning ring and chevrons), at 1920x1080 and 960x540, with and without an open draft;
   f. **audio levels** (each sound rendered with OfflineAudioContext through the game's own audio graph; peak and RMS reported per sound):
      - no single sound peaks above -1 dBFS, and a worst-case stack (game over, a hull hit, a plate, a boss kill and three chained kills at once) stays below 0 dBFS;
      - kill sounds of all seven kinds sit within 6 dB of each other (short-term RMS, the loudest 100 ms), and a chain x8 kill within 3 dB of a chain x1 kill;
      - the wave and draft chimes (wave start, wave cleared, draft open, pick) sit within 6 dB of each other;
      - the volume setting scales everything: at 50% every sound's peak is half (within 1%), at 0% and when muted every sound is silent;
   g. **reduced shake and flashes** reaches every effect it lists: with it on, after a hull hit and a boss kill the drawn frame has no shake, the red rim and white flashes at 30% or less, no player blink strobe, steady pulses, and soft rings;
   h. 0 console errors and 0 page errors over the whole run.
4. Screenshots at 1920x1080 in `shots/`: `gamepad-focus.png`, `autopause.png`, `boss-banner.png`. Every existing screenshot is looked at and anything that reads badly is fixed.
5. At most two fix rounds per failing gate; no gate is weakened; a gate that still fails is reported with numbers.

Headless Chromium uses SwiftShader: frame times there mean nothing and are not reported as performance.

## Only Michael can judge, by playing

6. Does the hit-stop make big kills land (a beat of weight) without making the dash feel sticky? Is 40 to 90 ms right?
7. Does a real gamepad drive every menu naturally: stick and d-pad speed, repeat delay, the dead zone, the focus ring's visibility?
8. Does auto-pause feel helpful (alt-tab, a notification stealing focus) rather than intrusive?
9. Do the sounds sit well together on his speakers or headphones, at full and at low volume?
10. Does "reduced shake and flashes" now go far enough for comfortable play?
11. With the banner moving away from the boss, is the boss wave still announced clearly?
