# Design

Working title: **Undertow** (placeholder, held in one value in `src/config.js`).

## Pitch (as Michael gave it)

The fluid arena (the showpiece; needs a working title, kept in one config value). The whole screen is a live fluid simulation on the graphics card and the player has no gun. You dash, and your wake becomes a vortex; enemies are carried by the flow, so you kill them by slinging them into each other, into walls, or into the eye of a whirl you built. Still fluid is safe for enemies, so you must keep cutting through the pack to keep the fluid violent. Look: glowing dye stretched and folded by real turbulence, so every fight leaves a different painting. It should land in three seconds over someone's shoulder. Risks: it needs a decent graphics chip (fine on his workstation and laptop, may struggle on a phone or TV box), and nearly all its quality is in the feel of the dash, which only Michael can judge; the first proof is one screen with the dash and the fluid and nothing else.

Design note: GPU float precision differs across hardware, so exact determinism of the fluid field can only be promised per-machine; game logic should be deterministic and the fluid treated as the render/feel layer.

## Core loop

The player aims and dashes through a pack of enemies. Each dash stirs the fluid, leaving a vortex in its wake. The flow carries enemies; they take damage only from moving fluid (high local velocity or shear) and from collisions with walls and each other at speed. Still water is safe for them, so the player must keep cutting through the pack to keep the water violent, steering the swirls so enemies are flung together, into walls, or into a whirl's core. Clear the wave, take the next.

## Controls

The dash is the only verb. Dash has a short cooldown.
- Desktop: mouse position aims, left click (or Space) dashes; the player drifts toward the cursor between dashes. Optional WASD for drift.
- Gamepad: left stick aims, A / right trigger dashes.

## Win and loss (Milestone 2)

- Waves are endless; clearing a wave gives a bonus and starts the next after a short gap. Score is kills (by type) times a chain multiplier (kills within 2 s of each other, up to x8) plus wave bonuses. Best score is kept in localStorage.
- Loss: the hull (4 pips) is depleted by enemy contact. A hit gives 1.4 s of invulnerability. Dashing through enemies is safe; the player never hurts them directly.
- Calm pressure: spawn and wave-gap timers run (1 + calm pressure x calm) times faster, where calm is 1 in still water and 0 when the mean water speed is high. The screen edges dim and desaturate as calm builds.

## Enemies and the damage rule (Milestone 2)

- The engine receives a 64x36 grid each tick (vx, vy, curl, strain), sampled on the GPU from the 256x144 velocity field and read back through a PBO with a fence, one tick late (fixed latency, so the game is deterministic given the flow sequence).
- Enemies relax toward the local water velocity plus a weak seek toward the player (coupling per type).
- Damage: water "stress" = max(speed, strain x 25 units) above the damage threshold; whirl eye = |curl| - strain (rotation in excess of shear, so shear layers do not count) above the eye threshold; wall impacts and enemy-enemy crashes above a closing speed. Still water does nothing.
- Types: drifter (light, follows the water tightly), heavy (barely hurt by fast water; needs a whirl eye or a hard crash), splitter (splits into two drifters).
- Feedback: white flash on a hit, cracks as hp drops, wobble and glow while the water is working on it, colour bleeding into the dye; kills leave a petalled dye burst and a ring.

## Systems needed

1. GPU fluid sim: grid-based incompressible solver (advection, vorticity confinement, pressure projection) on float render targets in WebGL2, grid size from `state.sim`.
2. Dash-to-vorticity injection: the dash writes velocity and a signed vorticity impulse along its path into the sim.
3. Enemy advection and damage: enemies are moved by sampled local velocity; damage derives from local speed and shear (still water = zero damage); M2 uses a coarse 64x36 readback through a PBO with a fence, consumed one tick late.
4. Dye rendering: glowing dye advected by the flow, tone-mapped; every fight leaves a different painting. M2: dye grid 1024x576 with damped MacCormack advection and a light unsharp mask for filaments; kills and hurt enemies add dye.

Game logic (`src/engine.js`) is deterministic and seeded; the fluid is the render/feel layer.

## Milestone 3: depth and replay

Scope and gates: `MILESTONE-3.md` (DECISIONS.md items 24 to 27). The M2 defaults for dash, drift, wake and damage are unchanged; upgrades multiply them inside one run only.

- **Rocks.** Each run has 3 or 4 rocks (circles, radius 42 to 78) from the run seed, kept out of a central ellipse (where the run starts), 170 units from the edges (where enemies spawn), and at least 110 units apart (water channels). They are plain data in engine state (`state.rocks`); the fluid layer rasterizes the same circles into a solid mask at velocity-grid resolution. In the solver: velocity is zero inside (no-slip), divergence treats solid neighbours as zero velocity, pressure and its gradient use Neumann boundaries, and the gameplay readback leaves solid cells out (a solid neighbour counts as the centre value, so the rock wall does not read as shear). Water wraps around them and sheds eddies in their lee. In the engine: the player is pushed out and a dash glances off (like a wall); enemies bounce, and an impact above 280 units/s hurts (cause `rock`). Variation is per run (the seed changes on every restart).
- **Ribbon** (electric blue, a long thin eel that undulates along its heading). Only shear hurts it: it rides fast water and spins through whirl eyes unharmed, and walls barely hurt it. Counterplay: put it in a shear layer, a near-miss beside it, the edge of your wake, or the eddies shed behind a rock.
- **Anchor** (teal hexagon; six claws out while it grips). In water slower than 240 units/s it grips the bottom, ignores the water, creeps toward you and is immune to everything. Eight ticks of faster water tear it loose (claws tuck in, it glows); loose, it is carried by the water and breaks on a wall, rock or enemy impact above 60% of the usual speed. It grips again after 2.5 s of calm water. Counterplay: drag it out with a strong current, then sling it into something.
- **Boss, the Maw** (every fifth wave; crimson, 46 units across, four armour plates, a hot eye). Flow, whirl eyes, walls and crashes do nothing. A crash into a rock above 150 units/s breaks one plate (0.8 s of immunity after); four plates kill it. Telegraphing: a 2 s crimson spawn warning, a banner ("Only a crash into a rock breaks its plates"), and the rocks' rims pulse orange while it is alive. It is heavy (mass 14, couples to the water at 2.2/s), so it takes sustained water to throw it.
- **Wave composition.** Ribbons from wave 3, anchors from wave 4 (one more every third wave). Boss waves: the boss first, then 2 + n/5 drifters and n/5 - 1 anchors.
- **Draft.** Clearing a wave offers three distinct upgrades drawn from the game's random stream (deterministic): Wide wake (wake radius x1.25), Quick turn (cooldown x0.8), Hull pip (+1 max hull, +1 repaired, up to 7), Deep whirl (vortex x1.25), Slack tide (calm pressure x0.75). Choose with a click on a card, keys 1 to 3, or gamepad X, Y, B (left, middle, right). The world keeps running. While an offer is open the wave gap is a fixed 6 s (no calm pressure); picking shortens the rest of the gap to the normal length. An unpicked offer stays open into the next wave, so the draft never blocks play. Upgrades live in `state.mods`; the wake segments carry the radius and vortex multiplier to the fluid layer.
- **Quality scaler** (render layer only). Every ~2 s of frames (2,000 ms of frame time or 120 frames), the median frame time is compared with a 16.7 ms budget: above 18 ms it steps down a level; at or below 17.2 ms for two windows in a row it steps up one. A step down right after a step up doubles the wait before the next try. Levels: 0 full (dye 1024x576, 24 iterations, grid 256x144); 1 dye 768x432; 2 dye 512x288; 3 14 iterations; 4 12 iterations and grid 192x108; 5 10 iterations and grid 128x72. Fields are resampled when a level changes. The readback grid stays 64x36 at every level (block-averaging 4x4, 3x3 or 2x2 cells), so game logic sees the same grid size. On software GL the measured frame times are ignored (they mean nothing); a test hook injects frame times. The current level is in `__game.quality()` and on the T panel.
- **Top 5.** Each run with a score is recorded in `localStorage` (`fluid-arena-top5`, every access in try/catch) and the list shows on the game-over screen, with this run highlighted.

## Milestone 4: finish and settings

Scope and gates: `MILESTONE-4.md` (DECISIONS.md items 34 to 36). The Basin (the M1-M3 arena) is unchanged: two long engine runs reproduce fingerprints taken with the M3 engine before any M4 change. Hull 4, safe dash-through, no phone support, and the M2 dash, drift, wake and damage defaults all stand.

- **Arenas.** Picked from the title (two cards; click one, or arrows / d-pad then click or Enter). The choice is remembered in the settings. `createState(seed, { arena })`; state carries `arenaId`, the nominal `current` (null in the Basin), `playerCarry` and a calm range. Top 5 and best score are kept per arena (the Basin keeps the M3 keys, so existing scores stay; the Millrace uses `fluid-arena-top5-race` and `fluid-arena-best-race`).
- **The Millrace's current (in the solver).** Profile u(y) = U (f + (1 - f)(1 - smoothstep(core, core + edge, |y - y0|))), U 70 units/s (at 105 the water beside a pier reached a stress of about 245, over the 200 damage threshold; at 80 it crept up to 197 as the pier eddies grew; 70 leaves a margin), y0 450, core 150, edge 230, slack floor f = 0.12 on the banks. Each step a body force along +x of u(y)(1 - K)/K is added (K is the per-step velocity decay), so the steady state is exactly the profile and the player's wake superposes on it and dies away as fast as in the Basin. At the start of a run both velocity buffers are filled with the profile. The velocity, pressure, curl, divergence and mask textures wrap left to right (periodic: water passes through the grates); divergence drops its side-wall reflection and the readback wraps its derivatives. Dye does not wrap: clean water flows in at the upstream grate. The current is below the damage threshold, so by itself it never hurts anything (the curl of its shear is under the vorticity-confinement gate, so it does not spin up).
- **The current in the engine.** Enemies feel it through the sampled flow like any water. The player's body never samples the flow (its own wake would carry it), so it is carried by `playerCarry` (0.6) times the nominal profile at its height: holding the pointer still you sit about 50 units downstream of it. Calm measures stirring on top of the current: mean |flow - u(y)| over the grid, mapped 12..56 units/s to calm 1..0.
- **Grates.** Bodies bounce off both ends as off any wall (the same restitution and impact rules); water passes. Drawn as steel slats with a soft shadow.
- **Millrace rocks.** Own seeded stream: two piers in the race (|y - y0| <= 90, radius 50 to 68), one upstream and one downstream of the start, then one or two bank rocks (radius 38 to 54) on the slack top or bottom bank. Same 170-unit edge margin and 110-unit channels as the Basin, central clear ellipse 300 x 170. Piers shed eddies into the current.
- **Boss, the Holdfast** (every fifth wave in the Millrace; amber, blunt head facing upstream, 44 units). It enters from the top or bottom bank in the middle third (never at a grate, where you could not get downstream of it). It holds station: it ignores the background current (couples to flow minus u(y)) and creeps toward you. Its single weakness: water running upstream past it, faster than 150 units/s against the current for at least 3 ticks in a row (a run of water, not a one-tick splash off a whirl), hurts it at 0.2 hp/s at twice that speed (4 hp, shown as four amber bands). Downstream water, whirl eyes, shear, walls, rocks and crashes do nothing. The counterplay is to fight the current: get downstream of it and dash upstream through or beside it. Telegraphing: a 2 s amber spawn warning, the banner "Only water running against the current hurts it", three amber chevrons behind it pointing upstream and drifting toward it, and the current's streamers turning amber while it lives.
- **Streamers** (render layer only): faint dye dots enter at the upstream grate every other tick at seven heights, so the current reads at a glance even in still play.
- **Pause menu** (Esc, P, gamepad Start): Resume, Settings, Quit to title (the run is dropped, not recorded). While it is open the fixed-step loop (`src/loop.js`) runs no ticks and keeps no backlog, so neither the engine nor the fluid moves; the frozen frame keeps being drawn without shake. Menus own the keyboard (Tab, Enter, Space); gamepad d-pad moves and adjusts, A activates, B or Start backs out.
- **Settings card** (from the pause menu, or the title via Esc or the "settings" button): sound volume (0 to 100%, on top of mute), quality (Automatic, or pinned to level 0 to 5: the scaler then holds that level), reduced shake and flashes (no screen shake, the red hit rim, enemy white flashes and boss rim pulses at 30% or steady). Stored as JSON under `fluid-arena-settings` by `src/settings.js`, which validates every field and wraps every storage access in try/catch; with storage blocked the settings last for the session and the card says so.
- **Frame-time readout** (T panel): measured frame times are recorded per quality level (up to 6,000 each; frames while paused, hidden, over 250 ms, or right after a level change are left out) and shown as median and 95th percentile with frame counts. "Copy numbers" puts a short text summary on the clipboard (renderer, canvas size, quality setting, the per-level numbers, readback cost); a blocked or missing clipboard shows a note instead, with no error. On software GL the panel says the numbers mean nothing.
- **Small fixes.** The banner subtitle sits on a dark pill (it was hard to read over bright dye). The game-over screen no longer draws the enemies and has a darker backdrop and a panel behind the top 5.

## Visual direction

Dark deep-water backdrop, saturated glowing dye that streaks, folds and fades; bloom-like glow, no outlines. Enemies read as small bright bodies in the flow. Abstract and original; no borrowed art.

## Known risks

- Needs a decent GPU; phones and TV boxes may struggle.
- Feel of the dash is most of the quality and only Michael can judge it.
- Gameplay damage depends on fluid velocity, which lives on the GPU; readback stalls or a CPU mirror are needed and may break determinism.
- Float precision differs across hardware.

## Open questions for Michael

Answered in /home/user/games/DECISIONS.md (26 Nov 2026, hub answers; Michael can overrule):

1. Working title: answered, "Undertow" accepted (item 14).
2. Determinism: answered, same-machine determinism is acceptable; game logic deterministic given the sampled flow; no cross-machine replay (item 15).
3. Minimum hardware: answered, workstation and laptop only, no phone mode (item 16).
4. Loss condition: answered (judgment call), hull damage from a few hits; the calmer the fluid, the faster enemies arrive (item 17). Not in Milestone 1.
5. Drift between dashes: answered, a weak drift toward the pointer; the dash is the real move; drift and dash parameters exposed in an on-screen tuning panel (item 18).

Still open:
- Reference machine for the frame-time budget (MILESTONE-1 criterion 3).
- Milestone 2 choices (overrulable): dashing through enemies is safe; hull of 4; a title attract mode where a bot plays behind the title.
- Vortex side (Milestone 1 choice, overrulable): the whirl spins the way you turned into the dash, i.e. the sign of cross(velocity before the dash, dash direction); from rest or a near-straight dash (|sin| < 0.2) it alternates from the previous dash. Is that plannable enough, or should it always alternate / be chosen by a button?
- Milestone 3 choices (overrulable): rocks vary per run, not per wave; the boss's only weakness is a rock crash; the draft never pauses the game and an unpicked offer stays open; the quality scaler ignores measured frame times on software GL.
- Milestone 4 choices (overrulable): the current runs left to right only; the player is carried at 60% of it; the second arena keeps the same wave mix as the first apart from its boss; the pause menu's quit drops the run without recording it.
