import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import { createState as createGame, step, placePlayer, canDash, secondsToTicks, addEnemy, sampleFlow, waveComposition, makeRocks, isBossWave, applyUpgrade, pressureRate } from '../src/engine.js';
import { GAME_TITLE, DEFAULTS, PARAMS, GAME, FLOW, ENEMY, M3, SIM, UPGRADES, ARENA } from '../src/config.js';
// M1 tests run in sandbox mode (no enemy spawns), which is the M1 game exactly.
const createState = (seed) => createGame(seed, { sandbox: true });

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (seed, n) => { const s = createState(seed); for (let i = 0; i < n; i++) step(s, {}); return JSON.stringify(s); };
let fails = 0;
const t = (name, fn) => { try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.error('FAIL ' + name + ': ' + e.message); } };

t('same seed deterministic', () => assert.equal(run(42, 100), run(42, 100)));
t('different seeds differ', () => assert.notEqual(run(1, 100), run(2, 100)));
t('tick advances', () => assert.equal(JSON.parse(run(7, 5)).tick, 5));
t('engine has no DOM/WebGL/nondeterminism', () => {
  const src = readFileSync(join(root, 'src/engine.js'), 'utf8');
  for (const w of ['document', 'window', 'WebGL', 'canvas', 'Math.random', 'Date']) assert.ok(!src.includes(w), 'found ' + w);
});
t('GAME_TITLE non-empty string', () => assert.ok(typeof GAME_TITLE === 'string' && GAME_TITLE.trim().length > 0));
t('title literal only in config.js', () => {
  const files = [['index.html'], ...['src', 'test'].flatMap((d) => readdirSync(join(root, d)).map((f) => [d, f]))];
  for (const p of files) {
    const rel = p.join('/');
    if (rel === 'src/config.js' || rel === 'test/smoke.test.mjs') continue;
    assert.ok(!readFileSync(join(root, rel), 'utf8').includes(GAME_TITLE), 'literal in ' + rel);
  }
});
// ---- engine unit tests (Milestone 1: drift, dash state machine, cooldown, determinism)
const P = { ...DEFAULTS };
const dashTicks = secondsToTicks(P.dashDuration), cdTicks = secondsToTicks(P.dashCooldown);
t('defaults cover every panel param', () => { for (const p of PARAMS) assert.equal(typeof DEFAULTS[p.key], 'number', p.key); });
t('dash lasts dashDuration ticks and emits one wake segment per tick', () => {
  const s = createState(1); let segs = 0;
  step(s, { dash: true, dashDir: { x: 1, y: 0 } }, P); segs += s.wake.length;
  assert.equal(s.player.mode, 'dashing');
  for (let i = 1; i < dashTicks; i++) { step(s, {}, P); segs += s.wake.length; }
  assert.equal(s.player.mode, 'idle'); assert.equal(segs, dashTicks);
  step(s, {}, P); assert.equal(s.wake.length, 0);
});
t('dash moves at dashSpeed along its direction', () => {
  const s = createState(1); placePlayer(s, 400, 450);
  step(s, { dash: true, dashDir: { x: 1, y: 0 } }, P);
  assert.ok(Math.abs(s.player.x - (400 + P.dashSpeed / 60)) < 1e-9); assert.ok(Math.abs(s.player.y - 450) < 1e-9);
});
t('cooldown blocks dashes until it expires', () => {
  const s = createState(1);
  step(s, { dash: true, dashDir: { x: 1, y: 0 } }, P);
  for (let i = 1; i < dashTicks; i++) step(s, { dash: true }, P); // presses mid-dash are ignored
  assert.equal(s.player.dashCount, 1); assert.equal(s.player.cooldownTicks, cdTicks);
  for (let i = 0; i < cdTicks - 1; i++) { step(s, { dash: true }, P); assert.equal(s.player.mode, 'idle', 'dash during cooldown at ' + i); }
  assert.equal(s.player.dashCount, 1);
  step(s, { dash: true, dashDir: { x: 0, y: 1 } }, P);
  assert.equal(s.player.mode, 'dashing'); assert.equal(s.player.dashCount, 2);
});
t('cooldown parameter is respected (0 = back-to-back)', () => {
  const s = createState(1), q = { ...P, dashCooldown: 0 };
  for (let i = 0; i < dashTicks; i++) step(s, { dash: true, dashDir: { x: 1, y: 0 } }, q);
  assert.ok(canDash(s)); step(s, { dash: true, dashDir: { x: -1, y: 0 } }, q); assert.equal(s.player.dashCount, 2);
});
t('drift moves toward the aim point and settles there, capped speed', () => {
  const s = createState(1); placePlayer(s, 200, 200); let maxSp = 0;
  const d0 = Math.hypot(1200 - 200, 700 - 200);
  for (let i = 0; i < 60; i++) { step(s, { aimX: 1200, aimY: 700 }, P); maxSp = Math.max(maxSp, Math.hypot(s.player.vx, s.player.vy)); }
  assert.ok(Math.hypot(1200 - s.player.x, 700 - s.player.y) < d0, 'closer after 1 s');
  for (let i = 0; i < 1200; i++) step(s, { aimX: 1200, aimY: 700 }, P);
  assert.ok(Math.hypot(1200 - s.player.x, 700 - s.player.y) < 5, 'settled');
  assert.ok(maxSp <= 320 + 1e-9, 'drift speed capped: ' + maxSp);
  assert.equal(s.wake.length, 0, 'drift leaves no wake');
});
t('drift strength 0 means no drift from rest', () => {
  const s = createState(1); placePlayer(s, 300, 300);
  for (let i = 0; i < 120; i++) step(s, { aimX: 1200, aimY: 700 }, { ...P, drift: 0 });
  assert.equal(s.player.x, 300); assert.equal(s.player.y, 300);
});
t('vortex sign alternates for dashes from rest, follows the turn otherwise', () => {
  const s = createState(1), q = { ...P, dashCooldown: 0 }; const signs = [];
  for (let k = 0; k < 3; k++) { placePlayer(s, 800, 450); step(s, { dash: true, dashDir: { x: 1, y: 0 } }, q); signs.push(s.player.sign); for (let i = 1; i < dashTicks; i++) step(s, {}, q); }
  assert.deepEqual(signs, [1, -1, 1]);
  const a = createState(1); placePlayer(a, 800, 450); a.player.vx = 200; a.player.vy = 0;
  step(a, { dash: true, dashDir: { x: 0, y: 1 } }, P); assert.equal(a.player.sign, 1); // cross(+x, +y) > 0
  const b = createState(1); placePlayer(b, 800, 450); b.player.vx = 200; b.player.vy = 0;
  step(b, { dash: true, dashDir: { x: 0, y: -1 } }, P); assert.equal(b.player.sign, -1);
});
t('body stays inside the arena when dashing into a wall', () => {
  const s = createState(1); placePlayer(s, 20, 450);
  for (let i = 0; i < 30; i++) step(s, { dash: true, dashDir: { x: -1, y: 0 } }, P);
  assert.ok(s.player.x >= 0 && s.player.x <= s.arena.w);
});
const scripted = (seed) => {
  const s = createState(seed); const log = [];
  for (let i = 0; i < 900; i++) {
    const inp = { aimX: 800 + 600 * Math.sin(i * 0.013), aimY: 450 + 350 * Math.cos(i * 0.021), dash: i % 37 === 0 };
    step(s, inp, P); log.push(s.wake.map((w) => [w.x1, w.y1, w.sign, w.hue]));
  }
  return JSON.stringify([s, log]);
};
t('engine deterministic under a scripted input sequence', () => assert.equal(scripted(9), scripted(9)));
t('seed changes the dye palette only', () => {
  const a = JSON.parse(scripted(9)), b = JSON.parse(scripted(10));
  assert.deepEqual([a[0].player.x, a[0].player.y], [b[0].player.x, b[0].player.y]);
  assert.notEqual(a[0].player.hue, b[0].player.hue);
});

// ---- Milestone 2 engine tests: enemies, damage rule, hull, waves, calm pressure, determinism
const FW = FLOW.w, FH = FLOW.h;
const uniformFlow = (vx, vy, curl = 0, strain = 0) => { const d = new Float32Array(FW * FH * 4); for (let i = 0; i < FW * FH; i++) d.set([vx, vy, curl, strain], i * 4); return { w: FW, h: FH, data: d }; };
const ZERO = uniformFlow(0, 0);
const lab = () => { const s = createGame(3, { sandbox: true }); placePlayer(s, 100, 100); return s; };
t('sampleFlow is bilinear and null flow is still water', () => {
  assert.deepEqual(sampleFlow(null, 10, 10), [0, 0, 0, 0]);
  const f = uniformFlow(5, -3, 2, 1); assert.deepEqual(Array.from(sampleFlow(f, 777, 333)).map((x) => Math.round(x * 1e6) / 1e6), [5, -3, 2, 1]);
});
t('enemy in zero flow takes no flow damage (still water is safe)', () => {
  for (const kind of Object.keys(ENEMY)) {
    const s = lab(); const e = addEnemy(s, kind, 1200, 600);
    for (let i = 0; i < 600; i++) step(s, {}, P, i % 2 ? ZERO : null);
    assert.equal(s.enemies.length, 1, kind + ' survived'); assert.equal(s.enemies[0].hp, ENEMY[kind].hp, kind + ' full hp');
  }
});
t('enemies seeking the player in still water never hurt each other', () => {
  const s = lab(); placePlayer(s, 800, 450);
  for (let i = 0; i < 12; i++) addEnemy(s, i % 3 ? 'drifter' : 'heavy', 200 + (i % 4) * 400, 100 + Math.floor(i / 4) * 350);
  for (let i = 0; i < 900; i++) step(s, { aimX: 800, aimY: 450 }, P, ZERO);
  for (const e of s.enemies) assert.equal(e.hp, e.maxHp);
});
t('flow below the threshold is safe; above it damages', () => {
  const below = lab(); addEnemy(below, 'drifter', 800, 450);
  const slow = uniformFlow(P.dmgSpeed * 0.9, 0);
  for (let i = 0; i < 20; i++) step(below, {}, P, slow);
  assert.equal(below.enemies[0].hp, 1);
  const above = lab(); addEnemy(above, 'drifter', 400, 450);
  const fast = uniformFlow(P.dmgSpeed * 2.5, 0);
  for (let i = 0; i < 10; i++) step(above, {}, P, fast);
  assert.ok(above.enemies.length === 0 || above.enemies[0].hp < 1, 'damaged');
  const sh = lab(); addEnemy(sh, 'drifter', 800, 450); // strain alone (shearing water)
  for (let i = 0; i < 10; i++) step(sh, {}, P, uniformFlow(0, 0, 0, (P.dmgSpeed * 2.5) / FLOW.shearLen));
  assert.ok(sh.enemies.length === 0 || sh.enemies[0].hp < 1, 'shear damages');
});
t('heavy shrugs off fast water but dies in a whirl eye', () => {
  const s = lab(); addEnemy(s, 'heavy', 800, 450);
  for (let i = 0; i < 30; i++) step(s, {}, P, uniformFlow(0, P.dmgSpeed * 1.5, 0, 0));
  assert.ok(s.enemies[0].hp > ENEMY.heavy.hp * 0.9, 'heavy mostly unhurt by flow: ' + s.enemies[0].hp);
  const w = lab(); addEnemy(w, 'heavy', 800, 450); let kill = null;
  const eye = uniformFlow(0, 0, P.eyeCurl * 3, 0); // pure rotation: curl high, strain zero
  for (let i = 0; i < 240 && !kill; i++) { step(w, {}, P, eye); kill = w.events.find((e) => e.type === 'kill'); }
  assert.ok(kill, 'heavy killed'); assert.equal(kill.cause, 'eye');
  const shear = lab(); addEnemy(shear, 'heavy', 800, 450); // shear layer: curl == strain, no eye
  for (let i = 0; i < 60; i++) step(shear, {}, P, uniformFlow(0, 0, P.eyeCurl * 3, P.eyeCurl * 3));
  assert.ok(shear.enemies.length === 1 && shear.enemies[0].hp > ENEMY.heavy.hp * 0.5, "shear layer is not an eye");
});
t('fast wall impact damages; slow does not', () => {
  const fast = lab(); const e = addEnemy(fast, 'drifter', 30, 450, -900, 0);
  step(fast, {}, P, ZERO); step(fast, {}, P, ZERO);
  assert.ok(fast.enemies.length === 0 || fast.enemies[0].hp < 1, 'fast impact hurts');
  const slow = lab(); addEnemy(slow, 'drifter', 15, 450, -150, 0);
  for (let i = 0; i < 10; i++) step(slow, {}, P, ZERO);
  assert.equal(slow.enemies[0].hp, 1);
});
t('enemy-enemy crash at speed damages both', () => {
  const s = lab(); addEnemy(s, 'drifter', 780, 450, 700, 0); addEnemy(s, 'drifter', 820, 450, -700, 0);
  let crash = false;
  for (let i = 0; i < 4; i++) { step(s, {}, P, ZERO); if (s.events.some((e) => e.type === 'hurt' || e.type === 'kill')) crash = true; }
  assert.ok(crash, 'crash event');
  assert.ok(s.enemies.length < 2 || (s.enemies[0].hp < 1 && s.enemies[1].hp < 1));
});
t('contact costs one hull pip, then invulnerability; dashing through is safe; hull 0 ends the run', () => {
  const s = lab(); placePlayer(s, 800, 450);
  addEnemy(s, 'heavy', 805, 450);
  step(s, {}, P, ZERO);
  assert.equal(s.player.hull, GAME.hull - 1); assert.ok(s.player.invuln > 0);
  for (let i = 0; i < secondsToTicks(GAME.invuln) - 2; i++) { s.enemies[0].x = s.player.x; s.enemies[0].y = s.player.y; step(s, {}, P, ZERO); }
  assert.equal(s.player.hull, GAME.hull - 1, 'invulnerable for ' + GAME.invuln + ' s');
  for (let i = 0; i < 4; i++) { s.enemies[0].x = s.player.x; s.enemies[0].y = s.player.y; step(s, {}, P, ZERO); }
  assert.equal(s.player.hull, GAME.hull - 2, 'hit again after invulnerability');
  const d = lab(); placePlayer(d, 400, 450); addEnemy(d, 'heavy', 600, 450);
  for (let i = 0; i < 10; i++) step(d, { dash: true, dashDir: { x: 1, y: 0 } }, P, ZERO);
  assert.equal(d.player.hull, GAME.hull, 'dash passes through');
  const o = lab(); placePlayer(o, 800, 450); o.player.hull = 1; addEnemy(o, 'drifter', 800, 455);
  step(o, {}, P, ZERO); assert.equal(o.phase, 'over'); assert.ok(o.events.some((e) => e.type === 'over'));
  assert.equal(canDash(o), false);
});
t('the player never hurts enemies directly', () => {
  const s = lab(); placePlayer(s, 400, 450); addEnemy(s, 'drifter', 440, 450);
  for (let i = 0; i < 12; i++) step(s, { dash: true, dashDir: { x: 1, y: 0 } }, P, ZERO);
  assert.equal(s.enemies[0].hp, 1);
});
t('waves progress: wave n+1 starts after wave n is cleared', () => {
  const s = createGame(5); const starts = [];
  for (let i = 0; i < 3000; i++) {
    step(s, { aimX: 800, aimY: 450 }, P, ZERO);
    for (const ev of s.events) if (ev.type === 'waveStart') starts.push([ev.n, s.wavesCleared]);
    if (s.wave.n >= 1 && !s.wave.between && s.wave.queue.length === 0 && s.enemies.every((e) => e.warn === 0)) for (const e of s.enemies) e.hp = -1; // cheat-kill
    s.player.invuln = 99; // keep the run alive
    if (starts.length >= 3) break;
  }
  assert.deepEqual(starts, [[1, 0], [2, 1], [3, 2]]);
  assert.deepEqual(waveComposition(1), ['drifter', 'drifter', 'drifter', 'drifter']);
  assert.ok(waveComposition(2).includes('heavy') && waveComposition(3).includes('splitter'));
});
t('calm pressure: still water brings enemies sooner than churning water', () => {
  const firstSpawnTick = (flow) => { const s = createGame(5); for (let i = 0; i < 2000; i++) { step(s, {}, P, flow); if (s.enemies.length >= 3) return s.tick; } return Infinity; };
  const calm = firstSpawnTick(ZERO), rough = firstSpawnTick(uniformFlow(FLOW.calmHigh * 1.5, 0)); // below damage threshold
  assert.ok(calm < rough, `calm ${calm} < rough ${rough}`);
  const noPressure = (() => { const s = createGame(5); const q = { ...P, calmPressure: 0 }; for (let i = 0; i < 2000; i++) { step(s, {}, q, ZERO); if (s.enemies.length >= 3) return s.tick; } })();
  assert.ok(calm < noPressure, 'pressure parameter speeds spawns');
});
t('kills score with a chain multiplier and splitters split', () => {
  const s = lab(); addEnemy(s, 'splitter', 800, 450); addEnemy(s, 'drifter', 300, 450);
  for (const e of s.enemies) e.hp = 0.001;
  step(s, {}, P, uniformFlow(0, P.dmgSpeed * 3, 0, 0));
  const kills = s.events.filter((e) => e.type === 'kill');
  assert.equal(kills.length, 2); assert.equal(kills[1].chain, 2);
  assert.equal(s.score, ENEMY.splitter.score + ENEMY.drifter.score * 2);
  assert.equal(s.enemies.filter((e) => e.kind === 'drifter').length, 2, 'two halves');
});
t('engine deterministic given a recorded flow sequence', () => {
  const flows = []; // recorded-flow stand-in: a moving vortex plus noise, fixed
  for (let k = 0; k < 40; k++) {
    const d = new Float32Array(FW * FH * 4); let r = k * 7919 + 1;
    for (let j = 0; j < FH; j++) for (let i = 0; i < FW; i++) {
      r = (r * 1103515245 + 12345) & 0x7fffffff;
      const cx = 20 + k, dx = i - cx, dy = j - 18, q = Math.exp(-(dx * dx + dy * dy) / 40);
      d.set([-dy * 60 * q + (r % 100), dx * 60 * q, 12 * q, (r % 7)], (j * FW + i) * 4);
    }
    flows.push({ w: FW, h: FH, data: d });
  }
  const play = () => { const s = createGame(11); const log = [];
    for (let i = 0; i < 2400; i++) { step(s, { aimX: 800 + 500 * Math.sin(i * 0.01), aimY: 450, dash: i % 41 === 0 }, P, flows[Math.floor(i / 60) % 40]); log.push(s.events.length); }
    return JSON.stringify([s, log]); };
  const a = play(); assert.equal(a, play()); assert.ok(JSON.parse(a)[0].tick === 2400);
});
// ---- Milestone 3 engine tests: rocks, ribbon, anchor, boss, draft and upgrades, determinism
const rockLab = (rocks = [{ x: 800, y: 450, r: 60 }]) => { const s = lab(); s.rocks = rocks.map((k) => ({ ...k })); return s; };
t('rocks: seeded per run, 3-4 of them, clear of the centre, edges and each other; sandbox has none', () => {
  assert.deepEqual(makeRocks(1), makeRocks(1)); assert.notDeepEqual(makeRocks(1), makeRocks(2));
  for (let seed = 1; seed <= 200; seed++) {
    const R = makeRocks(seed);
    assert.ok(R.length >= M3.rocksMin && R.length <= M3.rocksMax, 'count ' + R.length + ' seed ' + seed);
    for (const k of R) {
      assert.ok(k.x - k.r > 40 && k.x + k.r < ARENA.w - 40 && k.y - k.r > 40 && k.y + k.r < ARENA.h - 40, 'edge clear');
      assert.ok(Math.hypot(k.x - 800, k.y - 450) > k.r + 150, 'centre clear');
      for (const o of R) if (o !== k) assert.ok(Math.hypot(o.x - k.x, o.y - k.y) >= o.r + k.r + M3.rockGap, 'gap');
    }
  }
  assert.deepEqual(createGame(4).rocks, makeRocks(4)); assert.equal(createGame(4, { sandbox: true }).rocks.length, 0);
});
t('the player cannot pass through a rock, drifting or dashing', () => {
  const s = rockLab(); placePlayer(s, 600, 452); const q = { ...P, dashCooldown: 0 };
  for (let i = 0; i < 240; i++) {
    step(s, { aimX: 1000, aimY: 450, dash: i % 12 === 0, dashDir: { x: 1, y: 0 } }, q, ZERO);
    assert.ok(Math.hypot(s.player.x - 800, s.player.y - 450) >= 60 + 8 - 1e-6, 'inside rock at tick ' + i);
  }
  assert.ok(s.player.dashCount >= 10);
});
t('a fast crash into a rock hurts (cause rock); a slow one does not', () => {
  const f = rockLab(); addEnemy(f, 'drifter', 728, 450, 900, 0); let cause = '';
  for (let i = 0; i < 3; i++) { step(f, {}, P, ZERO); for (const e of f.events) if (e.type === 'kill') cause = e.cause; }
  assert.ok(f.enemies.length === 0 || f.enemies[0].hp < 1, 'hurt'); if (cause) assert.equal(cause, 'rock');
  const sl = rockLab(); addEnemy(sl, 'drifter', 728, 450, 150, 0);
  for (let i = 0; i < 20; i++) step(sl, {}, P, ZERO);
  assert.equal(sl.enemies[0].hp, 1); assert.ok(Math.hypot(sl.enemies[0].x - 800, sl.enemies[0].y - 450) >= 70 - 1e-6, 'pushed out');
});
t('still water is safe for every type, new ones and the boss included, next to rocks', () => {
  for (const kind of Object.keys(ENEMY)) {
    const s = rockLab([{ x: 600, y: 400, r: 70 }, { x: 1000, y: 300, r: 50 }]); addEnemy(s, kind, 1200, 600); addEnemy(s, kind, 800, 700);
    for (let i = 0; i < 600; i++) step(s, { aimX: 100, aimY: 100 }, P, i % 2 ? ZERO : null);
    assert.equal(s.enemies.length, 2, kind); for (const e of s.enemies) assert.equal(e.hp, ENEMY[kind].hp, kind + ' full hp');
  }
});
t('ribbon: fast water and a pure whirl eye do not hurt it; shear does', () => {
  const f = lab(); addEnemy(f, 'ribbon', 700, 450); for (let i = 0; i < 12; i++) step(f, {}, P, uniformFlow(P.dmgSpeed * 2.5, 0));
  assert.equal(f.enemies[0].hp, ENEMY.ribbon.hp, 'fast water');
  const w = lab(); addEnemy(w, 'ribbon', 800, 450); for (let i = 0; i < 240; i++) step(w, {}, P, uniformFlow(0, 0, P.eyeCurl * 3, 0));
  assert.equal(w.enemies[0].hp, ENEMY.ribbon.hp, 'eye');
  const sh = lab(); addEnemy(sh, 'ribbon', 800, 450); let kill = null;
  for (let i = 0; i < 60 && !kill; i++) { step(sh, {}, P, uniformFlow(0, 0, 0, (P.dmgSpeed * 2.5) / FLOW.shearLen)); kill = sh.events.find((e) => e.type === 'kill'); }
  assert.ok(kill, 'shear kills'); assert.equal(kill.cause, 'shear');
});
t('anchor: grips in slow water (immune), fast water tears it loose, a wall then kills it, calm re-anchors', () => {
  const s = lab(); const a = addEnemy(s, 'anchor', 800, 450); const q = { ...P, seek: 0 };
  for (let i = 0; i < 60; i++) step(s, {}, q, uniformFlow(M3.unmoorSpeed * 0.9, 0, P.eyeCurl * 3, 0));
  assert.ok(a.anchored && a.x === 800 && a.y === 450 && a.hp === ENEMY.anchor.hp, 'held, unhurt');
  const strong = uniformFlow(M3.unmoorSpeed * 1.5, 0); let unmoor = false;
  for (let i = 0; i < M3.unmoorTicks + 1; i++) { step(s, {}, q, strong); if (s.events.some((e) => e.type === 'unmoor')) unmoor = true; }
  assert.ok(unmoor && !a.anchored, 'torn loose'); assert.equal(a.hp, ENEMY.anchor.hp, 'fast water alone does not hurt it');
  let kill = null; for (let i = 0; i < 240 && !kill; i++) { step(s, {}, q, strong); kill = s.events.find((e) => e.type === 'kill'); }
  assert.ok(kill && kill.cause === 'wall', 'smashed into the wall: ' + JSON.stringify(kill));
  const r = lab(); const b = addEnemy(r, 'anchor', 800, 450); b.anchored = false; b.loose = secondsToTicks(M3.looseTime);
  for (let i = 0; i < secondsToTicks(M3.looseTime) + 1; i++) step(r, {}, q, ZERO);
  assert.ok(b.anchored, 're-anchored in calm water');
  const rk = rockLab(); const c = addEnemy(rk, 'anchor', 700, 450); c.anchored = false; c.loose = 60; let rkill = null; // a rock works too
  for (let i = 0; i < 60 && !rkill; i++) { step(rk, {}, q, uniformFlow(M3.unmoorSpeed * 1.5, 0)); rkill = rk.events.find((e) => e.type === 'kill'); }
  assert.ok(rkill && rkill.cause === 'rock', 'rock kill');
});
t('boss: every fifth wave; flow, eye, walls and crashes do nothing; four fast rock crashes kill it', () => {
  assert.ok(isBossWave(5) && isBossWave(10) && !isBossWave(4) && !isBossWave(6));
  assert.equal(waveComposition(5)[0], 'boss'); assert.equal(waveComposition(5).filter((k) => k === 'boss').length, 1);
  assert.ok(!waveComposition(4).includes('boss'));
  const s = lab(); const b = addEnemy(s, 'boss', 800, 450);
  for (let i = 0; i < 60; i++) step(s, {}, P, uniformFlow(0, 0, P.eyeCurl * 4, 0));
  for (let i = 0; i < 20; i++) step(s, {}, P, uniformFlow(0, 0, 0, P.dmgSpeed * 3 / FLOW.shearLen));
  b.x = 60; b.vx = -900; b.vy = 0; for (let i = 0; i < 4; i++) step(s, {}, P, ZERO);
  b.x = 800; b.y = 450; addEnemy(s, 'heavy', 870, 450, -900, 0); b.vx = 600; for (let i = 0; i < 4; i++) step(s, {}, P, ZERO);
  assert.equal(b.hp, ENEMY.boss.hp, 'no damage from flow, eye, wall, crash');
  const r = rockLab(); const B = addEnemy(r, 'boss', 600, 450); let plates = 0, kill = null;
  for (let k = 0; k < 4; k++) {
    B.x = 800 - 60 - 46 - 4; B.y = 450; B.vx = 400; B.vy = 0;
    for (let i = 0; i < 3; i++) { step(r, {}, P, ZERO); plates += r.events.filter((e) => e.type === 'plate').length; kill = kill || r.events.find((e) => e.type === 'kill'); }
    for (let i = 0; i < secondsToTicks(M3.bossImmune); i++) step(r, {}, P, ZERO);
  }
  assert.equal(plates, 4); assert.ok(kill && kill.kind === 'boss' && kill.cause === 'rock', 'boss killed by rock');
  const slow = rockLab(); const S = addEnemy(slow, 'boss', 690, 450, M3.bossRockSpeed * 0.8, 0);
  for (let i = 0; i < 10; i++) step(slow, {}, P, ZERO); assert.equal(S.hp, ENEMY.boss.hp, 'slow rock crash does nothing');
});
const clearWaves = (seed, upto, onDraft) => { // play with cheat-kills until wave `upto` starts
  const s = createGame(seed); const starts = []; const drafts = [];
  for (let i = 0; i < 20000 && s.wave.n < upto; i++) {
    let inp = { aimX: 800, aimY: 450 };
    if (s.draft && onDraft) { const k = onDraft(s); if (k != null) inp.pick = k; }
    step(s, inp, P, ZERO);
    for (const ev of s.events) { if (ev.type === 'waveStart') starts.push(ev); if (ev.type === 'draft') drafts.push(ev.options); }
    if (!s.wave.between && s.wave.queue.length === 0 && s.enemies.every((e) => e.warn === 0)) for (const e of s.enemies) e.hp = -1;
    s.player.invuln = 99;
  }
  return { s, starts, drafts };
};
t('wave 5 is a boss wave and the boss arrives first, with a long warning', () => {
  const { s, starts } = clearWaves(5, 5);
  const w5 = starts.find((e) => e.n === 5); assert.ok(w5 && w5.boss === true); assert.ok(starts.filter((e) => e.n < 5).every((e) => !e.boss));
  for (let i = 0; i < 30 && !s.enemies.length; i++) step(s, {}, P, ZERO);
  assert.equal(s.enemies[0].kind, 'boss'); assert.ok(s.enemies[0].warn > secondsToTicks(GAME.warn));
});
t('draft: three distinct upgrades after each clear, same for the same seed; picking applies one; never blocks', () => {
  const a = clearWaves(8, 3), b = clearWaves(8, 3);
  assert.equal(a.drafts.length, 2); assert.deepEqual(a.drafts, b.drafts);
  for (const d of a.drafts) { assert.equal(d.length, 3); assert.equal(new Set(d).size, 3); for (const k of d) assert.ok(UPGRADES.some((u) => u.key === k)); }
  assert.ok(a.s.draft && a.s.wave.n === 3, 'unpicked offers stay open and waves keep coming');
  const c = clearWaves(8, 3, () => 1);
  assert.deepEqual(c.s.picks, [a.drafts[0][1], a.drafts[1][1]]); assert.equal(c.s.draft, null);
  assert.notDeepEqual(clearWaves(9, 2).drafts, clearWaves(8, 2).drafts.concat([])) ; // different seed, (almost surely) different offer
});
t('upgrade effects: wider wake, stronger vortex, shorter cooldown, a hull pip, gentler calm pressure', () => {
  const s = lab(); applyUpgrade(s, 'wake'); applyUpgrade(s, 'vortex'); applyUpgrade(s, 'cooldown');
  step(s, { dash: true, dashDir: { x: 1, y: 0 } }, P, ZERO);
  assert.ok(Math.abs(s.wake[0].radius - SIM.wakeRadius * 1.25) < 1e-9); assert.ok(Math.abs(s.wake[0].vortexMul - 1.25) < 1e-9);
  for (let i = 1; i < dashTicks; i++) step(s, {}, P, ZERO);
  assert.equal(s.player.cooldownTicks, secondsToTicks(P.dashCooldown * 0.8)); assert.ok(s.player.cooldownTicks < cdTicks);
  const base = lab(); step(base, { dash: true, dashDir: { x: 1, y: 0 } }, P, ZERO); assert.equal(base.wake[0].radius, SIM.wakeRadius); assert.equal(base.wake[0].vortexMul, 1);
  const h = lab(); h.player.hull = 2; applyUpgrade(h, 'hull'); assert.equal(h.player.maxHull, GAME.hull + 1); assert.equal(h.player.hull, 3);
  for (let i = 0; i < 10; i++) applyUpgrade(h, 'hull'); assert.equal(h.player.maxHull, M3.maxHull);
  const c = lab(); c.calm = 1; const r0 = pressureRate(c, P); applyUpgrade(c, 'calm'); assert.ok(pressureRate(c, P) < r0);
});
t('engine deterministic with rocks, new types, a boss and picks under a recorded flow sequence', () => {
  const flows = [];
  for (let k = 0; k < 40; k++) {
    const d = new Float32Array(FW * FH * 4); let r = k * 104729 + 3;
    for (let j = 0; j < FH; j++) for (let i = 0; i < FW; i++) {
      r = (r * 1103515245 + 12345) & 0x7fffffff;
      const cx = 12 + k, dx = i - cx, dy = j - 14, q = Math.exp(-(dx * dx + dy * dy) / 50);
      d.set([-dy * 90 * q + (r % 300), dx * 90 * q, 15 * q, (r % 13)], (j * FW + i) * 4);
    }
    flows.push({ w: FW, h: FH, data: d });
  }
  const play = () => { const s = createGame(12); const log = [];
    for (let i = 0; i < 2400; i++) {
      if (i === 100) { addEnemy(s, 'ribbon', 300, 300); addEnemy(s, 'anchor', 1300, 600); addEnemy(s, 'boss', 1200, 200); }
      step(s, { aimX: 800 + 500 * Math.sin(i * 0.01), aimY: 450, dash: i % 41 === 0, pick: s.draft && i % 7 === 0 ? i % 3 : undefined }, P, flows[Math.floor(i / 60) % 40]);
      s.player.invuln = 99; log.push(s.events.map((e) => e.type).join());
    }
    return JSON.stringify([s, log]); };
  const a = play(); assert.equal(a, play()); assert.ok(JSON.parse(a)[0].rocks.length >= 3);
});
process.exit(fails ? 1 : 0);
