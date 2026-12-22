// GPU fluid: semi-Lagrangian advection of velocity and dye, vorticity confinement,
// Jacobi pressure projection, slow dye fade. Grid axes match the arena (texel row 0 = arena y 0).
// Velocity is stored in arena units per second.
// Milestone 3: solid rocks. A mask (1 = solid) at velocity-grid resolution is rasterized from the
// engine's rock circles; velocity is zero inside (no-slip), divergence sees zero velocity in solid
// neighbours, pressure and its gradient use Neumann boundaries (solid neighbour = centre value),
// and the gameplay flow readback ignores solid cells. Quality levels can change the dye grid,
// pressure iterations and velocity grid at run time; the readback grid stays FLOW.w x FLOW.h.
// Milestone 4: an optional steady current (the Millrace). A body force along +x, a function of y,
// balances the velocity decay exactly, so the steady state is the current profile and everything
// the player stirs adds on top of it. With a current the velocity grid is periodic left to right
// (the water passes through the grates at both ends); dye is not: it leaves on the right and clean
// water comes in on the left. Without a current (the Basin) nothing here changes.
import { program, makeQuad, target, doubleTarget, clearTarget, pass, freeTarget } from './glutil.js';

const ADVECT = `
uniform sampler2D uVel, uSrc, uMask; uniform vec2 uArena; uniform float uDt, uKeep, uMaskOn;
void main(){
  if (uMaskOn > 0.5 && texture(uMask, vUv).x > 0.5) { o = vec4(0.0); return; }
  vec2 v = texture(uVel, vUv).xy; o = uKeep * texture(uSrc, vUv - uDt * v / uArena);
}`;

// Solid mask from up to 8 rock circles (arena units), sampled at texel centres.
const MASK = `
uniform vec2 uArena; uniform int uN; uniform vec3 uRock[8];
void main(){
  vec2 p = vUv * uArena; float s = 0.0;
  for (int i = 0; i < 8; i++) { if (i >= uN) break; if (length(p - uRock[i].xy) < uRock[i].z) s = 1.0; }
  o = vec4(s, 0, 0, 1);
}`;

// Current profile u(y) = U * (floor + (1 - floor) * (1 - smoothstep(core, core + edge, |y - y0|))),
// the same as engine.js currentAt. uCur = (U, y0, core, edge).
const PROFILE = `
uniform vec4 uCur; uniform float uFloor;
float prof(float y){ return uCur.x * (uFloor + (1.0 - uFloor) * (1.0 - smoothstep(uCur.z, uCur.z + uCur.w, abs(y - uCur.y)))); }`;
const FORCE = PROFILE + `
uniform sampler2D uVel, uMask; uniform vec2 uArena; uniform float uK, uBase;
void main(){
  if (texture(uMask, vUv).x > 0.5) { o = vec4(0, 0, 0, 1); return; }
  vec2 v = uBase * texture(uVel, vUv).xy;
  v.x += prof(vUv.y * uArena.y) * uK;
  o = vec4(v, 0, 1);
}`;

const SPLAT = `
uniform sampler2D uSrc; uniform vec2 uArena, uA, uB, uCenter; uniform float uR, uSwirl, uSwirlR; uniform vec3 uVal;
void main(){
  vec2 p = vUv * uArena, ab = uB - uA;
  float t = clamp(dot(p - uA, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  float d = length(p - (uA + ab * t));
  vec3 add = uVal * exp(-d * d / (uR * uR));
  vec2 q = p - uCenter;
  add.xy += uSwirl * vec2(-q.y, q.x) / uSwirlR * exp(-dot(q, q) / (uSwirlR * uSwirlR));
  vec4 s = texture(uSrc, vUv);
  o = vec4(s.xyz + add, 1.0);
}`;

const CURL = `
uniform sampler2D uVel; uniform vec2 uT;
void main(){
  float L = texture(uVel, vUv - vec2(uT.x, 0)).y, R = texture(uVel, vUv + vec2(uT.x, 0)).y;
  float B = texture(uVel, vUv - vec2(0, uT.y)).x, T = texture(uVel, vUv + vec2(0, uT.y)).x;
  o = vec4(0.5 * ((R - L) - (T - B)), 0, 0, 1);
}`;

const VORTICITY = `
uniform sampler2D uVel, uCurl, uMask; uniform vec2 uT; uniform float uC, uDt, uCell;
void main(){
  if (texture(uMask, vUv).x > 0.5) { o = vec4(0, 0, 0, 1); return; }
  float L = texture(uCurl, vUv - vec2(uT.x, 0)).x, R = texture(uCurl, vUv + vec2(uT.x, 0)).x;
  float B = texture(uCurl, vUv - vec2(0, uT.y)).x, T = texture(uCurl, vUv + vec2(0, uT.y)).x;
  float C = texture(uCurl, vUv).x;
  vec2 f = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  // Confinement only sharpens real whirls (|w| above ~2/s); weaker swirl is left to dissipate,
  // otherwise confinement feeds on numerical noise and the field never settles.
  float gate = smoothstep(2.0, 6.0, abs(C) / uCell);
  f = f / (length(f) + 1e-4) * uC * C * gate * vec2(1, -1);
  vec2 v = texture(uVel, vUv).xy + f * uDt;
  o = vec4(clamp(v, -8000.0, 8000.0), 0, 1);
}`;

const DIVERGENCE = `
uniform sampler2D uVel, uMask; uniform vec2 uT; uniform float uWrapX;
float M(vec2 uv){ return texture(uMask, uv).x; }
void main(){
  if (M(vUv) > 0.5) { o = vec4(0, 0, 0, 1); return; }
  vec2 C = texture(uVel, vUv).xy;
  float L = texture(uVel, vUv - vec2(uT.x, 0)).x, R = texture(uVel, vUv + vec2(uT.x, 0)).x;
  float B = texture(uVel, vUv - vec2(0, uT.y)).y, T = texture(uVel, vUv + vec2(0, uT.y)).y;
  if (uWrapX < 0.5) { if (vUv.x - uT.x < 0.0) L = -C.x;  if (vUv.x + uT.x > 1.0) R = -C.x; } // periodic: texture wraps
  if (vUv.y - uT.y < 0.0) B = -C.y;  if (vUv.y + uT.y > 1.0) T = -C.y;
  if (M(vUv - vec2(uT.x, 0)) > 0.5) L = 0.0;  if (M(vUv + vec2(uT.x, 0)) > 0.5) R = 0.0; // rocks: no flow through
  if (M(vUv - vec2(0, uT.y)) > 0.5) B = 0.0;  if (M(vUv + vec2(0, uT.y)) > 0.5) T = 0.0;
  o = vec4(0.5 * (R - L + T - B), 0, 0, 1);
}`;

const PRESSURE = `
uniform sampler2D uP, uDiv, uMask; uniform vec2 uT;
void main(){
  float C = texture(uP, vUv).x;
  float L = texture(uP, vUv - vec2(uT.x, 0)).x, R = texture(uP, vUv + vec2(uT.x, 0)).x;
  float B = texture(uP, vUv - vec2(0, uT.y)).x, T = texture(uP, vUv + vec2(0, uT.y)).x;
  if (texture(uMask, vUv - vec2(uT.x, 0)).x > 0.5) L = C;  if (texture(uMask, vUv + vec2(uT.x, 0)).x > 0.5) R = C;
  if (texture(uMask, vUv - vec2(0, uT.y)).x > 0.5) B = C;  if (texture(uMask, vUv + vec2(0, uT.y)).x > 0.5) T = C;
  o = vec4(0.25 * (L + R + B + T - texture(uDiv, vUv).x), 0, 0, 1);
}`;

const GRADIENT = `
uniform sampler2D uP, uVel, uMask; uniform vec2 uT;
void main(){
  if (texture(uMask, vUv).x > 0.5) { o = vec4(0, 0, 0, 1); return; }
  float C = texture(uP, vUv).x;
  float L = texture(uP, vUv - vec2(uT.x, 0)).x, R = texture(uP, vUv + vec2(uT.x, 0)).x;
  float B = texture(uP, vUv - vec2(0, uT.y)).x, T = texture(uP, vUv + vec2(0, uT.y)).x;
  if (texture(uMask, vUv - vec2(uT.x, 0)).x > 0.5) L = C;  if (texture(uMask, vUv + vec2(uT.x, 0)).x > 0.5) R = C;
  if (texture(uMask, vUv - vec2(0, uT.y)).x > 0.5) B = C;  if (texture(uMask, vUv + vec2(0, uT.y)).x > 0.5) T = C;
  vec2 v = texture(uVel, vUv).xy - 0.5 * vec2(R - L, T - B);
  o = vec4(v, 0, 1);
}`;

const SCALE = `
uniform sampler2D uSrc; uniform float uK;
void main(){ o = uK * texture(uSrc, vUv); }`;

// Stats: each output texel covers a uBlock x uBlock patch; x = sum |curl| (raw), y = max |v|.
const STATS = `
uniform sampler2D uVel; uniform int uBlock; uniform ivec2 uRes;
float vx(ivec2 c){ return texelFetch(uVel, clamp(c, ivec2(0), uRes - 1), 0).x; }
float vy(ivec2 c){ return texelFetch(uVel, clamp(c, ivec2(0), uRes - 1), 0).y; }
void main(){
  ivec2 o0 = ivec2(gl_FragCoord.xy) * uBlock;
  float s = 0.0, m = 0.0;
  for (int j = 0; j < uBlock; j++) for (int i = 0; i < uBlock; i++) {
    ivec2 c = o0 + ivec2(i, j);
    if (c.x >= uRes.x || c.y >= uRes.y) continue;
    m = max(m, length(texelFetch(uVel, c, 0).xy));
    s += abs(0.5 * ((vy(c + ivec2(1, 0)) - vy(c - ivec2(1, 0))) - (vx(c + ivec2(0, 1)) - vx(c - ivec2(0, 1)))));
  }
  o = vec4(s, m, 0, 1);
}`;

// MacCormack correction for dye: forward + half the round-trip error, clamped to the source
// neighbourhood so it cannot ring. Keeps filaments sharp instead of blurring into puffs.
const MACCORMACK = `
uniform sampler2D uVel, uSrc, uFwd, uBack; uniform vec2 uArena, uTexel; uniform float uDt, uKeep, uInflow;
void main(){
  vec2 v = texture(uVel, vUv).xy;
  vec2 p = vUv - uDt * v / uArena;
  if (uInflow > 0.5 && p.x < 0.0) { o = vec4(0.0); return; } // clean water flows in through the upstream grate
  vec4 r = texture(uFwd, vUv) + 0.3 * (texture(uSrc, vUv) - texture(uBack, vUv)); // damped correction (full 0.5 stair-steps in fast flow)
  vec2 c = (floor(p / uTexel - 0.5) + 0.5) * uTexel;
  vec4 a = texture(uSrc, c), b = texture(uSrc, c + vec2(uTexel.x, 0.0));
  vec4 e = texture(uSrc, c + vec2(0.0, uTexel.y)), d = texture(uSrc, c + uTexel);
  r = clamp(r, min(min(a, b), min(e, d)), max(max(a, b), max(e, d)));
  o = uKeep * max(r, vec4(0.0));
}`;

// Coarse gameplay flow: each texel averages a uBlock x uBlock block of the velocity grid
// (4 at full grid, 3 or 2 at lower quality levels, so the output is always FLOW.w x FLOW.h).
// Solid (rock) cells are left out; a solid neighbour counts as the centre value (one-sided
// derivative), so the rock wall itself does not read as shear. Output (vx, vy, curl 1/s, strain 1/s).
const FLOWSAMPLE = `
uniform sampler2D uVel, uMask; uniform ivec2 uRes; uniform float uInvCell, uWrapX; uniform int uBlock;
ivec2 W(ivec2 c){ if (uWrapX > 0.5) c.x = (c.x + uRes.x) % uRes.x; return clamp(c, ivec2(0), uRes - 1); }
vec2 V(ivec2 c){ return texelFetch(uVel, W(c), 0).xy; }
bool S(ivec2 c){ return texelFetch(uMask, W(c), 0).x > 0.5; }
vec2 N(ivec2 c, vec2 fallback){ return S(c) ? fallback : V(c); }
void main(){
  ivec2 o0 = ivec2(gl_FragCoord.xy) * uBlock;
  vec2 sv = vec2(0.0); float sc = 0.0, ss = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    if (i >= uBlock || j >= uBlock) continue;
    ivec2 c = o0 + ivec2(i, j);
    if (S(c)) continue;
    vec2 v = V(c);
    sv += v;
    vec2 dx = 0.5 * (N(c + ivec2(1, 0), v) - N(c - ivec2(1, 0), v));
    vec2 dy = 0.5 * (N(c + ivec2(0, 1), v) - N(c - ivec2(0, 1), v));
    sc += dx.y - dy.x;
    ss += length(vec2(dx.x - dy.y, dy.x + dx.y));
  }
  float k = 1.0 / float(uBlock * uBlock); // solid cells count as still water in the average
  o = vec4(sv * k, sc * k * uInvCell, ss * k * uInvCell);
}`;

// Kill burst: a bright core and a petalled ring of dye that the flow then smears.
const BURST = `
uniform sampler2D uSrc; uniform vec2 uArena, uC; uniform float uR, uSeed; uniform vec3 uCol;
void main(){
  vec2 p = vUv * uArena - uC; float d = length(p), a = atan(p.y, p.x);
  float petals = 0.5 + 0.5 * cos(a * 7.0 + uSeed);
  float ring = exp(-pow((d - uR) / (uR * 0.22), 2.0)) * (0.25 + 0.75 * petals * petals);
  float core = exp(-d * d / (uR * uR * 0.12));
  o = vec4(texture(uSrc, vUv).rgb + uCol * (ring * 0.9 + core * 1.6), 1.0);
}`;

// Up to 24 small dye dots (M4: also the Millrace's current streamers) in one pass (enemies bleeding colour while they take damage).
const DOTS = `
uniform sampler2D uSrc; uniform vec2 uArena; uniform int uN; uniform vec4 uDot[24]; uniform vec3 uDotCol[24];
void main(){
  vec2 p = vUv * uArena; vec3 add = vec3(0.0);
  for (int i = 0; i < 24; i++) { if (i >= uN) break; vec2 q = p - uDot[i].xy; add += uDotCol[i] * uDot[i].w * exp(-dot(q, q) / (uDot[i].z * uDot[i].z)); }
  o = vec4(texture(uSrc, vUv).rgb + add, 1.0);
}`;

const SAMPLE = `
uniform sampler2D uSrc; uniform vec2 uSize;
void main(){ o = texture(uSrc, gl_FragCoord.xy / uSize); }`;

function hsv(h, s, v) {
  const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}

export function createFluid(gl, SIM, arena, FLOW) {
  const quad = makeQuad(gl);
  const P = {
    advect: program(gl, ADVECT), splat: program(gl, SPLAT), curl: program(gl, CURL),
    vort: program(gl, VORTICITY), div: program(gl, DIVERGENCE), pres: program(gl, PRESSURE),
    grad: program(gl, GRADIENT), scale: program(gl, SCALE), stats: program(gl, STATS), sample: program(gl, SAMPLE),
    mac: program(gl, MACCORMACK), flow: program(gl, FLOWSAMPLE), burst: program(gl, BURST), dots: program(gl, DOTS),
    mask: program(gl, MASK), force: program(gl, FORCE),
  };
  // Current resolution (the quality scaler may change it; see setQuality).
  const cfg = { W: SIM.gridW, H: SIM.gridH, dyeW: SIM.dyeW, dyeH: SIM.dyeH, iters: SIM.pressureIters };
  const FW = FLOW.w, FH = FLOW.h;
  const BLOCK = 8;
  let vel, dye, pres, curl, div, mask, stats, tmpA, tmpB, T, cell, flowBlock;
  const hashT = target(gl, 64, 36, gl.RGBA32F, gl.FLOAT, gl.NEAREST);
  const flowT = target(gl, FW, FH, gl.RGBA32F, gl.FLOAT, gl.NEAREST);
  const H16 = [gl.RGBA16F, gl.HALF_FLOAT, gl.NEAREST];
  // (Re)allocate the velocity-grid targets; old contents are resampled so a quality step does not pop.
  const resample = (src, dst) => { pass(gl, P.sample, dst, { uSrc: src.tex }, (u) => gl.uniform2f(u.uSize, dst.w, dst.h)); };
  function allocGrid(W, H) {
    if (W % FW || H % FH || W / FW !== H / FH || W / FW > 4) throw new Error('velocity grid must be FLOW grid x 2, 3 or 4');
    gl.bindVertexArray(quad); gl.disable(gl.BLEND);
    const nv = doubleTarget(gl, W, H);
    if (vel) { resample(vel.read, nv.read); for (const t of [vel.read, vel.write, pres.read, pres.write, curl, div, mask, stats]) freeTarget(gl, t); }
    else { clearTarget(gl, nv.read); }
    clearTarget(gl, nv.write);
    vel = nv;
    pres = doubleTarget(gl, W, H, ...H16); clearTarget(gl, pres.read); clearTarget(gl, pres.write);
    curl = target(gl, W, H, ...H16); div = target(gl, W, H, ...H16);
    mask = target(gl, W, H, ...H16);
    stats = target(gl, Math.ceil(W / BLOCK), Math.ceil(H / BLOCK), gl.RGBA32F, gl.FLOAT, gl.NEAREST);
    cfg.W = W; cfg.H = H; T = [1 / W, 1 / H]; cell = arena.w / W; flowBlock = W / FW;
    applyWrap();
    buildMask();
  }
  function allocDye(w, h) {
    gl.bindVertexArray(quad); gl.disable(gl.BLEND);
    const nd = doubleTarget(gl, w, h);
    if (dye) { resample(dye.read, nd.read); for (const t of [dye.read, dye.write, tmpA, tmpB]) freeTarget(gl, t); }
    else clearTarget(gl, nd.read);
    clearTarget(gl, nd.write);
    dye = nd; tmpA = target(gl, w, h); tmpB = target(gl, w, h);
    cfg.dyeW = w; cfg.dyeH = h;
  }
  // ---- rocks: the engine's circles, rasterized into the solid mask
  let rocks = [], rockKey = '';
  const rockData = new Float32Array(24);
  function buildMask() {
    if (!mask) return;
    rockData.fill(0);
    const n = Math.min(8, rocks.length);
    for (let i = 0; i < n; i++) rockData.set([rocks[i].x, rocks[i].y, rocks[i].r], i * 3);
    gl.bindVertexArray(quad);
    pass(gl, P.mask, mask, {}, (u) => { gl.uniform2f(u.uArena, arena.w, arena.h); gl.uniform1i(u.uN, n); gl.uniform3fv(u['uRock[0]'], rockData); });
  }
  function setRocks(list) {
    const key = JSON.stringify(list || []);
    if (key === rockKey) return false;
    rockKey = key; rocks = (list || []).map((k) => ({ x: k.x, y: k.y, r: k.r }));
    buildMask();
    return true;
  }
  // ---- current (Millrace): { u, y0, core, edge, floor } or null
  let current = null, curKey = 'null';
  function applyWrap() {
    if (!vel) return;
    const mode = current ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    for (const t of [vel.read, vel.write, pres.read, pres.write, curl, div, mask]) {
      gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, mode);
    }
  }
  // Returns true if it changed. The caller resets the fluid after a change (newRun does).
  function setCurrent(c) {
    const key = JSON.stringify(c || null);
    if (key === curKey) return false;
    curKey = key; current = c ? { ...c } : null;
    applyWrap();
    return true;
  }
  const curUniforms = (u) => {
    gl.uniform4f(u.uCur, current.u, current.y0, current.core, current.edge); gl.uniform1f(u.uFloor, current.floor);
    gl.uniform2f(u.uArena, arena.w, arena.h);
  };
  // the steady current, written into both velocity buffers (start of a run)
  function fillCurrent() {
    gl.bindVertexArray(quad); gl.disable(gl.BLEND);
    for (let i = 0; i < 2; i++) {
      pass(gl, P.force, vel.write, { uVel: vel.read.tex, uMask: mask.tex }, (u) => { curUniforms(u); gl.uniform1f(u.uK, 1); gl.uniform1f(u.uBase, 0); });
      vel.swap();
    }
  }
  allocGrid(cfg.W, cfg.H);
  allocDye(cfg.dyeW, cfg.dyeH);

  // Gameplay flow readback: render the coarse grid, read it into a PBO with a fence, and
  // consume it on the next tick (fixed one-tick latency, so the data the engine sees does not
  // depend on timing). getBufferSubData only blocks if the GPU has not finished.
  const pbo = gl.createBuffer();
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
  gl.bufferData(gl.PIXEL_PACK_BUFFER, FW * FH * 16, gl.STREAM_READ);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  const flow = { w: FW, h: FH, data: new Float32Array(FW * FH * 4) };
  let pending = false, fence = null, discard = false;
  const rb = { reads: 0, readyWithoutWait: 0, requestMs: 0, takeMs: 0, maxTakeMs: 0 };

  function reset() {
    for (const t of [vel.read, vel.write, dye.read, dye.write, pres.read, pres.write, curl, div, tmpA, tmpB]) clearTarget(gl, t);
    // A read still in flight is consumed and discarded on the next take (zero flow after reset).
    discard = pending; flow.data.fill(0);
    if (current) fillCurrent();
  }

  // Quality: { dyeW, dyeH, iters, gridW, gridH }. Game logic is untouched: the readback grid is
  // always FW x FH in arena coordinates.
  function setQuality(q) {
    if (q.gridW !== cfg.W || q.gridH !== cfg.H) allocGrid(q.gridW, q.gridH);
    if (q.dyeW !== cfg.dyeW || q.dyeH !== cfg.dyeH) allocDye(q.dyeW, q.dyeH);
    cfg.iters = q.iters;
  }

  function requestFlow() {
    const t0 = performance.now();
    gl.bindVertexArray(quad);
    pass(gl, P.flow, flowT, { uVel: vel.read.tex, uMask: mask.tex }, (u) => {
      gl.uniform2i(u.uRes, cfg.W, cfg.H); gl.uniform1f(u.uInvCell, 1 / cell); gl.uniform1i(u.uBlock, flowBlock); gl.uniform1f(u.uWrapX, current ? 1 : 0);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, flowT.fbo);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.readPixels(0, 0, FW, FH, gl.RGBA, gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    pending = true;
    rb.requestMs += performance.now() - t0;
  }

  // Returns the flow grid requested last tick (zero flow right after a reset).
  function takeFlow() {
    if (!pending || !fence) return flow; // no fence: the graphics context was lost mid-frame
    const t0 = performance.now();
    if (gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.SIGNALED) rb.readyWithoutWait++;
    gl.deleteSync(fence); fence = null;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, flow.data);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    pending = false;
    if (discard) { discard = false; flow.data.fill(0); }
    const ms = performance.now() - t0;
    rb.reads++; rb.takeMs += ms; rb.maxTakeMs = Math.max(rb.maxTakeMs, ms);
    return flow;
  }
  function readbackStats() {
    const n = Math.max(1, rb.reads);
    return { reads: rb.reads, meanRequestMs: rb.requestMs / n, meanTakeMs: rb.takeMs / n, maxTakeMs: rb.maxTakeMs,
      meanTotalMs: (rb.requestMs + rb.takeMs) / n, readyWithoutWait: rb.readyWithoutWait, bytesPerRead: FW * FH * 16 };
  }
  function resetReadbackStats() { Object.assign(rb, { reads: 0, readyWithoutWait: 0, requestMs: 0, takeMs: 0, maxTakeMs: 0 }); }
  reset();

  function splat(d, a, b, r, val, center = [0, 0], swirl = 0, swirlR = 1) {
    pass(gl, P.splat, d.write, { uSrc: d.read.tex }, (u) => {
      gl.uniform2f(u.uArena, arena.w, arena.h);
      gl.uniform2f(u.uA, a[0], a[1]); gl.uniform2f(u.uB, b[0], b[1]);
      gl.uniform1f(u.uR, r); gl.uniform3f(u.uVal, val[0], val[1], val[2]);
      gl.uniform2f(u.uCenter, center[0], center[1]); gl.uniform1f(u.uSwirl, swirl); gl.uniform1f(u.uSwirlR, swirlR);
    });
    d.swap();
  }

  // One fixed step. wake: engine wake segments; params: tuning values.
  // fx: { bursts: [{x, y, r, col, seed}], dots: [{x, y, r, a, col}] } dye-only additions.
  function step(dt, wake, params, fx = null) {
    gl.bindVertexArray(quad);
    gl.disable(gl.BLEND);
    for (const w of wake) {
      const a = [w.x0, w.y0], b = [w.x1, w.y1];
      const k = w.speed * params.wake;
      const wr = w.radius || SIM.wakeRadius, vm = w.vortexMul || 1; // upgrades (engine state)
      splat(vel, a, b, wr, [w.dx * k, w.dy * k, 0], b, w.sign * params.vortex * vm / w.ticks, SIM.vortexRadius);
      const c = hsv(w.hue, 0.85, 1).map((x) => x * params.dye);
      splat(dye, a, b, SIM.dyeRadius, c);
    }
    if (fx) {
      for (const k of fx.bursts) {
        pass(gl, P.burst, dye.write, { uSrc: dye.read.tex }, (u) => {
          gl.uniform2f(u.uArena, arena.w, arena.h); gl.uniform2f(u.uC, k.x, k.y); gl.uniform1f(u.uR, k.r);
          gl.uniform1f(u.uSeed, k.seed); gl.uniform3f(u.uCol, k.col[0], k.col[1], k.col[2]);
        });
        dye.swap();
      }
      if (fx.dots.length) {
        const n = Math.min(24, fx.dots.length), D = new Float32Array(96), C = new Float32Array(72);
        for (let i = 0; i < n; i++) { const d = fx.dots[i]; D.set([d.x, d.y, d.r, d.a], i * 4); C.set(d.col, i * 3); }
        pass(gl, P.dots, dye.write, { uSrc: dye.read.tex }, (u) => {
          gl.uniform2f(u.uArena, arena.w, arena.h); gl.uniform1i(u.uN, n);
          gl.uniform4fv(u['uDot[0]'], D); gl.uniform3fv(u['uDotCol[0]'], C);
        });
        dye.swap();
      }
    }
    pass(gl, P.curl, curl, { uVel: vel.read.tex }, (u) => gl.uniform2f(u.uT, T[0], T[1]));
    pass(gl, P.vort, vel.write, { uVel: vel.read.tex, uCurl: curl.tex, uMask: mask.tex }, (u) => {
      gl.uniform2f(u.uT, T[0], T[1]); gl.uniform1f(u.uC, params.curl); gl.uniform1f(u.uDt, dt); gl.uniform1f(u.uCell, cell);
    });
    vel.swap();
    if (current) { // body force that balances the decay: steady state = the profile
      const keep = Math.exp(-SIM.velDecayPerSec * dt);
      pass(gl, P.force, vel.write, { uVel: vel.read.tex, uMask: mask.tex }, (u) => { curUniforms(u); gl.uniform1f(u.uK, (1 - keep) / keep); gl.uniform1f(u.uBase, 1); });
      vel.swap();
    }
    pass(gl, P.div, div, { uVel: vel.read.tex, uMask: mask.tex }, (u) => { gl.uniform2f(u.uT, T[0], T[1]); gl.uniform1f(u.uWrapX, current ? 1 : 0); });
    pass(gl, P.scale, pres.write, { uSrc: pres.read.tex }, (u) => gl.uniform1f(u.uK, 0.8));
    pres.swap();
    for (let i = 0; i < cfg.iters; i++) {
      pass(gl, P.pres, pres.write, { uP: pres.read.tex, uDiv: div.tex, uMask: mask.tex }, (u) => gl.uniform2f(u.uT, T[0], T[1]));
      pres.swap();
    }
    pass(gl, P.grad, vel.write, { uP: pres.read.tex, uVel: vel.read.tex, uMask: mask.tex }, (u) => gl.uniform2f(u.uT, T[0], T[1]));
    vel.swap();
    pass(gl, P.advect, vel.write, { uVel: vel.read.tex, uSrc: vel.read.tex, uMask: mask.tex }, (u) => {
      gl.uniform2f(u.uArena, arena.w, arena.h); gl.uniform1f(u.uDt, dt); gl.uniform1f(u.uKeep, Math.exp(-SIM.velDecayPerSec * dt)); gl.uniform1f(u.uMaskOn, 1);
    });
    vel.swap();
    // dye: MacCormack (forward, backward, corrected) for sharp filaments
    const advTo = (src, dst, sdt) => pass(gl, P.advect, dst, { uVel: vel.read.tex, uSrc: src.tex, uMask: mask.tex }, (u) => {
      gl.uniform2f(u.uArena, arena.w, arena.h); gl.uniform1f(u.uDt, sdt); gl.uniform1f(u.uKeep, 1); gl.uniform1f(u.uMaskOn, 0);
    });
    advTo(dye.read, tmpA, dt);
    advTo(tmpA, tmpB, -dt);
    pass(gl, P.mac, dye.write, { uVel: vel.read.tex, uSrc: dye.read.tex, uFwd: tmpA.tex, uBack: tmpB.tex }, (u) => {
      gl.uniform2f(u.uArena, arena.w, arena.h); gl.uniform2f(u.uTexel, 1 / cfg.dyeW, 1 / cfg.dyeH);
      gl.uniform1f(u.uDt, dt); gl.uniform1f(u.uKeep, Math.pow(0.5, dt / params.dyeHalfLife)); gl.uniform1f(u.uInflow, current ? 1 : 0);
    });
    dye.swap();
  }

  function readStats() {
    gl.bindVertexArray(quad);
    pass(gl, P.stats, stats, { uVel: vel.read.tex }, (u) => { gl.uniform1i(u.uBlock, BLOCK); gl.uniform2i(u.uRes, cfg.W, cfg.H); });
    const buf = new Float32Array(stats.w * stats.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, stats.fbo);
    gl.readPixels(0, 0, stats.w, stats.h, gl.RGBA, gl.FLOAT, buf);
    let s = 0, m = 0;
    for (let i = 0; i < buf.length; i += 4) { s += buf[i]; m = Math.max(m, buf[i + 1]); }
    // raw curl is a velocity difference across one cell; divide by cell size for 1/s
    return { totalAbsVorticity: s / cell, maxVelocity: m };
  }

  function dyeHash() {
    gl.bindVertexArray(quad);
    pass(gl, P.sample, hashT, { uSrc: dye.read.tex }, (u) => gl.uniform2f(u.uSize, hashT.w, hashT.h));
    const buf = new Float32Array(hashT.w * hashT.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, hashT.fbo);
    gl.readPixels(0, 0, hashT.w, hashT.h, gl.RGBA, gl.FLOAT, buf);
    let h = 0x811c9dc5, total = 0;
    for (let i = 0; i < buf.length; i++) {
      if (i % 4 === 3) continue;
      const q = Math.round(buf[i] * 1024) | 0;
      total += buf[i];
      h ^= q & 0xff; h = Math.imul(h, 0x01000193);
      h ^= (q >>> 8) & 0xff; h = Math.imul(h, 0x01000193);
    }
    return { hash: (h >>> 0).toString(16).padStart(8, '0'), total };
  }

  return {
    step, reset, readStats, dyeHash, quad, requestFlow, takeFlow, readbackStats, resetReadbackStats, setRocks, setQuality, setCurrent,
    get current() { return current; },
    get dye() { return dye; },
    get rocks() { return rocks; },
    get config() { return { ...cfg, flowW: FW, flowH: FH, flowBlock }; },
  };
}
