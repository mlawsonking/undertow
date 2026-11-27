import http from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, normalize } from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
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

const MIN_VORT_RISE = 1.0, DECAY_FRACTION = 0.9, EPS_V = 1e-3;
const results = {}; let errors = 0, pageErrors = 0, warnings = 0; const errLog = [];
const rec = (k, pass, data) => { results[k] = { pass, ...data }; };
function watch(page, tag) {
  page.on('console', (m) => { if (m.type() === 'error') { errors++; errLog.push(`${tag}: ${m.text()}`); } else if (m.type() === 'warning') warnings++; });
  page.on('pageerror', (e) => { pageErrors++; errLog.push(`${tag} pageerror: ${e.message}`); });
}
const browser = await chromium.launch();
try {
  // 1. no WebGL2
  {
    const c = await browser.newContext(); const page = await c.newPage();
    const before = [errors, pageErrors]; watch(page, 'nogl');
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (t, ...a) { return t === 'webgl2' ? null : orig.call(this, t, ...a); };
    });
    await page.goto(url); await page.waitForTimeout(500);
    const g = await page.evaluate(() => ({ ok: window.__game?.ok, msg: document.getElementById('msg')?.textContent || '' }));
    const e = errors - before[0], pe = pageErrors - before[1];
    rec('1_no_webgl2', g.ok === false && g.msg.length > 0 && e === 0 && pe === 0, { message: g.msg, consoleErrors: e, pageErrors: pe });
    await c.close();
  }
  // main context with gamepad shim
  const c = await browser.newContext({ viewport: { width: 1280, height: 720 } }); const page = await c.newPage(); watch(page, 'main');
  await page.addInitScript(() => {
    window.__pad = null;
    navigator.getGamepads = () => [window.__pad];
  });
  await page.goto(url); await page.waitForFunction(() => window.__game);
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2'); if (!gl) return null;
    const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  const G = (fn, ...a) => page.evaluate(([f, a]) => { const r = window.__game[f](...a); return r === undefined ? null : r; }, [fn, a]);
  const stats = () => G('fluidStats');
  const ok = await page.evaluate(() => window.__game.ok);
  if (!ok) throw new Error('WebGL2 sim did not start in main context: ' + await page.evaluate(() => window.__game.reason));

  // 2 + 3. 600 frames, GL errors, frame time (live rAF)
  await G('resetParams'); await G('reset', 1); await G('resetFrameStats');
  await page.mouse.click(640, 360); // start
  await page.evaluate(async () => { const g = window.__game; let n = 0; await new Promise((r) => { const f = () => { if (++n % 20 === 0) g.dash(300 + (n % 7) * 200, 300 + (n % 5) * 200, 1, 0.3); if (n >= 600) r(); else requestAnimationFrame(f); }; f(); }); });
  const glErr = await G('glErrors'); const fs = await G('frameStats');
  rec('2_gl_errors_600_frames', glErr === 0, { glErrors: glErr, rafFrames: 600 });
  const real = renderer && !/swiftshader|llvmpipe|software|softpipe|basic render/i.test(renderer);
  rec('3_frame_time', null, { status: real ? 'measured' : 'not measurable here (software GL)', renderer, ...fs, ...(real ? { pass: fs.medianMs <= 16.7 && fs.p99Ms <= 25 } : {}) });
  if (real) results['3_frame_time'].pass = results['3_frame_time'].pass;

  // 4. vorticity
  await G('pause', true); await G('resetParams'); await G('reset', 1); await G('step', 30);
  const pre = await stats();
  const accepted = await G('dash', 640, 700, 1, 0, 1);
  await G('step', 1); const f0 = await stats(); const series = { 0: f0.totalAbsVorticity };
  let done = 1;
  for (const k of [60, 300, 600]) { await G('step', k - done + 1); done = k + 1; series[k] = (await stats()).totalAbsVorticity; }
  const rise = f0.totalAbsVorticity - pre.totalAbsVorticity;
  const peak = Math.max(...Object.values(series));
  rec('4_dash_vorticity', accepted && rise >= MIN_VORT_RISE && series[600] < series[0] * DECAY_FRACTION && series[600] < series[300] ,
    { minRiseRequired: MIN_VORT_RISE, preDash: pre.totalAbsVorticity, rise, framesAfter: series, peak, decayRequired: `frame600 < ${DECAY_FRACTION}*frame0 and < frame300` });

  // 5. still fluid
  await G('reset', 1); let maxV = 0;
  for (let i = 0; i < 300; i++) { await G('step', 1); if (i % 10 === 9) maxV = Math.max(maxV, (await stats()).maxVelocity); }
  rec('5_still_fluid', maxV < EPS_V, { epsilon: EPS_V, maxVelocitySampledEvery10Frames: maxV });

  // 6. same-machine dye hash
  const seq = async () => {
    await G('resetParams'); await G('reset', 7);
    for (let i = 0; i < 8; i++) { await G('dash', 200 + i * 180, 300 + (i % 3) * 200, Math.cos(i), Math.sin(i), i % 2 ? 1 : -1); await G('step', 90); }
    return G('dyeHash');
  };
  const h1 = await seq(), h2 = await seq();
  rec('6_dye_hash_repeat', h1 != null && h1 === h2, { hash1: h1, hash2: h2 });

  // 7. smoke test
  const sm = spawnSync('node', ['test/smoke.test.mjs'], { cwd: root, encoding: 'utf8' });
  rec('7_engine_smoke', sm.status === 0, { exitCode: sm.status, tail: (sm.stdout + sm.stderr).trim().split('\n').slice(-4) });

  // 8. inputs
  const cd = await page.evaluate(() => window.__game.params.dashCooldown);
  const settle = async () => { await G('reset', 1); await G('step', 2); };
  const vort = async () => (await stats()).totalAbsVorticity;
  const inputs = {};
  await settle(); await page.mouse.click(400, 300); await G('step', 1); inputs.mouseVorticity = await vort();
  await settle(); await page.keyboard.press('Space'); await G('step', 1); inputs.spaceVorticity = await vort();
  await settle(); inputs.cooldownFirst = await G('dash', 500, 300, 1, 0); await G('step', 1);
  inputs.cooldownSecond = await G('dash', 500, 300, 1, 0);
  await G('step', 600); inputs.afterCooldown = await G('dash', 500, 300, 1, 0);
  rec('8_mouse_space_cooldown', inputs.mouseVorticity > 0 && inputs.spaceVorticity > 0 && inputs.cooldownFirst === true && inputs.cooldownSecond === false && inputs.afterCooldown === true, { dashCooldownParam: cd, ...inputs });
  // gamepad (live loop)
  await G('reset', 1); await G('pause', false);
  await page.evaluate(() => { window.__pad = { connected: true, axes: [1, 0], buttons: [{ pressed: true, value: 1 }] }; });
  await page.waitForTimeout(400);
  await page.evaluate(() => { window.__pad = { connected: true, axes: [0, 0], buttons: [{ pressed: false, value: 0 }] }; });
  const gv = await vort(); await G('pause', true);
  rec('8b_gamepad', gv > 0, { vorticityAfterSyntheticPadPress: gv, note: 'navigator.getGamepads shimmed' });
} catch (e) { rec('harness', false, { error: String(e.stack || e) }); }
await browser.close(); server.close();
const flat = Object.entries(results);
const failed = flat.filter(([k, v]) => v.pass === false).map(([k]) => k);
const out = { consoleErrors: errors, pageErrors, warnings, errLog, failed, results };
await writeFile(join(root, 'test/m1-results.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
process.exit(failed.length || errors || pageErrors ? 1 : 0);
