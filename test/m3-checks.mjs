// Milestone 3 browser checks (Playwright Chromium, local static server). Writes test/m3-results.json
// and, unless --no-shots, screenshots at 1920x1080 (DSF 1) into shots/.
// Headless Chromium uses SwiftShader (software GL): frame times here mean nothing, so the quality
// scaler is driven by injected frame times (the test hook), never by measured ones.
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
const rec = (k, pass, data) => { results[k] = { pass, ...data }; console.log(k, pass, JSON.stringify(data).slice(0, 400)); };
const browser = await chromium.launch();
async function open(w, h) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const page = await c.newPage();
  page.on('console', (m) => { if (m.type() === 'error') { errors++; errLog.push(m.text()); } else if (m.type() === 'warning') warnings++; });
  page.on('pageerror', (e) => { pageErrors++; errLog.push('pageerror: ' + e.message); });
  await page.goto(url); await page.waitForFunction(() => window.__game);
  if (!(await page.evaluate(() => window.__game.ok))) throw new Error('sim did not start: ' + await page.evaluate(() => window.__game.reason));
  await page.evaluate(() => window.__game.pause(true));
  return page;
}
try {
  await mkdir(join(root, 'shots'), { recursive: true });
  // Checks run in a small window (faster on software GL); screenshots in a 1920x1080 one.
  const page = ONLY_SHOTS ? null : await open(960, 540);
  const G = (pg, fn, ...a) => pg.evaluate(([f, a]) => { const r = window.__game[f](...a); return r === undefined ? null : r; }, [fn, a]);
  if (!ONLY_SHOTS) {
  const q0 = await G(page, 'quality');
  rec('renderer', null, { renderer: q0.renderer, software: q0.software, note: q0.software ? 'software GL (SwiftShader): frame times mean nothing here' : 'hardware GL' });

  // a. water flows around a rock. Dashes run past the rock's flank; the coarse gameplay flow grid
  // is sampled inside the rock, beside it and in its lee. A control run with the rock removed
  // shows the same dashes do move water where the rock stood.
  const around = async (withRock) => page.evaluate((withRock) => {
    const g = window.__game; g.resetParams(); g.reset(3); g.step(1); g.setSandbox(true); g.setHull(999);
    const R = g.rocks(); const k = R.reduce((a, b) => (Math.abs(b.x - 800) + Math.abs(b.y - 450) < Math.abs(a.x - 800) + Math.abs(a.y - 450) ? b : a));
    if (!withRock) { g.state.rocks = []; }
    const dir = k.x < 800 ? -1 : 1; // dash outward, so the lee is on the arena side away from the centre... and inside the arena
    const out = { rock: k, insideMax: 0, sideMax: 0, leeSpeedMax: 0, leeCurlMax: 0, leeCurlSigns: new Set(), samples: 0 };
    for (let d = 0; d < 3; d++) {
      const off = (d % 2 ? -1 : 1) * (k.r * 0.55);
      g.dash(k.x - dir * (k.r + 230), k.y + off, dir, 0, d % 2 ? 1 : -1);
      for (let i = 0; i < 40; i++) {
        g.step(1);
        const inside = g.sampleAt(k.x, k.y); out.insideMax = Math.max(out.insideMax, Math.hypot(inside[0], inside[1]));
        for (const s of [-1, 1]) { const v = g.sampleAt(k.x, k.y + s * (k.r + 22)); out.sideMax = Math.max(out.sideMax, Math.hypot(v[0], v[1])); }
        for (let a = 0; a < 3; a++) for (let b = -2; b <= 2; b++) {
          const v = g.sampleAt(k.x + dir * (k.r + 30 + a * 30), k.y + b * k.r * 0.4);
          out.leeSpeedMax = Math.max(out.leeSpeedMax, Math.hypot(v[0], v[1]));
          if (Math.abs(v[2]) > out.leeCurlMax) out.leeCurlMax = Math.abs(v[2]);
          if (Math.abs(v[2]) > 0.5) out.leeCurlSigns.add(Math.sign(v[2]));
        }
        out.samples++;
      }
    }
    out.leeCurlSigns = [...out.leeCurlSigns];
    out.playerInsideRock = withRock ? Math.hypot(g.state.player.x - k.x, g.state.player.y - k.y) < k.r : null;
    return out;
  }, withRock);
  const rock = await around(true), ctrl = await around(false);
  rec('a_flow_around_rock', rock.insideMax < 1 && rock.sideMax > 40 && rock.leeSpeedMax > 10 && rock.leeCurlMax > 0.5 && ctrl.insideMax > 40 && rock.playerInsideRock === false,
    { criteria: 'insideMax < 1, sideMax > 40, leeSpeedMax > 10, leeCurlMax > 0.5 /s, control (no rock) insideMax > 40', withRock: rock, control: { insideMax: ctrl.insideMax, sideMax: ctrl.sideMax, leeCurlMax: ctrl.leeCurlMax } });

  // b. 1,800 frames with rocks, the new types and a boss; a bot dashes at them
  await page.evaluate(() => {
    const g = window.__game; g.resetParams(); g.reset(9); g.step(1); g.setSandbox(true); g.setHull(999);
    const kinds = ['ribbon', 'ribbon', 'anchor', 'anchor', 'boss', 'drifter', 'heavy', 'ribbon', 'anchor', 'splitter'];
    kinds.forEach((k, i) => g.spawnEnemy(k, 300 + (i % 5) * 250, 250 + Math.floor(i / 5) * 400));
    window.__m3 = { kills: {}, unmoor: 0, plates: 0, hurt: 0, respawns: 0 };
  });
  let fight = null;
  for (let chunk = 0; chunk < 18; chunk++) {
    fight = await page.evaluate((chunk) => {
      const g = window.__game, L = window.__m3;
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
          if (e.type === 'unmoor') L.unmoor++; if (e.type === 'plate') L.plates++; if (e.type === 'hurt') L.hurt++;
        }
      }
      return { ...L, enemies: g.enemies().length, kinds: [...new Set(g.enemies().map((e) => e.kind))] };
    }, chunk);
  }
  const glErr = await G(page, 'glErrors');
  rec('b_gl_errors_1800_frames', glErr === 0, { glErrors: glErr, frames: 1800, fight });

  // c. the draft appears after a wave is cleared; key 2 picks the middle card
  const draft = await page.evaluate(() => {
    const g = window.__game; g.resetParams(); g.reset(21); g.step(1); g.setHull(999);
    let n = 0;
    for (; n < 3000 && g.state.wavesCleared < 1; n++) {
      g.step(1);
      const w = g.state.wave; if (w.n >= 1 && !w.between && w.queue.length === 0 && g.state.enemies.every((e) => e.warn === 0)) for (const e of g.state.enemies) e.hp = -1;
    }
    g.step(1);
    const el = document.getElementById('draft');
    return { ticks: n, offer: g.draft(), visible: !el.hidden, cards: [...el.querySelectorAll('.card b')].map((b) => b.textContent), before: g.mods() };
  });
  await page.keyboard.press('2');
  const picked = await page.evaluate(() => { const g = window.__game; g.step(1); return { after: g.mods(), draft: g.draft(), hidden: document.getElementById('draft').hidden }; });
  const want = draft.offer && draft.offer.options[1];
  const effect = { wake: (b, a) => a.wake > b.wake, vortex: (b, a) => a.vortex > b.vortex, cooldown: (b, a) => a.cooldown < b.cooldown, calm: (b, a) => a.calm < b.calm, hull: (b, a) => a.maxHull === b.maxHull + 1 };
  rec('c_draft_after_wave', !!(draft.visible && draft.cards.length === 3 && picked.after.picks[0] === want && effect[want](draft.before, picked.after) && picked.hidden && !picked.draft),
    { ...draft, pressed: '2', picked: picked.after.picks, after: picked.after });

  // d. quality scaler: forced-high frame time steps it down; forced-low steps it back up.
  // Live: injected through the rAF loop. Then the full ladder through the synchronous feed.
  await G(page, 'setQuality', 0);
  await G(page, 'pause', false);
  const live = { down: null, up: null };
  await G(page, 'injectFrameTime', 40);
  let t0 = Date.now();
  await page.waitForFunction(() => window.__game.quality().level >= 1, null, { timeout: 120000 });
  live.down = { reached: (await G(page, 'quality')).level, seconds: (Date.now() - t0) / 1000 };
  await G(page, 'injectFrameTime', 8); t0 = Date.now();
  await page.waitForFunction(() => window.__game.quality().level === 0, null, { timeout: 240000 });
  live.up = { reached: (await G(page, 'quality')).level, seconds: (Date.now() - t0) / 1000 };
  await G(page, 'injectFrameTime', null); await G(page, 'pause', true);
  const ladder = await page.evaluate(() => {
    const g = window.__game, seen = [];
    for (let i = 0; i < 12; i++) { g.feedFrameTimes(45, 50); const q = g.quality(); seen.push([q.level, q.flowW, q.flowH, q.gridW, q.dyeW, q.iters]); }
    // the game still reads flow at the lowest level
    g.reset(3); g.step(1); g.setSandbox(true); g.dash(400, 450, 1, 0, 1); g.step(12);
    const v = g.sampleAt(500, 450), lowFlow = Math.hypot(v[0], v[1]);
    // back up: windows of headroom until level 0 (the wait doubles after a down that follows an up)
    let upWindows = 0;
    for (; upWindows < 80 && g.quality().level > 0; upWindows++) { const l0 = g.quality().level; g.feedFrameTimes(8, 120); const q = g.quality(); if (q.level !== l0) seen.push([q.level, q.flowW, q.flowH, q.gridW, q.dyeW, q.iters]); }
    return { seen, lowFlow, upWindows, gl: g.glErrors(), final: g.quality().level, changes: g.quality().changes.length };
  });
  const lv = ladder.seen.map((s) => s[0]);
  rec('d_quality_scaler', live.down.reached >= 1 && live.up.reached === 0 && Math.max(...lv) === 5 && ladder.final === 0 &&
      ladder.seen.every((s) => s[1] === 64 && s[2] === 36) && ladder.lowFlow > 20 && ladder.gl === 0,
    { note: 'injected frame times (SwiftShader frame times mean nothing); level 0 = full quality, 5 = lowest', live, levelsSeen: lv, levelDetail: ladder.seen, upWindowsToLevel0: ladder.upWindows, flowAtLowestLevel: ladder.lowFlow, glErrors: ladder.gl });
  }

  // ---- screenshots at 1920x1080
  if (SHOTS) {
    const sp = await open(1920, 1080);
    const shot = (name) => sp.screenshot({ path: join(root, 'shots', name) });
    const S = (fn, arg) => sp.evaluate(fn, arg);
    // rocks: a fight's worth of dashes around the rocks, dye wrapping around them
    await S(() => {
      const g = window.__game; g.reset(14); g.step(1); g.setSandbox(true); g.setHull(3);
      const R = g.rocks();
      for (let k = 0; k < 9; k++) { const r = R[k % R.length], s = k % 2 ? 1 : -1;
        const dx = r.x < 800 ? -1 : 1; g.dash(r.x - dx * (r.r + 260), r.y + s * r.r * 0.6, dx, -s * 0.12, s); g.step(30); }
      for (const [k, x, y] of [['drifter', 700, 300], ['drifter', 900, 600], ['heavy', 800, 450]]) g.spawnEnemy(k, x, y);
      g.aim(800, 450); g.step(30);
    });
    await shot('rocks.png');
    // new enemies: ribbons and anchors (some gripping, one torn loose), with a few drifters
    await S(() => {
      const g = window.__game; g.reset(15); g.step(1); g.setSandbox(true); g.setHull(3);
      [['ribbon', 640, 330], ['ribbon', 760, 600], ['ribbon', 1050, 380], ['anchor', 900, 300], ['anchor', 600, 560], ['anchor', 1150, 560],
        ['drifter', 820, 440], ['drifter', 980, 520]].forEach(([k, x, y]) => g.spawnEnemy(k, x, y));
      g.dash(300, 700, 1, -0.5, 1); g.step(26); g.dash(g.state.player.x, g.state.player.y, 1, 0.2, -1); g.step(20);
      g.aim(800, 470); g.step(4);
    });
    await shot('new-enemies.png');
    // boss wave: jump to wave 5, let the boss arrive, a dash in the water
    await S(() => {
      const g = window.__game; g.reset(16); g.step(1); g.setHull(3); g.jumpToWave(5);
      for (let i = 0; i < 135; i++) { g.step(1); if (i === 100) g.dash(500, 700, 1, -0.3, 1); }
      g.aim(800, 520); g.step(2);
    });
    await shot('boss.png');
    // draft: a cleared wave (cheat-killed), the cards over the live water
    await S(() => {
      const g = window.__game; g.reset(17); g.step(1); g.setHull(3);
      for (let n = 0; n < 3000 && g.state.wavesCleared < 1; n++) {
        if (n % 40 === 0) g.dash(g.state.player.x, g.state.player.y, Math.cos(n * 0.07), Math.sin(n * 0.11), n % 80 ? 1 : -1);
        g.step(1);
        const w = g.state.wave; if (w.n >= 1 && !w.between && w.queue.length === 0 && g.state.enemies.every((e) => e.warn === 0)) for (const e of g.state.enemies) e.hp = -1;
      }
      g.step(20);
    });
    await shot('draft.png');
    // game over with a top 5 (two earlier runs stored)
    await S(() => {
      try { localStorage.setItem('fluid-arena-top5', JSON.stringify([{ score: 18450, waves: 6, kills: 61, day: '2026-11-28' }, { score: 9200, waves: 3, kills: 30, day: '2026-11-28' }, { score: 2100, waves: 1, kills: 9, day: '2026-11-27' }])); } catch { /* ignore */ }
      const g = window.__game; g.reset(18); g.step(1); g.setSandbox(true); g.setHull(3);
      for (let i = 0; i < 6; i++) { g.spawnEnemy('drifter', 300 + i * 200, 300); g.state.enemies[i].hp = -1; }
      g.step(2); g.dash(400, 650, 1, -0.2, 1); g.step(40);
      g.setHull(1); const p = g.state.player; g.spawnEnemy('heavy', p.x + 4, p.y);
      for (let i = 0; i < 60 && g.mode !== 'over'; i++) g.step(1);
    });
    await sp.waitForTimeout(300);
    const top = await sp.evaluate(() => ({ mode: window.__game.mode, top5: window.__game.top5(), rows: document.querySelectorAll('#oTop li').length, me: document.querySelector('#oTop li.me')?.textContent || null }));
    await shot('gameover-top5.png');
    rec('top5_on_game_over', top.mode === 'over' && top.rows >= 1 && top.top5.length >= 1, top);
  }
} catch (e) { rec('harness', false, { error: String(e.stack || e) }); }
rec('e_console_errors', errors === 0 && pageErrors === 0, { consoleErrors: errors, pageErrors, warnings, note: 'warnings are Chrome readback performance notices' });
await browser.close(); server.close();
const failed = Object.entries(results).filter(([, v]) => v.pass === false).map(([k]) => k);
await writeFile(join(root, ONLY_SHOTS ? 'test/m3-shots-results.json' : 'test/m3-results.json'), JSON.stringify({ failed, consoleErrors: errors, pageErrors, warnings, errLog: errLog.slice(0, 20), results }, null, 2));
console.log(failed.length ? 'FAILED: ' + failed.join(', ') : 'all checks passed');
process.exit(failed.length ? 1 : 0);
