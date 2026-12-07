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
export class GyroPose {
  constructor() {
    this.reset();
  }
  reset() {
    this.q = [0, 0, 0, 1];
    this.time = null;
    this.yaw = this.pitch = 0;
    this.upY = 1;
    this.upZ = 0;
  }
  read(rate, t, gravity) {
    if (!rate || ![rate.beta, rate.gamma, rate.alpha].every(Number.isFinite)) return false;
    const dt = (t - this.time) / 1000,
      first = this.time === null;
    this.time = t;
    if (first && gravity) {
      const [, y, z] = gravity,
        mag = Math.hypot(y, z);
      if (mag > 4) {
        const sign = Math.sign(Math.abs(y) > Math.abs(z) ? y : z);
        this.upY = (sign * y) / mag;
        this.upZ = (sign * z) / mag;
      }
    }
    if (first || dt <= 0 || dt > 0.12) return true;
    const ax = rate.beta,
      ay = rate.gamma,
      az = rate.alpha,
      mag = Math.hypot(ax, ay, az);
    if (mag < 0.18) return true;
    const half = ((Math.min(1600, mag) * Math.PI) / 360) * dt,
      k = Math.sin(half) / mag;
    const [x, y, z, w] = this.q,
      dx = ax * k,
      dy = ay * k,
      dz = az * k,
      c = Math.cos(half);
    const q = [
      w * dx + x * c + y * dz - z * dy,
      w * dy - x * dz + y * c + z * dx,
      w * dz + x * dy - y * dx + z * c,
      w * c - x * dx - y * dy - z * dz,
    ];
    const norm = Math.hypot(...q);
    this.q = q.map((v) => v / norm);
    const [i, j, l, s] = this.q;
    // Rotate the neutral forward ray. Its perpendicular up axis comes from the grip at center.
    const fy = -this.upZ,
      fz = this.upY;
    const rx = 2 * (i * j - l * s) * fy + 2 * (i * l + j * s) * fz;
    const ry = (1 - 2 * (i * i + l * l)) * fy + 2 * (j * l - i * s) * fz;
    const rz = 2 * (j * l + i * s) * fy + (1 - 2 * (i * i + j * j)) * fz;
    this.yaw = (Math.atan2(rx, fy * ry + fz * rz) * 180) / Math.PI;
    this.pitch = (Math.asin(Math.max(-1, Math.min(1, -this.upY * ry - this.upZ * rz))) * 180) / Math.PI;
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
      (this.source || '')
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
