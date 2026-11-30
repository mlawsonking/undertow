// Milestone 5: gamepad navigation input. Turns the d-pad and the left stick into one menu direction
// with a dead zone and hold-to-repeat (a first step at once, then after a delay, then steadily).
// Pure: the caller passes the pad and the real frame time.
export const NAV = { dead: 0.5, delay: 0.38, every: 0.11 };

// The direction the pad is held: 'up' | 'down' | 'left' | 'right' | null. useStick: the stick counts
// (menus and the title); in play the stick aims, so only the d-pad moves the draft ring.
export function padDirection(gp, useStick = true) {
  const b = gp.buttons || [], on = (i) => !!(b[i] && b[i].pressed);
  if (on(12)) return 'up';
  if (on(13)) return 'down';
  if (on(14)) return 'left';
  if (on(15)) return 'right';
  if (!useStick) return null;
  const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
  if (Math.hypot(ax, ay) < NAV.dead) return null; // radial dead zone
  return Math.abs(ax) >= Math.abs(ay) ? (ax < 0 ? 'left' : 'right') : (ay < 0 ? 'up' : 'down');
}

export function createNavRepeat(cfg = NAV) {
  let dir = null, held = 0, next = 0;
  return {
    // Returns the direction to act on this frame, or null.
    update(d, dt) {
      if (d !== dir) { dir = d; held = 0; next = cfg.delay; return d; }
      if (!d) return null;
      held += dt;
      if (held >= next) { next += cfg.every; return d; }
      return null;
    },
    reset() { dir = null; held = 0; next = 0; },
  };
}
