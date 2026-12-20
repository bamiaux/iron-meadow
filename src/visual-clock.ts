export const VISUAL_STEP = 1 / 60;

export class VisualClock {
  tick = 0;
  private remainder = 0;

  get seconds() { return this.tick * VISUAL_STEP; }

  reset() {
    this.tick = 0;
    this.remainder = 0;
  }

  step(update: (dt: number, tick: number) => void) {
    update(VISUAL_STEP, this.tick);
    this.tick++;
  }

  frame(elapsed: number, update: (dt: number, tick: number) => void) {
    this.remainder += Math.min(Math.max(0, elapsed), .25);
    let steps = 0;
    while (this.remainder + 1e-10 >= VISUAL_STEP) {
      this.step(update);
      this.remainder -= VISUAL_STEP;
      steps++;
    }
    return steps;
  }

  advanceTo(seconds: number, update: (dt: number, tick: number) => void, resetHistory: () => void = () => {}) {
    const target = Math.max(0, Math.round(seconds / VISUAL_STEP));
    if (target < this.tick) {
      this.reset();
      resetHistory();
    }
    while (this.tick < target) this.step(update);
    this.remainder = 0;
    return this.tick;
  }
}
