// Wiring: input -> engine (fixed 60 Hz, fed the sampled flow) -> fluid -> display; run loop
// (title attract, play, game over), HUD, sound, effects, tuning panel and test hooks.
// Milestone 4: the arena picker on the title, the pause menu and settings card, pinned quality,
// reduced shake and flashes, and the per-level frame-time readout on the T panel.
import { GAME_TITLE, ARENA, SIM, DEFAULTS, FLOW, GAME, ENEMY_KINDS, UPGRADES, QUALITY, M3, M4, ARENAS, arenaById } from './config.js';
import { initRender, clear, createDisplay } from './render.js';
import { createFluid } from './sim.js';
import { createState, step, placePlayer, canDash, addEnemy, sampleFlow, isBossWave, currentAt, TICK_HZ } from './engine.js';
import { createPanel } from './panel.js';
import { createAudio } from './audio.js';
import { loadSettings, saveSettings, normalizeSettings } from './settings.js';
import { createLoop } from './loop.js';

const $ = (id) => document.getElementById(id);
const canvas = $('c');
document.title = GAME_TITLE;
$('title').textContent = GAME_TITLE;

const params = { ...DEFAULTS };
const DT = 1 / TICK_HZ;
const BEST_KEY = 'fluid-arena-best';
const TOP_KEY = 'fluid-arena-top5';
// per-arena score keys: the Basin keeps the M3 keys (existing scores stay), other arenas get a suffix
const arenaKey = (base, id) => (id === 'basin' ? base : base + '-' + id);
const getStorage = () => window.localStorage; // reading it can throw; settings.js wraps every access
let settings = loadSettings(getStorage);
let selectedArena = settings.arena;
let state = createState(1, { arena: selectedArena });
let demo = createState(424242, { demo: true, arena: selectedArena });
let mode = 'title'; // 'title' | 'play' | 'over'
let paused = false; // test hook pause (the live loop does not tick); the player's pause is `menu`
let menu = null, settingsFrom = null; // menu: null | 'pause' | 'settings'
const loop = createLoop(1 / TICK_HZ);
let pendingDash = null; // { dir?, sign? } consumed by the next tick
let pendingPick = null; // draft choice (0..2) consumed by the next tick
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

// ---- best score and top 5, per arena (storage may throw: private mode, blocked site data)
const loadBest = (id = state.arenaId) => { try { return Number(localStorage.getItem(arenaKey(BEST_KEY, id))) || 0; } catch { return 0; } };
const saveBest = (v, id = state.arenaId) => { try { localStorage.setItem(arenaKey(BEST_KEY, id), String(v)); } catch { /* ignore */ } };
// local top 5: [{ score, waves, kills, day }]
function loadTop(id = state.arenaId) {
  try { const a = JSON.parse(localStorage.getItem(arenaKey(TOP_KEY, id)) || '[]'); return Array.isArray(a) ? a.filter((r) => r && typeof r.score === 'number').slice(0, 5) : []; } catch { return []; }
}
function saveTop(list, id = state.arenaId) { try { localStorage.setItem(arenaKey(TOP_KEY, id), JSON.stringify(list)); } catch { /* ignore */ } }
function recordTop(run, id = state.arenaId) {
  const list = loadTop(id); let rank = -1;
  if (run.score > 0) {
    list.push(run); list.sort((a, b) => b.score - a.score || b.waves - a.waves);
    rank = list.indexOf(run); if (rank > 4) rank = -1;
    list.length = Math.min(5, list.length); saveTop(list, id);
  }
  return { list, rank };
}

// ---- HUD
const hullEl = $('hull');
function buildHull(n) { while (hullEl.children.length < n) hullEl.appendChild(document.createElement('i')); while (hullEl.children.length > n) hullEl.lastChild.remove(); }
buildHull(GAME.hull);
const hudCache = {};
const setText = (id, v) => { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } };
let bannerTimer = 0;
function banner(text, sec = 1.6, sub = '') { const b = $('banner'); b.textContent = text; if (sub) { const s = document.createElement('small'); s.textContent = sub; b.appendChild(s); } b.classList.add('show'); bannerTimer = sec; }
function updateHud(dt) {
  if (mode === 'title') return;
  const p = state.player;
  if (hudCache.maxHull !== p.maxHull) { hudCache.maxHull = p.maxHull; buildHull(p.maxHull); delete hudCache.hull; }
  if (hudCache.hull !== p.hull) { hudCache.hull = p.hull; [...hullEl.children].forEach((el, i) => el.classList.toggle('lost', i >= p.hull)); }
  syncDraft();
  setText('wave', 'Wave ' + Math.max(1, state.wave.n));
  setText('score', state.score.toLocaleString('en-US'));
  setText('chain', state.chainTimer > 0 && state.chain > 1 ? 'chain x' + Math.min(state.chain, GAME.maxChain) : '');
  if (bannerTimer > 0) { bannerTimer -= dt; if (bannerTimer <= 0) $('banner').classList.remove('show'); }
}
// ---- draft cards (the offer lives in engine state; the cards only mirror it)
const draftEl = $('draft'), cardsEl = $('cards');
const UP = Object.fromEntries(UPGRADES.map((u) => [u.key, u]));
const PAD_LABEL = ['X', 'Y', 'B'];
function syncDraft() {
  const d = mode === 'play' && state.phase === 'play' ? state.draft : null;
  const key = d ? d.wave + ':' + d.options.join() : '';
  if (hudCache.draft === key) return;
  hudCache.draft = key;
  draftEl.hidden = !d;
  cardsEl.textContent = '';
  if (!d) return;
  d.options.forEach((k, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'card'; b.dataset.i = i;
    const n = document.createElement('b'); n.textContent = UP[k].name;
    const t = document.createElement('span'); t.textContent = UP[k].text;
    const kb = document.createElement('kbd'); kb.textContent = (i + 1) + ' · ' + PAD_LABEL[i];
    b.append(kb, n, t);
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); audio.init(); pendingPick = i; });
    cardsEl.appendChild(b);
  });
}
function syncMute() { $('mute').textContent = audio.muted ? 'sound off (M)' : 'sound on (M)'; }
syncMute();

// ---- run loop
let overAt = -1, overShownAt = -1, now = 0;
// rocks first: the reset fills the current through the new rock mask (the old mask left holes and jets)
function syncFluidTo(s) { if (fluid) { fluid.setRocks(s.rocks); fluid.setCurrent(s.current); fluid.reset(); } }
function newRun(seed, arena = selectedArena) {
  state = createState(seed, { arena });
  pendingDash = null; pendingPick = null; loop.reset(); overAt = -1; overShownAt = -1;
  rings.length = 0; shake = 0; hitFlash = 0;
  bannerTimer = 0; $('banner').classList.remove('show');
  for (const k in hudCache) delete hudCache[k];
  syncFluidTo(state);
}
function start() {
  if (mode !== 'title' || !ok) return;
  closeMenus();
  mode = 'play';
  $('ui').hidden = true; $('hud').hidden = false; $('setBtn').hidden = true;
  newRun(state.seed, state.arenaId); // the title keeps state in the selected arena (a test reset may pick another)
}
function restart() {
  if (mode !== 'over' && mode !== 'play') return;
  mode = 'play';
  $('over').hidden = true;
  newRun((state.seed + 1) >>> 0, state.arenaId);
}
// Quit from the pause menu: the run is abandoned (not recorded) and the title comes back.
function toTitle() {
  closeMenus();
  mode = 'title'; overAt = -1;
  $('over').hidden = true; $('hud').hidden = true; $('ui').hidden = false; $('setBtn').hidden = false;
  draftEl.hidden = true; hudCache.draft = '';
  state = createState((state.seed + 1) >>> 0, { arena: selectedArena });
  demo = createState(424242, { demo: true, arena: selectedArena });
  rings.length = 0; shake = 0; hitFlash = 0;
  syncFluidTo(demo);
}
// ---- arena picker (title)
const arenasEl = $('arenas');
for (const A of ARENAS) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'arena'; b.dataset.id = A.id;
  const n = document.createElement('b'); n.textContent = A.name;
  const t = document.createElement('span'); t.textContent = A.blurb;
  b.append(n, t);
  b.addEventListener('pointerdown', (e) => { e.stopPropagation(); });
  b.addEventListener('click', () => { audio.init(); selectArena(A.id); start(); });
  arenasEl.appendChild(b);
}
function syncArenaButtons() { for (const b of arenasEl.children) b.classList.toggle('sel', b.dataset.id === selectedArena); }
function selectArena(id) {
  id = arenaById(id).id;
  if (id === selectedArena) return;
  selectedArena = id; settings.arena = id; saveSettings(getStorage, settings);
  syncArenaButtons();
  if (mode === 'title') { state = createState(state.seed, { arena: id }); demo = createState(424242, { demo: true, arena: id }); syncFluidTo(demo); }
}
syncArenaButtons();
function showOver() {
  const best0 = Math.max(loadBest(), loadTop()[0]?.score || 0), sc = state.score, best = Math.max(best0, sc);
  if (sc > best0) saveBest(sc);
  const top = recordTop({ score: sc, waves: state.wavesCleared, kills: state.kills, day: new Date().toISOString().slice(0, 10) });
  const ol = $('oTop'); ol.textContent = '';
  top.list.forEach((r, i) => {
    const li = document.createElement('li'); if (i === top.rank) li.className = 'me';
    const a = document.createElement('span'); a.textContent = r.score.toLocaleString('en-US');
    const b = document.createElement('em'); b.textContent = `${r.waves} ${r.waves === 1 ? 'wave' : 'waves'} cleared · ${r.kills} kills`;
    li.append(a, b); ol.appendChild(li);
  });
  $('oTopBox').hidden = !top.list.length;
  $('oTopBox').querySelector('h3').textContent = 'Top 5 · ' + arenaById(state.arenaId).name;
  draftEl.hidden = true; hudCache.draft = '';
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
  if (menu) return true; // a menu is open: clicks and Enter belong to it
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
  const esc = e.key === 'Escape', pk = e.key === 'p' || e.key === 'P';
  if (menu) { // menus own the keyboard (Tab, Enter and Space work on their controls)
    if (esc || pk) { e.preventDefault(); menuBack(); }
    else if (e.key === 't' || e.key === 'T') panel.toggle();
    else if (e.key === 'm' || e.key === 'M') { audio.init(); audio.toggleMute(); syncMute(); }
    return;
  }
  if (esc || pk) {
    if (mode === 'play') { e.preventDefault(); openPause(); }
    else if (esc && mode === 'title') { e.preventDefault(); openSettings('title'); }
    return;
  }
  if (mode === 'title' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { stepArena(e.key === 'ArrowLeft' ? -1 : 1); return; }
  if (e.key === '1' || e.key === '2' || e.key === '3') { if (mode === 'play' && state.draft) pendingPick = Number(e.key) - 1; }
  else if (e.key === 'Enter') primary();
  else if (e.code === 'Space') { e.preventDefault(); if (!primary()) pendingDash = {}; }
  else if (e.key === 't' || e.key === 'T') panel.toggle();
  else if (e.key === 'm' || e.key === 'M') { audio.init(); audio.toggleMute(); syncMute(); }
});
const stepArena = (d) => { const i = ARENAS.findIndex((a) => a.id === selectedArena); selectArena(ARENAS[(i + d + ARENAS.length) % ARENAS.length].id); };
let padWasDown = false; const padPick = [false, false, false]; const padPrev = {};
function pollPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let gp = null;
  for (const p of pads || []) if (p && p.connected !== false) { gp = p; break; }
  if (!gp) { padWasDown = false; return; }
  const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0, m = Math.hypot(ax, ay);
  const b = gp.buttons || [];
  const edge = (i) => { const on = !!(b[i] && b[i].pressed), was = !!padPrev[i]; padPrev[i] = on; return on && !was; };
  const start9 = edge(9), a0 = edge(0), b1 = edge(1), up = edge(12), dn = edge(13), lf = edge(14), rt = edge(15);
  const down = !!((b[0] && b[0].pressed) || (b[7] && (b[7].pressed || b[7].value > 0.5)));
  if (menu) { // Start or B backs out, the d-pad moves and adjusts, A activates
    if (start9 || b1) menuBack();
    else if (up || dn) menuFocus(up ? -1 : 1);
    else if (lf || rt) menuAdjust(lf ? -1 : 1);
    else if (a0) menuActivate();
    padWasDown = down; [2, 3, 1].forEach((bi, i) => { padPick[i] = !!(b[bi] && b[bi].pressed); });
    return;
  }
  if (start9) {
    if (mode === 'play' && openPause()) { padWasDown = down; return; }
    if (mode !== 'play') { primary(); padWasDown = down; return; }
  }
  if (mode === 'title' && (lf || rt)) stepArena(lf ? -1 : 1);
  if (m > 0.25) aim = { x: state.player.x + (ax / m) * 400, y: state.player.y + (ay / m) * 400 };
  // draft: X, Y, B pick the left, middle and right card (face-button positions)
  [2, 3, 1].forEach((bi, i) => { const on = !!(b[bi] && b[bi].pressed); if (on && !padPick[i] && mode === 'play' && state.draft) pendingPick = i; padPick[i] = on; });
  if (down && !padWasDown && !primary()) pendingDash = m > 0.25 ? { dir: { x: ax / m, y: ay / m } } : {};
  padWasDown = down;
}

// ---- title attract: a bot dashes past the nearest enemy so the title shows the game itself
function autopilot(s) {
  const p = s.player, t = s.tick;
  const inp = { aimX: 800 + 420 * Math.cos(t * 0.009), aimY: 450 + 230 * Math.sin(t * 0.014) };
  if (s.draft && t % 90 === 0) inp.pick = t % 3;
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
const KIND_COL = { drifter: [0.55, 0.95, 0.25], heavy: [1.0, 0.42, 0.1], splitter: [0.95, 0.22, 0.85],
  ribbon: [0.25, 0.5, 1.0], anchor: [0.1, 0.95, 0.7], boss: [1.0, 0.15, 0.25], holdfast: [1.0, 0.6, 0.1] };
const RING_HIT = 7, RING_WHITE = 8, WARN_COL = 9, WARN_HOLD = 10, WARN_KIND = 7, RING_KIND = 8;
const rings = []; let shake = 0, hitFlash = 0, hurtSoundTick = 0;
function handleEvents(s, fx, loud) {
  for (const ev of s.events) {
    if (ev.type === 'dash') { if (loud) audio.dash(); }
    else if (ev.type === 'kill') {
      const big = ev.kind === 'boss' || ev.kind === 'holdfast' ? 4 : ev.kind === 'heavy' ? 1.8 : ev.kind === 'splitter' || ev.kind === 'anchor' ? 1.3 : 1;
      if (fx.bursts.length < 8) fx.bursts.push({ x: ev.x, y: ev.y, r: 40 * big, col: KIND_COL[ev.kind].map((c) => c * 0.9), seed: (ev.id * 2.17) % 6.283 });
      rings.push({ x: ev.x, y: ev.y, r: 14 * big, col: ENEMY_KINDS.indexOf(ev.kind), t: 0, life: 0.55 });
      shake = Math.max(shake, 4 * big);
      if (loud) audio.kill(ev.kind, ev.chain);
    } else if (ev.type === 'hurt') {
      if (loud && s.tick - hurtSoundTick > 5) { hurtSoundTick = s.tick; audio.hurt(); }
    } else if (ev.type === 'hit') {
      shake = Math.max(shake, 18); hitFlash = 1;
      rings.push({ x: ev.x, y: ev.y, r: 16, col: RING_HIT, t: 0, life: 0.5 });
      if (loud) audio.hit();
    } else if (ev.type === 'waveStart') {
      if (loud) { const A = arenaById(s.arenaId); if (ev.boss) banner('Wave ' + ev.n + ' · ' + A.bossName, 4.5, A.bossHint); else banner('Wave ' + ev.n); audio.waveStart(); }
    } else if (ev.type === 'waveClear') { if (loud) { banner('Wave ' + ev.n + ' cleared', 1.6, 'Choose an upgrade: 1, 2 or 3'); audio.waveClear(); } rings.push({ x: s.player.x, y: s.player.y, r: 40, col: RING_WHITE, t: 0, life: 0.9 }); }
    else if (ev.type === 'plate') { shake = Math.max(shake, 14); rings.push({ x: ev.x, y: ev.y, r: 40, col: 5, t: 0, life: 0.7 }); if (fx.bursts.length < 8) fx.bursts.push({ x: ev.x, y: ev.y, r: 60, col: KIND_COL.boss, seed: ev.plates }); if (loud) audio.plate(); }
    else if (ev.type === 'unmoor') { rings.push({ x: ev.x, y: ev.y, r: 18, col: 4, t: 0, life: 0.45 }); if (loud) audio.unmoor(); }
    else if (ev.type === 'draft') { if (loud) audio.draft(); }
    else if (ev.type === 'pick') { if (loud) { banner(UP[ev.key].name, 1.4); audio.pick(); } }
    else if (ev.type === 'over') { overAt = now; shake = 26; if (loud) audio.over(); }
  }
  // Millrace: faint streamers enter through the upstream grate so the current can be seen (amber
  // while the Holdfast lives: the current is the key to it)
  if (s.current && s.tick % 2 === 0) {
    const hold = s.enemies.some((e) => e.kind === 'holdfast' && e.warn === 0);
    const col = hold ? [1.0, 0.55, 0.12] : [0.22, 0.55, 0.68];
    for (let k = 0; k < 7; k++) fx.dots.push({ x: 10, y: s.current.y0 + (k - 3) * 62 + 6 * Math.sin(s.tick * 0.02 + k), r: 5, a: hold ? 0.08 : 0.06, col });
  }
  // enemies bleed their colour into the painting while the water is hurting them
  const dots0 = fx.dots.length;
  for (const e of s.enemies) {
    if (fx.dots.length - dots0 >= 16) break;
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
  if (!title && pendingPick != null) { input.pick = pendingPick; pendingPick = null; }
  fluid.setRocks(s.rocks);
  if (fluid.setCurrent(s.current)) fluid.reset(); // safety: the fluid always matches the arena being run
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
  const fl = settings.reduced ? 0.3 : 1, frozen = isFrozen();
  for (const e of mode === 'over' ? [] : s.enemies) { // game over: the table, not the fight
    if (e.warn > 0) {
      const big = e.kind === 'boss' || e.kind === 'holdfast';
      const wt = big ? Math.round((e.kind === 'boss' ? M3.bossWarn : M4.holdWarn) * TICK_HZ) : warnT;
      sprites.push([e.x, e.y, e.r, WARN_KIND, 1 - e.warn / wt, e.kind === 'boss' ? 5 : e.kind === 'holdfast' ? WARN_HOLD : WARN_COL, 0, 0]); continue;
    }
    const ang = e.kind === 'anchor' ? (e.anchored ? 1 : 0) : e.kind === 'holdfast' ? Math.PI : Math.atan2(e.vy, e.vx);
    const wob = e.kind === 'boss' ? (e.immune > 0 ? 1 : 0) : Math.min(1, e.dmgRate / 1.5);
    sprites.push([e.x, e.y, e.r, ENEMY_KINDS.indexOf(e.kind), e.hp / e.maxHp, e.flash / 8 * fl, wob, ang]);
  }
  for (let i = rings.length - 1; i >= 0; i--) {
    const g = rings[i]; if (!frozen) g.t += dt;
    if (g.t >= g.life) { rings.splice(i, 1); continue; }
    sprites.push([g.x, g.y, g.r, RING_KIND, g.t / g.life, g.col, 0, 0]);
  }
  shake *= Math.exp(-dt * 9); hitFlash *= Math.exp(-dt * 4);
  const sk = settings.reduced || frozen ? 0 : shake;
  const sh = sk > 0.3 ? [(Math.random() * 2 - 1) * sk, (Math.random() * 2 - 1) * sk] : [0, 0];
  const p = s.player;
  draw(fluid, {
    player: p, playerOn: s.phase === 'play', ready: canDash(s), blink: p.invuln > 0,
    calm: s.calm, hit: hitFlash * fl, shake: sh, time: now, sprites,
    rocks: s.rocks, rockGlow: s.enemies.some((e) => e.kind === 'boss') ? 1 : 0,
    pulse: settings.reduced ? 0 : 1, grate: !!s.current,
  });
  for (let i = 0; i < 16; i++) { if (gl.getError() === gl.NO_ERROR) break; glErrorCount++; }
}

// ---- automatic quality scaler (render layer only). Every ~2 s of frames, the median frame time is
// compared with the budget: over it, step down (dye grid, then pressure iterations, then velocity
// grid); with headroom for a few windows in a row, step back up. A step back down right after a step
// up doubles the wait before the next try. On software GL (headless) measured frame times mean
// nothing, so only injected frame times (test hook) drive it there.
const LEVELS = QUALITY.levels;
const Q = { level: 0, inject: null, samples: [], sumMs: 0, headroom: 0, upHold: QUALITY.upWindows, lastWasUp: false,
  lastMedian: 0, windows: 0, changes: [], software: false, renderer: '' };
if (gl) {
  try { const e = gl.getExtension('WEBGL_debug_renderer_info'); Q.renderer = String(e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); } catch { /* ignore */ }
  Q.software = /swiftshader|llvmpipe|software|softpipe|basic render/i.test(Q.renderer);
}
function setQualityLevel(n) {
  n = Math.max(0, Math.min(LEVELS.length - 1, n | 0));
  if (!fluid || n === Q.level) return Q.level;
  Q.changes.push({ from: Q.level, to: n, median: Q.lastMedian }); FT.skip = 3;
  if (Q.changes.length > 50) Q.changes.shift();
  Q.level = n; fluid.setQuality(LEVELS[n]);
  return n;
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
function scalerFeed(ms) {
  if (settings.quality !== 'auto') return; // pinned: the level holds
  Q.samples.push(ms); Q.sumMs += ms;
  if (Q.sumMs < QUALITY.windowMs && Q.samples.length < QUALITY.windowFrames) return;
  const m = median(Q.samples); Q.lastMedian = m; Q.samples = []; Q.sumMs = 0; Q.windows++;
  const B = QUALITY.budgetMs;
  if (m > B * QUALITY.downAt) {
    Q.headroom = 0;
    if (Q.level < LEVELS.length - 1) { if (Q.lastWasUp) Q.upHold = Math.min(Q.upHold * 2, 32); Q.lastWasUp = false; setQualityLevel(Q.level + 1); }
  } else if (m <= B * QUALITY.upAt) {
    Q.headroom++;
    if (Q.level > 0 && Q.headroom >= Q.upHold) { Q.headroom = 0; Q.lastWasUp = true; setQualityLevel(Q.level - 1); }
  } else Q.headroom = 0;
}
function qualityInfo() {
  const L = LEVELS[Q.level], c = fluid ? fluid.config : null;
  return { level: Q.level, maxLevel: LEVELS.length - 1, ...L, flowW: c ? c.flowW : FLOW.w, flowH: c ? c.flowH : FLOW.h,
    setting: settings.quality, pinned: settings.quality !== 'auto',
    medianMs: Q.lastMedian, budgetMs: QUALITY.budgetMs, source: Q.inject != null ? 'injected' : Q.software ? 'off (software GL: frame times mean nothing)' : 'measured',
    injectedMs: Q.inject, windows: Q.windows, changes: Q.changes.slice(), renderer: Q.renderer, software: Q.software };
}
function applyQualitySetting() {
  if (settings.quality !== 'auto') setQualityLevel(settings.quality);
  Q.samples = []; Q.sumMs = 0; Q.headroom = 0;
}

// ---- frame-time readout (T panel): measured frame times per quality level, so the first
// real-GPU play reports numbers. Frames while paused, hidden, or over 1 s are left out.
const FT = { byLevel: LEVELS.map(() => []), max: 6000, skip: 0 };
function recordFrame(ms) {
  if (FT.skip > 0) { FT.skip--; return; } // the frames right after a level change carry the resample
  const a = FT.byLevel[Q.level]; a.push(ms); if (a.length > FT.max) a.shift();
}
const LEVEL_TEXT = ['full', 'dye 768', 'dye 512', '14 iters', 'grid 192', 'grid 128'];
function frameTimeStats() {
  return FT.byLevel.map((a, level) => ({ level, label: LEVEL_TEXT[level], frames: a.length, medianMs: pct(a, 0.5), p95Ms: pct(a, 0.95) }));
}
function frameTimeText() {
  const q = qualityInfo(), c = canvas;
  const lines = [`${GAME_TITLE} frame times (ms), ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`,
    `renderer: ${q.renderer || 'unknown'}${q.software ? ' (software GL: these numbers mean nothing)' : ''}`,
    `canvas ${c.width}x${c.height}, dpr ${(window.devicePixelRatio || 1).toFixed(2)}, quality ${q.pinned ? 'pinned to ' + q.setting : 'auto'} (now level ${q.level}), arena ${state.arenaId}`];
  for (const r of frameTimeStats()) {
    const L = LEVELS[r.level];
    lines.push(`level ${r.level} (dye ${L.dyeW}x${L.dyeH}, ${L.iters} iters, grid ${L.gridW}x${L.gridH}): ` +
      (r.frames ? `median ${r.medianMs.toFixed(1)}, p95 ${r.p95Ms.toFixed(1)}, ${r.frames} frames` : 'no frames'));
  }
  const rb = fluid ? fluid.readbackStats() : null;
  if (rb && rb.reads) lines.push(`readback: ${rb.meanTotalMs.toFixed(2)} ms per tick, ${Math.round(100 * rb.readyWithoutWait / rb.reads)}% ready without waiting`);
  return lines.join('\n');
}
const ftBox = document.createElement('div'); ftBox.className = 'ft';
const ftHead = document.createElement('div'); ftHead.textContent = 'Frame time per quality level (ms)';
const ftTable = document.createElement('table');
const ftNote = document.createElement('p'); ftNote.className = 'fn';
const copyBtn = document.createElement('button'); copyBtn.type = 'button'; copyBtn.textContent = 'Copy numbers';
const copyNote = document.createElement('p'); copyNote.className = 'fn';
ftBox.append(ftHead, ftTable, ftNote, copyBtn, copyNote);
panel.el.querySelector('.pq').after(ftBox);
let copyNoteTimer = 0;
async function copyNumbers() {
  const text = frameTimeText(); let done = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); done = true; }
  } catch { done = false; }
  copyNote.textContent = done ? 'Copied to the clipboard.' : 'The clipboard is blocked here; the numbers are in the table above.';
  copyNoteTimer = 6;
  return done;
}
copyBtn.addEventListener('click', () => { copyNumbers(); });
function syncFrameTable() {
  const rows = frameTimeStats();
  if (ftTable.rows.length !== rows.length + 1) {
    ftTable.textContent = '';
    const h = ftTable.insertRow(); for (const t of ['level', 'median', 'p95', 'frames']) { const c = h.insertCell(); c.textContent = t; c.style.opacity = '0.6'; }
    for (let i = 0; i < rows.length; i++) { const r = ftTable.insertRow(); for (let k = 0; k < 4; k++) r.insertCell(); }
  }
  rows.forEach((r, i) => {
    const tr = ftTable.rows[i + 1]; tr.className = r.level === Q.level ? 'cur' : '';
    const v = [`${r.level} ${r.label}`, r.frames ? r.medianMs.toFixed(1) : '-', r.frames ? r.p95Ms.toFixed(1) : '-', String(r.frames)];
    v.forEach((t, k) => { if (tr.cells[k].textContent !== t) tr.cells[k].textContent = t; });
  });
  ftNote.textContent = Q.software ? 'Software GL here: these numbers mean nothing.' : 'Measured; paused and hidden frames are left out.';
}
let panelTimer = 0;
function syncPanelStatus(dt) {
  if (copyNoteTimer > 0) { copyNoteTimer -= dt; if (copyNoteTimer <= 0) copyNote.textContent = ''; }
  panelTimer -= dt; if (panelTimer > 0 || panel.el.hidden) return; panelTimer = 0.4;
  const q = qualityInfo();
  panel.setStatus(`Quality ${q.level}/${q.maxLevel}${q.pinned ? ' (pinned)' : ''}: dye ${q.dyeW}x${q.dyeH}, ${q.iters} pressure iters, grid ${q.gridW}x${q.gridH}` +
    ` · median ${q.medianMs.toFixed(1)} ms (${q.pinned ? 'scaler off' : q.source})`);
  syncFrameTable();
}

// ---- pause menu and settings card
const pauseEl = $('pause'), setEl = $('settings');
const isFrozen = () => paused || menu === 'pause' || (menu === 'settings' && settingsFrom === 'pause');
for (const el of [pauseEl, setEl, $('setBtn')]) el.addEventListener('pointerdown', (e) => e.stopPropagation());
function openPause() {
  if (mode !== 'play' || menu || overAt >= 0 || state.phase !== 'play') return false;
  menu = 'pause'; pendingDash = null; pendingPick = null;
  pauseEl.hidden = false; audio.whirl(0);
  pauseEl.querySelector('[data-act=resume]').focus({ preventScroll: true });
  return true;
}
function openSettings(from) {
  if (menu === 'settings') return;
  settingsFrom = from; menu = 'settings';
  pauseEl.hidden = true; setEl.hidden = false; syncSettingsCard();
  $('sVol').focus({ preventScroll: true });
}
function closeMenus() {
  menu = null; settingsFrom = null; pauseEl.hidden = true; setEl.hidden = true; loop.reset();
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}
function menuBack() {
  if (menu === 'settings' && settingsFrom === 'pause') { setEl.hidden = true; menu = 'pause'; settingsFrom = null; pauseEl.hidden = false; pauseEl.querySelector('[data-act=settings]').focus({ preventScroll: true }); }
  else closeMenus();
}
const menuItems = () => [...(menu === 'pause' ? pauseEl : setEl).querySelectorAll('button, input, select')];
function menuFocus(d) {
  const items = menuItems(); if (!items.length) return;
  const i = items.indexOf(document.activeElement);
  items[(i + d + items.length) % items.length].focus({ preventScroll: true });
}
function menuAdjust(d) {
  const el = document.activeElement;
  if (el && el.type === 'range') { el.value = String(Number(el.value) + d * Number(el.step || 1)); el.dispatchEvent(new Event('input')); }
  else if (el && el.tagName === 'SELECT') { el.selectedIndex = Math.max(0, Math.min(el.options.length - 1, el.selectedIndex + d)); el.dispatchEvent(new Event('change')); }
}
function menuActivate() {
  const el = document.activeElement;
  if (el && menuItems().includes(el) && (el.tagName === 'BUTTON' || el.type === 'checkbox')) el.click();
  else if (menu === 'pause') closeMenus();
}
pauseEl.addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'resume') closeMenus(); else if (act === 'settings') openSettings('pause'); else if (act === 'quit') toTitle();
});
setEl.querySelector('[data-act=back]').addEventListener('click', () => menuBack());
$('setBtn').addEventListener('click', () => { if (mode === 'title' && !menu) openSettings('title'); });
// quality options: automatic, or pinned to a level
const sQ = $('sQ');
{ const o = document.createElement('option'); o.value = 'auto'; o.textContent = 'Automatic'; sQ.appendChild(o); }
LEVELS.forEach((L, i) => { const o = document.createElement('option'); o.value = String(i);
  o.textContent = `Level ${i}: ` + (i === 0 ? 'full' : LEVEL_TEXT[i]) + ` (dye ${L.dyeW}x${L.dyeH}, grid ${L.gridW}x${L.gridH})`; sQ.appendChild(o); });
let storageOk = true;
function storeSettings() { storageOk = saveSettings(getStorage, settings); $('sNote').textContent = storageOk ? 'Kept on this machine.' : 'Storage is blocked here: these settings last until the page closes.'; }
function syncSettingsCard() {
  $('sVol').value = String(Math.round(settings.volume * 100)); $('sVolOut').value = Math.round(settings.volume * 100) + '%';
  sQ.value = String(settings.quality); $('sQOut').value = settings.quality === 'auto' ? 'level ' + Q.level + ' now' : 'pinned';
  $('sRed').checked = settings.reduced;
}
function applySettings() { audio.setVolume(settings.volume); applyQualitySetting(); }
$('sVol').addEventListener('input', () => { settings.volume = Number($('sVol').value) / 100; applySettings(); storeSettings(); syncSettingsCard(); audio.init(); audio.pick(); });
sQ.addEventListener('change', () => { settings = normalizeSettings({ ...settings, quality: sQ.value === 'auto' ? 'auto' : Number(sQ.value) }); applySettings(); storeSettings(); syncSettingsCard(); });
$('sRed').addEventListener('change', () => { settings.reduced = $('sRed').checked; storeSettings(); });
applySettings();

let lastFlow = null;
function frame(t) {
  if (lastT) { frames.push(t - lastT); if (frames.length > 1200) frames.shift(); }
  const frozenNow = isFrozen();
  if (lastT && fluid) {
    const ms = t - lastT;
    if (Q.inject != null) scalerFeed(Q.inject);
    else if (!Q.software && ms < 250 && !document.hidden && !frozenNow) scalerFeed(ms); // ignore tab switches and long hitches
    if (ms < 1000 && !document.hidden && !frozenNow) recordFrame(ms); // slow machines still report; only >1 s hitches are dropped
  }
  const dt = lastT ? Math.min((t - lastT) / 1000, 0.1) : 0;
  lastT = t; now += dt;
  pollPad();
  const n = loop.advance(dt, frozenNow); // paused: no ticks, so neither the engine nor the fluid moves
  for (let i = 0; i < n; i++) tick();
  if (overAt >= 0 && mode === 'play' && now - overAt > 1.1) showOver();
  updateHud(dt);
  syncPanelStatus(dt);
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
  // M4: an optional arena ('basin' or 'race'); omitted, the run keeps its arena.
  reset(seed = 1, arena) {
    if (mode === 'over') { mode = 'play'; $('over').hidden = true; $('hud').hidden = false; }
    newRun(seed, arena ? arenaById(arena).id : state.arenaId); aim = { x: ARENA.w / 2, y: ARENA.h / 2 };
  },
  pause(on = true) { paused = !!on; loop.reset(); },
  // Run n fixed ticks synchronously (works with the test pause or not), then draw once. The
  // player's pause menu is respected: while it is open nothing advances.
  step(n = 1) { if (!ok) return; start(); if (menu !== 'pause') for (let i = 0; i < n; i++) tick(); if (overAt >= 0 && mode === 'play') { now += 2; showOver(); } syncDraft(); render(); return state.tick; },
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
  // ---- Milestone 3 hooks
  rocks() { return state.rocks.map((k) => ({ ...k })); },
  draft() { return state.draft ? { wave: state.draft.wave, options: state.draft.options.slice(), visible: !draftEl.hidden } : null; },
  pick(i) { pendingPick = i; },
  mods() { return { ...state.mods, maxHull: state.player.maxHull, hull: state.player.hull, picks: state.picks.slice() }; },
  // Jump the run to just before wave n starts (test and screenshot helper).
  jumpToWave(n) { start(); const w = state.wave; state.enemies = []; w.n = n - 1; w.queue = []; w.between = true; w.gap = 1; state.draft = null; },
  quality: qualityInfo,
  // Force the scaler's input: a frame time in ms used instead of the measured one (null = measured).
  injectFrameTime(ms) { Q.inject = ms == null ? null : Number(ms); Q.samples = []; Q.sumMs = 0; Q.headroom = 0; },
  // Feed n frame-time samples straight into the scaler (synchronous).
  feedFrameTimes(ms, n = 1) { for (let i = 0; i < n; i++) scalerFeed(ms); return Q.level; },
  setQuality(n) { return setQualityLevel(n); },
  enemyInfo() { return state.enemies.map((e) => ({ id: e.id, kind: e.kind, x: e.x, y: e.y, hp: e.hp, anchored: e.anchored, warn: e.warn })); },
  top5(arena) { return loadTop(arena || state.arenaId); },
  // ---- Milestone 4 hooks
  get arena() { return state.arenaId; },
  get selectedArena() { return selectedArena; },
  selectArena(id) { selectArena(id); return selectedArena; },
  currentAt(y) { return currentAt(state.current, y); },
  get menu() { return menu; },
  openPause() { return openPause(); },
  closeMenus() { closeMenus(); },
  openSettings(from = mode === 'title' ? 'title' : 'pause') { openSettings(from); },
  settings() { return { ...settings, storageOk }; },
  frameTimes() { return frameTimeStats(); },
  frameTimeText() { return frameTimeText(); },
  copyNumbers() { return copyNumbers(); },
  get liveTick() { return state.tick; },
  get demoTick() { return demo.tick; },
};
