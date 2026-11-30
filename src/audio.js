// Synthesized sound, no assets: dash whoosh, a whirl hum that follows vorticity, hits, kills,
// wave chimes. The context is created on the first user gesture; M or the button mutes.
const KEY = 'fluid-arena-muted';
// Milestone 4: a master volume (settings card) on top of mute.

export function createAudio() {
  let ctx = null, master = null, noise = null, hum = null;
  let muted = false, volume = 1; // volume 0..1 from the settings card; 1 = the M3 level
  try { muted = localStorage.getItem(KEY) === '1'; } catch { /* storage unavailable */ }

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); } catch { ctx = null; return; }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.7 * volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const ch = noise.getChannelData(0);
    let r = 12345;
    for (let i = 0; i < ch.length; i++) { r = (r * 1103515245 + 12345) & 0x7fffffff; ch[i] = r / 0x3fffffff - 1; }
    // whirl hum: two detuned saws through a lowpass, gain and pitch follow vorticity
    const g = ctx.createGain(); g.gain.value = 0;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 200; f.Q.value = 6;
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'sawtooth'; o1.frequency.value = 48; o2.frequency.value = 72.4;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(master);
    o1.start(); o2.start();
    hum = { g, f, o1, o2 };
  }
  const live = () => ctx && ctx.state === 'running' && !muted;

  function noiseBurst(t, dur, type, f0, f1, q, peak) {
    const s = ctx.createBufferSource(); s.buffer = noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  function tone(t, type, f0, f1, dur, peak, attack = 0.005) {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
  const KILL_BASE = { drifter: 660, heavy: 220, splitter: 440, ribbon: 880, anchor: 330, boss: 110 };

  return {
    init,
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* ignore */ }
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.7 * volume, ctx.currentTime, 0.03);
      return muted;
    },
    get volume() { return volume; },
    setVolume(v) {
      volume = Math.min(1, Math.max(0, Number(v) || 0));
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.7 * volume, ctx.currentTime, 0.03);
    },
    dash() { if (!live()) return; const t = ctx.currentTime; noiseBurst(t, 0.42, 'bandpass', 380, 2600, 1.4, 0.5); noiseBurst(t + 0.05, 0.5, 'lowpass', 900, 160, 0.7, 0.25); },
    hit() { if (!live()) return; const t = ctx.currentTime; tone(t, 'sine', 120, 38, 0.45, 0.9); noiseBurst(t, 0.22, 'lowpass', 1800, 200, 0.8, 0.5); },
    kill(kind, chain) {
      if (!live()) return;
      const t = ctx.currentTime, f = (KILL_BASE[kind] || 440) * Math.pow(2, Math.min(chain - 1, 7) * 2 / 12);
      tone(t, 'triangle', f, f * 0.98, 0.35, 0.32); tone(t, 'sine', f * 2.01, f * 1.99, 0.22, 0.12);
      noiseBurst(t, 0.12, 'highpass', 3000, 1200, 0.7, 0.18);
      if (kind === 'heavy' || kind === 'boss') tone(t, 'sine', 90, 45, kind === 'boss' ? 1.2 : 0.5, 0.5);
    },
    // Milestone 3: a boss plate breaking, an anchor torn loose, the draft opening and a pick
    plate() { if (!live()) return; const t = ctx.currentTime; tone(t, 'square', 150, 60, 0.5, 0.25); noiseBurst(t, 0.35, 'lowpass', 2400, 300, 0.9, 0.6); },
    unmoor() { if (!live()) return; const t = ctx.currentTime; tone(t, 'triangle', 300, 620, 0.25, 0.14); },
    draft() { if (!live()) return; const t = ctx.currentTime; [392, 587.3].forEach((f, i) => tone(t + i * 0.12, 'sine', f, f, 0.5, 0.1)); },
    pick() { if (!live()) return; const t = ctx.currentTime; tone(t, 'triangle', 784, 1046.5, 0.3, 0.18); },
    hurt() { if (!live()) return; const t = ctx.currentTime; noiseBurst(t, 0.05, 'bandpass', 2400 + Math.random() * 1500, 1800, 6, 0.05); },
    waveStart() { if (!live()) return; const t = ctx.currentTime; tone(t, 'sine', 196, 196, 0.9, 0.12, 0.2); tone(t, 'sine', 293.7, 293.7, 0.9, 0.08, 0.25); },
    waveClear() { if (!live()) return; const t = ctx.currentTime; [523.3, 659.3, 784].forEach((f, i) => tone(t + i * 0.09, 'triangle', f, f, 0.6, 0.16)); },
    over() { if (!live()) return; const t = ctx.currentTime; tone(t, 'sawtooth', 160, 40, 1.4, 0.25, 0.02); noiseBurst(t, 1.2, 'lowpass', 1200, 80, 0.6, 0.4); },
    // level 0..1, from the strongest whirl in the sampled flow
    whirl(level) {
      if (!hum) return;
      const t = ctx.currentTime, l = Math.max(0, Math.min(1, level));
      hum.g.gain.setTargetAtTime(l * 0.16, t, 0.12);
      hum.f.frequency.setTargetAtTime(160 + 1500 * l * l, t, 0.12);
      hum.o1.frequency.setTargetAtTime(44 + 26 * l, t, 0.2);
      hum.o2.frequency.setTargetAtTime((44 + 26 * l) * 1.507, t, 0.2);
    },
  };
}
