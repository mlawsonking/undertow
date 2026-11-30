// Capability check, the display pass (dye painting, player, calm vignette, shake) and an
// instanced sprite pass for enemies, spawn warnings and kill rings.
// Milestone 4: the Millrace's grates at both ends, the Holdfast (chevrons behind it point upstream:
// its weakness), and a pulse switch for reduced flashes.
// Milestone 5: reduced shake and flashes reaches every effect (uReduced): the invulnerability blink
// is a steady dim instead of a strobe, kill and hit rings lose their bright centre and are softer,
// the hurt wobble keeps its glow but not its shape jitter, and the eye and chevron pulses hold steady.
import { program, pass } from './glutil.js';

export function initRender(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true });
  if (!gl) return { ok: false, reason: 'WebGL2 is not available in this browser.' };
  if (!gl.getExtension('EXT_color_buffer_float')) {
    return { ok: false, reason: 'Float render targets (EXT_color_buffer_float) are not available on this device.' };
  }
  return { ok: true, gl };
}

export function clear(gl) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  gl.clearColor(0.02, 0.04, 0.08, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

const DISPLAY = `
uniform sampler2D uDye; uniform vec2 uArena, uPlayer, uShake, uDyeTexel;
uniform float uReady, uDashing, uPlayerOn, uBlink, uCalm, uHit, uTime, uRockGlow, uPulse, uGrate, uReduced;
uniform int uNRock; uniform vec3 uRock[8];
vec3 tone(vec3 x){ return vec3(1.0) - exp(-x); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y) - uShake / uArena;
  vec3 d = texture(uDye, uv).rgb;
  // unsharp mask (crisp filament edges) plus a faint wide glow
  vec3 n = vec3(0), g = vec3(0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398; vec2 dir = vec2(cos(a), sin(a));
    n += texture(uDye, uv + dir * uDyeTexel * 1.5).rgb;
    g += texture(uDye, uv + dir * vec2(1.0, 1.777) * 0.006).rgb;
  }
  n /= 8.0; g /= 8.0;
  vec3 sharp = max(d + 0.3 * (d - n), vec3(0.0));
  vec3 bg = mix(vec3(0.008, 0.018, 0.04), vec3(0.016, 0.038, 0.07), uv.y);
  vec3 dye = tone(sharp * 1.5 + g * 0.45);
  vec3 c = bg * (1.0 - 0.6 * max(dye.r, max(dye.g, dye.b))) + dye;
  // calm pressure: edges dim and desaturate as still water builds
  vec2 e = (vUv - 0.5) * vec2(1.0, 0.85);
  float edge = smoothstep(0.18, 0.72, length(e));
  float lum = dot(c, vec3(0.3, 0.55, 0.15));
  c = mix(c, vec3(lum) * vec3(0.7, 0.8, 1.0), uCalm * edge * 0.6);
  c *= 1.0 - uCalm * edge * 0.62 - edge * 0.12;
  // rocks: solid basalt with a rim light and a soft contact shadow in the water around them
  vec2 wp = uv * uArena;
  for (int i = 0; i < 8; i++) {
    if (i >= uNRock) break;
    vec2 q = wp - uRock[i].xy; float R = uRock[i].z;
    vec2 around = normalize(q + vec2(1e-4)) * 1.6 + vec2(float(i) * 3.1, float(i) * 1.7); // periodic: no seam
    float d = length(q) - R + (vnoise(around) - 0.5) * R * 0.11; // a slightly irregular outline
    c *= 1.0 - 0.55 * exp(-max(d, 0.0) / 9.0) * step(0.0, d);
    if (d < 1.5) {
      float fi = float(i);
      vec2 nq = q / R; float z = sqrt(max(0.0, 1.0 - dot(nq, nq)));
      float n = vnoise(q * 0.09 + fi * 17.0) * 0.6 + vnoise(q * 0.23 - fi * 5.0) * 0.4;
      float light = dot(normalize(vec3(nq * 0.8, z * 2.0)), normalize(vec3(-0.5, -0.65, 0.6)));
      float grain = vnoise(q * 0.6 + fi * 9.0);
      vec3 rc = mix(vec3(0.04, 0.045, 0.055), vec3(0.2, 0.21, 0.23), clamp(light * 0.7 + 0.3, 0.0, 1.0)) * (0.6 + 0.65 * n) * (0.9 + 0.2 * grain);
      float rim = smoothstep(-7.0, 0.0, d);
      rc += vec3(0.35, 0.55, 0.7) * rim * 0.28;
      rc += vec3(1.0, 0.42, 0.15) * rim * uRockGlow * (0.55 + 0.45 * uPulse * sin(uTime * 5.0));
      c = mix(c, rc, smoothstep(1.5, -1.5, d));
    }
  }
  // Millrace grates: water passes through both ends, bodies do not. Steel slats with a soft shadow.
  if (uGrate > 0.5) {
    float gx = min(wp.x, uArena.x - wp.x);
    c *= 1.0 - 0.45 * exp(-max(gx - 9.0, 0.0) / 10.0);
    if (gx < 9.0) {
      float slat = smoothstep(0.62, 0.5, abs(fract(wp.y / 24.0) - 0.5) * 2.0);
      vec3 steel = mix(vec3(0.05, 0.06, 0.07), vec3(0.32, 0.36, 0.4), slat) * (0.75 + 0.25 * smoothstep(9.0, 4.0, gx));
      c = mix(c, steel, max(slat, step(gx, 2.0))); // slats, and a solid frame at the very edge
    }
  }
  // hit: a brief red rim
  c += vec3(0.9, 0.12, 0.08) * uHit * edge * 0.8;
  if (uPlayerOn > 0.5) {
    vec2 p = uv * uArena - uPlayer;
    float r = length(p);
    float vis = 1.0 - uBlink * mix(0.5 + 0.5 * sin(uTime * 40.0), 0.45, uReduced); // reduced: a steady dim, no strobe
    c *= 1.0 - 0.75 * smoothstep(13.0, 9.0, r) * vis;
    c += vec3(1.0, 0.97, 0.92) * smoothstep(8.5, 6.0, r) * vis;
    c += vec3(0.55, 0.8, 1.0) * exp(-r * r / (2.0 * 28.0 * 28.0)) * (0.25 + 0.55 * uDashing) * vis;
    c += vec3(0.6, 0.9, 1.0) * uReady * smoothstep(1.8, 0.0, abs(r - 15.0)) * 0.55 * vis;
  }
  o = vec4(c, 1.0);
}`;

const SPR_VS = `#version 300 es
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 aA; // x, y, r, kind
layout(location=2) in vec4 aB; // per kind: (hp, flash, wobble, angle) or (progress, colour index, 0, 0)
uniform vec2 uArena, uShake;
out vec2 vP; out vec4 vA; out vec4 vB;
void main(){
  float s = aA.z * (aA.w > 6.5 ? 4.6 : 2.4);
  vec2 w = aA.xy + uShake + aCorner * s;
  vP = aCorner * s; vA = aA; vB = aB;
  vec2 c = w / uArena * 2.0 - 1.0;
  gl_Position = vec4(c.x, -c.y, 0.0, 1.0);
}`;

const SPR_FS = `#version 300 es
precision highp float;
in vec2 vP; in vec4 vA; in vec4 vB; uniform float uTime, uReduced; out vec4 o;
// 0 drifter, 1 heavy, 2 splitter, 3 ribbon, 4 anchor, 5 boss (the Maw), 6 holdfast; then hit red,
// white-blue, warning, holdfast warning (kinds 7 = spawn warning, 8 = ring)
const vec3 COL[11] = vec3[11](vec3(0.85, 1.0, 0.42), vec3(1.0, 0.5, 0.18), vec3(1.0, 0.36, 0.86),
                            vec3(0.36, 0.6, 1.0), vec3(0.2, 1.0, 0.78), vec3(1.0, 0.2, 0.3), vec3(1.0, 0.68, 0.16),
                            vec3(1.0, 0.25, 0.2), vec3(0.75, 0.95, 1.0), vec3(1.0, 0.45, 0.3), vec3(1.0, 0.75, 0.25));
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
void main(){
  float r = vA.z; int kind = int(vA.w + 0.5);
  if (kind >= 7) {
    float p = vB.x, d = length(vP), ang = atan(vP.y, vP.x);
    vec3 col = COL[int(vB.y + 0.5)];
    float a = 0.0, rr;
    if (kind == 7) { // spawn warning: a dashed ring closing in
      rr = r * (2.4 - 1.4 * p);
      a = smoothstep(2.2, 0.0, abs(d - rr)) * (0.3 + 0.6 * p) * step(0.0, sin(ang * 6.0 + uTime * 6.0));
      a += smoothstep(r * 0.5, 0.0, d) * 0.25 * p;
    } else { // kill / hit shock ring
      rr = r * (0.8 + 3.6 * p);
      float w = 1.5 + 5.0 * (1.0 - p);
      a = smoothstep(w, 0.0, abs(d - rr)) * (1.0 - p) * 0.9 * (1.0 - 0.45 * uReduced);
      a += smoothstep(r * 1.2, 0.0, d) * (1.0 - p) * (1.0 - p) * 0.8 * (1.0 - uReduced); // reduced: no bright centre
    }
    o = vec4(col * a, a * 0.6);
    return;
  }
  float hp = vB.x, flash = vB.y, wob = vB.z;
  vec2 q = rot(-vB.w) * vP;
  float seed = vA.x * 0.013 + vA.y * 0.007;
  float ang = atan(q.y, q.x), d;
  float rr = r * (1.0 + wob * 0.2 * (1.0 - uReduced) * sin(ang * 5.0 + uTime * 28.0 + seed * 9.0));
  if (kind == 0) { d = length(q * vec2(0.78, 1.15)); }
  else if (kind == 2) {
    vec2 q2 = rot(uTime * 2.2 + seed * 5.0) * q;
    d = min(length(q2 - vec2(0.0, r * 0.42)), length(q2 + vec2(0.0, r * 0.42))) / 0.6;
  } else if (kind == 3) { // ribbon: a long thin eel that undulates along its heading
    vec2 w = q; w.y += sin(w.x * 0.28 - uTime * 11.0 + seed * 7.0) * r * 0.22 * smoothstep(-r * 1.7, r * 1.7, w.x);
    float hx = r * 1.7; d = length(w - vec2(clamp(w.x, -hx, hx), 0.0)) / 0.42;
  } else if (kind == 4) { // anchor: a hexagonal limpet (spikes drawn below while it grips)
    vec2 a = abs(vP); d = max(a.x * 0.866 + a.y * 0.5, a.y) / 0.92;
  } else if (kind == 6) { // holdfast: a blunt-headed body facing upstream, tapering downstream
    float ky = mix(1.3, 1.9, smoothstep(0.0, -r, q.x));
    d = length(q * vec2(0.8, ky));
  } else { d = length(q); }
  vec3 base = COL[kind];
  float halo = smoothstep(rr * 1.9, rr * 1.0, d) * 0.72;
  float body = smoothstep(rr, rr - 1.6, d);
  if (kind == 4 && vB.w > 0.5) { // six claws dug into the bottom
    float spk = 0.0;
    for (int k = 0; k < 6; k++) {
      float ca = float(k) * 1.0472 + 0.5236; vec2 cd = vec2(cos(ca), sin(ca));
      float along = dot(vP, cd), perp = abs(dot(vP, vec2(-cd.y, cd.x)));
      float wdt = 2.6 * (1.0 - along / (rr * 1.8));
      spk = max(spk, step(rr * 0.5, along) * smoothstep(wdt + 0.8, wdt - 0.8, perp) * step(along, rr * 1.8));
    }
    body = max(body, spk);
  }
  vec3 col;
  if (kind == 1) { // heavy: dark core, thick glowing rim, bright pupil
    float rim = smoothstep(rr * 0.58, rr * 0.7, d);
    col = mix(vec3(0.16, 0.05, 0.02), base, rim) + base * smoothstep(rr * 0.22, 0.0, d) * 0.9;
  } else if (kind == 4) { // anchor: teal shell with a dark band and a bright eye; gripping = claws out, slow pulse
    float grip = vB.w;
    col = base * (0.85 + 0.3 * (1.0 - grip));
    col *= 1.0 - 0.7 * smoothstep(rr * 0.32, rr * 0.45, d) * smoothstep(rr * 0.8, rr * 0.62, d);
    col += vec3(1.0) * smoothstep(rr * 0.3, 0.0, d) * (0.55 + 0.35 * (1.0 - uReduced) * sin(uTime * (grip > 0.5 ? 2.0 : 12.0)));
    if (d > rr) col = base * 0.95; // claws
  } else if (kind == 5) { // boss: armoured disc, one plate per remaining hp, a hot eye
    float plates = floor(hp * 4.0 + 0.5);
    float ang2 = atan(vP.y, vP.x) + uTime * 0.35;
    float seg = fract(ang2 / 6.28318 * 4.0), idx = floor(fract(ang2 / 6.28318) * 4.0);
    float plate = step(idx, plates - 0.5) * smoothstep(0.03, 0.07, seg) * smoothstep(0.97, 0.93, seg) * smoothstep(rr * 0.62, rr * 0.7, d);
    col = mix(vec3(0.09, 0.015, 0.03), mix(vec3(0.25, 0.05, 0.08), base, 0.85), plate);
    col += base * smoothstep(rr * 0.3, rr * 0.05, d) * (0.7 + 0.3 * (1.0 - uReduced) * sin(uTime * 6.0));
    col += vec3(1.0, 0.9, 0.8) * smoothstep(rr * 0.12, 0.0, d);
  } else if (kind == 6) { // holdfast: dark hide, one amber band per remaining quarter of hp, a hot eye on the head
    float bands = ceil(hp * 4.0 - 0.01);
    float bx = (q.x + r * 1.0) / (r * 1.6); // 0 at the tail .. 1 near the head
    float idx = floor(bx * 4.0), seg = fract(bx * 4.0);
    float band = step(0.0, bx) * step(bx, 1.0) * step(3.0 - idx, bands - 0.5) * smoothstep(0.08, 0.2, seg) * smoothstep(0.8, 0.68, seg);
    col = mix(vec3(0.1, 0.06, 0.02), base * 0.95, band * 0.9);
    col *= 1.0 - 0.35 * smoothstep(rr * 0.55, rr, d);
    vec2 eyeP = q - vec2(r * 0.78, 0.0);
    col += vec3(1.0, 0.9, 0.6) * smoothstep(r * 0.16, 0.0, length(eyeP));
  } else {
    col = mix(base, vec3(1.0), smoothstep(rr * 0.6, 0.0, d) * 0.6);
  }
  // cracks: dark radial lines appear as hp drops
  float cracks = kind >= 5 ? 0.0 : floor((1.0 - clamp(hp, 0.0, 1.0)) * 6.0 + 0.5);
  for (int k = 0; k < 6; k++) {
    if (float(k) >= cracks) break;
    float ca = float(k) * 2.39996 + seed * 11.0;
    vec2 cd = vec2(cos(ca), sin(ca));
    float along = dot(vP, cd), perp = abs(dot(vP, vec2(-cd.y, cd.x)) + sin(along * 0.9 + float(k)) * 1.2);
    if (along > r * 0.15) col *= 1.0 - 0.85 * smoothstep(1.3, 0.3, perp);
  }
  col = mix(col, vec3(1.0), clamp(flash, 0.0, 1.0) * 0.85);
  // outer glow when hurting: the water is working on it
  float glow = exp(-pow(max(d - rr, 0.0) / (rr * 0.6), 2.0)) * wob * 0.6 * (1.0 - body);
  float a = max(halo, body);
  vec3 rgb = col * body + base * glow;
  if (kind == 6) { // three chevrons behind it, pointing upstream and drifting toward it: push water this way
    float chev = 0.0;
    for (int k = 0; k < 3; k++) {
      float cx = -r * (1.25 + 0.42 * (float(k) + 1.0 - fract(uTime * 0.9)));
      float hw = r * 0.42, dx = q.x - cx, ay = abs(q.y);
      float line = abs(dx + ay) * 0.7071;
      float fade = smoothstep(-r * 2.4, -r * 2.0, cx) * smoothstep(-r * 1.2, -r * 1.45, cx);
      chev = max(chev, smoothstep(3.2, 1.2, line) * step(ay, hw) * step(dx, 0.5) * fade);
    }
    chev *= 0.8 + 0.2 * (1.0 - uReduced) * sin(uTime * 4.0) + wob * 0.4;
    rgb += vec3(1.0, 0.62, 0.15) * chev; a = max(a, chev * 0.9);
  }
  o = vec4(rgb, a);
}`;

export function createDisplay(gl, arena, dyeSize) {
  const prog = program(gl, DISPLAY);
  // sprite program (own vertex shader)
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s)); return s; };
  const sp = gl.createProgram();
  gl.attachShader(sp, mk(gl.VERTEX_SHADER, SPR_VS)); gl.attachShader(sp, mk(gl.FRAGMENT_SHADER, SPR_FS));
  gl.linkProgram(sp);
  if (!gl.getProgramParameter(sp, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(sp));
  const su = { arena: gl.getUniformLocation(sp, 'uArena'), shake: gl.getUniformLocation(sp, 'uShake'), time: gl.getUniformLocation(sp, 'uTime'), reduced: gl.getUniformLocation(sp, 'uReduced') };
  const MAX = 256;
  const rockU = new Float32Array(24);
  const inst = new Float32Array(MAX * 8);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const cb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, ib);
  gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(2, 1);
  gl.bindVertexArray(null);

  // view: { player, playerOn, ready, blink, calm, hit, shake:[x,y], time, sprites: [[x,y,r,kind, b0,b1,b2,b3], ...] }
  return function draw(fluid, view) {
    const p = view.player;
    gl.bindVertexArray(fluid.quad);
    pass(gl, prog, null, { uDye: fluid.dye.read.tex }, (u) => {
      gl.uniform2f(u.uArena, arena.w, arena.h);
      gl.uniform2f(u.uPlayer, p.x, p.y);
      gl.uniform2f(u.uShake, view.shake[0], view.shake[1]);
      const ds = fluid.config; gl.uniform2f(u.uDyeTexel, 1 / ds.dyeW, 1 / ds.dyeH);
      const rk = view.rocks || [], nr = Math.min(8, rk.length);
      rockU.fill(0); for (let i = 0; i < nr; i++) rockU.set([rk[i].x, rk[i].y, rk[i].r], i * 3);
      gl.uniform1i(u.uNRock, nr); gl.uniform3fv(u['uRock[0]'], rockU); gl.uniform1f(u.uRockGlow, view.rockGlow || 0);
      gl.uniform1f(u.uPulse, view.pulse == null ? 1 : view.pulse); gl.uniform1f(u.uGrate, view.grate ? 1 : 0);
      gl.uniform1f(u.uReady, view.ready ? 1 : 0);
      gl.uniform1f(u.uDashing, p.mode === 'dashing' ? 1 : 0);
      gl.uniform1f(u.uPlayerOn, view.playerOn ? 1 : 0);
      gl.uniform1f(u.uBlink, view.blink ? 1 : 0);
      gl.uniform1f(u.uCalm, view.calm);
      gl.uniform1f(u.uHit, view.hit);
      gl.uniform1f(u.uTime, view.time);
      gl.uniform1f(u.uReduced, view.reduced ? 1 : 0);
    }, gl.drawingBufferWidth, gl.drawingBufferHeight);
    const n = Math.min(MAX, view.sprites.length);
    if (!n) return;
    for (let i = 0; i < n; i++) inst.set(view.sprites[i], i * 8);
    gl.useProgram(sp);
    gl.uniform2f(su.arena, arena.w, arena.h);
    gl.uniform2f(su.shake, view.shake[0], view.shake[1]);
    gl.uniform1f(su.time, view.time);
    gl.uniform1f(su.reduced, view.reduced ? 1 : 0);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, ib);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, n * 8);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  };
}
