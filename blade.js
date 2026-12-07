// Blade paths: one smoothed path per player that is both drawn and used for cutting.
//
//   const path = new BladePath();
//   const cuts = path.add(x, y, t);    // world units, seconds; returns [from, to] pieces to cut
//   path.break();                      // the next add() starts a new stroke
//   path.prune(now);                   // forget points older than the trail
//   path.drawn                         // every point to draw, oldest first
//
// Each cubic segment is final when emitted. Its initial tangent continues the previous stroke.
export const TRAIL_LIFE = 0.13; // seconds a point stays on screen
const STEP = 0.07; // world units between curve points (the playfield is 10 units tall)
const MAX_PIECES = 32;

function piece(p0,p1,p2) {
  const dx=p2.x-p1.x,dy=p2.y-p1.y,length=Math.hypot(dx,dy);
  const prior=Math.hypot(p1.x-p0.x,p1.y-p0.y);
  const scale=Math.min(2,length/(prior||1));
  const tx=prior?(p1.x-p0.x)*scale:dx,ty=prior?(p1.y-p0.y)*scale:dy;
  const count=Math.max(1,Math.min(MAX_PIECES,Math.ceil(length/STEP)));
  const points=[];
  for(let i=1;i<=count;i++){
    const u=i/count,bend=u*(1-u)*(1-u);
    points.push({x:p1.x+u*dx+bend*(tx-dx),y:p1.y+u*dy+bend*(ty-dy),t:p1.t+u*(p2.t-p1.t)});
  }
  return points;
}
const chain = (from, points) => points.map((q, i) => [i ? points[i - 1] : from, q]);

export class BladePath {
  constructor() {
    this.samples = [];
    this.points = []; // finalized curve
    this.tail = []; // provisional newest piece
  }
  break() {
    this.points.push(...this.tail);
    this.tail = [];
    this.samples.length = 0;
  }
  get drawn() {
    return this.tail.length ? this.points.concat(this.tail) : this.points;
  }
  get head() {
    return this.tail.at(-1) || this.points.at(-1) || null;
  }
  add(x, y, t) {
    const s = this.samples,
      last = s.at(-1);
    if (last && Math.hypot(x - last.x, y - last.y) < 1e-4) {
      last.t = t;
      return [];
    }
    s.push({ x, y, t });
    if (s.length > 4) s.shift();
    if (s.length === 1) {
      this.points.push({ x, y, t, start: true });
      return [];
    }
    const p2 = s.at(-1),
      p1 = s.at(-2);
    this.points.push(...this.tail);
    const p0 = s.at(-3) || p1;
    this.tail = piece(p0, p1, p2);
    return chain(p1, this.tail);
  }
  prune(now, life = TRAIL_LIFE) {
    const old = (p) => p.t < now - life;
    let drop = 0;
    while (drop < this.points.length - 1 && old(this.points[drop]) && old(this.points[drop + 1])) drop++;
    if (drop) {
      // Keep stroke boundaries when the first point of a stroke is pruned.
      if (this.points.slice(0, drop).some((p) => p.start)) this.points[drop].start = true;
      this.points.splice(0, drop);
    }
    if (!this.tail.length && this.points.length === 1 && old(this.points[0])) this.points.length = 0;
  }
}

// One Euro filter (Casiez et al. 2012): heavy smoothing when still, almost none when moving fast.
export class OneEuro {
  // Normalized screen units. Calibrated on 50 Hz UCI HAR gyro windows (standing and moving).
  constructor(minCutoff = .85, beta = 48, dCutoff = 7) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }
  reset() {
    this.x = null;
    this.raw=null;
    this.dx = 0;
    this.t = null;
  }
  static alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(value, t) {
    if (this.x === null) {
      this.x = value;
      this.raw=value;
      this.t = t;
      return value;
    }
    const dt = Math.max(1e-3, Math.min(0.25, t - this.t));
    this.t = t;
    const dx = (value - this.raw) / dt;
    this.raw=value;
    this.dx += (dx - this.dx) * OneEuro.alpha(this.dCutoff, dt);
    const speed=Math.abs(this.dx);
    const cutoff = this.minCutoff + 3*Math.min(.2,speed) + this.beta*Math.max(0,speed-.2);
    this.x += (value - this.x) * OneEuro.alpha(cutoff, dt);
    return this.x;
  }
}
// One Euro on a 2D point: one speed (the length of the velocity vector) sets one cutoff for both
// axes, so a diagonal stays a diagonal. Per-axis filters let the faster axis run ahead: a steep
// diagonal went up first and sideways later.
export class OneEuro2D {
  constructor(minCutoff = .85, beta = 48, dCutoff = 7) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }
  reset() {
    this.x = this.y = null;
    this.rx = this.ry = null;
    this.dx = this.dy = 0;
    this.t = null;
  }
  filter(x, y, t) {
    if (this.x === null) {
      Object.assign(this, { x, y, rx: x, ry: y, t });
      return [x, y];
    }
    const dt = Math.max(1e-3, Math.min(0.25, t - this.t)),
      d = OneEuro.alpha(this.dCutoff, dt);
    this.t = t;
    this.dx += ((x - this.rx) / dt - this.dx) * d;
    this.dy += ((y - this.ry) / dt - this.dy) * d;
    this.rx = x;
    this.ry = y;
    const speed = Math.hypot(this.dx, this.dy),
      cutoff = this.minCutoff + 3 * Math.min(.2, speed) + this.beta * Math.max(0, speed - .2),
      a = OneEuro.alpha(cutoff, dt);
    this.x += (x - this.x) * a;
    this.y += (y - this.y) * a;
    return [this.x, this.y];
  }
}

// Fill the trail as a tapered ribbon: wide and bright at the tip, thinning to nothing at the tail.
// `project(x, y)` maps world to screen pixels; `width` is the tip half-width in pixels.
export function drawRibbon(c, points, now, project, width, color, life = TRAIL_LIFE, tip = null) {
  let run = [];
  const flush = () => {
    if (run.length > 1) ribbon(c, run, now, project, width, color, life);
    run = [];
  };
  for (const p of points) {
    if (p.start) flush();
    if (now - p.t < life) run.push(p);
    else if (run.length) run.push(p);
  }
  flush();
}
function ribbon(c, run, now, project, width, color, life) {
  const n = run.length,
    sx = new Float32Array(n),
    sy = new Float32Array(n),
    w = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    [sx[i], sy[i]] = project(run[i].x, run[i].y);
    const k = Math.max(0, 1 - (now - run[i].t) / life);
    w[i] = width * k * (2 - k) * Math.min(1, 0.35 + (0.65 * (i + 1)) / n);
  }
  const lx = new Float32Array(n),
    ly = new Float32Array(n),
    rx = new Float32Array(n),
    ry = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1),
      b = Math.min(n - 1, i + 1);
    let tx = sx[b] - sx[a],
      ty = sy[b] - sy[a];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len;
    ty /= len;
    lx[i] = sx[i] - ty * w[i];
    ly[i] = sy[i] + tx * w[i];
    rx[i] = sx[i] + ty * w[i];
    ry[i] = sy[i] - tx * w[i];
  }
  const layers = [
    [color, 2.3, 0.16],
    [color, 1.25, 0.6],
    ['#ffffff', 0.42, 1],
  ];
  for (const [fill, scale, alpha] of layers) {
    c.globalAlpha = alpha;
    c.fillStyle = fill;
    c.beginPath();
    c.moveTo(sx[0], sy[0]);
    for (let i = 1; i < n; i++) c.lineTo(sx[i] + (lx[i] - sx[i]) * scale, sy[i] + (ly[i] - sy[i]) * scale);
    const r = w[n - 1] * scale;
    const back = Math.atan2(sy[n - 1] - sy[Math.max(0, n - 2)], sx[n - 1] - sx[Math.max(0, n - 2)]);
    c.arc(sx[n - 1], sy[n - 1], Math.max(0.1, r), back + Math.PI / 2, back - Math.PI / 2, true);
    for (let i = n - 1; i >= 1; i--) c.lineTo(sx[i] + (rx[i] - sx[i]) * scale, sy[i] + (ry[i] - sy[i]) * scale);
    c.closePath();
    c.fill();
  }
  c.globalAlpha = 1;
}
