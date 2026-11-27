export type Tick = (dt: number, elapsed: number) => void;

/** requestAnimationFrame loop with clamped delta (avoids huge jumps after tab switches). */
export class Loop {
  private ticks: Tick[] = [];
  private last = 0;
  private elapsed = 0;
  private running = false;
  fps = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;

  add(t: Tick): void {
    this.ticks.push(t);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  private frame = (now: number): void => {
    if (!this.running) return;
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.elapsed += dt;
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }
    for (const t of this.ticks) t(dt, this.elapsed);
    requestAnimationFrame(this.frame);
  };
}
