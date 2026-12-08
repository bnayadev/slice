// The peers reserve the same SCTP stream ID on their established control connection.
export function motionChannel(conn) {
  return conn.peerConnection.createDataChannel('slice-motion', {
    negotiated: true,
    id: 42,
    ordered: false,
    maxRetransmits: 0,
  });
}
export const wrapDegrees = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
const DEG = Math.PI / 180,
  G = 9.81;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const unit = (a) => {
  const m = Math.hypot(a[0], a[1], a[2]);
  return m > 1e-9 ? scale(a, 1 / m) : null;
};
// The screen's right and up edges in device axes (x right, y top, z out of the screen, as in
// DeviceMotionEvent), for screen.orientation.angle: 90 = device turned counter-clockwise.
export function screenAxes(angle = 0) {
  const a = (((angle % 360) + 360) % 360) * DEG;
  return { right: [Math.cos(a), -Math.sin(a), 0], up: [Math.sin(a), Math.cos(a), 0] };
}
// "Up" in device axes from deviceorientation's tilt (beta, gamma; alpha is the compass, unused).
export function tiltUp(beta, gamma) {
  const b = beta * DEG,
    g = gamma * DEG;
  return [-Math.sin(g) * Math.cos(b), Math.sin(b), Math.cos(g) * Math.cos(b)];
}
// DeviceMotionEvent.rotationRate as deg/s around the device's [x, y, z] axes. Its alpha, beta, gamma
// are the x, y, z rates (W3C spec, MDN), unlike deviceorientation's angles, where alpha is around z.
export function deviceRates(rate) {
  if (!rate || ![rate.alpha, rate.beta, rate.gamma].some(Number.isFinite)) return null;
  return [rate.alpha || 0, rate.beta || 0, rate.gamma || 0];
}
// The aim as sent in a motion packet. The console only uses the change between packets, so the
// angles can be folded into range for the wire without the blade ever wrapping.
export const packetAngles = (pose) => ({ alpha: ((pose.yaw % 360) + 360) % 360, beta: wrapDegrees(pose.pitch) });
export const GRIPS = ['upright', 'upside-down', 'landscape', 'flat', 'face-down'];
// Quaternions [x, y, z, w]. q maps the phone's axes into the reference frame captured at B.
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
export function qrotate(q, v) {
  const u = [q[0], q[1], q[2]],
    t = scale(cross(u, v), 2);
  return add(add(v, scale(t, q[3])), cross(u, t));
}
// The rotation whose matrix has these rows (an orthonormal, right-handed frame in device axes).
function qrows([r, u, b]) {
  const [m00, m01, m02] = r,
    [m10, m11, m12] = u,
    [m20, m21, m22] = b,
    tr = m00 + m11 + m22;
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
  }
  const n = Math.hypot(...q);
  return q.map((v) => v / n);
}
// The player's right, horizontal, in device axes, for a phone whose up (device axes) is u: the
// screen's horizontal edge when the phone stands (sword grip, landscape), the screen's right edge
// for screen.orientation when it lies flat, blended in between. Used only when B captures the
// frame, never during a move.
function rightAxis(u, angle) {
  const standing = cross(u, [0, 0, 1]),
    sr = screenAxes(angle).right,
    flat = add(sr, scale(u, -dot(sr, u))),
    r = unit(add(standing, scale(flat, u[2] * u[2]))) || unit(flat) || unit(cross([0, 1, 0], u)) || [1, 0, 0];
  return unit(add(r, scale(u, -dot(r, u)))) || [1, 0, 0];
}
// Aims the blade from the gyro in any grip.
// When B is pressed (and at connect) it captures a reference frame once, as a quaternion: world up
// from the filtered gravity, the player's right (horizontal) and the direction toward the player.
// From then on the gyro is integrated as a quaternion, and each rotation rate is measured in that
// frame:
//   yaw   = rotation around up                              -> blade left/right (positive = left)
//   pitch = rotation around the player's right, turned by the yaw -> blade up/down (positive = up)
// Nothing is re-derived mid-move, so there is no angle at which an axis flips: tilting down 150
// degrees keeps pitching down. Gravity levels the tilt against gyro drift only while the phone is
// held still, and that never moves the aim. The gravity sign check also only acts while still.
export class GyroPose {
  constructor() {
    this.q = null; // phone -> reference frame; null until captured
    this.sign = 1; // -1 on browsers whose accelerationIncludingGravity points down
    this.votes = 0;
    this.raw = null; // last accelerometer direction, as measured
    this.smooth = null; // accelerometer reading, low-passed (m/s^2)
    this.weight = 0; // how much the low-passed reading looks like gravity alone, 0..1
    this.still = false;
    this.calm = 0; // seconds the phone has been held still
    this.grip = 'upright';
    this.reset();
  }
  // B: recenter the aim and capture the reference frame again on the next sample.
  reset() {
    this.time = null;
    this.yaw = this.pitch = 0;
    this.capture = true;
  }
  // Up in the phone's axes: carried by the gyro since the capture.
  get up() {
    return this.q ? qrotate(qconj(this.q), [0, 1, 0]) : this.measured() || [0, 1, 0];
  }
  measured() {
    return this.raw && scale(this.raw, this.sign);
  }
  // Tilt from deviceorientation, only to check which way the gravity readings point. It counts only
  // while the phone is still, and a change takes effect by capturing the frame again there.
  orient(beta, gamma) {
    if (!this.raw || !this.still || !Number.isFinite(beta) || !Number.isFinite(gamma)) return;
    const agree = dot(this.raw, tiltUp(beta, gamma));
    if (Math.abs(agree) > 0.6) this.votes = Math.max(-8, Math.min(8, this.votes + Math.sign(agree)));
    const sign = this.votes <= -4 ? -1 : this.votes >= 4 ? 1 : this.sign;
    if (sign !== this.sign) {
      this.sign = sign;
      this.q = null;
      this.capture = true;
    }
  }
  // k: how far this sample moves the low-passed reading (1 = replace it).
  gravity(g, k = 1) {
    this.weight = 0;
    if (!g || !g.every(Number.isFinite)) return;
    const m = Math.hypot(g[0], g[1], g[2]);
    if (m < 4 || m > 16) return; // mid-swing: trust the gyro
    this.raw = scale(g, 1 / m);
    // Hand tremor shakes single readings; their average over about 0.1 s is gravity.
    this.smooth = this.smooth ? add(this.smooth, scale(add(g, scale(this.smooth, -1)), k)) : g;
    const n = Math.hypot(...this.smooth);
    this.weight = Math.max(0, 1 - Math.abs(n - G) / 2);
  }
  // How the phone itself is held, whatever the page's orientation.
  detect() {
    const [x, y, z] = this.up;
    if (z > 0.7) return 'flat';
    if (z < -0.7) return 'face-down';
    if (Math.abs(y) >= Math.abs(x)) return y > 0 ? 'upright' : 'upside-down';
    return 'landscape';
  }
  frame(angle) {
    const u = unit(this.up) || [0, 1, 0],
      r = rightAxis(u, angle);
    this.q = qrows([r, u, cross(r, u)]);
    this.capture = false;
  }
  // rate: deg/s around the device's x, y, z axes = rotationRate alpha, beta, gamma.
  read(rate, t, gravity, angle = 0) {
    if (!rate || !rate.every(Number.isFinite)) return false;
    const dt = (t - this.time) / 1000,
      skip = this.time === null || dt <= 0 || dt > 0.12;
    this.time = t;
    this.gravity(gravity, skip ? 1 : 1 - Math.exp(-dt / 0.1));
    const speed = Math.hypot(...rate);
    if (!this.q || this.capture) this.frame(angle);
    // Still = slow and at 1 g for a quarter second. A swing's turnaround is slow for an instant too,
    // but the hand's acceleration peaks there, so an instant is not enough.
    this.calm = speed < 15 && this.weight > 0.5 ? this.calm + (skip ? 0 : dt) : 0;
    this.still = this.calm >= 0.25;
    this.grip = this.detect();
    if (skip) return true;
    // Drift: while the phone is still, turn the estimate toward measured gravity (in about half a
    // second), by a rate that never reaches the aim. In a move the accelerometer also reads the
    // hand's own acceleration, so the gyro alone carries the frame. Opposite vectors give no turn
    // at all, so it cannot flip anything.
    const seen = this.smooth && unit(scale(this.smooth, this.sign)),
      gain = this.still ? 2 : 0,
      fix = seen && this.weight ? scale(cross(seen, this.up), gain * this.weight) : [0, 0, 0],
      w = add(scale(rate, DEG), fix),
      a = Math.hypot(...w) * dt;
    const before = this.q;
    if (a > 1e-12) {
      // The step's rotation: axis w/|w|, angle a.
      const k = Math.sin(a / 2) / a;
      this.q = qmul(this.q, [w[0] * dt * k, w[1] * dt * k, w[2] * dt * k, Math.cos(a / 2)]);
      const n = Math.hypot(...this.q);
      this.q = this.q.map((v) => v / n);
    }
    if (speed < 0.18) return true;
    // The rate in the reference frame, halfway through the step. Yaw is the turn around up. Pitch is
    // the turn around the player's right as it follows the yaw (like a turret), so tipping the phone
    // means the same after a turn as before it. Both are angles summed from B, so no axis is ever
    // re-derived from the tilt and nothing flips. No wrapping and no clamping here; the console
    // clamps at the screen edge.
    const turn = add(qrotate(before, rate), qrotate(this.q, rate)),
      heading = this.yaw * DEG;
    this.yaw += (turn[1] / 2) * dt;
    this.pitch += ((turn[0] * Math.cos(heading) - turn[2] * Math.sin(heading)) / 2) * dt;
    return true;
  }
}

// Which sensor aims the blade. A rotation rate makes it the gyro at once and for good. Tilt mode is
// only for phones that never report one (accelerometer and compass only, e.g. Galaxy A14): it
// starts when no rotation rate came in the first TILT_AFTER ms of motion events.
export const TILT_AFTER = 1000;
export class SensorMode {
  constructor() {
    this.mode = null; // null (deciding), 'tilt' or 'gyro'
    this.start = null;
  }
  motion(t, hasRotation) {
    if (this.mode === 'gyro' || hasRotation) return (this.mode = 'gyro');
    if (this.start === null) this.start = t;
    if (!this.mode && t - this.start >= TILT_AFTER) this.mode = 'tilt';
    return this.mode;
  }
}
// The heading (deg, counter-clockwise from east) of a device-axes direction, from an absolute
// deviceorientation (W3C Z-X'-Y'' angles); null when that direction points nearly straight up or down.
function headingOf([alpha, beta, gamma], v) {
  const [a, b, g] = [alpha * DEG, beta * DEG, gamma * DEG],
    [ca, sa, cb, sb, cg, sg] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(g), Math.sin(g)],
    east = (ca * cg - sa * sb * sg) * v[0] - cb * sa * v[1] + (cg * sa * sb + ca * sg) * v[2],
    north = (cg * sa + ca * sb * sg) * v[0] + ca * cb * v[1] + (sa * sg - ca * cg * sb) * v[2];
  return Math.hypot(east, north) < 0.3 ? null : Math.atan2(north, east) / DEG;
}
// Aim without a gyroscope. Gravity, low-passed over 0.1 s, gives the pitch (tip toward or away from
// the player) and the roll; the compass from an absolute deviceorientation gives the yaw when the
// phone has one, the roll stands in for it when not (tip the top left = aim left). All are angles
// from the pose captured at B, with the same signs as GyroPose.
export class TiltPose {
  constructor() {
    this.smooth = null;
    this.absolute = null;
    this.reset();
  }
  reset() {
    this.time = null;
    this.ref = null;
    this.compass = this.heading0 = null;
    this.yaw = this.pitch = 0;
  }
  orient(alpha, beta, gamma) {
    if ([alpha, beta, gamma].every(Number.isFinite)) this.absolute = [alpha, beta, gamma];
  }
  read(g, t, angle = 0) {
    if (!g || !g.every(Number.isFinite)) return false;
    const dt = this.time === null ? 0 : Math.min(0.12, Math.max(0, (t - this.time) / 1000)),
      k = this.smooth && this.time !== null ? 1 - Math.exp(-dt / 0.1) : 1;
    this.time = t;
    this.smooth = k === 1 ? g : add(this.smooth, scale(add(g, scale(this.smooth, -1)), k));
    const u = unit(this.smooth);
    if (!u) return false;
    if (!this.ref) {
      const r = rightAxis(u, angle);
      this.ref = { u, r, b: cross(r, u) };
    }
    const { u: u0, r, b } = this.ref,
      // The phone's turn around a device axis, from how far gravity moved around it (opposite sign).
      about = (axis) => {
        const p = unit(add(u, scale(axis, -dot(u, axis)))),
          p0 = unit(add(u0, scale(axis, -dot(u0, axis))));
        return p && p0 ? -Math.atan2(dot(cross(p0, p), axis), dot(p0, p)) / DEG : 0;
      };
    this.pitch = about(r);
    const h = this.absolute && headingOf(this.absolute, scale(b, -1));
    if (h !== null && h !== undefined)
      this.compass = this.compass === null ? h : this.compass + wrapDegrees(h - this.compass) * k;
    if (this.compass === null) this.yaw = about(b);
    else {
      if (this.heading0 === null) this.heading0 = this.compass - this.yaw; // no jump when it appears
      this.yaw = this.compass - this.heading0;
    }
    return true;
  }
}

export function validMotion(m) {
  return (
    m?.type === 'motion' &&
    Number.isSafeInteger(m.seq) &&
    m.seq >= 0 &&
    Number.isSafeInteger(m.epoch) &&
    m.epoch >= 0 &&
    Number.isFinite(m.t) &&
    m.t >= 0 &&
    m.t < 1e11 &&
    Number.isFinite(m.hz) &&
    m.hz >= 0 &&
    m.hz <= 1000 &&
    [m.alpha, m.beta, m.gamma, m.ax, m.ay, m.az].every((v) => Number.isFinite(v) && Math.abs(v) <= 2000)
  );
}
export class MotionStats {
  constructor() {
    this.arrivals = [];
    this.last = null;
    this.seq = -1;
    this.lost = this.late = 0;
    this.missing = new Set();
    this.probes = [];
    this.offset = null;
  }
  sync(start, phoneReceived, phoneSent, end) {
    const rtt = end - start - (phoneSent - phoneReceived);
    if (rtt < 0 || rtt > 2000 || phoneSent < phoneReceived) return;
    this.probes.push({ rtt, offset: (start - phoneReceived + (end - phoneSent)) / 2 });
    if (this.probes.length > 12) this.probes.shift();
    const best = this.probes.reduce((a, b) => (a.rtt < b.rtt ? a : b));
    this.offset = best.offset;
    this.rtt = rtt;
  }
  receive(m, now) {
    this.arrivals.push({ now, gap: this.last === null ? 0 : now - this.last });
    this.last = now;
    if (this.arrivals.length > 160) this.arrivals.shift();
    if (m.seq <= this.seq) {
      this.late++;
      if (this.missing.delete(m.seq)) this.lost--;
      return false;
    }
    if (this.seq >= 0) {
      this.lost += m.seq - this.seq - 1;
      for (let i = Math.max(this.seq + 1, m.seq - 128); i < m.seq; i++) this.missing.add(i);
      for (const i of this.missing) if (i < m.seq - 128) this.missing.delete(i);
    }
    this.seq = m.seq;
    this.hz = m.hz;
    this.source = m.source === 'gyro' || m.source === 'tilt' ? m.source : 'relative';
    // Peer text: only known grip names reach the overlay.
    this.grip = GRIPS.includes(m.grip) ? m.grip : null;
    this.age = this.offset === null ? null : Math.max(0, now - (m.t + this.offset));
    return true;
  }
  report(now) {
    const recent = this.arrivals.filter((a) => now - a.now < 1000);
    const ms = (v) => (Number.isFinite(v) ? Math.round(v) + 'ms' : '—');
    return (
      recent.length +
      ' pkt/s | max gap ' +
      ms(Math.max(0, ...recent.map((a) => a.gap))) +
      ' | silence ' +
      ms(this.last === null ? null : now - this.last) +
      ' | sample age ' +
      ms(this.age) +
      ' | RTT ' +
      ms(this.rtt) +
      ' | dropped (est.) ' +
      this.lost +
      ' | late ' +
      this.late +
      ' | sensor ' +
      Math.round(this.hz || 0) +
      'Hz ' +
      (this.source || '') +
      (this.grip ? ' | grip ' + this.grip : '')
    );
  }
}
export function motionOverlay(room) {
  const panel = document.createElement('pre');
  panel.id = 'motion-debug';
  Object.assign(panel.style, {
    position: 'fixed',
    top: '4px',
    left: '4px',
    zIndex: 999,
    pointerEvents: 'none',
    background: '#071019eb',
    color: '#a2fdde',
    font: '12px monospace',
    whiteSpace: 'pre-wrap',
    maxWidth: '98vw',
    padding: '8px',
    margin: 0,
  });
  document.body.append(panel);
  const render = () => {
    panel.textContent = [
      'Phone motion',
      ...room
        .players()
        .filter((p) => p.source === 'phone')
        .map((p) => p.name + '  ' + (p.motionStats?.report(performance.now()) || 'waiting')),
    ].join('\n');
  };
  render();
  const timer = setInterval(render, 250);
  window.addEventListener(
    'pagehide',
    () => {
      clearInterval(timer);
      panel.remove();
    },
    { once: true },
  );
}
