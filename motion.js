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
export const GRIPS = ['upright', 'upside-down', 'landscape', 'flat', 'face-down'];
// Aims the blade from the gyro in any grip. It keeps "up" in the phone's own axes (gravity from
// accelerationIncludingGravity, low-pass filtered and carried through fast turns by the gyro), then
// splits each rotation rate into world-frame parts:
//   yaw   = rotation around up             -> blade left/right (positive = left)
//   pitch = rotation around the player's right, a horizontal axis -> blade up/down (positive = up)
// The player's right is the screen's horizontal edge (up x screen normal) when the phone stands
// upright in any roll (sword grip, landscape), and the screen's right edge for screen.orientation
// when it lies flat; the two blend as the phone tips over. B (reset) zeroes the aim, not the grip.
export class GyroPose {
  constructor() {
    this.up = null;
    this.sign = 1; // -1 on browsers whose accelerationIncludingGravity points down
    this.votes = 0;
    this.gravitySeen = false;
    this.grip = 'upright';
    this.reset();
  }
  reset() {
    this.time = null;
    this.yaw = this.pitch = 0;
  }
  // Tilt from deviceorientation, only to check which way the gravity readings point.
  orient(beta, gamma) {
    if (!this.gravitySeen || !Number.isFinite(beta) || !Number.isFinite(gamma)) return;
    const agree = dot(this.raw, tiltUp(beta, gamma));
    if (Math.abs(agree) > 0.6) this.votes = Math.max(-8, Math.min(8, this.votes + Math.sign(agree)));
    const sign = this.votes <= -4 ? -1 : this.votes >= 4 ? 1 : this.sign;
    if (sign !== this.sign) {
      this.sign = sign;
      this.up = scale(this.raw, sign);
    }
  }
  gravity(g) {
    if (!g || !g.every(Number.isFinite)) return;
    const m = Math.hypot(g[0], g[1], g[2]);
    if (m < 4 || m > 16) return; // mid-swing: trust the gyro
    this.raw = scale(g, 1 / m);
    this.gravitySeen = true;
    const seen = scale(this.raw, this.sign);
    // Low-pass toward the measured up, more strongly when the reading is close to 1 g.
    const k = 0.08 * Math.max(0, 1 - Math.abs(m - G) / 4);
    this.up = this.up ? unit(add(this.up, scale(add(seen, scale(this.up, -1)), k))) || seen : seen;
  }
  // The player's right, horizontal, in device axes.
  right(angle) {
    const u = this.up,
      standing = cross(u, [0, 0, 1]), // length = how upright the phone stands
      sr = screenAxes(angle).right,
      flat = add(sr, scale(u, -dot(sr, u))),
      w = u[2] * u[2];
    return unit(add(standing, scale(flat, w))) || unit(flat) || [1, 0, 0];
  }
  // How the phone itself is held, whatever the page's orientation.
  detect() {
    const [x, y, z] = this.up;
    if (z > 0.7) return 'flat';
    if (z < -0.7) return 'face-down';
    if (Math.abs(y) >= Math.abs(x)) return y > 0 ? 'upright' : 'upside-down';
    return 'landscape';
  }
  // rate: deg/s around the device's x, y, z axes = rotationRate alpha, beta, gamma.
  read(rate, t, gravity, angle = 0) {
    if (!rate || !rate.every(Number.isFinite)) return false;
    if (gravity) this.gravity(gravity);
    if (!this.up) this.up = [0, 1, 0]; // no tilt yet: assume the sword grip
    const dt = (t - this.time) / 1000,
      first = this.time === null;
    this.time = t;
    this.grip = this.detect();
    if (first || dt <= 0 || dt > 0.12) return true;
    const w = rate;
    // A world-fixed vector seen from the phone turns against the phone's rotation: dv/dt = v x w.
    this.up = unit(add(this.up, scale(cross(this.up, w), dt * DEG))) || this.up;
    if (Math.hypot(...w) < 0.18) return true;
    this.yaw = wrapDegrees(this.yaw + dot(w, this.up) * dt);
    this.pitch = Math.max(-89, Math.min(89, this.pitch + dot(w, this.right(angle)) * dt));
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
    this.source = m.source === 'gyro' ? 'gyro' : 'relative';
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
