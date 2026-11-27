// Wiring: input -> engine (fixed 60 Hz, fed the sampled flow) -> fluid -> display; run loop
// (title attract, play, game over), HUD, sound, effects, tuning panel and test hooks.
import { GAME_TITLE, ARENA, SIM, DEFAULTS, FLOW, GAME, ENEMY_KINDS } from './config.js';
import { initRender, clear, createDisplay } from './render.js';
import { createFluid } from './sim.js';
import { createState, step, placePlayer, canDash, addEnemy, sampleFlow, TICK_HZ } from './engine.js';
import { createPanel } from './panel.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
document.title = GAME_TITLE;
$('title').textContent = GAME_TITLE;

const params = { ...DEFAULTS };
const DT = 1 / TICK_HZ;
const BEST_KEY = 'fluid-arena-best';
let state = createState(1);
let demo = createState(424242, { demo: true });
let mode = 'title'; // 'title' | 'play' | 'over'
let paused = false;
let pendingDash = null; // { dir?, sign? } consumed by the next tick
let gl = null, fluid = null, draw = null, glErrorCount = 0;
const frames = []; let lastT = 0;
const audio = createAudio();

function fail(reason) {
  $('msg').textContent = reason + ' This game needs a graphics chip with WebGL2 and float render targets.';
  $('prompt').hidden = true;
}

const r = initRender(canvas);
if (!r.ok) fail(r.reason);
else {
  try {
    gl = r.gl;
    fluid = createFluid(gl, SIM, ARENA, FLOW);
    draw = createDisplay(gl, ARENA, [SIM.dyeW, SIM.dyeH]);
    clear(gl);
  } catch (e) {
    gl = null; fluid = null;
    fail('The fluid could not start on this device (' + String(e.message).slice(0, 120) + ').');
  }
}
const ok = !!fluid;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(innerWidth * dpr));
  canvas.height = Math.max(1, Math.floor(innerHeight * dpr));
}
resize();
addEventListener('resize', resize);

// ---- best score (storage may throw: private mode, blocked site data)
const loadBest = () => { try { return Number(localStorage.getItem(BEST_KEY)) || 0; } catch { return 0; } };
const saveBest = (v) => { try { localStorage.setItem(BEST_KEY, String(v)); } catch { /* ignore */ } };

// ---- HUD
const hullEl = $('hull');
for (let i = 0; i < GAME.hull; i++) hullEl.appendChild(document.createElement('i'));
const hudCache = {};
const setText = (id, v) => { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } };
let bannerTimer = 0;
function banner(text, sec = 1.6) { const b = $('banner'); b.textContent = text; b.classList.add('show'); bannerTimer = sec; }
function updateHud(dt) {
  if (mode === 'title') return;
  const p = state.player;
  if (hudCache.hull !== p.hull) { hudCache.hull = p.hull; [...hullEl.children].forEach((el, i) => el.classList.toggle('lost', i >= p.hull)); }
  setText('wave', 'Wave ' + Math.max(1, state.wave.n));
  setText('score', state.score.toLocaleString('en-US'));
  setText('chain', state.chainTimer > 0 && state.chain > 1 ? 'chain x' + Math.min(state.chain, GAME.maxChain) : '');
  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) $('banner').classList.remove('show'); }
}
function syncMute() { $('mute').textContent = audio.muted ? 'sound off (M)' : 'sound on (M)'; }
syncMute();

// ---- run loop
let overAt = -1, overShownAt = -1, now = 0;
function newRun(seed) {
  state = createState(seed);
  pendingDash = null; acc = 0; overAt = -1; overShownAt = -1;
  rings.length = 0; shake = 0; hitFlash = 0;
  bannerTimer = 0; $('banner').classList.remove('show');
  for (const k in hudCache) delete hudCache[k];
  if (fluid) fluid.reset();
}
function start() {
  if (mode !== 'title' || !ok) return;
  mode = 'play';
  $('ui').hidden = true; $('hud').hidden = false;
  newRun(state.seed);
}
function restart() {
  if (mode !== 'over' && mode !== 'play') return;
  mode = 'play';
  $('over').hidden = true;
  newRun((state.seed + 1) >>> 0);
}
function showOver() {
  const best0 = loadBest(), sc = state.score, best = Math.max(best0, sc);
  if (sc > best0) saveBest(sc);
  $('oScore').textContent = sc.toLocaleString('en-US');
  $('oStats').innerHTML = `Waves cleared ${state.wavesCleared} &nbsp;·&nbsp; Kills ${state.kills} &nbsp;·&nbsp; ` +
    (sc > best0 && sc > 0 ? '<span class="best">New best</span>' : `Best ${best.toLocaleString('en-US')}`);
  $('over').hidden = false; $('hud').hidden = true;
  mode = 'over'; overShownAt = now;
}
const canRestart = () => mode === 'over' && overShownAt >= 0 && now - overShownAt > 0.6;

// ---- input
const toArena = (cx, cy) => ({ x: (cx / innerWidth) * ARENA.w, y: (cy / innerHeight) * ARENA.h });
let aim = { x: ARENA.w / 2, y: ARENA.h / 2 };
function primary() { // the one "go" action outside play
  audio.init();
  if (mode === 'title') { start(); return true; }
  if (mode === 'over' || overAt >= 0) { if (canRestart()) restart(); return true; }
  return false;
}
addEventListener('pointermove', (e) => { aim = toArena(e.clientX, e.clientY); });
addEventListener('pointerdown', (e) => {
  if (primary()) return;
  if (e.button === 0) { aim = toArena(e.clientX, e.clientY); pendingDash = {}; }
});
const panel = createPanel(document.body, params);
$('mute').addEventListener('pointerdown', (e) => e.stopPropagation());
$('mute').addEventListener('click', () => { audio.init(); audio.toggleMute(); syncMute(); });
addEventListener('keydown', (e) => {
  if (e.key === 'Enter') primary();
  else if (e.code === 'Space') { e.preventDefault(); if (!primary()) pendingDash = {}; }
  else if (e.key === 't' || e.key === 'T') panel.toggle();
  else if (e.key === 'm' || e.key === 'M') { audio.init(); audio.toggleMute(); syncMute(); }
});
let padWasDown = false;
function pollPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let gp = null;
  for (const p of pads || []) if (p && p.connected !== false) { gp = p; break; }
  if (!gp) { padWasDown = false; return; }
  const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0, m = Math.hypot(ax, ay);
  if (m > 0.25) aim = { x: state.player.x + (ax / m) * 400, y: state.player.y + (ay / m) * 400 };
  const b = gp.buttons || [];
  const down = !!((b[0] && b[0].pressed) || (b[7] && (b[7].pressed || b[7].value > 0.5)) || (b[9] && b[9].pressed));
  if (down && !padWasDown && !primary()) pendingDash = m > 0.25 ? { dir: { x: ax / m, y: ay / m } } : {};
  padWasDown = down;
}

// ---- title attract: a bot dashes past the nearest enemy so the title shows the game itself
function autopilot(s) {
  const p = s.player, t = s.tick;
  const inp = { aimX: 800 + 420 * Math.cos(t * 0.009), aimY: 450 + 230 * Math.sin(t * 0.014) };
  if (canDash(s) && t % 46 === 0) {
    let tx = inp.aimX, ty = inp.aimY, best = 1e9;
    for (const e of s.enemies) { if (e.warn > 0) continue; const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < best) { best = d; tx = e.x; ty = e.y; } }
    let dx = tx - p.x, dy = ty - p.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const a = (Math.floor(t / 46) % 2 ? 0.45 : -0.45), c = Math.cos(a), sn = Math.sin(a);
    inp.dash = true; inp.dashDir = { x: dx * c - dy * sn, y: dx * sn + dy * c };
  }
  return inp;
}

// ---- effects (render layer only; never fed back into the engine)
const KIND_COL = { drifter: [0.55, 0.95, 0.25], heavy: [1.0, 0.42, 0.1], splitter: [0.95, 0.22, 0.85] };
const rings = []; let shake = 0, hitFlash = 0, hurtSoundTick = 0;
function handleEvents(s, fx, loud) {
  for (const ev of s.events) {
    if (ev.type === 'dash') { if (loud) audio.dash(); }
    else if (ev.type === 'kill') {
      const big = ev.kind === 'heavy' ? 1.8 : ev.kind === 'splitter' ? 1.3 : 1;
      if (fx.bursts.length < 8) fx.bursts.push({ x: ev.x, y: ev.y, r: 40 * big, col: KIND_COL[ev.kind].map((c) => c * 0.9), seed: (ev.id * 2.17) % 6.283 });
      rings.push({ x: ev.x, y: ev.y, r: 14 * big, col: ENEMY_KINDS.indexOf(ev.kind), t: 0, life: 0.55 });
      shake = Math.max(shake, 4 * big);
      if (loud) audio.kill(ev.kind, ev.chain);
    } else if (ev.type === 'hurt') {
      if (loud && s.tick - hurtSoundTick > 5) { hurtSoundTick = s.tick; audio.hurt(); }
    } else if (ev.type === 'hit') {
      shake = Math.max(shake, 18); hitFlash = 1;
      rings.push({ x: ev.x, y: ev.y, r: 16, col: 3, t: 0, life: 0.5 });
      if (loud) audio.hit();
    } else if (ev.type === 'waveStart') { if (loud) { banner('Wave ' + ev.n); audio.waveStart(); } }
    else if (ev.type === 'waveClear') { if (loud) { banner('Wave ' + ev.n + ' cleared'); audio.waveClear(); } rings.push({ x: s.player.x, y: s.player.y, r: 40, col: 4, t: 0, life: 0.9 }); }
    else if (ev.type === 'over') { overAt = now; shake = 26; if (loud) audio.over(); }
  }
  // enemies bleed their colour into the painting while the water is hurting them
  for (const e of s.enemies) {
    if (fx.dots.length >= 16) break;
    if (e.warn === 0 && e.dmgRate > 0.3 && (s.tick + e.id) % 3 === 0) fx.dots.push({ x: e.x, y: e.y, r: e.r * 0.8, a: Math.min(0.5, e.dmgRate * 0.12), col: KIND_COL[e.kind] });
  }
}

// ---- simulation
function tick() {
  const flow = fluid.takeFlow();
  lastFlow = flow;
  const title = mode === 'title';
  const s = title ? demo : state;
  let input;
  if (title) input = autopilot(s);
  else {
    input = { aimX: aim.x, aimY: aim.y };
    if (pendingDash) {
      input.dash = true;
      if (pendingDash.dir) input.dashDir = pendingDash.dir;
      if (pendingDash.sign) input.dashSign = pendingDash.sign;
      pendingDash = null;
    }
  }
  step(s, input, params, flow);
  const fx = { bursts: [], dots: [] };
  handleEvents(s, fx, !title);
  if (!title && s.tick % 4 === 0) audio.whirl(s.flowStats.maxEye / 22);
  fluid.step(DT, s.wake, params, fx);
  fluid.requestFlow();
}

const sprites = [];
function render(dt = 0) {
  const s = mode === 'title' ? demo : state;
  sprites.length = 0;
  const warnT = Math.max(1, Math.round(GAME.warn * TICK_HZ));
  for (const e of s.enemies) {
    if (e.warn > 0) { sprites.push([e.x, e.y, e.r, 3, 1 - e.warn / warnT, 5, 0, 0]); continue; }
    sprites.push([e.x, e.y, e.r, ENEMY_KINDS.indexOf(e.kind), e.hp / e.maxHp, e.flash / 8, Math.min(1, e.dmgRate / 1.5), Math.atan2(e.vy, e.vx)]);
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const g = rings[i]; g.t += dt;
    if (g.t >= g.life) { rings.splice(i, 1); continue; }
    sprites.push([g.x, g.y, g.r, 4, g.t / g.life, g.col, 0, 0]);
  }
  shake *= Math.exp(-dt * 9); hitFlash *= Math.exp(-dt * 4);
  const sh = shake > 0.3 ? [(Math.random() * 2 - 1) * shake, (Math.random() * 2 - 1) * shake] : [0, 0];
  const p = s.player;
  draw(fluid, {
    player: p, playerOn: s.phase === 'play', ready: canDash(s), blink: p.invuln > 0,
    calm: s.calm, hit: hitFlash, shake: sh, time: now, sprites,
  });
  for (let i = 0; i < 16; i++) { if (gl.getError() === gl.NO_ERROR) break; glErrorCount++; }
}

let acc = 0, lastFlow = null;
function frame(t) {
  if (lastT) { frames.push(t - lastT); if (frames.length > 1200) frames.shift(); }
  const dt = lastT ? Math.min((t - lastT) / 1000, 0.1) : 0;
  lastT = t; now += dt;
  pollPad();
  if (!paused) {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < 4) { tick(); acc -= DT; n++; }
    if (n === 4) acc = 0;
  }
  if (overAt >= 0 && mode === 'play' && now - overAt > 1.1) showOver();
  updateHud(dt);
  render(dt);
  requestAnimationFrame(frame);
}
if (ok) requestAnimationFrame(frame);

// ---- test hooks
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
window.__game = {
  ok, reason: ok ? '' : $('msg').textContent, arena: { ...ARENA }, tickHz: TICK_HZ,
  get started() { return mode !== 'title'; },
  get mode() { return mode; },
  get state() { return state; },
  params,
  start,
  restart,
  // Reset engine and clear the fluid. Keeps current params. Does not leave the title screen.
  reset(seed = 1) {
    if (mode === 'over') { mode = 'play'; $('over').hidden = true; $('hud').hidden = false; }
    newRun(seed); aim = { x: ARENA.w / 2, y: ARENA.h / 2 };
  },
  pause(on = true) { paused = !!on; acc = 0; },
  // Run n fixed ticks synchronously (works paused or not), then draw once.
  step(n = 1) { if (!ok) return; start(); for (let i = 0; i < n; i++) tick(); if (overAt >= 0 && mode === 'play') { now += 2; showOver(); } render(); return state.tick; },
  aim(x, y) { aim = { x, y }; },
  // Place the body at (x, y) at rest and dash along (dirX, dirY) on the next tick.
  // Returns false if the dash is refused by cooldown. sign (+1/-1) optionally forces the vortex side.
  dash(x, y, dirX, dirY, sign) {
    start();
    if (!canDash(state) || pendingDash) return false;
    placePlayer(state, x, y);
    pendingDash = { dir: { x: dirX, y: dirY }, sign };
    return true;
  },
  setParam(k, v) { if (!(k in DEFAULTS)) return false; params[k] = Number(v); panel.sync(); return true; },
  resetParams() { Object.assign(params, DEFAULTS); panel.sync(); },
  togglePanel(on) { panel.toggle(on); },
  fluidStats() { return ok ? fluid.readStats() : null; },
  dyeHash() { return ok ? fluid.dyeHash().hash : null; },
  frameStats() {
    const n = frames.length, mean = n ? frames.reduce((a, b) => a + b, 0) / n : 0;
    return { frames: n, meanMs: mean, medianMs: pct(frames, 0.5), p99Ms: pct(frames, 0.99), maxMs: n ? Math.max(...frames) : 0 };
  },
  resetFrameStats() { frames.length = 0; },
  glErrors() { if (gl) render(); return glErrorCount; },
  // ---- Milestone 2 hooks
  // Run n attract-mode ticks on the title screen (no effect once started).
  attract(n = 1) { if (!ok || mode !== 'title') return; for (let i = 0; i < n; i++) tick(); render(); return demo.tick; },
  // Stop or resume wave spawning (enemies already present stay).
  setSandbox(on = true) { state.sandbox = !!on; },
  spawnEnemy(kind, x, y, vx = 0, vy = 0) { start(); const e = addEnemy(state, kind, x, y, vx, vy); return e.id; },
  enemies() { return state.enemies.map((e) => ({ id: e.id, kind: e.kind, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, warn: e.warn, active: e.warn === 0 })); },
  // The sampled flow the engine saw last tick at an arena point: [vx, vy, curl, strain].
  sampleAt(x, y) { return Array.from(sampleFlow(lastFlow, x, y)); },
  setHull(n) { state.player.hull = n; state.player.invuln = 0; },
  flowStats() { return { ...state.flowStats, calm: state.calm }; },
  readbackStats() { return ok ? fluid.readbackStats() : null; },
  resetReadbackStats() { if (ok) fluid.resetReadbackStats(); },
  summary() { return { mode, phase: state.phase, hull: state.player.hull, score: state.score, kills: state.kills, wave: state.wave.n, wavesCleared: state.wavesCleared, enemies: state.enemies.length, calm: state.calm }; },
  get muted() { return audio.muted; },
};
