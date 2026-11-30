// Milestone 5: where the wave banner goes, so it never covers a boss. Pure (no DOM): the caller
// passes the viewport, the banner's size, the boss (arena units) and any other boxes to keep clear
// (the draft cards). Slots are tried in order, the current one first, so the banner stays put while
// it is clear and only moves when the boss (or the draft) comes into its way.
export const BANNER_SLOTS = [0.13, 0.66, 0.4]; // top of the banner, as a fraction of the viewport height
export const BOSS_KEEP = 2.6; // keep-out radius in boss radii: the body, the halo, the spawn warning ring (2.4) and the chevrons
const PAD = 12; // px

// The boss's keep-out box in viewport pixels.
export function bossBox(e, vw, vh, arena) {
  const sx = vw / arena.w, sy = vh / arena.h, R = e.r * BOSS_KEEP;
  return { l: (e.x - R) * sx - PAD, r: (e.x + R) * sx + PAD, t: (e.y - R) * sy - PAD, b: (e.y + R) * sy + PAD };
}
export const overlaps = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
export const bannerRect = (slot, vw, vh, w, h) => { const t = BANNER_SLOTS[slot] * vh, l = (vw - w) / 2; return { l, r: l + w, t, b: t + h }; };

// Returns the slot index to use. avoid: boxes in viewport pixels.
export function chooseBannerSlot({ vw, vh, w, h, avoid = [], current = 0 }) {
  const order = [current, ...BANNER_SLOTS.map((_, i) => i).filter((i) => i !== current)];
  for (const i of order) { const r = bannerRect(i, vw, vh, w, h); if (!avoid.some((a) => overlaps(r, a))) return i; }
  // nothing is fully clear (not expected at 16:9): take the slot that overlaps least
  let best = current, bestArea = Infinity;
  for (const i of order) {
    const r = bannerRect(i, vw, vh, w, h);
    const area = avoid.reduce((s, a) => s + Math.max(0, Math.min(r.r, a.r) - Math.max(r.l, a.l)) * Math.max(0, Math.min(r.b, a.b) - Math.max(r.t, a.t)), 0);
    if (area < bestArea) { bestArea = area; best = i; }
  }
  return best;
}
