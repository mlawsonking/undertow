// A tiny stand-in for the browser (DOM, WebGL2, storage, gamepads, clock), just enough to run the real
// index.html and src/main.js in plain node, so the wiring (loop, menus, input, lost graphics context)
// can be checked without a browser. It draws nothing and knows no layout.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const VOID = new Set(['meta', 'input', 'br', 'link']);
class Emitter {
  constructor() { this.L = {}; }
  addEventListener(t, f) { (this.L[t] ||= []).push(f); }
  removeEventListener(t, f) { this.L[t] = (this.L[t] || []).filter((g) => g !== f); }
  fire(e) { e.currentTarget = this; for (const f of [...(this.L[e.type] || [])]) f.call(this, e); }
}
class El extends Emitter {
  constructor(doc, tag) { super(); this.doc = doc; this.tagName = tag.toUpperCase(); this.kids = []; this.parentNode = null; this.attrs = {}; this.dataset = {}; this.style = {}; this.hidden = false; this.text = ''; this.id = ''; this.value = ''; this.cls = new Set(); this.width = 300; this.height = 150;
    const c = this.cls; this.classList = { add: (n) => c.add(n), remove: (n) => c.delete(n), contains: (n) => c.has(n), toggle: (n, on = !c.has(n)) => { if (on) c.add(n); else c.delete(n); return on; } }; }
  get className() { return [...this.cls].join(' '); } set className(v) { this.cls.clear(); for (const n of String(v).split(/\s+/)) if (n) this.cls.add(n); }
  get children() { return this.kids.filter((k) => k instanceof El); } get lastChild() { return this.kids.at(-1) || null; }
  get textContent() { return this.text + this.kids.map((k) => (k instanceof El ? k.textContent : k)).join(''); }
  set textContent(v) { for (const k of this.children) if (k.contains(this.doc.activeElement)) this.doc.activeElement = this.doc.body; this.kids = []; this.text = String(v); }
  set innerHTML(v) { this.textContent = v; } get innerHTML() { return this.textContent; }
  contains(o) { for (; o; o = o.parentNode) if (o === this) return true; return false; }
  appendChild(k) { if (k instanceof El) { k.remove(); k.parentNode = this; } this.kids.push(k); return k; }
  append(...ks) { ks.forEach((k) => this.appendChild(k)); }
  after(...ks) { const p = this.parentNode; ks.forEach((k) => { k.remove(); k.parentNode = p; }); p.kids.splice(p.kids.indexOf(this) + 1, 0, ...ks); }
  remove() { const p = this.parentNode; if (p) { p.kids.splice(p.kids.indexOf(this), 1); this.parentNode = null; } }
  matches(sel) { return sel.split(',').some((s) => { s = s.trim(); const m = /^([a-z0-9]*)((?:[.#][\w-]+|\[[^\]]+\])*)$/i.exec(s); if (!m) throw new Error('selector ' + s); if (m[1] && m[1].toUpperCase() !== this.tagName) return false;
    return [...m[2].matchAll(/\.([\w-]+)|#([\w-]+)|\[data-(\w+)(?:=(\w+))?\]/g)].every(([, c, id, d, v]) => (c ? this.cls.has(c) : id ? this.id === id : v ? this.dataset[d] === v : d in this.dataset)); }); }
  closest(sel) { for (let e = this; e; e = e.parentNode) if (e.matches(sel)) return e; return null; }
  querySelectorAll(sel) { const out = []; const walk = (e) => { for (const k of e.children) { if (k.matches(sel)) out.push(k); walk(k); } }; walk(this); return out; }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  get visible() { for (let e = this; e; e = e.parentNode) if (e.hidden) return false; return true; }
  focus() { if (this.visible) this.doc.activeElement = this; } blur() { if (this.doc.activeElement === this) this.doc.activeElement = this.doc.body; }
  // bubbles to the document element, then the window
  dispatchEvent(e) { e.target = this; let stop = false; e.stopPropagation = () => { stop = true; }; for (let n = this; n && !stop; n = n.parentNode) n.fire(e); if (!stop && e.type !== 'input' && e.type !== 'change') this.doc.win.fire(e); return !e.defaultPrevented; }
  click(detail = 0) { this.dispatchEvent(ev('click', { detail })); }
  getBoundingClientRect() { return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }; } get offsetWidth() { return 200; } get offsetHeight() { return 30; }
  get options() { return this.querySelectorAll('option'); } get selectedIndex() { return this.options.findIndex((o) => o.value === this.value); } set selectedIndex(i) { this.value = this.options[i].value; }
  get rows() { return this.children; } get cells() { return this.children; }
  insertRow() { return this.appendChild(new El(this.doc, 'tr')); } insertCell() { return this.appendChild(new El(this.doc, 'td')); }
}
export function ev(type, o = {}) { return { type, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...o }; }

function parse(doc, html) {
  const root = new El(doc, 'html'); let cur = root;
  for (const m of html.replace(/<(style|script)[\s\S]*?<\/\1>|<!--[\s\S]*?-->|<!doctype[^>]*>/gi, '').matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    if (m[4]) { cur.kids.push(m[4].replace(/\s+/g, ' ')); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) { if (tag !== 'html' && cur.parentNode) cur = cur.parentNode; continue; }
    if (tag === 'html') continue;
    const e = new El(doc, tag);
    for (const [, k, v = ''] of m[3].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) { if (k === 'class') e.className = v; else if (k === 'hidden') e.hidden = true; else if (k.startsWith('data-')) e.dataset[k.slice(5)] = v; else e[k] = v; }
    cur.appendChild(e); if (!VOID.has(tag)) cur = e;
  }
  return root;
}

// WebGL2 as the specification has it once the context is lost: fenceSync gives null, queries give null,
// and passing null where a WebGLSync is required is a TypeError. Extensions belong to one context: after
// a loss they are gone until asked for again, and a float framebuffer is incomplete without
// EXT_color_buffer_float.
function makeGL(canvas) {
  let lost = false; const ext = new Set();
  const st = { get lost() { return lost; }, set lost(v) { if (v) ext.clear(); lost = !!v; }, made: 0, draws: 0 };
  const need = (v, what) => { if (!v) throw new TypeError(`Failed to execute on 'WebGL2RenderingContext': parameter 1 is not of type '${what}'.`); };
  const fn = {
    getExtension: (name) => { if (st.lost) return null; ext.add(name); return {}; }, getError: () => 0, isContextLost: () => st.lost,
    getShaderParameter: () => !st.lost, getProgramParameter: (p, k) => (k === 'ACTIVE_UNIFORMS' ? 0 : !st.lost), getShaderInfoLog: () => (st.lost ? null : ''), getProgramInfoLog: () => (st.lost ? null : ''),
    checkFramebufferStatus: () => (st.lost ? 'FRAMEBUFFER_UNSUPPORTED' : ext.has('EXT_color_buffer_float') ? 'FRAMEBUFFER_COMPLETE' : 'FRAMEBUFFER_INCOMPLETE_ATTACHMENT'), getParameter: () => (st.lost ? null : 'Stub GPU'),
    fenceSync: () => (st.lost ? null : { sync: 1 }), getSyncParameter: (s) => { need(s, 'WebGLSync'); return st.lost ? null : 'SIGNALED'; },
    drawArrays: () => { st.draws++; }, drawArraysInstanced: () => { st.draws++; },
  };
  const gl = new Proxy({ canvas, stub: st, drawingBufferWidth: 1, drawingBufferHeight: 1 }, { get(t, k) {
    if (k in t) return t[k]; if (k in fn) return fn[k]; if (k === 'NO_ERROR') return 0;
    if (/^[A-Z0-9_]+$/.test(k)) return k; if (/^create/.test(k)) return () => { st.made++; return { made: st.made }; }; return () => undefined; } });
  return gl;
}

// Boots the page found in `root`. opts: storage (Map, or 'blocked'), webgl (false: none), padsThrow,
// audio (true: a silent AudioContext that counts what it is asked to play).
export async function boot(root, opts = {}) {
  const win = new Emitter(), doc = new Emitter(); let clock = 1000, raf = null, pads = [];
  doc.win = win; const html = parse(doc, readFileSync(join(root, 'index.html'), 'utf8'));
  doc.body = html.querySelector('body'); doc.activeElement = doc.body; doc.hidden = false; doc.title = '';
  doc.getElementById = (id) => html.querySelector('#' + id); doc.querySelector = (s) => html.querySelector(s); doc.createElement = (t) => new El(doc, t);
  const canvas = doc.getElementById('c'); let gl = null;
  canvas.getContext = (k) => (k === 'webgl2' && opts.webgl !== false ? (gl ||= makeGL(canvas)) : null);
  const mem = opts.storage instanceof Map ? opts.storage : new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); } };
  const denied = () => { throw new Error('SecurityError: access is denied'); };
  const define = (o, k, d) => Object.defineProperty(o, k, { configurable: true, ...d });
  define(globalThis, 'localStorage', { get: opts.storage === 'blocked' ? denied : () => storage }); define(win, 'localStorage', { get: opts.storage === 'blocked' ? denied : () => storage });
  define(globalThis, 'navigator', { value: { getGamepads: () => { if (opts.padsThrow) denied(); return pads.map((p, index) => p && { index, ...p }); } } });
  define(globalThis, 'performance', { value: { now: () => clock } });
  const G = { window: win, document: doc, innerWidth: 1280, innerHeight: 720, addEventListener: win.addEventListener.bind(win), requestAnimationFrame: (f) => { raf = f; return 1; }, getComputedStyle: () => ({}),
    Event: function Event(type) { return ev(type); }, setTimeout: globalThis.setTimeout };
  Object.assign(globalThis, G); win.devicePixelRatio = 1; win.matchMedia = () => ({ matches: false });
  // a silent AudioContext: every node call works; hum gain targets are kept
  const sound = { whirl: [], started: 0 };
  if (opts.audio) win.AudioContext = function () { const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime(v) { this.value = v; } });
    const node = () => ({ gain: param(), frequency: param(), Q: param(), threshold: param(), ratio: param(), connect() {}, start() { sound.started++; }, stop() {} });
    return { state: 'running', currentTime: 0, sampleRate: 100, destination: {}, resume: async () => {}, createGain: () => { const n = node(); (sound.gains ||= []).push(n.gain); return n; }, createOscillator: node, createBiquadFilter: node, createDynamicsCompressor: node, createBufferSource: node, createBuffer: () => ({ getChannelData: () => new Float32Array(100) }) }; };
  await import(pathToFileURL(join(root, 'src/main.js')).href + '?boot=' + Math.random());
  const api = {
    game: win.__game, doc, win, canvas, storage: mem, sound, get gl() { return gl; }, $: (id) => doc.getElementById(id),
    get alive() { return !!raf; },
    // n animation frames of `ms` each
    frames(n, ms = 1000 / 60) { for (let i = 0; i < n; i++) { clock += ms; const f = raf; raf = null; if (!f) throw new Error('the animation loop has stopped'); f(clock); } },
    key(key, o = {}) { const e = ev('keydown', { key, code: key === ' ' ? 'Space' : key, repeat: false, ...o }); const at = doc.activeElement; at.dispatchEvent(e);
      if (!e.defaultPrevented && (key === 'Enter' || key === ' ') && at.tagName === 'BUTTON' && !e.repeat) at.click(); return e; },
    pads(list) { pads = list; },
    pad(pressed = [], axes = [0, 0]) { return { connected: true, axes, buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i), value: pressed.includes(i) ? 1 : 0 })) }; },
    hide(on) { doc.hidden = on; doc.fire(ev('visibilitychange')); },
  };
  return api;
}
