// Milestone 5 browser checks (Playwright Chromium, local static server). Writes test/m5-results.json
// and, unless --no-shots, screenshots at 1920x1080 (DSF 1) into shots/: gamepad-focus, autopause,
// boss-banner. --shots-only skips the checks.
// Headless Chromium uses SwiftShader (software GL): frame times here mean nothing, and one tick of the
// fluid costs about 100 ms, so live-loop checks use small windows and long timeouts.
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, normalize } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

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
const rec = (k, pass, data) => { results[k] = { pass, ...data }; console.log(k, pass, JSON.stringify(data).slice(0, 600)); };
const browser = await chromium.launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// a gamepad stand-in: navigator.getGamepads returns window.__pad
const PAD_SHIM = () => {
  window.__pad = null; navigator.getGamepads = () => [window.__pad];
  window.__mkPad = (pressed = [], axes = [0, 0]) => ({ connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })) });
};
async function open(w, h, opts = {}) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...(opts.context || {}) });
  const page = await c.newPage();
  page.on('console', (m) => { if (m.type() === 'error') { errors++; errLog.push(m.text()); } else if (m.type() === 'warning') warnings++; });
  page.on('pageerror', (e) => { pageErrors++; errLog.push('pageerror: ' + e.message); });
  await page.addInitScript(PAD_SHIM);
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(url); await page.waitForFunction(() => window.__game);
  if (!(await page.evaluate(() => window.__game.ok))) throw new Error('sim did not start: ' + await page.evaluate(() => window.__game.reason));
  if (!opts.live) await page.evaluate(() => window.__game.pause(true));
  return { page, context: c };
}
const G = (pg, fn, ...a) => pg.evaluate(([f, a]) => { const r = window.__game[f](...a); return r === undefined ? null : r; }, [fn, a]);
const V = (pg, k) => pg.evaluate((k) => window.__game[k], k);
// wait until the live loop has drawn n more frames (the pad is polled once per frame)
async function frames(pg, n = 1) {
  const f0 = await V(pg, 'frameCount');
  await pg.waitForFunction((t) => window.__game.frameCount >= t, f0 + n, { timeout: 120000, polling: 30 });
}
const setPad = (pg, pressed = [], axes = [0, 0]) => pg.evaluate(([p, a]) => { window.__pad = window.__mkPad(p, a); }, [pressed, axes]);
// one press: held for one polled frame, then released for two
async function tap(pg, pressed, axes = [0, 0]) { await setPad(pg, pressed, axes); await frames(pg, 1); await setPad(pg); await frames(pg, 2); }
const BTN = { A: 0, B: 1, X: 2, Y: 3, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

try {
  await mkdir(join(root, 'shots'), { recursive: true });
  if (!ONLY_SHOTS) {
    // ---------------------------------------------------------------- a. auto-pause
    {
      const { page, context } = await open(480, 270);
      const hide = () => page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
      const unhide = () => page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
      const blur = () => page.evaluate(() => window.dispatchEvent(new Event('blur')));
      const snap = () => page.evaluate(() => ({ mode: window.__game.mode, menu: window.__game.menu, tick: window.__game.liveTick, visible: !document.getElementById('pause').hidden, autoPauses: window.__game.autoPauses }));
      const r = {};
      // title: neither opens a menu
      await hide(); await unhide(); await blur(); await frames(page, 2); r.title = await snap();
      // play, hidden tab
      await page.evaluate(() => { const g = window.__game; g.reset(6, 'basin'); g.step(1); g.setHull(999); g.pause(false); });
      await frames(page, 4); r.run0 = await snap();
      await hide(); r.hiddenA = await snap(); await unhide(); await frames(page, 6); r.hiddenB = await snap();
      await G(page, 'closeMenus'); await frames(page, 6); r.resumed1 = await snap();
      // play, window blur
      await blur(); r.blurA = await snap(); await frames(page, 6); r.blurB = await snap();
      await G(page, 'closeMenus'); await frames(page, 4); r.resumed2 = await snap();
      // the beat before game over (engine phase over, overlay not yet shown) and the game-over screen
      r.beat = await page.evaluate(async () => {
        const g = window.__game; g.setHull(1); const p = g.state.player; g.spawnEnemy('heavy', p.x + 4, p.y);
        for (let i = 0; i < 400 && g.state.phase !== 'over'; i++) await new Promise((res) => requestAnimationFrame(res));
        const was = { phase: g.state.phase, mode: g.mode };
        window.dispatchEvent(new Event('blur'));
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        return { ...was, menu: g.menu };
      });
      await page.waitForFunction(() => window.__game.mode === 'over', null, { timeout: 60000 });
      await hide(); await unhide(); await blur(); await frames(page, 2); r.over = await snap();
      await G(page, 'pause', true);
      await context.close();
      const pausedAndFrozen = (a, b) => a.menu === 'pause' && a.visible && b.menu === 'pause' && b.tick === a.tick;
      rec('a_autopause', r.title.mode === 'title' && r.title.menu === null && r.run0.tick > 1 &&
        pausedAndFrozen(r.hiddenA, r.hiddenB) && r.resumed1.menu === null && r.resumed1.tick > r.hiddenB.tick &&
        pausedAndFrozen(r.blurA, r.blurB) && r.resumed2.menu === null && r.resumed2.tick > r.blurB.tick &&
        r.beat.phase === 'over' && r.beat.menu === null && r.over.mode === 'over' && r.over.menu === null && r.over.autoPauses === 2, r);
    }

    // ---------------------------------------------------------------- b. gamepad navigation
    {
      const { page, context } = await open(960, 540, { live: true });
      const steps = []; let ok = true;
      const look = () => page.evaluate(() => { const g = window.__game; return { mode: g.mode, menu: g.menu, arena: g.selectedArena, ring: g.focusRing, vol: g.settings().volume, q: g.settings().quality, reduced: g.settings().reduced }; });
      const check = async (name, fn) => { const s = await look(); const pass = !!fn(s); if (!pass) ok = false; steps.push({ step: name, pass, ring: s.ring ? s.ring.id + ' (' + s.ring.outline + ')' : null, mode: s.mode, menu: s.menu, arena: s.arena, vol: s.vol, q: s.q, reduced: s.reduced }); return s; };
      const ringOn = (s, id) => s.ring && s.ring.id === id && /solid/.test(s.ring.outline) && !/^none/.test(s.ring.outline);
      await G(page, 'selectArena', 'basin');
      await page.evaluate(() => { const g = window.__game; g.openSettings('title'); const v = document.getElementById('sVol'); v.value = '50'; v.dispatchEvent(new Event('input')); g.closeMenus(); });
      // title
      await tap(page, [BTN.RIGHT]); await check('title: d-pad right picks the Millrace, ring on its card', (s) => s.arena === 'race' && ringOn(s, 'race'));
      await setPad(page, [], [-0.9, 0.05]); await frames(page, 1); await setPad(page); await frames(page, 2);
      await check('title: stick left picks the Basin', (s) => s.arena === 'basin' && ringOn(s, 'basin'));
      await setPad(page, [], [0.3, 0.2]); await frames(page, 6); await setPad(page); await frames(page, 1);
      await check('title: stick nudge inside the dead zone does nothing', (s) => s.arena === 'basin' && ringOn(s, 'basin'));
      await tap(page, [BTN.DOWN]); await check('title: down puts the ring on "settings"', (s) => ringOn(s, 'setBtn'));
      await tap(page, [BTN.A]); await check('title: A on "settings" opens the card, ring on volume', (s) => s.menu === 'settings' && s.ring && s.ring.active === 'sVol' && /solid/.test(s.ring.outline));
      // settings card
      await tap(page, [BTN.RIGHT]); await check('settings: right raises the volume one step', (s) => Math.abs(s.vol - 0.55) < 1e-9);
      await setPad(page, [BTN.LEFT]); await frames(page, 12); await setPad(page); await frames(page, 1);
      const held = await check('settings: holding left repeats (at least 3 steps)', (s) => s.vol <= 0.55 - 0.15 + 1e-9);
      steps[steps.length - 1].stepsFromOneHold = Math.round((0.55 - held.vol) / 0.05);
      await tap(page, [BTN.DOWN]); await check('settings: down to quality', (s) => s.ring && s.ring.active === 'sQ');
      await tap(page, [BTN.RIGHT]); await check('settings: right pins quality to level 0', (s) => s.q === 0);
      await tap(page, [BTN.LEFT]); await check('settings: left back to automatic', (s) => s.q === 'auto');
      await tap(page, [BTN.DOWN]); await check('settings: down to the checkbox', (s) => s.ring && s.ring.active === 'sRed');
      await tap(page, [BTN.A]); await check('settings: A ticks reduced shake and flashes', (s) => s.reduced === true);
      await tap(page, [BTN.A]); await check('settings: A unticks it', (s) => s.reduced === false);
      await tap(page, [BTN.DOWN]); await check('settings: down to Back', (s) => ringOn(s, 'back'));
      await tap(page, [BTN.A]); await check('settings: A on Back returns to the title, ring on "settings"', (s) => s.menu === null && s.mode === 'title' && ringOn(s, 'setBtn'));
      await tap(page, [BTN.UP]); await check('title: up returns the ring to the picked card', (s) => ringOn(s, 'basin'));
      await tap(page, [BTN.RIGHT]); await tap(page, [BTN.A]);
      await check('title: A on the Millrace card starts the Millrace', (s) => s.mode === 'play' && s.menu === null);
      const arenaNow = await V(page, 'arena'); steps[steps.length - 1].arena = arenaNow; if (arenaNow !== 'race') { ok = false; steps[steps.length - 1].pass = false; }
      await G(page, 'setHull', 999);
      // pause menu
      await tap(page, [BTN.START]); await check('play: Start opens the pause menu, ring on Resume', (s) => s.menu === 'pause' && ringOn(s, 'resume'));
      await tap(page, [BTN.DOWN]); await check('pause: down to Settings', (s) => ringOn(s, 'settings'));
      await tap(page, [BTN.A]); await check('pause: A opens the settings card', (s) => s.menu === 'settings');
      await tap(page, [BTN.B]); await check('settings: B goes back to the pause menu, ring on Settings', (s) => s.menu === 'pause' && ringOn(s, 'settings'));
      await tap(page, [BTN.DOWN]); await check('pause: down to Quit to title', (s) => ringOn(s, 'quit'));
      await tap(page, [BTN.UP]); await tap(page, [BTN.UP]); await check('pause: up twice to Resume', (s) => ringOn(s, 'resume'));
      const d0 = await V(page, 'dashCount'), t0 = await V(page, 'liveTick');
      await setPad(page, [BTN.A]); await frames(page, 4); await setPad(page); await frames(page, 6);
      const d1 = await V(page, 'dashCount'), t1 = await V(page, 'liveTick');
      await check('pause: A on Resume resumes, and the held A does not also dash', (s) => s.menu === null && d1 === d0 && t1 > t0);
      steps[steps.length - 1].dashes = d1 - d0; steps[steps.length - 1].ticks = t1 - t0;
      // draft
      await G(page, 'pause', true);
      const offer = await page.evaluate(() => {
        const g = window.__game; g.setSandbox(false);
        for (let i = 0; i < 2000 && !g.draft(); i++) { for (const e of g.state.enemies) e.hp = -1; g.step(1); }
        return g.draft();
      });
      await frames(page, 2);
      const r0 = await V(page, 'draftRing');
      await tap(page, [BTN.RIGHT]); const r1 = await V(page, 'draftRing');
      const ringCard = await page.evaluate(() => { const c = document.querySelector('#cards .card.pf'); return c ? { i: Number(c.dataset.i), outline: getComputedStyle(c).outlineStyle } : null; });
      await tap(page, [BTN.UP]); await G(page, 'step', 1);
      const mods = await G(page, 'mods');
      const draftPass = !!offer && r0 === 0 && r1 === 1 && ringCard && ringCard.i === 1 && ringCard.outline === 'solid' && mods.picks[mods.picks.length - 1] === offer.options[1];
      if (!draftPass) ok = false;
      steps.push({ step: 'draft: the ring starts on the first card, right moves it, up takes the ringed card', pass: draftPass, offer: offer && offer.options, ringBefore: r0, ringAfter: r1, ringCard, picked: mods.picks });
      await context.close();
      rec('b_gamepad_navigation', ok, { steps });
    }

    // ---------------------------------------------------------------- c + d. hit-stop is timing only
    {
      const { page, context } = await open(480, 270);
      await page.evaluate(() => {
        // a fixed per-tick script: dash beside the nearest enemy every 36 ticks, alternating sides; pick drafts
        window.__mkScript = () => (s) => {
          const t = s.tick, p = s.player;
          const inp = { aimX: 800 + 320 * Math.cos(t * 0.011), aimY: 450 + 210 * Math.sin(t * 0.017) };
          if (s.draft && t % 90 === 0) inp.pick = t % 3;
          if (t % 36 === 0) {
            let tx = inp.aimX, ty = inp.aimY, best = 1e9;
            for (const e of s.enemies) { if (e.warn > 0) continue; const d = Math.hypot(e.x - p.x, e.y - p.y); if (d < best) { best = d; tx = e.x; ty = e.y; } }
            let dx = tx - p.x, dy = ty - p.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
            const a = (Math.floor(t / 36) % 2 ? 0.4 : -0.4), c = Math.cos(a), sn = Math.sin(a);
            inp.dash = true; inp.dashDir = { x: dx * c - dy * sn, y: dx * sn + dy * c };
          }
          return inp;
        };
      });
      const N = 660;
      const runOnce = async (hitStop, reduced) => {
        await page.evaluate(([hs, red]) => {
          const g = window.__game; g.pause(true); g.setReduced(red); g.setHitStop(hs); g.resetHitStop();
          g.start(); g.reset(21, 'basin'); g.setHull(999); g.jumpToWave(3);
          const k = [['splitter', 640, 380], ['heavy', 960, 520], ['splitter', 900, 330], ['anchor', 700, 560], ['heavy', 620, 470], ['splitter', 1000, 420]];
          for (const [kind, x, y] of k) g.spawnEnemy(kind, x, y);
          g.setScript(window.__mkScript()); g.traceStart(); g.pause(false);
        }, [hitStop, reduced]);
        const t0 = Date.now();
        await page.waitForFunction((n) => window.__game.liveTick >= n, N, { timeout: 900000, polling: 200 });
        return page.evaluate(([n, ms]) => {
          const g = window.__game; g.pause(true); g.setScript(null); const tr = g.traceStop(); const hs = g.hitStop();
          return { trace: tr.slice(0, n), ticks: tr.length, kills: g.state.kills, holds: hs.holds, skipped: hs.skipped, heldMs: Math.round(hs.heldMs), heldFrames: hs.heldFrames, log: hs.log, table: hs.table, enabled: hs.enabled, wallSec: ms / 1000 };
        }, [N, Date.now() - t0]);
      };
      const on = await runOnce(true, false), off = await runOnce(false, false), red = await runOnce(null, true);
      await G(page, 'setReduced', false); await G(page, 'setHitStop', null);
      await context.close();
      const same = (a, b) => a.trace.length === N && b.trace.length === N && a.trace.every((h, i) => h === b.trace[i]);
      const firstDiff = (a, b) => a.trace.findIndex((h, i) => h !== b.trace[i]);
      const summary = (r) => ({ ticksTraced: r.ticks, kills: r.kills, holds: r.holds, skipped: r.skipped, heldMs: r.heldMs, heldFrames: r.heldFrames, enabled: r.enabled, finalHash: r.trace[N - 1], holdLog: r.log.slice(0, 12) });
      const T = on.table, order = ['splitter', 'anchor', 'heavy', 'plate', 'holdfast', 'boss'];
      const sized = order.every((k, i) => i === 0 || T[k] >= T[order[i - 1]]) && Object.values(T).every((ms) => ms >= 40 && ms <= 90);
      const logsInRange = on.log.every((h) => h.ms >= 40 && h.ms <= 90);
      rec('c_hitstop_same_ticks', same(on, off) && on.holds > 0 && on.heldMs > 0 && on.heldFrames > 0 && off.holds === 0 && off.heldFrames === 0,
        { ticksCompared: N, identical: same(on, off), firstDifference: firstDiff(on, off), hitStopOn: summary(on), hitStopOff: summary(off) });
      rec('d_hitstop_off_when_reduced', !red.enabled && red.holds === 0 && red.heldFrames === 0 && same(on, red) && sized && logsInRange,
        { reduced: summary(red), identicalToOn: same(on, red), holdMsBySize: T, sizedAndIn40to90: sized, everyLoggedHoldIn40to90: logsInRange });
    }

    // ---------------------------------------------------------------- e. the banner never covers a boss
    {
      const out = { engineSeeds: {}, live: [] }; let pass = true;
      for (const [w, h] of [[1920, 1080], [960, 540]]) {
        const { page, context } = await open(w, h);
        // measure the real boss banner and the real draft cards at this size, in the real game
        const sizes = await page.evaluate(() => {
          const g = window.__game, r = {};
          for (const a of ['basin', 'race']) {
            g.reset(5, a); g.jumpToWave(5); g.state.draft = { wave: 4, options: ['wake', 'cooldown', 'vortex'] };
            for (let i = 0; i < 6 && !g.state.enemies.length; i++) g.step(1);
            const b = g.bannerInfo(); r[a] = { w: b.rect.r - b.rect.l, h: b.rect.b - b.rect.t, text: b.text, draft: b.draft };
          }
          return r;
        });
        // engine-only sweep: the real engine and boss spawns, no input (as in the live game when you do not dash),
        // the real placement code; every tick from the spawn warning until the banner's 4.5 s are up
        const sweep = await page.evaluate(async (sizes) => {
          const E = await import('/src/engine.js'), B = await import('/src/banner.js'), C = await import('/src/config.js');
          const vw = innerWidth, vh = innerHeight, res = {};
          for (const arena of ['basin', 'race']) {
            const sz = sizes[arena]; let worst = null, checks = 0, hits = 0; const slots = [0, 0, 0];
            for (let seed = 1; seed <= 40; seed++) for (const withDraft of [false, true]) {
              const s = E.createState(seed, { arena });
              const flow = { w: C.FLOW.w, h: C.FLOW.h, data: new Float32Array(C.FLOW.w * C.FLOW.h * 4) };
              if (s.current) for (let j = 0; j < flow.h; j++) for (let i = 0; i < flow.w; i++) flow.data[(j * flow.w + i) * 4] = E.currentAt(s.current, (j + 0.5) * C.ARENA.h / flow.h);
              for (let i = 0; i < 30; i++) E.step(s, {}, C.DEFAULTS, flow);
              const wv = s.wave; s.enemies = []; wv.n = 4; wv.queue = []; wv.between = true; wv.gap = 1; s.draft = null;
              let slot = 0, t = 0, shownFor = 270;
              for (let k = 0; k < 400 && t < shownFor; k++) {
                E.step(s, {}, C.DEFAULTS, flow);
                const boss = s.enemies.find((e) => e.kind === 'boss' || e.kind === 'holdfast');
                if (!boss) continue;
                t++;
                const avoid = [B.bossBox(boss, vw, vh, C.ARENA)];
                if (withDraft && sz.draft) avoid.push({ l: sz.draft.l, r: sz.draft.r, t: sz.draft.t - 8, b: sz.draft.b });
                slot = B.chooseBannerSlot({ vw, vh, w: sz.w, h: sz.h, avoid, current: slot });
                const rect = B.bannerRect(slot, vw, vh, sz.w, sz.h); checks++; slots[slot]++;
                const bx = avoid[0], hit = rect.l < bx.r && bx.l < rect.r && rect.t < bx.b && bx.t < rect.b;
                const dHit = withDraft && sz.draft && rect.t < sz.draft.b && sz.draft.t < rect.b;
                if (hit || dHit) { hits++; if (!worst) worst = { seed, withDraft, tick: t, slot, rect, box: bx, boss: { x: boss.x, y: boss.y } }; }
              }
            }
            res[arena] = { seeds: 40, withAndWithoutDraft: true, checks, intersections: hits, firstIntersection: worst, slotUse: slots, banner: { w: Math.round(sz.w), h: Math.round(sz.h) } };
          }
          return res;
        }, sizes);
        out.engineSeeds[w + 'x' + h] = sweep;
        if (sweep.basin.intersections || sweep.race.intersections || !sweep.basin.checks || !sweep.race.checks) pass = false;
        // the live game (fluid, DOM and all) at this size: the banner's real rectangle against the boss
        const seeds = w === 1920 ? [3, 8] : [3, 8, 13, 21];
        for (const arena of ['basin', 'race']) for (const seed of seeds) {
          const r = await page.evaluate(([seed, arena, big]) => {
            const g = window.__game; g.reset(seed, arena); g.setHull(999); g.jumpToWave(5);
            if (seed % 2) g.state.draft = { wave: 4, options: ['wake', 'cooldown', 'vortex'] };
            const samples = [];
            for (let i = 0; i < 12 && !g.state.enemies.some((e) => e.kind === 'boss' || e.kind === 'holdfast'); i++) g.step(1);
            const chunks = big ? [0, 30] : [0, 30, 60, 90, 120, 150, 180, 210, 240];
            let last = 0;
            for (const c of chunks) {
              if (c > last) { g.step(c - last); last = c; }
              const b = g.bannerInfo(); if (!b.boss) continue;
              const x = b.rect, y = b.boss.box, hit = x.l < y.r && y.l < x.r && x.t < y.b && y.t < x.b;
              const d = b.draft, dHit = !!d && x.t < d.b && d.t < x.b && x.l < d.r && d.l < x.r;
              samples.push({ tick: c, slot: b.slot, hit, dHit, boss: [Math.round(b.boss.x), Math.round(b.boss.y)], bannerTop: Math.round(x.t), bossBox: [Math.round(y.t), Math.round(y.b)] });
            }
            return { seed, arena, draft: !!(seed % 2), samples };
          }, [seed, arena, w === 1920]);
          r.size = w + 'x' + h; r.ok = r.samples.length > 0 && r.samples.every((x) => !x.hit && !x.dHit);
          if (!r.ok) pass = false;
          out.live.push(r);
        }
        await context.close();
      }
      rec('e_banner_clear_of_boss', pass, out);
    }

    // ---------------------------------------------------------------- f. audio levels (offline render)
    {
      const { page, context } = await open(480, 270);
      const audio = await page.evaluate(async () => {
        const { renderSounds } = await import('/src/audio.js');
        const db = (x) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
        const stats = (d) => {
          let pk = 0, acc = 0, best = 0, sum = 0, n = 0; const W = 4410; // 100 ms at 44.1 kHz
          for (let i = 0; i < d.length; i++) { const v = d[i]; if (Math.abs(v) > pk) pk = Math.abs(v); acc += v * v; if (i >= W) acc -= d[i - W] * d[i - W]; if (i >= W - 1 && acc / W > best) best = acc / W; if (Math.abs(v) > 1e-4) { sum += v * v; n++; } }
          return { peakLin: pk, peakDb: +db(pk).toFixed(2), rmsDb: +db(Math.sqrt(sum / Math.max(1, n))).toFixed(2), shortTermDb: +db(Math.sqrt(best)).toFixed(2) };
        };
        const kinds = ['drifter', 'heavy', 'splitter', 'ribbon', 'anchor', 'boss', 'holdfast'];
        const sounds = { dash: ['dash'], hit: ['hit'], plate: ['plate'], unmoor: ['unmoor'], hurt: ['hurt'], over: ['over'],
          waveStart: ['waveStart'], waveClear: ['waveClear'], draft: ['draft'], pick: ['pick'], 'whirl hum (full)': ['whirl', 1], 'whirl hum (half)': ['whirl', 0.5] };
        for (const k of kinds) sounds['kill ' + k] = ['kill', k, 1];
        sounds['kill drifter chain x8'] = ['kill', 'drifter', 8];
        const table = {}, half = {}, zero = {}, muted = {};
        for (const [name, call] of Object.entries(sounds)) {
          table[name] = stats(await renderSounds([call]));
          half[name] = stats(await renderSounds([call], { volume: 0.5 })).peakLin;
          zero[name] = stats(await renderSounds([call], { volume: 0 })).peakLin;
          muted[name] = stats(await renderSounds([call], { muted: true })).peakLin;
        }
        const stack = stats(await renderSounds([['over'], ['hit'], ['plate'], ['kill', 'boss', 1], ['kill', 'drifter', 3], ['kill', 'splitter', 4], ['kill', 'heavy', 5], ['whirl', 1], ['dash']]));
        return { table, half, zero, muted, stack };
      });
      await context.close();
      const T = audio.table, names = Object.keys(T);
      const spread = (ks) => { const v = ks.map((k) => T[k].shortTermDb); return +(Math.max(...v) - Math.min(...v)).toFixed(2); };
      const killKeys = names.filter((k) => /^kill [a-z]+$/.test(k));
      const chimeKeys = ['waveStart', 'waveClear', 'draft', 'pick'];
      const maxPeak = Math.max(...names.map((k) => T[k].peakDb));
      const killSpread = spread(killKeys), chimeSpread = spread(chimeKeys);
      const chainDiff = +Math.abs(T['kill drifter chain x8'].shortTermDb - T['kill drifter'].shortTermDb).toFixed(2);
      const halfRatios = Object.fromEntries(names.map((k) => [k, +(audio.half[k] / T[k].peakLin).toFixed(4)]));
      const halfOk = Object.values(halfRatios).every((r) => Math.abs(r - 0.5) <= 0.005);
      const silentOk = names.every((k) => audio.zero[k] === 0 && audio.muted[k] === 0);
      const table = Object.fromEntries(names.map((k) => [k, { peakDb: T[k].peakDb, rmsDb: T[k].rmsDb, shortTermDb: T[k].shortTermDb }]));
      console.table(table);
      rec('f_audio_levels', maxPeak <= -1 && audio.stack.peakDb < 0 && killSpread <= 6 && chainDiff <= 3 && chimeSpread <= 6 && halfOk && silentOk,
        { note: 'dBFS; rmsDb over the audible samples, shortTermDb the loudest 100 ms', table, maxSinglePeakDb: maxPeak, worstCaseStack: { peakDb: audio.stack.peakDb, shortTermDb: audio.stack.shortTermDb },
          killSpreadDb: killSpread, chainX8VsX1Db: chainDiff, chimeSpreadDb: chimeSpread, volumeHalfPeakRatios: halfRatios, silentAtZeroAndMuted: silentOk });
    }

    // ---------------------------------------------------------------- g. reduced shake and flashes reaches every effect
    {
      const { page, context } = await open(480, 270);
      const runFx = (reduced) => page.evaluate((reduced) => {
        const g = window.__game; g.setReduced(reduced); g.setHitStop(null); g.resetHitStop();
        g.start(); g.reset(4, 'basin'); g.setSandbox(true); g.step(2); g.setHull(3);
        const p = g.state.player; g.spawnEnemy('heavy', p.x + 4, p.y);
        let hit = null; for (let i = 0; i < 60 && g.state.player.hull === 3; i++) g.step(1);
        hit = g.lastView();
        const id = g.spawnEnemy('boss', 1200, 300); g.step(130);
        const b = g.state.enemies.find((e) => e.id === id); if (b) { b.hp = -1; b.flash = 8; }
        g.step(1); const kill = g.lastView();
        const did = g.spawnEnemy('drifter', 300, 700); g.step(1); const d = g.state.enemies.find((e) => e.id === did); if (d) d.flash = 8; g.glErrors();
        const flash = g.lastView();
        const pr = getComputedStyle(document.getElementById('prompt')).animationName;
        return { hit, kill, flash, holds: g.hitStop().holds, bodyReduced: document.body.classList.contains('reduced'), promptAnimation: pr, blinkStrobe: hit.blink && !hit.reduced };
      }, reduced);
      const full = await runFx(false), red = await runFx(true);
      await G(page, 'setReduced', false);
      await context.close();
      // shakeAmp: the shake the frame asks for (this page is test-paused, and a paused frame never shakes)
      const noShake = (v) => v.shake[0] === 0 && v.shake[1] === 0 && v.shakeAmp === 0;
      const pass = noShake(red.hit) && noShake(red.kill) && red.hit.hit <= 0.3 && red.hit.flashMax <= 0.3 && red.kill.flashMax <= 0.3 && red.flash.flashMax > 0 && red.flash.flashMax <= 0.3 &&
        red.hit.reduced === 1 && red.hit.pulse === 0 && red.holds === 0 && red.bodyReduced && red.promptAnimation === 'none' && !red.blinkStrobe &&
        full.hit.shakeAmp > 0.3 && full.kill.shakeAmp > 0.3 && full.hit.hit > 0.3 && full.flash.flashMax > 0.3 && full.holds > 0 && full.promptAnimation !== 'none' && full.blinkStrobe;
      rec('g_reduced_covers_effects', pass, { reducedOn: red, reducedOffControl: full });
    }
    // ---------------------------------------------------------------- h. short windows (QA pass 1)
    // At 380 px tall every screen fits: the title and the score (with a full top 5) inside the window, the
    // draft cards on screen, and every control of the pause menu and the settings card reachable, by
    // scrolling the card if it needs to (a control is reachable when, scrolled to, it is the one hit).
    {
      const out = {}; let pass = true;
      for (const [w, h] of [[1280, 380], [800, 380]]) {
        const { page, context } = await open(w, h, { init: () => { try { localStorage.setItem('fluid-arena-top5', JSON.stringify([5, 4, 3, 2, 1].map((i) => ({ score: 1000 * i, waves: i, kills: 10 * i, day: '2026-12-01' })))); } catch { /* ignore */ } } });
        const fits = (sel) => page.evaluate((sel) => {
          const els = [...document.querySelectorAll(sel + ' *')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && e.textContent.trim());
          const r = els.map((e) => e.getBoundingClientRect());
          return { top: Math.round(Math.min(...r.map((b) => b.top))), bottom: Math.round(Math.max(...r.map((b) => b.bottom))), left: Math.round(Math.min(...r.map((b) => b.left))), right: Math.round(Math.max(...r.map((b) => b.right))), w: innerWidth, h: innerHeight };
        }, sel);
        const reach = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel + ' button, ' + sel + ' input, ' + sel + ' select')].map((el) => {
          el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { el: el.dataset.act || el.id, ok: r.top >= 0 && r.bottom <= innerHeight && !!hit && (hit === el || el.contains(hit) || hit.contains(el)) };
        }), sel);
        const inside = (f) => f.top >= 0 && f.bottom <= f.h && f.left >= 0 && f.right <= f.w;
        const r = {};
        r.title = await fits('#ui');
        await G(page, 'openSettings', 'title'); r.settingsTitle = await reach('#settings'); await G(page, 'closeMenus');
        await page.evaluate(() => { const g = window.__game; g.start(); g.reset(3, 'basin'); g.step(2); });
        await G(page, 'openPause'); r.pause = await reach('#pause');
        await G(page, 'openSettings', 'pause'); r.settingsPause = await reach('#settings'); await G(page, 'closeMenus');
        await page.evaluate(() => { const g = window.__game, s = g.state; s.enemies = []; Object.assign(s.wave, { n: 1, queue: [], between: false }); g.step(3); });
        r.draftShown = !!(await G(page, 'draft')); r.draft = await fits('#draft'); r.draftCards = await reach('#draft');
        await page.evaluate(() => { const g = window.__game; g.pick(0); g.step(2); g.setHull(1); const p = g.state.player; g.spawnEnemy('heavy', p.x + 4, p.y); for (let i = 0; i < 400 && g.mode !== 'over'; i++) g.step(1); });
        r.overShown = (await V(page, 'mode')) === 'over'; r.over = await fits('#over');
        const ok = inside(r.title) && r.draftShown && inside(r.draft) && r.overShown && inside(r.over) && [...r.settingsTitle, ...r.pause, ...r.settingsPause, ...r.draftCards].every((c) => c.ok);
        pass = pass && ok; out[`${w}x${h}`] = { ok, ...r };
        await context.close();
      }
      rec('h_short_windows', pass, out);
    }
    // ---------------------------------------------------------------- h2. tiny windows (QA pass 3)
    // The games hub's 16:10 frame in a 380 px tall browser gives about 352x220 or 363x227. There every
    // screen fits the window with no text under the "settings" and "sound" buttons; a control the keyboard
    // or the pad moves to in a card that scrolls is brought into view; a click on the title still dives;
    // and a screen taller than the window (352x160 here) scrolls with the wheel.
    {
      const TOP5 = () => { try { localStorage.setItem('fluid-arena-top5', JSON.stringify([5, 4, 3, 2, 1].map((i) => ({ score: 1000 * i, waves: i, kills: 10 * i, day: '2026-12-01' })))); } catch { /* ignore */ } };
      const toOver = (page, fresh) => page.evaluate((fresh) => { const g = window.__game; if (fresh) { g.start(); g.reset(3, 'basin'); } g.step(2); g.setHull(1); const p = g.state.player; g.spawnEnemy('heavy', p.x + 4, p.y); for (let i = 0; i < 400 && g.mode !== 'over'; i++) g.step(1); return g.mode; }, fresh);
      const out = {}; let pass = true;
      for (const [w, h] of [[352, 220], [363, 227]]) {
        const { page, context } = await open(w, h, { init: TOP5 });
        // the text boxes of a screen: all inside the window, none under a visible corner button
        const lay = (sel) => page.evaluate((sel) => {
          const box = (e) => e.getBoundingClientRect();
          const btns = ['setBtn', 'mute'].map((id) => document.getElementById(id)).filter((b) => !b.hidden && b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map(box);
          const els = [...document.querySelectorAll(sel + ' *')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
          const r = els.map(box), hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
          const under = els.filter((e, i) => btns.some((b) => hit(r[i], b))).map((e) => e.id || e.className || e.tagName);
          return { top: Math.round(Math.min(...r.map((b) => b.top))), bottom: Math.round(Math.max(...r.map((b) => b.bottom))), left: Math.round(Math.min(...r.map((b) => b.left))), right: Math.round(Math.max(...r.map((b) => b.right))), w: innerWidth, h: innerHeight, under };
        }, sel);
        const ok1 = (f) => f.top >= 0 && f.bottom <= f.h && f.left >= 0 && f.right <= f.w && f.under.length === 0;
        // the focused control, not scrolled to by the test: in the window, and the one a click there would hit
        const seen = () => page.evaluate(() => { const el = document.activeElement, r = el.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { el: el.dataset.act || el.id, ok: r.top >= 0 && r.bottom <= innerHeight && !!hit && (hit === el || el.contains(hit) || hit.contains(el)) }; });
        const r = {};
        r.title = await lay('#ui');
        await page.keyboard.press('Escape'); r.settingsOpen = (await V(page, 'menu')) === 'settings';
        r.settingsKeys = [];
        for (let i = 0; i < 2; i++) { await page.keyboard.press('ArrowUp'); r.settingsKeys.push(await seen()); } // from the first control: Back, then the checkbox
        await page.keyboard.press('Escape'); r.settingsClosed = (await V(page, 'menu')) === null;
        await page.mouse.click(Math.round(w / 2), 20); r.clickDives = (await V(page, 'mode')) === 'play';
        await page.evaluate(() => { const g = window.__game; g.reset(3, 'basin'); g.step(2); });
        await G(page, 'openPause'); r.pauseKeys = [];
        for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowDown'); r.pauseKeys.push(await seen()); }
        await G(page, 'closeMenus');
        await page.evaluate(() => { const g = window.__game, s = g.state; s.enemies = []; Object.assign(s.wave, { n: 1, queue: [], between: false }); g.step(3); });
        r.draftShown = !!(await G(page, 'draft')); r.draft = await lay('#draft');
        await page.evaluate(() => { window.__game.pick(0); });
        r.overShown = (await toOver(page, false)) === 'over'; r.over = await lay('#over');
        const ok = ok1(r.title) && r.settingsOpen && [...r.settingsKeys, ...r.pauseKeys].every((c) => c.ok) && r.settingsKeys[0].el === 'back' &&
          r.draftShown && ok1(r.draft) && r.overShown && ok1(r.over) && r.settingsClosed && r.clickDives;
        pass = pass && ok; out[`${w}x${h}`] = { ok, ...r };
        await context.close();
      }
      {
        const { page, context } = await open(352, 160, { init: TOP5 });
        const st = () => page.evaluate(() => { const o = document.getElementById('over'), a = document.getElementById('again').getBoundingClientRect(); return { scrollTop: Math.round(o.scrollTop), overflow: o.scrollHeight - o.clientHeight, againBottom: Math.round(a.bottom), h: innerHeight, pointerEvents: getComputedStyle(o).pointerEvents }; });
        const r = { overShown: (await toOver(page, true)) === 'over' };
        r.before = await st(); await page.mouse.move(176, 80); await page.mouse.wheel(0, 600); await sleep(300); r.after = await st();
        const ok = r.overShown && r.before.overflow > 0 && r.after.scrollTop > 0 && r.after.againBottom <= r.after.h && r.after.pointerEvents === 'none';
        pass = pass && ok; out['352x160_wheel'] = { ok, ...r };
        await context.close();
      }
      rec('h2_tiny_windows', pass, out);
    }
  }

  // ---------------------------------------------------------------- screenshots
  if (SHOTS) {
    const { page, context } = await open(1920, 1080, { live: true });
    // gamepad-focus: the title, driven by the pad, ring on the Millrace card
    await G(page, 'selectArena', 'basin'); await frames(page, 2);
    await tap(page, [BTN.RIGHT]); await frames(page, 3);
    await page.screenshot({ path: join(root, 'shots/gamepad-focus.png') });
    await page.evaluate(() => { window.__pad = null; });
    // autopause: a run in the Millrace mid-fight, the window loses focus
    await page.evaluate(() => { const g = window.__game; g.pause(true); g.reset(9, 'race'); g.setHull(999); g.jumpToWave(3); g.step(150);
      for (let i = 0; i < 6; i++) { const e = g.state.enemies.find((x) => x.warn === 0); if (e) g.dash(g.state.player.x, g.state.player.y, Math.sign(e.x - g.state.player.x) || 1, 0.2); g.step(30); } });
    await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await frames(page, 2);
    await page.screenshot({ path: join(root, 'shots/autopause.png') });
    await G(page, 'closeMenus');
    // boss-banner: a Maw that spawns on the top edge; the banner takes a lower slot
    const found = await page.evaluate(() => {
      const g = window.__game;
      for (let seed = 1; seed < 80; seed++) {
        g.reset(seed, 'basin'); g.setHull(999); g.jumpToWave(5);
        for (let i = 0; i < 8 && !g.state.enemies.some((e) => e.kind === 'boss'); i++) g.step(1);
        const b = g.state.enemies.find((e) => e.kind === 'boss');
        if (b && b.y < 120 && b.x > 500 && b.x < 1100) { g.step(150); return { seed, info: g.bannerInfo() }; }
      }
      return null;
    });
    await frames(page, 2);
    await page.screenshot({ path: join(root, 'shots/boss-banner.png') });
    rec('shots', null, { files: ['gamepad-focus.png', 'autopause.png', 'boss-banner.png'], bossBanner: found && { seed: found.seed, slot: found.info.slot, boss: found.info.boss && [Math.round(found.info.boss.x), Math.round(found.info.boss.y)] } });
    await G(page, 'pause', true);
    await context.close();
  }
} catch (e) { rec('harness', false, { error: String(e.stack || e) }); }
rec('h_console_errors', errors === 0 && pageErrors === 0, { consoleErrors: errors, pageErrors, warnings, note: 'warnings are Chrome readback performance notices' });
await browser.close(); server.close();
const failed = Object.entries(results).filter(([, v]) => v.pass === false).map(([k]) => k);
await writeFile(join(root, ONLY_SHOTS ? 'test/m5-shots-results.json' : 'test/m5-results.json'), JSON.stringify({ failed, consoleErrors: errors, pageErrors, warnings, errLog, results }, null, 2));
console.log(failed.length ? 'FAILED: ' + failed.join(', ') : 'all checks passed');
process.exit(failed.length ? 1 : 0);
