// Deterministic game-logic engine. Pure: no DOM, no GPU, no ambient randomness or clock.
// The player body, drift and dash state machine (M1); enemies, damage, hull, waves, calm
// pressure and score (M2). Each step emits `state.wake` (dash path segments the fluid layer
// turns into velocity, a vortex and dye) and `state.events` (for sound and effects).
// The engine reads the fluid only through `flow`, a coarse grid sampled from the GPU and
// passed into step(): same inputs + same flow sequence = same game.
// Milestone 3: seeded rocks (plain data; the fluid layer rasterizes the same circles into its
// solid mask), ribbon and anchor enemies, a boss every fifth wave, and a between-wave draft of
// upgrades held in state.mods.
// Milestone 4: a second arena (the Millrace) with a steady cross-current. The current itself lives
// in the fluid solver; the engine knows its nominal profile as data (like the rocks) to carry the
// player's body, to let the Holdfast hold station, and to measure calm as stirring on top of it.
// The Basin (the default arena) is unchanged.
import { ARENA, SIM, DEFAULTS, FLOW, GAME, ENEMY, M3, M4, UPGRADES, arenaById } from './config.js';

export const TICK_HZ = SIM.tickHz;
const DT = 1 / TICK_HZ;
const DRIFT_KEEP = Math.exp(-SIM.driftDamping * DT);
const BODY_R = 8;
const ticks = (sec) => Math.max(0, Math.round(sec * TICK_HZ));

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const secondsToTicks = (s) => Math.max(0, Math.round(s * TICK_HZ));

// Rocks: 3 or 4 circles per run from the seed (own random stream, so the game stream is unchanged),
// clear of the central start area, the spawn edges and each other.
export function makeRocks(seed) {
  const rng = mulberry32((seed ^ 0x5bd1e995) >>> 0), rocks = [];
  const n = M3.rocksMin + Math.floor(rng() * (M3.rocksMax - M3.rocksMin + 1));
  const cx = ARENA.w / 2, cy = ARENA.h / 2, m = M3.rockMargin;
  for (let tries = 0; rocks.length < n && tries < 400; tries++) {
    const r = Math.round(M3.rockRMin + rng() * (M3.rockRMax - M3.rockRMin));
    const x = Math.round(m + rng() * (ARENA.w - 2 * m)), y = Math.round(m * 0.85 + rng() * (ARENA.h - 1.7 * m));
    const ex = (x - cx) / (M3.clearRx + r), ey = (y - cy) / (M3.clearRy + r);
    if (ex * ex + ey * ey < 1) continue;
    if (rocks.some((k) => Math.hypot(k.x - x, k.y - y) < k.r + r + M3.rockGap)) continue;
    rocks.push({ x, y, r });
  }
  return rocks;
}

// Millrace rocks (own stream): two piers in the race, one upstream and one downstream of the start,
// then one or two smaller rocks on the slack top or bottom bank. Same clearances as the Basin rule:
// away from the edges, out of a central start area, and a water channel between any two.
export function makeRaceRocks(seed) {
  const rng = mulberry32((seed ^ 0x27d4eb2f) >>> 0), rocks = [];
  const C = arenaById('race').current, cx = ARENA.w / 2, cy = ARENA.h / 2, m = M3.rockMargin;
  const clear = (x, y, r) => {
    const ex = (x - cx) / (M4.raceClearRx + r), ey = (y - cy) / (M4.raceClearRy + r);
    return ex * ex + ey * ey >= 1 && !rocks.some((k) => Math.hypot(k.x - x, k.y - y) < k.r + r + M3.rockGap);
  };
  for (const [x0, x1] of [[m, cx], [cx, ARENA.w - m]]) {
    for (let t = 0; t < 300; t++) {
      const r = Math.round(M4.pierRMin + rng() * (M4.pierRMax - M4.pierRMin));
      const x = Math.round(x0 + rng() * (x1 - x0)), y = Math.round(C.y0 + (rng() * 2 - 1) * M4.pierBand);
      if (clear(x, y, r)) { rocks.push({ x, y, r }); break; }
    }
  }
  const nb = M4.bankMin + Math.floor(rng() * (M4.bankMax - M4.bankMin + 1)), n = rocks.length + nb;
  const yTop = m * 0.85, yIn = C.y0 - C.core - C.edge * 0.5; // the top bank: y from yTop to yIn (mirrored below)
  for (let t = 0; rocks.length < n && t < 400; t++) {
    const r = Math.round(M4.bankRMin + rng() * (M4.bankRMax - M4.bankRMin));
    const off = yTop + rng() * Math.max(0, yIn - yTop), y = Math.round(rng() < 0.5 ? off : ARENA.h - off);
    const x = Math.round(m + rng() * (ARENA.w - 2 * m));
    if (clear(x, y, r)) rocks.push({ x, y, r });
  }
  return rocks;
}

// The nominal current at arena height y (units/s, along +x); cur = state.current (null: still arena).
// The fluid solver's forcing uses the same profile.
export function currentAt(cur, y) {
  if (!cur) return 0;
  const t = Math.min(1, Math.max(0, (Math.abs(y - cur.y0) - cur.core) / cur.edge));
  return cur.u * (cur.floor + (1 - cur.floor) * (1 - t * t * (3 - 2 * t)));
}

// opts.sandbox: no spawning (M1 behaviour). opts.demo: attract mode, the player cannot be hurt.
// opts.arena: 'basin' (default) or 'race'.
export function createState(seed, opts = {}) {
  const A = arenaById(opts.arena);
  const rng = mulberry32(seed);
  const hue0 = Math.round(rng() * 1e6) / 1e6;
  return {
    seed: seed >>> 0,
    tick: 0,
    phase: 'play',           // 'play' | 'over'
    sandbox: !!opts.sandbox, demo: !!opts.demo,
    rng: (seed ^ 0x9e3779b9) >>> 0, // game-logic random stream (spawns), stored so state is plain data
    arena: { w: ARENA.w, h: ARENA.h },
    sim: { gridW: SIM.gridW, gridH: SIM.gridH },
    hue0,                  // seeded palette offset for the dye
    player: {
      x: ARENA.w / 2, y: ARENA.h / 2, vx: 0, vy: 0,
      aimX: ARENA.w / 2, aimY: ARENA.h / 2,
      mode: 'idle',          // 'idle' | 'dashing'
      dashTicks: 0,          // ticks left in the current dash
      dashTotal: 0,
      cooldownTicks: 0,      // ticks until the next dash may start (counts after a dash ends)
      dirX: 1, dirY: 0,
      sign: -1,              // vortex sign of the last dash (+1 or -1)
      dashCount: 0,
      hue: 0,
      hull: GAME.hull,
      maxHull: GAME.hull,
      invuln: 0,             // ticks of invulnerability left after a hit
    },
    arenaId: A.id,
    current: A.current ? { ...A.current } : null, // nominal current profile (null in the Basin)
    playerCarry: A.playerCarry || 0,
    calmRange: [A.calmLow ?? FLOW.calmLow, A.calmHigh ?? FLOW.calmHigh],
    rocks: opts.sandbox ? [] : A.id === 'race' ? makeRaceRocks(seed) : makeRocks(seed),
    mods: { wake: 1, vortex: 1, cooldown: 1, calm: 1 }, // upgrades taken (multipliers)
    picks: [],               // upgrade keys taken, in order
    draft: null,             // { wave, options: [key, key, key] } while an offer is open
    enemies: [], nextId: 1,
    wave: { n: 0, queue: [], between: true, gap: ticks(GAME.firstWaveDelay), spawnTimer: 0 },
    calm: 1,
    flowStats: { meanSpeed: 0, maxSpeed: 0, maxCurl: 0, maxEye: 0, maxStress: 0 },
    score: 0, kills: 0, wavesCleared: 0, chain: 0, chainTimer: 0,
    wake: [], events: [],
  };
}

function rand(s) {
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---- flow sampling: flow = { w, h, data: Float32Array(w*h*4) } with (vx, vy, curl, strain)
// per cell, row 0 at arena y 0. A missing flow is still water.
export function sampleFlow(flow, x, y, out = [0, 0, 0, 0]) {
  if (!flow || !flow.data) { out[0] = out[1] = out[2] = out[3] = 0; return out; }
  const { w, h, data } = flow;
  let gx = (x / ARENA.w) * w - 0.5, gy = (y / ARENA.h) * h - 0.5;
  gx = Math.min(Math.max(gx, 0), w - 1); gy = Math.min(Math.max(gy, 0), h - 1);
  const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(x0 + 1, w - 1), y1 = Math.min(y0 + 1, h - 1);
  const tx = gx - x0, ty = gy - y0;
  const a = (y0 * w + x0) * 4, b = (y0 * w + x1) * 4, c = (y1 * w + x0) * 4, d = (y1 * w + x1) * 4;
  for (let k = 0; k < 4; k++) {
    const top = data[a + k] + (data[b + k] - data[a + k]) * tx, bot = data[c + k] + (data[d + k] - data[c + k]) * tx;
    out[k] = top + (bot - top) * ty;
  }
  return out;
}

function updateFlowStats(state, flow) {
  const st = state.flowStats;
  let sum = 0, maxS = 0, maxC = 0, maxE = 0, maxT = 0;
  if (flow && flow.data) {
    const d = flow.data, n = flow.w * flow.h;
    for (let i = 0; i < n; i++) {
      const sp = Math.hypot(d[i * 4], d[i * 4 + 1]), c = Math.abs(d[i * 4 + 2]), e = c - d[i * 4 + 3];
      sum += sp; if (sp > maxS) maxS = sp; if (c > maxC) maxC = c; if (e > maxE) maxE = e;
      const t = Math.max(sp, d[i * 4 + 3] * FLOW.shearLen); if (t > maxT) maxT = t;
    }
    sum /= n;
  }
  st.meanSpeed = sum; st.maxSpeed = maxS; st.maxCurl = maxC; st.maxEye = maxE; st.maxStress = maxT;
  // Calm: 1 in still water, 0 when the arena is churning. Smoothed so it builds and drains.
  // In a current, calm measures the stirring on top of it: mean |flow - nominal current|.
  let stir = sum;
  if (state.current && flow && flow.data) {
    const d = flow.data, w = flow.w, h = flow.h; stir = 0;
    for (let j = 0; j < h; j++) {
      const c = currentAt(state.current, (j + 0.5) * ARENA.h / h);
      for (let i = 0; i < w; i++) { const k = (j * w + i) * 4; stir += Math.hypot(d[k] - c, d[k + 1]); }
    }
    stir /= w * h;
  }
  const [lo, hi] = state.current ? state.calmRange : [FLOW.calmLow, FLOW.calmHigh];
  if (state.current) st.stir = stir;
  const target = 1 - Math.min(1, Math.max(0, (stir - lo) / (hi - lo)));
  state.calm += (target - state.calm) * (1 - Math.exp(-DT / FLOW.calmTau));
}

// ---- enemies
export function addEnemy(state, kind, x, y, vx = 0, vy = 0, warnTicks = 0) {
  const T = ENEMY[kind];
  const e = { id: state.nextId++, kind, x, y, vx, vy, r: T.r, hp: T.hp, maxHp: T.hp, warn: warnTicks,
    immune: 0, dmgRate: 0, flash: 0, cause: '', alive: true };
  if (kind === 'anchor') { e.anchored = true; e.tug = 0; e.loose = 0; }
  if (kind === 'holdfast') e.upRun = 0;
  state.enemies.push(e);
  return e;
}

export const isBossWave = (n) => n > 0 && n % M3.bossEvery === 0;

export function waveComposition(n, arenaId = 'basin') {
  const list = [];
  if (isBossWave(n)) { // the boss leads; a few escorts
    list.push(arenaById(arenaId).boss);
    for (let i = 0; i < 2 + n / M3.bossEvery; i++) list.push('drifter');
    for (let i = 1; i < n / M3.bossEvery; i++) list.push('anchor');
    return list;
  }
  for (let i = 0; i < 3 + n; i++) list.push('drifter');
  for (let i = 0; i < (n >= 2 ? Math.floor(n / 2) : 0); i++) list.push('heavy');
  for (let i = 0; i < (n >= 3 ? Math.floor((n - 1) / 2) : 0); i++) list.push('splitter');
  for (let i = 0; i < (n >= 3 ? 1 + Math.floor((n - 3) / 3) : 0); i++) list.push('ribbon');
  for (let i = 0; i < (n >= 4 ? 1 + Math.floor((n - 4) / 3) : 0); i++) list.push('anchor');
  return list;
}

function spawnPoint(state) {
  const a = state.arena, p = state.player, inset = 40;
  let x = 0, y = 0;
  for (let tries = 0; tries < 6; tries++) {
    const side = Math.floor(rand(state) * 4), t = rand(state);
    if (side === 0) { x = inset + t * (a.w - 2 * inset); y = inset; }
    else if (side === 1) { x = a.w - inset; y = inset + t * (a.h - 2 * inset); }
    else if (side === 2) { x = inset + t * (a.w - 2 * inset); y = a.h - inset; }
    else { x = inset; y = inset + t * (a.h - 2 * inset); }
    if (Math.hypot(x - p.x, y - p.y) > 320) break;
  }
  return [x, y];
}

// Spawn timers run faster the calmer the water: rate = 1 + calmPressure * calm (DECISIONS 17).
export const pressureRate = (state, params) => 1 + params.calmPressure * state.mods.calm * state.calm;

// ---- draft: three distinct upgrades from the game random stream
function offerDraft(state, n) {
  const keys = UPGRADES.map((u) => u.key).filter((k) => k !== 'hull' || state.player.maxHull < M3.maxHull);
  for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(rand(state) * (i + 1)); const t = keys[i]; keys[i] = keys[j]; keys[j] = t; }
  state.draft = { wave: n, options: keys.slice(0, 3) };
  state.events.push({ type: 'draft', options: state.draft.options.slice() });
}

export function applyUpgrade(state, key) {
  const m = state.mods, p = state.player;
  if (key === 'wake') m.wake *= 1.25;
  else if (key === 'vortex') m.vortex *= 1.25;
  else if (key === 'cooldown') m.cooldown *= 0.8;
  else if (key === 'calm') m.calm *= 0.75;
  else if (key === 'hull') { p.maxHull = Math.min(M3.maxHull, p.maxHull + 1); p.hull = Math.min(p.maxHull, p.hull + 1); }
  else return false;
  state.picks.push(key);
  return true;
}

function pick(state, i) {
  const d = state.draft;
  if (!d || !(i >= 0 && i < d.options.length)) return;
  const key = d.options[i];
  applyUpgrade(state, key);
  state.draft = null;
  // with the offer closed, the rest of the gap runs at the normal (calm-pressured) length
  if (state.wave.between) state.wave.gap = Math.min(state.wave.gap, ticks(GAME.waveGap));
  state.events.push({ type: 'pick', key, index: i });
}

function updateWaves(state, params) {
  const w = state.wave, rate = pressureRate(state, params);
  const alive = state.enemies.length;
  if (!w.between && w.queue.length === 0 && alive === 0) {
    state.wavesCleared += 1;
    state.score += GAME.waveBonus * w.n;
    state.events.push({ type: 'waveClear', n: w.n });
    w.between = true; w.gap = ticks(GAME.waveGap);
    offerDraft(state, w.n);
    w.gap = ticks(M3.draftGap);
  }
  if (w.between) {
    w.gap -= state.draft ? 1 : rate; // an open offer holds the gap at its fixed length (no rush from calm)
    if (w.gap <= 0) {
      w.n += 1; w.between = false; w.spawnTimer = 0;
      const q = waveComposition(w.n, state.arenaId), bk = arenaById(state.arenaId).boss;
      for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(rand(state) * (i + 1)); const t = q[i]; q[i] = q[j]; q[j] = t; }
      const b = q.indexOf(bk); if (b > 0) { q.splice(b, 1); q.unshift(bk); }
      w.queue = q;
      state.events.push({ type: 'waveStart', n: w.n, boss: isBossWave(w.n) });
    }
    return;
  }
  if (w.queue.length && alive < GAME.maxAlive) {
    w.spawnTimer -= rate;
    if (w.spawnTimer <= 0) {
      const kind = w.queue.shift();
      // the Holdfast enters from the top or bottom bank, mid-arena, so the player can get downstream of it
      const [x, y] = kind === 'holdfast' ? [600 + rand(state) * 400, rand(state) < 0.5 ? 40 : state.arena.h - 40] : spawnPoint(state);
      addEnemy(state, kind, x, y, 0, 0, ticks(kind === 'boss' ? M3.bossWarn : kind === 'holdfast' ? M4.holdWarn : GAME.warn));
      w.spawnTimer += Math.max(1, params.spawnEvery * TICK_HZ);
    }
  }
}

const FS = [0, 0, 0, 0];
function damage(e, amount, cause, best) {
  if (amount <= 0 || e.immune > 0) return;
  e.hp -= amount;
  if (amount > best.v) { best.v = amount; e.cause = cause; }
}

// Rock contact for any body: push it out along the normal; returns the closing speed of the
// worst impact this tick (0 if none) and reflects the normal velocity with restitution.
function rockContact(state, e, rest) {
  let worst = 0;
  for (const k of state.rocks) {
    const dx = e.x - k.x, dy = e.y - k.y, rr = k.r + e.r, d2 = dx * dx + dy * dy;
    if (d2 >= rr * rr) continue;
    const d = Math.sqrt(d2), nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
    e.x = k.x + nx * rr; e.y = k.y + ny * rr;
    const vn = e.vx * nx + e.vy * ny;
    if (vn < 0) { e.vx -= (1 + rest) * vn * nx; e.vy -= (1 + rest) * vn * ny; worst = Math.max(worst, -vn); }
  }
  return worst;
}

function updateEnemies(state, params, flow) {
  const p = state.player, a = state.arena, list = state.enemies;
  const thr = params.dmgSpeed, eye = params.eyeCurl;
  const hunting = state.phase === 'play';
  for (const e of list) {
    if (e.warn > 0) { e.warn -= 1; continue; }
    if (e.immune > 0) e.immune -= 1;
    if (e.flash > 0) e.flash -= 1;
    const T = ENEMY[e.kind];
    e.tickDmg = 0; e._best = { v: 0 }; e._hp0 = e.hp;
    sampleFlow(flow, e.x, e.y, FS);
    const fx = FS[0], fy = FS[1], curl = Math.abs(FS[2]), strain = FS[3], speed = Math.hypot(fx, fy);
    let sx = 0, sy = 0;
    if (hunting) {
      const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
      if (d > 1e-6) { sx = dx / d * params.seek * T.seek; sy = dy / d * params.seek * T.seek; }
    }
    // Anchor: grips the bottom while the water is slower than the unmooring speed; a few ticks
    // of faster water tear it loose; loose, it drifts until the water calms, then grips again.
    let gripped = false;
    if (e.kind === 'anchor') {
      if (e.anchored) {
        e.tug = speed > M3.unmoorSpeed ? e.tug + 1 : Math.max(0, e.tug - 1);
        if (e.tug >= M3.unmoorTicks) { e.anchored = false; e.tug = 0; e.loose = ticks(M3.looseTime); state.events.push({ type: 'unmoor', id: e.id, x: e.x, y: e.y }); }
      } else if (speed < M3.looseCalm) {
        e.loose -= 1;
        if (e.loose <= 0) { e.anchored = true; state.events.push({ type: 'anchor', id: e.id, x: e.x, y: e.y }); }
      }
      gripped = e.anchored;
    }
    const k = 1 - Math.exp(-T.couple * DT);
    // the Holdfast holds station against the background current: only the stirring on top moves it
    const hold = e.kind === 'holdfast' ? currentAt(state.current, e.y) : 0;
    if (gripped) { e.vx += (sx - e.vx) * k; e.vy += (sy - e.vy) * k; } // ignores the water; creeps toward you
    else { e.vx += (fx - hold + sx - e.vx) * k; e.vy += (fy + sy - e.vy) * k; }
    e.x += e.vx * DT; e.y += e.vy * DT;
    // Fast or shearing water hurts (per type); still water never does.
    if (!gripped) {
      const stress = Math.max(speed, strain * FLOW.shearLen);
      if (T.flowK && stress > thr) damage(e, T.flowK * GAME.flowDmg * (stress - thr) / thr * DT, 'flow', e._best);
      const shear = strain * FLOW.shearLen; // ribbons: shear alone
      if (T.shearK && shear > thr) damage(e, T.shearK * GAME.flowDmg * (shear - thr) / thr * DT, 'shear', e._best);
      // The eye of a strong whirl: rotation in excess of strain (a vortex core, not a shear layer).
      const eyeness = curl - strain;
      if (T.eyeK && eyeness > eye) damage(e, T.eyeK * GAME.eyeDmg * (eyeness - eye) / eye * DT, 'eye', e._best);
      // the Holdfast: only water running upstream (against the current, which runs along +x) hurts it
      if (e.kind === 'holdfast') {
        e.upRun = -fx > M4.holdUpSpeed ? (e.upRun || 0) + 1 : 0; // a run of upstream water, not a splash
        if (e.upRun >= M4.holdUpTicks) damage(e, M4.holdDmg * (-fx - M4.holdUpSpeed) / M4.holdUpSpeed * DT, 'upstream', e._best);
      }
    }
    // Walls and rocks: bounce; a fast impact hurts. Loose anchors break at a lower speed; only a
    // rock hurts the boss (one plate per crash).
    const impact = (vn, cause) => {
      if (gripped || vn <= 0) return;
      if (e.kind === 'boss') {
        if (cause === 'rock' && vn > M3.bossRockSpeed && e.immune === 0) {
          e.hp -= 1; e.immune = ticks(M3.bossImmune); e._best.v = 1; e.cause = 'rock';
          state.events.push({ type: 'plate', id: e.id, x: e.x, y: e.y, plates: e.hp });
        }
        return;
      }
      const lim = (cause === 'rock' ? M3.rockDmgSpeed : GAME.wallDmgSpeed) * (e.kind === 'anchor' ? M3.looseImpact : 1);
      if (vn > lim) damage(e, T.impactK * GAME.impactDmg * (vn - lim) / lim, cause, e._best);
    };
    if (e.x < e.r) { e.x = e.r; impact(-e.vx, 'wall'); e.vx = Math.abs(e.vx) * GAME.restitution; }
    if (e.x > a.w - e.r) { e.x = a.w - e.r; impact(e.vx, 'wall'); e.vx = -Math.abs(e.vx) * GAME.restitution; }
    if (e.y < e.r) { e.y = e.r; impact(-e.vy, 'wall'); e.vy = Math.abs(e.vy) * GAME.restitution; }
    if (e.y > a.h - e.r) { e.y = a.h - e.r; impact(e.vy, 'wall'); e.vy = -Math.abs(e.vy) * GAME.restitution; }
    if (state.rocks.length) impact(rockContact(state, e, GAME.restitution), 'rock');
  }
  // Enemy-enemy collisions: separate, exchange momentum, and hurt both when the closing speed is high.
  for (let i = 0; i < list.length; i++) {
    const A = list[i]; if (A.warn > 0) continue;
    for (let j = i + 1; j < list.length; j++) {
      const B = list[j]; if (B.warn > 0) continue;
      const dx = B.x - A.x, dy = B.y - A.y, rr = A.r + B.r, d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 < 1e-9) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      const ma = ENEMY[A.kind].mass * (A.anchored ? 20 : 1), mb = ENEMY[B.kind].mass * (B.anchored ? 20 : 1), inv = 1 / (ma + mb);
      const pen = rr - d;
      A.x -= nx * pen * mb * inv; A.y -= ny * pen * mb * inv;
      B.x += nx * pen * ma * inv; B.y += ny * pen * ma * inv;
      const vn = (B.vx - A.vx) * nx + (B.vy - A.vy) * ny;
      if (vn >= 0) continue;
      const jimp = -(1 + GAME.restitution) * vn / (1 / ma + 1 / mb);
      A.vx -= jimp / ma * nx; A.vy -= jimp / ma * ny;
      B.vx += jimp / mb * nx; B.vy += jimp / mb * ny;
      const closing = -vn;
      if (closing > GAME.crashDmgSpeed) {
        const base = GAME.impactDmg * (closing - GAME.crashDmgSpeed) / GAME.crashDmgSpeed;
        if (!A.anchored) damage(A, ENEMY[A.kind].impactK * base * 2 * mb * inv, 'crash', A._best || (A._best = { v: 0 }));
        if (!B.anchored) damage(B, ENEMY[B.kind].impactK * base * 2 * ma * inv, 'crash', B._best || (B._best = { v: 0 }));
      }
    }
  }
  // Player contact: the only thing that hurts the player. Dashing passes through safely.
  if (state.phase === 'play' && !state.demo) {
    for (const e of list) {
      if (e.warn > 0) continue;
      const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
      if (d >= e.r + GAME.playerR) continue;
      if (p.mode === 'dashing' || p.invuln > 0) continue;
      p.hull -= 1; p.invuln = ticks(GAME.invuln);
      const nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
      e.vx = nx * GAME.knockback; e.vy = ny * GAME.knockback; // gentle: contact must never cause crash damage
      state.events.push({ type: 'hit', x: p.x, y: p.y, hull: p.hull });
      if (p.hull <= 0) { state.phase = 'over'; state.events.push({ type: 'over', score: state.score, waves: state.wavesCleared }); }
      break;
    }
  }
  // Damage bookkeeping, deaths, splits.
  const born = [];
  for (const e of list) {
    if (e.warn > 0 || e._hp0 === undefined) continue;
    const dmg = Math.max(0, e._hp0 - e.hp);
    e.dmgRate = e.dmgRate * 0.85 + (dmg / DT) * 0.15;
    if (dmg > 0.015) e.flash = 8;
    if (dmg > 0) state.events.push({ type: 'hurt', id: e.id, kind: e.kind, amount: dmg });
    delete e._hp0; delete e._best;
    if (e.hp > 0) continue;
    e.alive = false;
    const T = ENEMY[e.kind];
    if (state.chainTimer > 0) state.chain += 1; else state.chain = 1;
    state.chainTimer = ticks(GAME.chainWindow);
    const pts = T.score * Math.min(state.chain, GAME.maxChain);
    if (!state.demo) { state.score += pts; state.kills += 1; }
    state.events.push({ type: 'kill', id: e.id, kind: e.kind, x: e.x, y: e.y, vx: e.vx, vy: e.vy, cause: e.cause || 'flow', chain: state.chain, points: pts });
    if (e.kind === 'splitter') {
      const sp = Math.hypot(e.vx, e.vy) || 1, px = -e.vy / sp, py = e.vx / sp;
      for (const s of [-1, 1]) born.push([e.x + px * s * 12, e.y + py * s * 12, e.vx + px * s * 140, e.vy + py * s * 140]);
    }
  }
  if (born.length || list.some((e) => !e.alive)) state.enemies = list.filter((e) => e.alive);
  for (const b of born) { const c = addEnemy(state, 'drifter', b[0], b[1], b[2], b[3]); c.immune = ticks(GAME.splitImmune); }
  if (state.chainTimer > 0) state.chainTimer -= 1;
}

// Test/scripting helper: put the body somewhere, at rest.
export function placePlayer(state, x, y) {
  const p = state.player;
  p.x = x; p.y = y; p.vx = 0; p.vy = 0;
}

export const canDash = (state) => state.phase === 'play' && state.player.mode === 'idle' && state.player.cooldownTicks === 0;

// Vortex side: the whirl spins the way you turned into the dash. sign = sign of
// cross(velocity before the dash, dash direction). If the body was nearly still or the
// dash is nearly straight ahead/behind (|sin| < 0.2), the sign alternates from the last dash.
function startDash(state, input, params) {
  const p = state.player;
  let dx, dy;
  if (input.dashDir) { dx = input.dashDir.x; dy = input.dashDir.y; } else { dx = p.aimX - p.x; dy = p.aimY - p.y; }
  let len = Math.hypot(dx, dy);
  if (len < 1e-6) { dx = p.vx; dy = p.vy; len = Math.hypot(dx, dy); }
  if (len < 1e-6) { dx = p.dirX; dy = p.dirY; len = 1; }
  dx /= len; dy /= len;
  const speed = Math.hypot(p.vx, p.vy);
  let sign = -p.sign;
  if (speed > 40) {
    const s = (p.vx * dy - p.vy * dx) / speed;
    if (Math.abs(s) > 0.2) sign = s > 0 ? 1 : -1;
  }
  if (input.dashSign === 1 || input.dashSign === -1) sign = input.dashSign;
  p.mode = 'dashing';
  p.dirX = dx; p.dirY = dy; p.sign = sign;
  p.dashTotal = Math.max(1, secondsToTicks(params.dashDuration));
  p.dashTicks = p.dashTotal;
  p.hue = (state.hue0 + p.dashCount * 0.6180339887) % 1;
  p.dashCount += 1;
  state.events.push({ type: 'dash', x: p.x, y: p.y, dx, dy });
}

function clampToArena(state) {
  const p = state.player, a = state.arena;
  if (p.x < BODY_R) { p.x = BODY_R; p.vx = Math.abs(p.vx); p.dirX = Math.abs(p.dirX); }
  if (p.x > a.w - BODY_R) { p.x = a.w - BODY_R; p.vx = -Math.abs(p.vx); p.dirX = -Math.abs(p.dirX); }
  if (p.y < BODY_R) { p.y = BODY_R; p.vy = Math.abs(p.vy); p.dirY = Math.abs(p.dirY); }
  if (p.y > a.h - BODY_R) { p.y = a.h - BODY_R; p.vy = -Math.abs(p.vy); p.dirY = -Math.abs(p.dirY); }
  // Rocks are solid: push out along the normal and reflect the motion (a dash glances off, like a wall).
  for (const k of state.rocks) {
    const dx = p.x - k.x, dy = p.y - k.y, rr = k.r + BODY_R, d2 = dx * dx + dy * dy;
    if (d2 >= rr * rr) continue;
    const d = Math.sqrt(d2), nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
    p.x = k.x + nx * rr; p.y = k.y + ny * rr;
    const vn = p.vx * nx + p.vy * ny; if (vn < 0) { p.vx -= 2 * vn * nx; p.vy -= 2 * vn * ny; }
    const dn = p.dirX * nx + p.dirY * ny; if (dn < 0) { p.dirX -= 2 * dn * nx; p.dirY -= 2 * dn * ny; }
  }
}

// input: { aimX?, aimY?, dash?: boolean, dashDir?: {x,y}, dashSign?: 1|-1 }
// flow: the coarse sampled fluid grid (see sampleFlow), or null for still water.
export function step(state, input = {}, params = DEFAULTS, flow = null) {
  const p = state.player;
  state.tick += 1;
  state.wake = [];
  state.events = [];
  updateFlowStats(state, flow);
  if (!state.sandbox && state.phase === 'play') updateWaves(state, params);
  updateEnemies(state, params, flow);
  if (state.phase !== 'play') return state;
  if (p.invuln > 0) p.invuln -= 1;
  if (typeof input.aimX === 'number' && typeof input.aimY === 'number') { p.aimX = input.aimX; p.aimY = input.aimY; }
  if (p.mode === 'idle' && p.cooldownTicks > 0) p.cooldownTicks -= 1;
  if (input.dash && canDash(state)) startDash(state, input, params);
  if (typeof input.pick === 'number') pick(state, input.pick);

  if (p.mode === 'dashing') {
    const x0 = p.x, y0 = p.y;
    p.vx = p.dirX * params.dashSpeed; p.vy = p.dirY * params.dashSpeed;
    p.x += p.vx * DT; p.y += p.vy * DT;
    if (state.current) p.x += state.playerCarry * currentAt(state.current, p.y) * DT; // the current carries the body
    clampToArena(state);
    state.wake.push({
      x0, y0, x1: p.x, y1: p.y, dx: p.dirX, dy: p.dirY,
      speed: params.dashSpeed, sign: p.sign, hue: p.hue, ticks: p.dashTotal,
      radius: SIM.wakeRadius * state.mods.wake, vortexMul: state.mods.vortex,
      first: p.dashTicks === p.dashTotal,
    });
    p.dashTicks -= 1;
    if (p.dashTicks <= 0) {
      p.mode = 'idle';
      p.cooldownTicks = secondsToTicks(params.dashCooldown * state.mods.cooldown);
      p.vx *= SIM.dashCarry; p.vy *= SIM.dashCarry;
    }
  } else {
    p.vx = (p.vx + (p.aimX - p.x) * params.drift * DT) * DRIFT_KEEP;
    p.vy = (p.vy + (p.aimY - p.y) * params.drift * DT) * DRIFT_KEEP;
    const sp = Math.hypot(p.vx, p.vy);
    // Only cap drift-driven speed; carried dash momentum above the cap bleeds off via damping.
    if (sp > SIM.driftMaxSpeed && sp > SIM.dashCarry * params.dashSpeed) {
      const k = Math.max(SIM.driftMaxSpeed, SIM.dashCarry * params.dashSpeed) / sp;
      p.vx *= k; p.vy *= k;
    }
    p.x += p.vx * DT; p.y += p.vy * DT;
    if (state.current) p.x += state.playerCarry * currentAt(state.current, p.y) * DT;
    clampToArena(state);
  }
  return state;
}
