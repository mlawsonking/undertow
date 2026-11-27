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
