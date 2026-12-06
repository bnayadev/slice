// Swing detection: turns raw motion samples into discrete swing events.
//
// Feed it every motion sample at the sensor's full rate (the phone does this), and it
// returns { speed, direction } once per swing, a few samples after the peak.
//
//   speed      0..1, mapped from the peak acceleration (about 6 m/s² -> 0, 34 m/s² -> 1)
//   direction  unit vector of the push at the peak, in the controller's own frame:
//              x = right edge of the phone, y = top edge, z = out of the screen.
//
// A single swing makes a single event: after one fires, the detector ignores motion for
// a short cooldown so the follow-through and the arm stopping don't count as a second swing.

export const SWING_DEFAULTS = Object.freeze({
  start: 9,          // m/s² a sample must reach to start tracking a swing
  trigger: 11,       // the swing's peak must reach this to count at all
  speedLow: 6,       // peak that maps to speed 0
  speedHigh: 34,     // peak that maps to speed 1
  fall: 0.7,         // swing is over once motion drops below this fraction of the peak
  minSamples: 3,     // ignore one-sample bumps and taps on a table
  maxActive: 400,    // ms: report long, sustained motion instead of waiting forever
  cooldown: 350,     // ms of silence after a swing
  gap: 250,          // ms without samples abandons a half-tracked swing
  rotScale: 0.02,    // degrees/second -> m/s² equivalent, so a wrist flick counts too
});

const round = (value) => Math.round(value * 1000) / 1000;

export class SwingDetector {
  constructor(options = {}) {
    Object.assign(this, SWING_DEFAULTS, options);
    this.reset();
  }

  reset() {
    this.active = false;
    this.cooldownUntil = -Infinity;
    this.lastTime = -Infinity;
    this.recent = [];
  }

  // t: ms timestamp. a*: linear acceleration without gravity (m/s²).
  // r*: rotation rate (deg/s) about x, y, z. Returns a swing, or null.
  push(t, ax, ay, az, rx = 0, ry = 0, rz = 0) {
    const linear = Math.hypot(ax, ay, az);
    const rotation = Math.hypot(rx, ry, rz) * this.rotScale;
    const magnitude = Math.max(linear, rotation);
    if (t - this.lastTime > this.gap) this.active = false;
    this.lastTime = t;

    if (!this.active) {
      if (t < this.cooldownUntil || magnitude < this.start) return null;
      this.active = true;
      this.startTime = t;
      this.peak = 0;
      this.samples = 0;
      this.recent.length = 0;
      this.direction = null;
    }

    this.samples++;
    this.recent.push(linear >= rotation ? [ax, ay, az] : [rx, ry, rz]);
    if (this.recent.length > 3) this.recent.shift();
    if (magnitude > this.peak) {
      this.peak = magnitude;
      this.direction = this.recent.reduce((sum, v) => [sum[0] + v[0], sum[1] + v[1], sum[2] + v[2]], [0, 0, 0]);
    }

    const passed = magnitude < this.peak * this.fall;
    if (!passed && t - this.startTime <= this.maxActive) return null;

    this.active = false;
    if (this.peak < this.trigger || this.samples < this.minSamples) return null;
    this.cooldownUntil = t + this.cooldown;
    const [x, y, z] = this.direction;
    const length = Math.hypot(x, y, z) || 1;
    return {
      speed: round(Math.min(1, Math.max(0, (this.peak - this.speedLow) / (this.speedHigh - this.speedLow)))),
      direction: { x: round(x / length), y: round(y / length), z: round(z / length) },
      peak: round(this.peak),
    };
  }
}
