// Fixed-step clock: turns frame time into whole 60 Hz ticks (at most maxSteps per frame; the rest
// is dropped so a long hitch does not spiral). While paused it runs no ticks and holds no backlog,
// so nothing (engine or fluid) advances and resuming does not jump.
export function createLoop(dt, maxSteps = 4) {
  return {
    acc: 0,
    // frameSec: real seconds since the last frame (already capped by the caller). Returns ticks to run.
    advance(frameSec, paused = false) {
      if (paused) { this.acc = 0; return 0; }
      this.acc += frameSec;
      let n = 0;
      while (this.acc >= dt && n < maxSteps) { this.acc -= dt; n++; }
      if (n === maxSteps) this.acc = 0;
      return n;
    },
    reset() { this.acc = 0; },
  };
}
