// Placeholder working title. Single source of truth; everything reads it from here.
export const GAME_TITLE = 'Undertow';

// Arena in game units (16:9). The canvas stretches it to fit the window.
export const ARENA = { w: 1600, h: 900 };

// Fixed simulation settings (not on the tuning panel).
export const SIM = {
  tickHz: 60,          // engine and fluid both step at this fixed rate
  gridW: 256, gridH: 144, // velocity / pressure grid
  dyeW: 1024, dyeH: 576,  // dye grid (finer than velocity, MacCormack-advected so filaments stay sharp)
  pressureIters: 24,   // Jacobi iterations per step
  velDecayPerSec: 0.35, // velocity dissipation, so whirls die down without input
  wakeRadius: 36,      // game units: width of the velocity wake (M2: 26 -> 36 so near-misses sling enemies)
  vortexRadius: 70,    // game units: size of the injected whirl
  dyeRadius: 13,       // game units: width of the dye trail (thin core; turbulence stretches it into filaments)
  driftDamping: 3.0,   // 1/s, damping on the between-dash drift
  driftMaxSpeed: 320,  // game units/s cap on drift speed
  dashCarry: 0.15,     // fraction of dash speed kept when the dash ends
};

// Tuning-panel parameters. `value` is the default; the panel's reset restores these.
export const PARAMS = [
  { key: 'drift', label: 'Drift strength', min: 0, max: 10, step: 0.1, value: 2.5 },
  { key: 'dashSpeed', label: 'Dash speed', min: 200, max: 4000, step: 50, value: 1500 },
  { key: 'dashDuration', label: 'Dash duration (s)', min: 0.05, max: 0.6, step: 0.01, value: 0.18 },
  { key: 'dashCooldown', label: 'Dash cooldown (s)', min: 0, max: 2, step: 0.05, value: 0.45 },
  { key: 'wake', label: 'Wake strength', min: 0, max: 2, step: 0.05, value: 0.4 },
  { key: 'vortex', label: 'Vortex strength', min: 0, max: 3000, step: 50, value: 900 },
  { key: 'dye', label: 'Dye amount', min: 0, max: 2, step: 0.05, value: 0.85 },
  { key: 'dyeHalfLife', label: 'Dye fade half-life (s)', min: 1, max: 120, step: 1, value: 15 },
  { key: 'curl', label: 'Vorticity confinement', min: 0, max: 60, step: 1, value: 15 },
  // Milestone 2: enemies and pressure
  { key: 'seek', label: 'Enemy seek speed', min: 0, max: 250, step: 5, value: 70 },
  { key: 'dmgSpeed', label: 'Damage threshold (water speed)', min: 50, max: 1200, step: 10, value: 200 },
  { key: 'eyeCurl', label: 'Whirl-eye threshold (1/s)', min: 1, max: 40, step: 0.5, value: 8 },
  { key: 'spawnEvery', label: 'Spawn interval (s)', min: 0.2, max: 5, step: 0.1, value: 1.4 },
  { key: 'calmPressure', label: 'Calm pressure (x faster)', min: 0, max: 6, step: 0.1, value: 2.5 },
];
export const DEFAULTS = Object.freeze(Object.fromEntries(PARAMS.map((p) => [p.key, p.value])));

// Coarse flow grid read back from the GPU each tick for gameplay (vx, vy, curl, strain).
export const FLOW = {
  w: 64, h: 36,          // 25 x 25 arena units per cell
  shearLen: 25,          // strain (1/s) x this length = an equivalent water speed for damage
  calmLow: 6, calmHigh: 50, // mean water speed (units/s) mapped to calm 1 .. 0
  calmTau: 1.2,          // seconds; smoothing of the calm measure
};

// Run, hull, damage and wave rules (DECISIONS.md items 15 and 17).
export const GAME = {
  hull: 4, invuln: 1.4, playerR: 9,
  firstWaveDelay: 1.2, waveGap: 3.0, warn: 0.75, maxAlive: 40,
  flowDmg: 4.5,          // hp/s at twice the damage threshold (scaled per type)
  eyeDmg: 3.0,           // hp/s at twice the eye threshold (scaled per type)
  wallDmgSpeed: 280, crashDmgSpeed: 220, knockback: 110, impactDmg: 1.1, restitution: 0.5,
  chainWindow: 2.0, maxChain: 8, splitImmune: 0.25, waveBonus: 150,
};

// Enemy types. couple: how tightly the body follows the water (1/s). flowK/eyeK/impactK: damage scales.
export const ENEMY = {
  drifter: { r: 10, hp: 1.0, couple: 14.0, seek: 1.0, mass: 1, flowK: 1.0, eyeK: 1.0, impactK: 1.0, score: 100 },
  heavy: { r: 19, hp: 3.5, couple: 3.0, seek: 0.55, mass: 4, flowK: 0.1, eyeK: 1.5, impactK: 0.3, score: 300 },
  splitter: { r: 14, hp: 1.6, couple: 8.0, seek: 0.8, mass: 2, flowK: 0.7, eyeK: 1.0, impactK: 0.8, score: 200 },
};
export const ENEMY_KINDS = ['drifter', 'heavy', 'splitter'];
