# Milestone 1: one screen, the dash and the fluid, nothing else

No enemies, score, menus or sound beyond the title screen. A full-screen dye-and-velocity fluid that the dash stirs.

## Bots / automated tests can verify

1. On a machine without WebGL2 or EXT_color_buffer_float, the page shows an in-page message and produces zero console and page errors.
2. With WebGL2 and a float render target present, the sim initialises and runs with zero GL errors (`gl.getError()` clean) over 600 frames.
3. Frame time budget on a stated reference machine (to be named by Michael; proposed: mid-range laptop integrated GPU, 1080p): median frame time at most 16.7 ms and 99th percentile at most 25 ms over 10 s with continuous dashing.
4. A scripted dash measurably injects vorticity: total absolute vorticity (read back in a test hook) after the dash exceeds the pre-dash value by a stated minimum, and decays toward zero without further input.
5. Still fluid stays still: with no input, max velocity magnitude stays below a small epsilon over 300 frames.
6. A fixed-seed scripted dash sequence produces the same dye-field hash on the same GPU and browser across two runs (per-machine determinism only; no cross-machine claim).
7. Engine determinism: `node test/smoke.test.mjs` passes.
8. Dash input works from mouse, keyboard and gamepad (synthetic events) and respects cooldown.
8a. A small on-screen tuning panel (toggled with T) has live sliders, with current values shown, for drift strength, dash speed, dash duration, dash cooldown, wake strength, vortex strength, dye amount, dye fade and vorticity confinement, plus a reset-to-defaults button; defaults live in `src/config.js`. (Added per DECISIONS.md item 18.)

## Only Michael can judge

9. The feel of the dash: weight, responsiveness, the length and character of the wake, and the weak pointer drift between dashes (DECISIONS.md item 18); tune it with the panel.
10. Does it land in three seconds over a shoulder: would a stranger watching understand "that is a fluid and he is stirring it" immediately?
11. Is the dye painting attractive and different each time?
12. Is the vortex readable enough that a player could plan to build a whirl?
