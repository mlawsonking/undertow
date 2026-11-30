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
  // Milestone 3. ribbon: only shear hurts it (rides fast water, spins through eyes unharmed).
  ribbon: { r: 10, hp: 1.2, couple: 10.0, seek: 0.9, mass: 1, flowK: 0, shearK: 1.6, eyeK: 0, impactK: 0.4, score: 250 },
  // anchor: grips the bottom in slow water (immune to everything); fast water tears it loose,
  // then only impacts hurt it, and hard.
  anchor: { r: 15, hp: 1.4, couple: 9.0, seek: 0.5, mass: 3, flowK: 0, eyeK: 0, impactK: 2.2, score: 350 },
  // boss: armour plates; only a fast crash into a rock breaks one.
  boss: { r: 46, hp: 4, couple: 2.2, seek: 0.45, mass: 14, flowK: 0, eyeK: 0, impactK: 0, score: 3000 },
  // Milestone 4, the Millrace's boss: holds its station against the current (ignores the background
  // current); only water running upstream past it hurts it.
  holdfast: { r: 44, hp: 4, couple: 2.2, seek: 0.4, mass: 14, flowK: 0, eyeK: 0, impactK: 0, score: 3000 },
};
export const ENEMY_KINDS = ['drifter', 'heavy', 'splitter', 'ribbon', 'anchor', 'boss', 'holdfast'];

// Milestone 3 rules: rocks, anchor, boss, draft.
export const M3 = {
  rocksMin: 3, rocksMax: 4, rockRMin: 42, rockRMax: 78, maxRocks: 8,
  rockMargin: 170,               // rocks keep this far from the arena edges (spawns come from the edges)
  clearRx: 360, clearRy: 215,    // and out of this central ellipse (where the run starts)
  rockGap: 110,                  // minimum water channel between two rocks
  rockDmgSpeed: 280,             // closing speed above which a rock impact hurts (same as a wall)
  unmoorSpeed: 240, unmoorTicks: 8, looseTime: 2.5, looseCalm: 120, looseImpact: 0.6,
  bossEvery: 5, bossWarn: 2.0, bossRockSpeed: 150, bossImmune: 0.8,
  draftGap: 6.0,                 // the wave gap while an upgrade offer is open (no calm pressure)
  maxHull: 7,
};

// Upgrades offered in the between-wave draft (three distinct per offer). Multipliers stack.
export const UPGRADES = [
  { key: 'wake', name: 'Wide wake', text: 'Your wake is 25% wider' },
  { key: 'cooldown', name: 'Quick turn', text: 'Dash cooldown 20% shorter' },
  { key: 'hull', name: 'Hull pip', text: 'One more hull pip, and one repaired' },
  { key: 'vortex', name: 'Deep whirl', text: 'Your whirls spin 25% harder' },
  { key: 'calm', name: 'Slack tide', text: 'Still water calls them 25% slower' },
];

// Automatic quality scaler (render layer only; the engine always sees the 64x36 flow grid).
// Steps down dye resolution first, then pressure iterations, then the velocity grid.
export const QUALITY = {
  budgetMs: 16.7, downAt: 1.08, upAt: 1.03, windowMs: 2000, windowFrames: 120, upWindows: 2,
  levels: [
    { dyeW: 1024, dyeH: 576, iters: 24, gridW: 256, gridH: 144 },
    { dyeW: 768, dyeH: 432, iters: 24, gridW: 256, gridH: 144 },
    { dyeW: 512, dyeH: 288, iters: 24, gridW: 256, gridH: 144 },
    { dyeW: 512, dyeH: 288, iters: 14, gridW: 256, gridH: 144 },
    { dyeW: 512, dyeH: 288, iters: 12, gridW: 192, gridH: 108 },
    { dyeW: 512, dyeH: 288, iters: 10, gridW: 128, gridH: 72 },
  ],
};

// Milestone 4: arenas. The Basin is the M1-M3 arena, unchanged. The Millrace has a steady current
// left to right, made in the fluid solver (a body force balancing the velocity decay, so the steady
// state is this profile; the water is periodic left to right through grates that stop bodies).
// Profile: u(y) = u * (floor + (1 - floor) * (1 - smoothstep(core, core + edge, |y - y0|))).
export const ARENAS = [
  { id: 'basin', name: 'Still Basin', blurb: 'Still water. Every current is one you made.', boss: 'boss', bossName: 'the Maw',
    bossHint: 'Only a crash into a rock breaks its plates' },
  { id: 'race', name: 'The Millrace', blurb: 'A steady current runs through. Ride it, or fight it.', boss: 'holdfast', bossName: 'the Holdfast',
    bossHint: 'Only water running against the current hurts it',
    current: { u: 70, y0: 450, core: 150, edge: 230, floor: 0.12 },
    playerCarry: 0.6,      // fraction of the local current that carries the player's body
    // calm measures stirring on top of the current: mean |flow - current profile|, mapped low..high to calm 1..0
    calmLow: 12, calmHigh: 56 },
];
export const ARENA_IDS = ARENAS.map((a) => a.id);
export const arenaById = (id) => ARENAS.find((a) => a.id === id) || ARENAS[0];

// Millrace rock rules and the Holdfast.
export const M4 = {
  piers: 2, pierRMin: 50, pierRMax: 68, pierBand: 90,    // piers: in the race, within this of y0
  bankMin: 1, bankMax: 2, bankRMin: 38, bankRMax: 54,    // bank rocks: on the slack top or bottom bank
  raceClearRx: 300, raceClearRy: 170,                   // central start area kept clear
  holdUpSpeed: 150,      // upstream water speed (units/s, against the current) above which the Holdfast is hurt
  holdUpTicks: 3,        // ...for this many ticks in a row (a run of water, not a one-tick splash off a whirl)
  holdDmg: 0.2,          // hp/s at twice that speed (a good upstream dash past it takes about a band)
  holdWarn: 2.0,
};

// Player settings (pause menu / settings card), kept in localStorage.
export const SETTINGS = { key: 'fluid-arena-settings', defaults: { volume: 1, quality: 'auto', reduced: false, arena: 'basin' } };
