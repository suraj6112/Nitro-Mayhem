/**
 * Runs the simulation at a fixed rate and renders at the display rate.
 * render() receives alpha (0..1): how far the next step has progressed, for interpolation.
 */
export class FixedLoop {
  constructor({ step, render, dt, maxSteps = 5 }) {
    this.step = step;
    this.render = render;
    this.dt = dt;
    this.maxSteps = maxSteps;
    this.acc = 0;
    this.last = 0;
    this.running = false;
    this.frame = this.frame.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.acc = 0;
    requestAnimationFrame(this.frame);
  }

  stop() {
    this.running = false;
  }

  frame(now) {
    if (!this.running) return;
    // Clamp long gaps (tab switches, breakpoints) so the game does not fast-forward.
    const frameDt = Math.min((now - this.last) / 1000, 0.25);
    this.last = now;
    this.acc += frameDt;
    let steps = 0;
    while (this.acc >= this.dt && steps < this.maxSteps) {
      this.step(this.dt);
      this.acc -= this.dt;
      steps += 1;
    }
    if (steps === this.maxSteps) this.acc = 0;
    this.render(this.acc / this.dt, frameDt);
    requestAnimationFrame(this.frame);
  }
}
