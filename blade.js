// Blade paths: one smoothed path per player that is both drawn and used for cutting.
//
//   const path = new BladePath();
//   const cuts = path.add(x, y, t);    // world units, seconds; returns [from, to] pieces to cut
//   path.break();                      // the next add() starts a new stroke
//   path.prune(now);                   // forget points older than the trail
//   path.drawn                         // every point to draw, oldest first
//
// The path is a centripetal Catmull-Rom spline through the samples. The newest piece is drawn at
// once with an extrapolated end, so the blade never waits for the next sample, and that piece is
// what gets cut: the round cuts exactly what is on screen at that moment. When the next sample
// arrives, the piece is finalized with its real neighbour so the trail stays smooth through every
// sample; that only refines how the past is drawn (by a pixel or two) and is never cut again, so
// nothing that flies into the blade's wake afterwards can be hit.

export const TRAIL_LIFE = 0.13; // seconds a point stays on screen
const STEP = 0.07; // world units between curve points (the playfield is 10 units tall)
const MAX_PIECES = 32;

function knot(a, b) {
  return Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
}
// Centripetal Catmull-Rom between p1 and p2 at u in [0, 1] (Barry-Goldman form).
function catmull(p0, p1, p2, p3, u) {
  const t1 = knot(p0, p1),
    t2 = t1 + knot(p1, p2),
    t3 = t2 + knot(p2, p3),
    t = t1 + (t2 - t1) * u;
  const lerp = (a, b, ta, tb) => {
    const k = (t - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  };
  const a1 = lerp(p0, p1, 0, t1),
    a2 = lerp(p1, p2, t1, t2),
    a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, 0, t2),
    b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

function piece(p0, p1, p2, p3) {
  const n = Math.max(1, Math.min(MAX_PIECES, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / STEP)));
  const out = [];
  for (let k = 1; k <= n; k++) {
    const u = k / n,
      q = k === n ? { x: p2.x, y: p2.y } : catmull(p0, p1, p2, p3, u);
    q.t = p1.t + (p2.t - p1.t) * u;
    out.push(q);
  }
  return out;
}
const mirror = (a, b) => ({ x: 2 * a.x - b.x, y: 2 * a.y - b.y });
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
    if (s.length >= 3) {
      // Finalize the previous piece (drawing only) now that its far neighbour is known.
      const a = s.at(-3),
        before = s.length >= 4 ? s.at(-4) : mirror(a, p1);
      this.points.push(...piece(before, a, p1, p2));
    }
    const p0 = s.length >= 3 ? s.at(-3) : mirror(p1, p2);
    this.tail = piece(p0, p1, p2, mirror(p2, p1));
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
  constructor(minCutoff = 1.4, beta = 7, dCutoff = 1.2) {
    Object.assign(this, { minCutoff, beta, dCutoff });
    this.reset();
  }
  reset() {
    this.x = null;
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
      this.t = t;
      return value;
    }
    const dt = Math.max(1e-3, Math.min(0.25, t - this.t));
    this.t = t;
    const dx = (value - this.x) / dt;
    this.dx += (dx - this.dx) * OneEuro.alpha(this.dCutoff, dt);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += (value - this.x) * OneEuro.alpha(cutoff, dt);
    return this.x;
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
  if (tip && run.length) run.push(tip);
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
