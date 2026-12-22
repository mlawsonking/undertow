// Milestone 4 browser checks (Playwright Chromium, local static server). Writes test/m4-results.json
// and, unless --no-shots, screenshots at 1920x1080 (DSF 1) into shots/: arena2, boss2, pause,
// settings, panel-frametimes. --shots-only skips the checks.
// Headless Chromium uses SwiftShader (software GL): frame times here mean nothing. The frame-time
// readout is checked for being present and populated, never for its values.
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, normalize } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { GAME_TITLE } from '../src/config.js';
const untitled = (t) => String(t).split(GAME_TITLE).join('<title>'); // results files must not hold the title literal (smoke test)

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = !process.argv.includes('--no-shots');
const ONLY_SHOTS = process.argv.includes('--shots-only');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const server = http.createServer(async (req, res) => {
  try {
    let p = normalize(decodeURIComponent(req.url.split('?')[0])); if (p.endsWith('/')) p += 'index.html';
    const f = join(root, p); if (!f.startsWith(root)) throw 0;
    res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }); res.end(await readFile(f));
  } catch { res.writeHead(404); res.end('nf'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const results = {}; let errors = 0, pageErrors = 0, warnings = 0; const errLog = [];
const rec = (k, pass, data) => { results[k] = { pass, ...data }; console.log(k, pass, JSON.stringify(data).slice(0, 500)); };
const browser = await chromium.launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(w, h, opts = {}) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(opts.context || {}) });
  const page = await c.newPage();
  page.on('console', (m) => { if (m.type() === 'error') { errors++; errLog.push(m.text()); } else if (m.type() === 'warning') warnings++; });
  page.on('pageerror', (e) => { pageErrors++; errLog.push('pageerror: ' + e.message); });
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(url); await page.waitForFunction(() => window.__game);
  if (!(await page.evaluate(() => window.__game.ok))) throw new Error('sim did not start: ' + await page.evaluate(() => window.__game.reason));
  if (!opts.live) await page.evaluate(() => window.__game.pause(true));
  return { page, context: c };
}
const G = (pg, fn, ...a) => pg.evaluate(([f, a]) => { const r = window.__game[f](...a); return r === undefined ? null : r; }, [fn, a]);
// a gamepad stand-in: navigator.getGamepads returns window.__pad
const PAD_SHIM = () => { window.__pad = null; navigator.getGamepads = () => [window.__pad]; };

try {
  await mkdir(join(root, 'shots'), { recursive: true });
  if (!ONLY_SHOTS) {
  const { page } = await open(960, 540, { init: PAD_SHIM });
  const q0 = await G(page, 'quality');
  rec('renderer', null, { renderer: q0.renderer, software: q0.software, note: q0.software ? 'software GL (SwiftShader): frame times mean nothing here' : 'hardware GL' });

  // a. the cross-current in the readback flow grid, no input. In the race band (|y - y0| <= core) the
  // mean downstream speed at each sampled column, both ends included, is above 60% of the nominal
  // current; the banks are slower than half of it; the Basin is still water in a control run.
  const cross = await page.evaluate(() => {
    const g = window.__game; g.resetParams(); g.reset(3, 'race'); g.step(1); g.setSandbox(true); g.setHull(999);
    for (const e of g.state.enemies) e.hp = -1; g.step(1);
    g.step(178);
    const cur = g.state.current, R = g.rocks();
    const clear = (x, y) => R.every((k) => Math.hypot(k.x - x, k.y - y) > k.r + 30);
    const cols = [12, 200, 400, 600, 800, 1000, 1200, 1400, 1588].map((x) => {
      let s = 0, n = 0, vy = 0;
      for (let y = cur.y0 - cur.core; y <= cur.y0 + cur.core; y += 25) if (clear(x, y)) { const v = g.sampleAt(x, y); s += v[0]; vy = Math.max(vy, Math.abs(v[1])); n++; }
      return { x, meanVx: n ? s / n : null, points: n, maxAbsVy: vy };
    });
    let bs = 0, bn = 0;
    for (let x = 12; x <= 1588; x += 50) for (const y of [40, 80, 120, 780, 820, 860]) if (clear(x, y)) { bs += g.sampleAt(x, y)[0]; bn++; }
    const fs = g.flowStats();
    const race = { nominal: cur.u, cols, bankMeanVx: bs / bn, bankPoints: bn, stir: fs.stir, calm: fs.calm, maxStress: fs.maxStress };
    g.reset(3, 'basin'); g.step(1); g.setSandbox(true); for (const e of g.state.enemies) e.hp = -1; g.step(179);
    let bmax = 0; for (let x = 12; x <= 1588; x += 50) for (let y = 12; y <= 888; y += 50) { const v = g.sampleAt(x, y); bmax = Math.max(bmax, Math.hypot(v[0], v[1])); }
    return { race, basinMaxSpeed: bmax };
  });
  const cMin = Math.min(...cross.race.cols.map((c) => c.meanVx)), cMean = cross.race.cols.reduce((a, c) => a + c.meanVx, 0) / cross.race.cols.length;
  rec('a_cross_current_in_flow_grid', cMin > 0.6 * cross.race.nominal && cross.race.bankMeanVx < 0.5 * cMean && cross.basinMaxSpeed < 1,
    { criteria: 'every column mean > 0.6 x nominal (both ends through the grates), bank mean < 0.5 x race mean, Basin control max < 1 unit/s', minColumnMeanVx: cMin, raceMeanVx: cMean, ...cross });

  // a2. the bare current is safe: waves spawning, no dashing, 600 ticks, no enemy is hurt
  const bare = await page.evaluate(() => {
    const g = window.__game; g.resetParams(); g.reset(4, 'race'); g.step(1); g.setHull(999);
    let hurt = 0, kills = 0, maxSeen = 0, maxStress = 0, maxEye = 0;
    for (let i = 0; i < 600; i++) {
      g.step(1); const f = g.flowStats(); maxStress = Math.max(maxStress, f.maxStress); maxEye = Math.max(maxEye, f.maxEye);
      for (const e of g.state.events) { if (e.type === 'hurt') hurt++; if (e.type === 'kill') kills++; }
      maxSeen = Math.max(maxSeen, g.enemies().filter((e) => e.active).length);
    }
    return { ticks: 600, maxActiveSeen: maxSeen, hurtEvents: hurt, kills, maxStress, maxEye, dmgSpeed: g.params.dmgSpeed, eyeCurl: g.params.eyeCurl, calm: g.flowStats().calm };
  });
  rec('a2_bare_current_safe', bare.maxActiveSeen >= 3 && bare.hurtEvents === 0 && bare.kills === 0 && bare.maxStress < bare.dmgSpeed && bare.maxEye < bare.eyeCurl,
    { criteria: 'no hurt events or kills, and the peak water stress anywhere stays under the damage threshold and the peak eye under the eye threshold', ...bare });

  // b. 1,800 frames in the Millrace: rocks, the Holdfast and the other types, a bot dashing at them
  await page.evaluate(() => {
    const g = window.__game; g.resetParams(); g.reset(9, 'race'); g.step(1); g.setSandbox(true); g.setHull(999);
    for (const e of g.state.enemies) e.hp = -1;
    const kinds = ['holdfast', 'ribbon', 'anchor', 'drifter', 'heavy', 'splitter', 'ribbon', 'anchor', 'drifter'];
    kinds.forEach((k, i) => g.spawnEnemy(k, 350 + (i % 5) * 230, 280 + Math.floor(i / 5) * 340));
    window.__m4 = { kills: {}, unmoor: 0, hurt: 0, holdHurt: 0, respawns: 0 };
  });
  let fight = null;
  for (let chunk = 0; chunk < 18; chunk++) {
    fight = await page.evaluate((chunk) => {
      const g = window.__game, L = window.__m4;
      for (let i = 0; i < 100; i++) {
        const t = chunk * 100 + i;
        if (t % 30 === 0) {
          const en = g.enemies().filter((e) => e.active); const p = g.state.player;
          if (en.length < 4) { for (const k of ['ribbon', 'anchor', 'drifter']) g.spawnEnemy(k, 200 + (t * 37) % 1200, 150 + (t * 53) % 600); L.respawns++; }
          let tx = 800, ty = 450; if (en.length) { const e = en[(t / 30) % en.length | 0]; tx = e.x; ty = e.y; }
          const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy) || 1, a = (t / 30) % 2 ? 0.45 : -0.45;
          g.aim(tx, ty);
          if (l > 50) g.dash(p.x, p.y, (dx * Math.cos(a) - dy * Math.sin(a)) / l, (dx * Math.sin(a) + dy * Math.cos(a)) / l);
        }
        g.step(1);
        for (const e of g.state.events) {
          if (e.type === 'kill') L.kills[e.kind + ':' + e.cause] = (L.kills[e.kind + ':' + e.cause] || 0) + 1;
          if (e.type === 'unmoor') L.unmoor++; if (e.type === 'hurt') { L.hurt++; if (e.kind === 'holdfast') L.holdHurt++; }
        }
      }
      return { ...L, enemies: g.enemies().length, kinds: [...new Set(g.enemies().map((e) => e.kind))] };
    }, chunk);
  }
  const glErr = await G(page, 'glErrors');
  rec('b_gl_errors_1800_frames_millrace', glErr === 0, { glErrors: glErr, frames: 1800, arena: await page.evaluate(() => window.__game.arena), fight });

  // c. the Holdfast: dashes upstream past it kill it (cause upstream); the same number of dashes
  // downstream through it (which also drive it into the downstream grate) leave it at full health.
  const holdRun = (dir, maxDashes) => page.evaluate(([dir, maxDashes]) => {
    const g = window.__game; g.resetParams(); g.reset(6, 'race'); g.step(1); g.setSandbox(true); g.setHull(999);
    for (const e of g.state.enemies) e.hp = -1; g.step(1);
    const id = g.spawnEnemy('holdfast', 800, 450);
    const out = { dir, dashes: 0, killed: false, cause: null, hurtEvents: 0, minHp: 4, grateHits: 0, maxX: 0, ticks: 0 };
    for (let d = 0; d < maxDashes && !out.killed; d++) {
      const b = g.enemies().find((e) => e.id === id); if (!b) break;
      const side = d % 2 ? 1 : -1;
      // upstream: start downstream of it and dash through it against the current;
      // downstream: start a little upstream of it and dash through it with the current
      const sx = dir < 0 ? b.x + 230 : b.x - 120, sy = b.y + side * 20;
      if (g.dash(Math.min(1590, Math.max(10, sx)), sy, dir, 0, side)) out.dashes++; else out.refused = (out.refused || 0) + 1;
      for (let i = 0; i < 40; i++) {
        g.step(1); out.ticks++;
        for (const e of g.state.events) {
          if (e.type === 'hurt' && e.id === id) out.hurtEvents++;
          if (e.type === 'kill' && e.id === id) { out.killed = true; out.cause = e.cause; }
        }
        const h = g.enemies().find((e) => e.id === id);
        if (h) { out.minHp = Math.min(out.minHp, h.hp); out.maxX = Math.max(out.maxX, h.x); if (h.x >= 1600 - 44 - 0.5) out.grateHits++; }
        if (out.killed) break;
      }
    }
    return out;
  }, [dir, maxDashes]);
  const up = await holdRun(-1, 60);
  const down = await holdRun(1, up.dashes);
  rec('c_holdfast_weakness', up.killed && up.cause === 'upstream' && down.dashes === up.dashes && !down.killed && down.hurtEvents === 0 && down.minHp === 4,
    { criteria: 'upstream dashes kill it (cause upstream); the same number of downstream dashes: no hurt events, full hp', upstream: up, downstream: down });

  // d. pause freezes the engine in the live loop: Esc, P and gamepad Start
  await G(page, 'reset', 5, 'race'); await G(page, 'step', 1); await G(page, 'setHull', 999); await G(page, 'pause', false);
  await sleep(800);
  const snap = () => page.evaluate(() => ({ tick: window.__game.liveTick, dye: window.__game.dyeHash(), menu: window.__game.menu, visible: !document.getElementById('pause').hidden }));
  const pz = {};
  pz.running0 = await snap(); await sleep(600); pz.running1 = await snap();
  await page.keyboard.press('Escape'); await sleep(200);
  pz.escA = await snap(); await sleep(1500); pz.escB = await snap();
  await page.keyboard.press('Escape'); await sleep(900); pz.resumed = await snap();
  await page.keyboard.press('p'); await sleep(200); pz.pA = await snap(); await sleep(1000); pz.pB = await snap();
  await page.keyboard.press('p'); await sleep(900); pz.pResumed = await snap();
  const startBtn = async () => { await page.evaluate(() => { window.__pad = { connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: i === 9, value: i === 9 ? 1 : 0 })) }; });
    await sleep(350); await page.evaluate(() => { window.__pad = { connected: true, axes: [0, 0], buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })) }; }); await sleep(250); };
  await startBtn(); pz.padA = await snap(); await sleep(1000); pz.padB = await snap();
  await startBtn(); await sleep(700); pz.padResumed = await snap();
  await page.evaluate(() => { window.__pad = null; }); await sleep(300);
  await G(page, 'closeMenus'); // the pad in use going away pauses the run; go on without it
  await G(page, 'pause', true);
  const frozen = (a, b) => a.menu === 'pause' && a.visible && b.tick === a.tick && b.dye === a.dye;
  rec('d_pause_freezes_engine', pz.running1.tick > pz.running0.tick && frozen(pz.escA, pz.escB) && pz.resumed.menu === null && pz.resumed.tick > pz.escB.tick &&
      frozen(pz.pA, pz.pB) && pz.pResumed.tick > pz.pB.tick && frozen(pz.padA, pz.padB) && pz.padResumed.menu === null && pz.padResumed.tick > pz.padB.tick, pz);

  // f. pinned quality holds (settings card): pinned to 2, injected 40 ms then 8 ms frame times leave it
  // at 2 (live loop and synchronous feed); back to automatic, the same injection steps it.
  await G(page, 'setQuality', 0);
  await page.keyboard.press('Escape'); await sleep(100); // pause menu
  await page.click('#pause [data-act=settings]'); await page.selectOption('#sQ', '2');
  const pinnedNow = await G(page, 'quality');
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await sleep(100);
  await G(page, 'pause', false); await G(page, 'injectFrameTime', 40);
  let t0 = Date.now(); await sleep(30000);
  const liveHigh = { level: (await G(page, 'quality')).level, seconds: (Date.now() - t0) / 1000 };
  await G(page, 'injectFrameTime', 8); t0 = Date.now(); await sleep(20000);
  const liveLow = { level: (await G(page, 'quality')).level, seconds: (Date.now() - t0) / 1000 };
  await G(page, 'injectFrameTime', null); await G(page, 'pause', true);
  const syncPinned = await page.evaluate(() => { const g = window.__game; const a = g.feedFrameTimes(45, 600); const b = g.feedFrameTimes(8, 2400); return [a, b]; });
  await G(page, 'openSettings', 'title'); await page.selectOption('#sQ', 'auto'); await G(page, 'closeMenus');
  const autoSteps = await page.evaluate(() => { const g = window.__game; const l0 = g.quality().level; const a = g.feedFrameTimes(45, 120); const b = g.feedFrameTimes(45, 120); return { from: l0, after1: a, after2: b }; });
  await page.evaluate(() => { const g = window.__game; for (let i = 0; i < 80 && g.quality().level > 0; i++) g.feedFrameTimes(8, 120); });
  rec('f_pinned_quality_holds', pinnedNow.level === 2 && pinnedNow.pinned && liveHigh.level === 2 && liveLow.level === 2 && syncPinned[0] === 2 && syncPinned[1] === 2 && autoSteps.after2 > autoSteps.from,
    { note: 'injected frame times (SwiftShader frame times mean nothing)', pinnedNow: { level: pinnedNow.level, setting: pinnedNow.setting }, liveHigh40ms: liveHigh, liveLow8ms: liveLow, syncFeedPinned: syncPinned, autoSameInjection: autoSteps });

  // g. T panel: per-level median and p95, and "copy numbers" (clipboard granted)
  await G(page, 'pause', false); await page.keyboard.press('t'); await sleep(8000);
  const panelInfo = await page.evaluate(() => ({ rows: [...document.querySelectorAll('#panel .ft tr')].map((r) => r.innerText.replace(/\s+/g, ' ')), stats: window.__game.frameTimes(), level: window.__game.quality().level }));
  await page.keyboard.press('t'); await G(page, 'pause', true);
  const cur = panelInfo.stats.find((r) => r.level === panelInfo.level);
  rec('g_panel_frame_times', panelInfo.rows.length === 7 && cur.frames > 10 && cur.medianMs > 0 && cur.p95Ms >= cur.medianMs, { ...panelInfo, note: 'values are SwiftShader frame times: present, not meaningful' });
  }

  // e + g (clipboard). Separate contexts: persistence across a reload, blocked storage, clipboard granted and blocked.
  if (!ONLY_SHOTS) {
    // e1. settings persist across a reload (changed through the UI)
    const { page: sp, context: sc } = await open(1280, 720);
    await sp.keyboard.press('Escape'); await sp.waitForSelector('#settings:not([hidden])');
    await sp.$eval('#sVol', (el) => { el.value = '35'; el.dispatchEvent(new Event('input')); });
    await sp.selectOption('#sQ', '3'); await sp.click('#sRed');
    await sp.keyboard.press('Escape'); await sp.keyboard.press('ArrowRight');
    const before = await sp.evaluate(() => window.__game.settings());
    await sp.reload(); await sp.waitForFunction(() => window.__game);
    const after = await sp.evaluate(() => { const g = window.__game; g.openSettings('title');
      const r = { settings: g.settings(), level: g.quality().level, selected: g.selectedArena, selBtn: document.querySelector('.arena.sel')?.dataset.id,
        ui: { vol: document.getElementById('sVol').value, q: document.getElementById('sQ').value, reduced: document.getElementById('sRed').checked } };
      g.closeMenus(); return r; });
    // the chosen arena is the one a click on the title starts
    await sp.mouse.click(640, 200); await sleep(200);
    const startedIn = await sp.evaluate(() => ({ mode: window.__game.mode, arena: window.__game.arena }));
    await sc.close();
    const want = { volume: 0.35, quality: 3, reduced: true, arena: 'race' };
    const same = ['volume', 'quality', 'reduced', 'arena'].every((k) => after.settings[k] === want[k] && before[k] === want[k]);
    // e2. blocked storage: the page starts, the card works for the session, the game runs, nothing logs an error
    const e0 = [errors, pageErrors];
    const { page: bp, context: bc } = await open(960, 540, { init: () => { Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('storage blocked', 'SecurityError'); } }); } });
    const blocked = await bp.evaluate(() => {
      const g = window.__game; g.openSettings('title');
      const el = document.getElementById('sVol'); el.value = '20'; el.dispatchEvent(new Event('input'));
      const sq = document.getElementById('sQ'); sq.value = '1'; sq.dispatchEvent(new Event('change'));
      const r = { settings: g.settings(), level: g.quality().level, note: document.getElementById('sNote').textContent };
      g.closeMenus(); g.reset(2, 'race'); g.step(120); g.setHull(1); const p = g.state.player; g.spawnEnemy('heavy', p.x + 4, p.y);
      for (let i = 0; i < 60 && g.mode !== 'over'; i++) g.step(1);
      r.mode = g.mode; r.top5 = g.top5(); r.tick = g.state.tick; return r;
    });
    await bc.close();
    blocked.consoleErrors = errors - e0[0]; blocked.pageErrors = pageErrors - e0[1];
    rec('e_settings_persist_and_blocked_storage', same && after.level === 3 && after.selected === 'race' && after.selBtn === 'race' && after.ui.vol === '35' && after.ui.q === '3' && after.ui.reduced === true &&
        startedIn.arena === 'race' && startedIn.mode === 'play' &&
        blocked.settings.volume === 0.2 && blocked.settings.quality === 1 && blocked.settings.storageOk === false && blocked.level === 1 && blocked.mode === 'over' && blocked.consoleErrors === 0 && blocked.pageErrors === 0,
      { before, afterReload: after, startedIn, blockedStorage: blocked });

    // g2. copy numbers: granted clipboard gets the summary; blocked (rejecting, or missing) fails quietly
    const { page: cp, context: cc } = await open(960, 540, { context: { permissions: ['clipboard-read', 'clipboard-write'] }, live: true });
    await cp.keyboard.press('t'); await sleep(6000);
    await cp.click('#panel .ft button'); await sleep(300);
    const granted = await cp.evaluate(async () => ({ clip: await navigator.clipboard.readText(), note: document.querySelector('#panel .ft .fn:last-child').textContent }));
    await cc.close();
    const e1 = [errors, pageErrors]; const blockedClip = [];
    for (const init of [
      () => { Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get() { return { writeText: () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')) }; } }); },
      () => { Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get() { return undefined; } }); },
      () => { Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get() { return { writeText() { throw new Error('blocked'); } }; } }); },
    ]) {
      const { page: xp, context: xc } = await open(960, 540, { init, live: true });
      await xp.keyboard.press('t'); await sleep(1200);
      await xp.click('#panel .ft button'); await sleep(300);
      blockedClip.push(await xp.evaluate(async () => ({ ok: await window.__game.copyNumbers(), note: document.querySelector('#panel .ft .fn:last-child').textContent })));
      await xc.close();
    }
    const bErr = [errors - e1[0], pageErrors - e1[1]];
    rec('g2_copy_numbers', /frame times/.test(granted.clip) && /level 0 /.test(granted.clip) && /p95/.test(granted.clip) && /^Copied/.test(granted.note) &&
        blockedClip.every((b) => b.ok === false && /blocked/.test(b.note)) && bErr[0] === 0 && bErr[1] === 0,
      { granted: { note: granted.note, clipboard: untitled(granted.clip).split('\n') }, blocked: blockedClip, consoleErrorsWhenBlocked: bErr[0], pageErrorsWhenBlocked: bErr[1] });
  }

  // ---- screenshots at 1920x1080
  if (SHOTS) {
    const { page: sp } = await open(1920, 1080);
    const shot = (name) => sp.screenshot({ path: join(root, 'shots', name) });
    const S = (fn, arg) => sp.evaluate(fn, arg);
    // arena2: the Millrace mid-fight; streamers show the current, dashes stir it, piers shed eddies
    await S(() => {
      const g = window.__game; g.reset(14, 'race'); g.step(1); g.setSandbox(true); g.setHull(3);
      for (const e of g.state.enemies) e.hp = -1;
      g.step(300);
      [['drifter', 600, 350], ['drifter', 1000, 520], ['ribbon', 900, 300], ['heavy', 700, 600], ['anchor', 1150, 380], ['splitter', 500, 500]].forEach(([k, x, y]) => g.spawnEnemy(k, x, y));
      for (let k = 0; k < 6; k++) { const p = g.state.player; g.dash(p.x, p.y, Math.cos(k * 2.1), Math.sin(k * 2.1) * 0.6, k % 2 ? 1 : -1); g.step(32); }
      g.aim(820, 450); g.step(10);
    });
    await shot('arena2.png');
    // boss2: wave 5 in the Millrace, the Holdfast with its chevrons, a dash upstream beside it
    await S(() => {
      const g = window.__game; g.reset(16, 'race'); g.step(1); g.setHull(3); g.jumpToWave(5);
      g.aim(800, 560);
      for (let i = 0; i < 480; i++) g.step(1);
      const b = g.state.enemies.find((e) => e.kind === 'holdfast');
      if (b) { g.dash(Math.min(1500, b.x + 260), b.y + (b.y < 450 ? 95 : -95), -1, 0, 1); g.step(16); }
      g.aim(800, 520); g.step(3);
    });
    await shot('boss2.png');
    // pause: the menu over a paused fight
    await S(() => { const g = window.__game; g.openPause(); });
    await sp.waitForTimeout(150);
    await shot('pause.png');
    // settings: the card, opened from the pause menu
    await sp.click('#pause [data-act=settings]'); await sp.waitForTimeout(150);
    await shot('settings.png');
    await S(() => window.__game.closeMenus());
    // panel-frametimes: the T panel with numbers after a short live run (SwiftShader values)
    await S(() => { const g = window.__game; g.togglePanel(true); g.pause(false); });
    await sp.waitForTimeout(8000);
    await S(() => window.__game.pause(true));
    await sp.waitForTimeout(500);
    await shot('panel-frametimes.png');
    rec('shots', null, { files: ['arena2.png', 'boss2.png', 'pause.png', 'settings.png', 'panel-frametimes.png'] });
  }
} catch (e) { rec('harness', false, { error: String(e.stack || e) }); }
rec('h_console_errors', errors === 0 && pageErrors === 0, { consoleErrors: errors, pageErrors, warnings, note: 'warnings are Chrome readback performance notices' });
await browser.close(); server.close();
const failed = Object.entries(results).filter(([, v]) => v.pass === false).map(([k]) => k);
await writeFile(join(root, ONLY_SHOTS ? 'test/m4-shots-results.json' : 'test/m4-results.json'), JSON.stringify({ failed, consoleErrors: errors, pageErrors, warnings, errLog: errLog.slice(0, 20), results }, null, 2));
console.log(failed.length ? 'FAILED: ' + failed.join(', ') : 'all checks passed');
process.exit(failed.length ? 1 : 0);
