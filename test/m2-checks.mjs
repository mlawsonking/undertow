// Milestone 2 browser checks (Playwright Chromium, local static server). Writes test/m2-results.json
// and, unless --no-shots, screenshots at 1920x1080 into shots/.
// Headless Chromium uses SwiftShader (software GL): frame and readback times here mean nothing.
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, normalize } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = !process.argv.includes('--no-shots');
const ONLY_SHOTS = process.argv.includes('--shots-only'); // skip the slow checks (a-d)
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

let fightLog = null;
const results = {}; let errors = 0, pageErrors = 0, warnings = 0; const errLog = [];
const rec = (k, pass, data) => { results[k] = { pass, ...data }; console.log(k, pass, JSON.stringify(data).slice(0, 300)); };
const browser = await chromium.launch();
const c = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const page = await c.newPage();
page.on('console', (m) => { if (m.type() === 'error') { errors++; errLog.push(m.text()); } else if (m.type() === 'warning') warnings++; });
page.on('pageerror', (e) => { pageErrors++; errLog.push('pageerror: ' + e.message); });
const G = (fn, ...a) => page.evaluate(([f, a]) => { const r = window.__game[f](...a); return r === undefined ? null : r; }, [fn, a]);
const shot = async (name) => { if (SHOTS) await page.screenshot({ path: join(root, 'shots', name) }); };
try {
  await mkdir(join(root, 'shots'), { recursive: true });
  await page.goto(url); await page.waitForFunction(() => window.__game);
  if (!(await page.evaluate(() => window.__game.ok))) throw new Error('sim did not start: ' + await page.evaluate(() => window.__game.reason));
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2'); const e = gl.getExtension('WEBGL_debug_renderer_info');
    return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  const software = !renderer || /swiftshader|llvmpipe|software|softpipe|basic render/i.test(renderer);

  // Title (attract mode) screenshot
  await G('pause', true);
  await G('attract', 420);
  await shot('title.png');

  if (!ONLY_SHOTS) {
  // a. still water: waves spawning, no dashing, 600 ticks (10 s). Hull kept up so the run continues.
  await G('resetParams'); await G('reset', 1); await G('step', 1); await G('setHull', 999);
  const still = await page.evaluate(() => {
    const g = window.__game; let hurt = 0, kills = 0, maxSeen = 0, hits = 0;
    for (let i = 0; i < 600; i++) {
      g.step(1);
      for (const e of g.state.events) { if (e.type === 'hurt') hurt++; if (e.type === 'kill') kills++; if (e.type === 'hit') hits++; }
      maxSeen = Math.max(maxSeen, g.enemies().filter((e) => e.active).length);
    }
    const en = g.enemies();
    return { ticks: 600, enemiesAlive: en.length, maxActiveSeen: maxSeen, hurtEvents: hurt, kills, playerHits: hits,
      allFullHp: en.every((e) => e.hp === e.maxHp), flow: g.flowStats() };
  });
  rec('a_still_water_safe', still.maxActiveSeen >= 3 && still.hurtEvents === 0 && still.kills === 0 && still.allFullHp, still);

  // b. scripted dash past a placed enemy (spawning off)
  const fling = await page.evaluate(() => {
    const g = window.__game; g.reset(2); g.step(1); g.setSandbox(true); g.setHull(999);
    const out = {};
    const id = g.spawnEnemy('drifter', 820, 480); const hid = g.spawnEnemy('heavy', 1250, 200);
    g.dash(560, 450, 1, 0, 1);
    let killed = false, minHp = 1, cause = '';
    for (let i = 0; i < 180; i++) {
      g.step(1);
      for (const e of g.state.events) if (e.type === 'kill' && e.id === id) { killed = true; cause = e.cause; }
      const e = g.enemies().find((x) => x.id === id); if (e) minHp = Math.min(minHp, e.hp);
    }
    out.drifter = { killed, cause, minHp: killed ? 0 : minHp };
    // heavy: two dashes curving around it so the whirl eye sits on it
    g.dash(1100, 330, 1, -0.2, -1); for (let i = 0; i < 40; i++) g.step(1);
    g.dash(1400, 120, -0.3, 1, -1); let hk = false;
    for (let i = 0; i < 240; i++) { g.step(1); for (const e of g.state.events) if (e.type === 'kill' && e.id === hid) hk = true; }
    const h = g.enemies().find((x) => x.id === hid);
    out.heavy = { killed: hk, hp: h ? h.hp : 0, note: 'informational: heavies need a whirl eye' };
    return out;
  });
  rec('b_dash_flings_enemy', fling.drifter.killed || fling.drifter.minHp < 1, fling);
  }

  // Kill screenshot: a pack, one dash through it, capture just after the first kill
  await page.evaluate(() => {
    const g = window.__game; g.reset(4); g.step(1); g.setSandbox(true); g.setHull(3);
    const pts = [[700, 380], [760, 470], [820, 400], [880, 500], [940, 420], [1000, 360], [760, 560]];
    pts.forEach(([x, y], i) => g.spawnEnemy(i === 3 ? 'heavy' : i === 5 ? 'splitter' : 'drifter', x, y));
    g.dash(420, 470, 1, -0.15, 1);
    for (let i = 0; i < 200; i++) { g.step(1); if (g.state.events.some((e) => e.type === 'kill')) { g.step(3); break; } }
  });
  await shot('kill.png');
  if (!ONLY_SHOTS) {

  // c + d. 1,800 frames with enemies, dashing, waves on; GL errors and readback cost
  await page.evaluate(() => { const g = window.__game; g.reset(5); g.step(1); g.setHull(999); g.resetReadbackStats(); });

  for (let chunk = 0; chunk < 18; chunk++) {
    fightLog = await page.evaluate((chunk) => {
      const g = window.__game;
      for (let i = 0; i < 100; i++) {
        const t = chunk * 100 + i;
        if (t % 34 === 0) {
          const en = g.enemies().filter((e) => e.active); const p = g.state.player;
          let tx = 800 + 500 * Math.cos(t * 0.05), ty = 450 + 300 * Math.sin(t * 0.07);
          if (en.length) { const e = en[t % en.length]; tx = e.x; ty = e.y; }
          const dx = tx - p.x, dy = ty - p.y, l = Math.hypot(dx, dy) || 1, a = (t / 34) % 2 ? 0.5 : -0.5;
          const ux = dx / l, uy = dy / l;
          g.aim(tx, ty);
          if (l > 60) g.dash(p.x, p.y, ux * Math.cos(a) - uy * Math.sin(a), ux * Math.sin(a) + uy * Math.cos(a));
        }
        g.step(1);
      }
      return g.summary();
    }, chunk);
      }
  }
  // Midfight screenshot: a scripted scene, waves on, several enemy types, a few dashes
  await page.evaluate(() => {
    const g = window.__game; g.reset(6); g.step(1); g.setSandbox(true); g.setHull(3);
    const kinds = ['drifter', 'drifter', 'heavy', 'drifter', 'splitter', 'drifter', 'heavy', 'drifter', 'splitter', 'drifter'];
    kinds.forEach((k, i) => g.spawnEnemy(k, 250 + (i % 5) * 300, 220 + Math.floor(i / 5) * 420));
    g.dash(300, 650, 1, -0.4); for (let i = 0; i < 38; i++) g.step(1);
    for (let k = 0; k < 6; k++) { // dash at the nearest enemy each time, slightly to one side
      const p = g.state.player; let best = null, bd = 1e9;
      for (const e of g.enemies()) { const d = Math.hypot(e.x - p.x, e.y - p.y); if (e.active && d < bd) { bd = d; best = e; } }
      if (best) { const dx = best.x - p.x, dy = best.y - p.y, l = Math.hypot(dx, dy) || 1, a = k % 2 ? 0.25 : -0.25;
        g.dash(p.x, p.y, (dx * Math.cos(a) - dy * Math.sin(a)) / l, (dx * Math.sin(a) + dy * Math.cos(a)) / l); }
      for (let i = 0; i < 34; i++) g.step(1);
    }
    g.aim(900, 500); g.step(6);
  });
  await shot('midfight.png');
  if (!ONLY_SHOTS) {
  const glErr = await G('glErrors');
  rec('c_gl_errors_1800_frames', glErr === 0, { glErrors: glErr, frames: 1800, end: fightLog });
  const rb = await G('readbackStats');
  rec('d_readback_cost', null, { status: software ? 'measured, but meaningless here: software GL (SwiftShader); take time includes waiting for the whole tick of GPU work' : 'measured on hardware GL', renderer, ...rb });
  }

  // Panel screenshot (in a fight)
  await G('togglePanel', true); await G('step', 1); await shot('panel.png'); await G('togglePanel', false);

  // Game over: last hull pip, an enemy on the player
  const over = await page.evaluate(() => {
    const g = window.__game; g.setSandbox(true); g.setHull(1);
    const p = g.state.player; g.spawnEnemy('heavy', p.x + 4, p.y);
    for (let i = 0; i < 60 && g.mode !== 'over'; i++) g.step(1);
    return { mode: g.mode, overlayVisible: !document.getElementById('over').hidden, text: document.getElementById('over').innerText };
  });
  await page.waitForTimeout(300);
  await shot('gameover.png');
  const best = await page.evaluate(() => { try { return localStorage.getItem('fluid-arena-best'); } catch { return 'storage threw'; } });
  rec('run_loop_game_over', over.mode === 'over' && over.overlayVisible, { ...over, storedBest: best });
  await page.waitForTimeout(3000); // restart is accepted 0.6 s (game clock) after the overlay
  await page.keyboard.press('Enter');
  const after = await G('summary');
  rec('quick_restart', after.mode === 'play' && after.hull > 0 && after.score === 0, after);
} catch (e) { rec('harness', false, { error: String(e.stack || e) }); }
rec('e_console_errors', errors === 0 && pageErrors === 0, { consoleErrors: errors, pageErrors, warnings, note: 'warnings are Chrome readback performance notices' });
await browser.close(); server.close();
const failed = Object.entries(results).filter(([, v]) => v.pass === false).map(([k]) => k);
await writeFile(join(root, ONLY_SHOTS ? 'test/m2-shots-results.json' : 'test/m2-results.json'), JSON.stringify({ failed, consoleErrors: errors, pageErrors, warnings, errLog, results }, null, 2));
console.log(failed.length ? 'FAILED: ' + failed.join(', ') : 'all checks passed');
process.exit(failed.length ? 1 : 0);
