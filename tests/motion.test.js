// The blade must follow the hand in every grip: left = left, up = up.
// Each grip is a phone pose in the world (X = player's right, Y = up, Z = toward the player). A
// world-frame turn of the hand is turned into the device-frame rotationRate and gravity a real
// phone would report (DeviceMotionEvent axes: x right, y top, z out of the screen), run through
// GyroPose, and the packet it makes is fed to the console's Aim, which places the blade.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GyroPose, SensorMode, TILT_AFTER, TiltPose, deviceRates, packetAngles } from '../motion.js';
import { Aim } from '../round.js';

const DEG = Math.PI / 180;
const rotX = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
const mul = (a, b) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
const apply = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
const transpose = (m) => [0, 1, 2].map((i) => m.map((row) => row[i]));
// Pose = the device's x, y, z axes written in world coordinates (the columns of device -> world).
const pose = (x, y, z) => transpose([x, y, z]);
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const neg = (v) => v.map((c) => -c);

const GRIPS = [
  // Sword grip: phone upright, screen facing the player.
  { name: 'upright', grip: 'upright', angle: 0, R: pose(X, Y, Z) },
  // The same, leaning back 35 degrees, as a wrist naturally holds it.
  { name: 'upright, leaning back', grip: 'upright', angle: 0, R: mul(rotX(35 * DEG), pose(X, Y, Z)) },
  // Flat on the palm, screen up, top pointing at the TV.
  { name: 'flat', grip: 'flat', angle: 0, R: pose(X, neg(Z), Y) },
  // Landscape, screen facing the player, top to the left (page rotated, angle 90).
  { name: 'landscape (angle 90)', grip: 'landscape', angle: 90, R: pose(Y, neg(X), Z) },
  // Landscape with the top to the right (angle 270).
  { name: 'landscape (angle 270)', grip: 'landscape', angle: 270, R: pose(neg(Y), X, Z) },
  // Landscape while the controller page stays locked in portrait (angle 0).
  { name: 'landscape, page locked portrait', grip: 'landscape', angle: 0, R: pose(Y, neg(X), Z) },
  // Flat in landscape: screen up, top to the left, page rotated.
  { name: 'flat landscape (angle 90)', grip: 'flat', angle: 90, R: pose(neg(Z), neg(X), Y) },
];
// Hand moves as world angular velocity, deg/s: turning left is counter-clockwise seen from above
// (+Y); tipping the aim up turns around the player's right (+X).
const MOVES = { left: [0, 60, 0], right: [0, -60, 0], up: [60, 0, 0], down: [-60, 0, 0] };

// deviceorientation's tilt angles for a pose (beta in [-90, 90], as iOS reports them).
const tiltOf = (R) => {
  const u = apply(transpose(R), Y);
  return { beta: Math.asin(Math.max(-1, Math.min(1, u[1]))) / DEG, gamma: Math.atan2(-u[0], u[2]) / DEG };
};
// A real hand: options.shake(t) adds the hand's own acceleration (world frame, m/s^2) to the
// accelerometer during the move, and options.lag delays the deviceorientation tilt by that many
// samples, as fused orientation lags the raw sensors in fast motion.
function run(g, move, { sign = 1, seconds = 0.25, rest = 0.5, frames = null, shake = null, lag = 0 } = {}) {
  const pose = new GyroPose(),
    aim = new Aim();
  let R = g.R,
    t = 0,
    moving = 0,
    packet;
  const history = [];
  const sample = (worldRate) => {
    const toDevice = transpose(R),
      w = apply(toDevice, worldRate),
      hand = worldRate.some((v) => v) && shake ? shake(moving / 60) : [0, 0, 0],
      gravity = apply(toDevice, [hand[0], 9.81 + hand[1], hand[2]]).map((v) => v * sign);
    history.push(R);
    const seen = tiltOf(history[Math.max(0, history.length - 1 - lag)]);
    pose.orient(seen.beta, seen.gamma);
    // What the browser hands the page: rotationRate alpha/beta/gamma = x/y/z (W3C), as an event.
    const event = { rotationRate: { alpha: w[0], beta: w[1], gamma: w[2] } };
    pose.read(deviceRates(event.rotationRate), t, gravity, g.angle);
    packet = { type: 'motion', epoch: 1, t, ...packetAngles(pose), gamma: 0 };
    aim.read(packet, t / 1000);
    aim.step(1 / 60, t / 1000);
    frames?.push({ tx: aim.tx, ty: aim.ty, x: aim.x, y: aim.y });
    t += 1000 / 60;
  };
  // Hold still so the gravity filter settles, then press B (recenter), then move.
  for (let i = 0; i < rest * 60; i++) sample([0, 0, 0]);
  pose.reset();
  aim.center();
  frames?.splice(0);
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    sample(move);
    moving++;
    // Turn the phone itself, so the grip changes along the move as it would in the hand.
    const w = apply(transpose(R), move).map((v) => (v * DEG) / 60),
      angle = Math.hypot(...w);
    if (angle > 0) {
      const [kx, ky, kz] = w.map((v) => v / angle),
        c = Math.cos(angle),
        s = Math.sin(angle),
        k = 1 - c;
      const step = [
        [c + kx * kx * k, kx * ky * k - kz * s, kx * kz * k + ky * s],
        [ky * kx * k + kz * s, c + ky * ky * k, ky * kz * k - kx * s],
        [kz * kx * k - ky * s, kz * ky * k + kx * s, c + kz * kz * k],
      ];
      R = mul(R, step);
    }
  }
  return { pose, aim };
}

for (const g of GRIPS) {
  test('grip ' + g.name + ': detected, and the blade follows the hand', () => {
    const still = run(g, [0, 0, 0]);
    assert.equal(still.pose.grip, g.grip);
    const left = run(g, MOVES.left).aim,
      right = run(g, MOVES.right).aim,
      up = run(g, MOVES.up).aim,
      down = run(g, MOVES.down).aim;
    // A 15-degree turn: about 0.23 of the screen on the moving axis, almost none on the other.
    assert.ok(left.tx < 0.35, 'left moves left: ' + left.tx);
    assert.ok(right.tx > 0.65, 'right moves right: ' + right.tx);
    assert.ok(up.ty < 0.35, 'up moves up: ' + up.ty);
    assert.ok(down.ty > 0.65, 'down moves down: ' + down.ty);
    for (const a of [left, right]) assert.ok(Math.abs(a.ty - 0.5) < 0.05, 'left/right stays level: ' + a.ty);
    for (const a of [up, down]) assert.ok(Math.abs(a.tx - 0.5) < 0.05, 'up/down stays centered: ' + a.tx);
  });
}

test('browsers whose gravity points down are corrected by the tilt reading', () => {
  const g = GRIPS[0],
    pose = new GyroPose();
  // Upright phone, gravity inverted (older iOS); deviceorientation says the top points up.
  for (let i = 0; i < 30; i++) {
    pose.read([0, 0, 0], i * 16, [0, -9.81, 0], 0);
    pose.orient(90, 0);
  }
  assert.equal(pose.grip, 'upright');
  pose.reset();
  for (let i = 0; i < 15; i++) pose.read([0, 60, 0], 1000 + i * 16, [0, -9.81, 0], g.angle);
  assert.ok(pose.yaw > 10, 'turning left still aims left: ' + pose.yaw);
});

test('B recenters: aim returns to the middle and the grip is kept', () => {
  const g = GRIPS[2],
    { pose } = run(g, MOVES.left);
  assert.ok(pose.yaw > 10);
  pose.reset();
  assert.equal(pose.yaw, 0);
  assert.equal(pose.pitch, 0);
  assert.equal(pose.grip, 'flat');
  const aim = new Aim();
  aim.read({ type: 'motion', epoch: 2, t: 0, alpha: 0, beta: 0, gamma: 0 }, 0);
  assert.equal(aim.tx, 0.5);
  assert.equal(aim.ty, 0.5);
});

test('without gravity readings it falls back to the sword grip', () => {
  const pose = new GyroPose();
  for (let i = 0; i < 15; i++) pose.read([0, 60, 0], i * 16, null, 0);
  assert.equal(pose.grip, 'upright');
  assert.ok(pose.yaw > 10);
});

// Extreme tilts from the sword grip. The hand keeps turning one way, far past the screen edge and
// past straight down or up: the blade must keep going that way, then sit at the edge. It must never
// jump to the other side (the reference frame used to be re-derived from gravity and flipped).
const TILTS = {
  down: { rate: [-90, 0, 0], axis: 'y', sign: 1 },
  up: { rate: [90, 0, 0], axis: 'y', sign: -1 },
  left: { rate: [0, 90, 0], axis: 'x', sign: -1 },
  right: { rate: [0, -90, 0], axis: 'x', sign: 1 },
};
// A real sword grip is rarely exactly upright: also start leaning 15 degrees forward and back.
const START = [
  ['upright', GRIPS[0]],
  ['upright leaning forward', { ...GRIPS[0], R: mul(rotX(-15 * DEG), GRIPS[0].R) }],
  ['upright leaning back', { ...GRIPS[0], R: mul(rotX(15 * DEG), GRIPS[0].R) }],
];
for (const [name, tilt] of Object.entries(TILTS)) {
  for (const degrees of [30, 60, 90, 120, 150]) for (const [start, grip] of START) {
    test(start + ' grip, ' + name + ' ' + degrees + ' degrees: same direction all the way, then held at the edge', () => {
      const frames = [];
      run(grip, tilt.rate, { seconds: degrees / 90, frames });
      const other = tilt.axis === 'x' ? 'y' : 'x',
        target = 't' + tilt.axis;
      let last = 0;
      frames.forEach((f, i) => {
        const along = (f[target] - 0.5) * tilt.sign,
          drawn = (f[tilt.axis] - 0.5) * tilt.sign;
        // The target only ever moves the hand's way (or rests against the edge).
        assert.ok(along >= last - 1e-9, 'frame ' + i + ': target went back, ' + last.toFixed(4) + ' -> ' + along.toFixed(4));
        last = along;
        // The drawn blade never crosses to the other half of the screen.
        assert.ok(drawn > -0.01, 'frame ' + i + ': blade on the wrong side: ' + f[tilt.axis].toFixed(3));
        // The other axis stays put.
        assert.ok(Math.abs(f['t' + other] - 0.5) < 0.02, 'frame ' + i + ': ' + other + ' drifted to ' + f['t' + other].toFixed(3));
      });
      // Up/down reaches the edge (0.488) by 26 degrees; sideways by 35, easing in from 26.
      assert.ok(last > (degrees === 30 && tilt.axis === 'x' ? 0.43 : 0.48), 'at the edge after ' + degrees + ' degrees: ' + last.toFixed(3));
    });
    test(start + ' grip, ' + name + ' ' + degrees + ' degrees with a real hand (shake, lagging tilt): never flips', () => {
      const frames = [],
        T = degrees / 90;
      // The flick: the hand pushes the phone the way it tilts, then brakes it, up to 8 m/s^2.
      const push = (t) => {
        const k = 8 * Math.sin((2 * Math.PI * t) / T),
          d = { down: [0, -0.7, -0.7], up: [0, 0.7, -0.7], left: [-1, 0, 0], right: [1, 0, 0] }[name];
        return d.map((v) => v * k);
      };
      run(grip, tilt.rate, { seconds: T, frames, shake: push, lag: 9 });
      let last = 0;
      frames.forEach((f, i) => {
        const along = (f['t' + tilt.axis] - 0.5) * tilt.sign;
        assert.ok(along >= last - 1e-9, 'frame ' + i + ': target went back, ' + last.toFixed(4) + ' -> ' + along.toFixed(4));
        last = along;
        assert.ok((f[tilt.axis] - 0.5) * tilt.sign > -0.01, 'frame ' + i + ': blade on the wrong side');
      });
      assert.ok(last > (degrees === 30 && tilt.axis === 'x' ? 0.43 : 0.48), 'at the edge: ' + last.toFixed(3));
    });
  }
}


test('gravity slowly corrects gyro drift, without moving the aim', () => {
  const pose = new GyroPose();
  // Upright and still, but the gyro reports a 3 deg/s roll bias for 20 s (60 degrees uncorrected).
  for (let i = 0; i < 20 * 60; i++) pose.read([0, 0, 3], i * 1000 / 60, [0, 9.81, 0], 0);
  const tilt = (Math.acos(Math.max(-1, Math.min(1, pose.up[1]))) * 180) / Math.PI;
  assert.ok(tilt < 3, 'tilt estimate stays near the truth: ' + tilt.toFixed(2) + ' degrees');
  assert.equal(pose.grip, 'upright');
  // A roll is neither yaw nor pitch for an upright phone: the blade does not drift either.
  assert.ok(Math.abs(pose.yaw) < 1 && Math.abs(pose.pitch) < 1, 'aim ' + pose.yaw + ', ' + pose.pitch);
});

test('a contradicting tilt reading during a move never flips the gravity sign', () => {
  const pose = new GyroPose();
  for (let i = 0; i < 30; i++) pose.read([0, 0, 0], i * 16, [0, 9.81, 0], 0);
  const sign = pose.sign;
  // A fast move while deviceorientation (lagging) says the opposite, many times over.
  for (let i = 0; i < 60; i++) {
    pose.read([-200, 0, 0], 480 + i * 16, [0, 9.81, 0], 0);
    pose.orient(-90, 0);
  }
  assert.equal(pose.sign, sign);
  assert.ok(pose.pitch < -150, 'kept pitching down: ' + pose.pitch);
});

// The frame must follow the phone: the gyro turns it, gravity levels it, and B captures it level.
// (A step that turned it by dt times too little left it stuck at the first reading after connect.)
test('the frame follows the phone: connect flat, stand it up, B, then turn left', () => {
  const pose = new GyroPose();
  let t = 0;
  const step = (rate, gravity) => {
    pose.read(rate, t, gravity, 0);
    t += 1000 / 60;
  };
  // Lying flat (screen up), then tipped upright over half a second, top away from the player.
  for (let i = 0; i < 30; i++) step([0, 0, 0], [0, 0, 9.81]);
  for (let i = 0; i < 30; i++) {
    const a = ((i + 1) / 30) * (Math.PI / 2);
    step([180, 0, 0], [0, 9.81 * Math.sin(a), 9.81 * Math.cos(a)]);
  }
  for (let i = 0; i < 30; i++) step([0, 0, 0], [0, 9.81, 0]);
  assert.equal(pose.grip, 'upright');
  const up = pose.up;
  assert.ok(up[1] > 0.99, 'up is the phone top: ' + up.map((v) => v.toFixed(3)));
  pose.reset();
  for (let i = 0; i < 30; i++) step([0, 60, 0], [0, 9.81, 0]);
  assert.ok(Math.abs(pose.yaw - 29) < 2, 'turned left about 29 degrees: ' + pose.yaw.toFixed(2));
  assert.ok(Math.abs(pose.pitch) < 1, 'no up/down: ' + pose.pitch.toFixed(2));
});

test('a bad first reading at connect is leveled by gravity before B', () => {
  const pose = new GyroPose();
  let t = 0;
  // The first sample is a jolt (30 degrees off); then the phone rests upright for 3 s.
  pose.read([0, 0, 0], t, [5.7, 8.5, 0], 0);
  for (let i = 0; i < 180; i++) pose.read([0, 0, 0], (t += 1000 / 60), [0, 9.81, 0], 0);
  pose.reset();
  for (let i = 0; i < 30; i++) pose.read([0, 60, 0], (t += 1000 / 60), [0, 9.81, 0], 0);
  assert.ok(Math.abs(pose.yaw - 29) < 1.5, 'full sideways turn: ' + pose.yaw.toFixed(2));
  assert.ok(Math.abs(pose.pitch) < 1.5, 'no up/down: ' + pose.pitch.toFixed(2));
});

test('after turning left, tipping the top forward still aims down (turret axes)', () => {
  const g = GRIPS[1],
    pose = new GyroPose();
  let t = 0;
  // World rates as in run(): turn left 30 degrees, then tip down 15 degrees around the new right.
  let R = g.R;
  const turn = (axis, deg, n) => {
    for (let i = 0; i < n; i++) {
      const w = apply(transpose(R), axis).map((v) => (v * deg) / n / (1 / 60)),
        gravity = apply(transpose(R), [0, 9.81, 0]);
      pose.read(w, t, gravity, 0);
      t += 1000 / 60;
      const a = (deg / n) * DEG,
        c = Math.cos(a),
        s = Math.sin(a),
        [x, y, z] = axis,
        k = 1 - c;
      const rot = [
        [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
        [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
        [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
      ];
      R = mul(rot, R);
    }
  };
  for (let i = 0; i < 30; i++) turn([0, 1, 0], 0, 1);
  pose.reset();
  turn([0, 1, 0], 30, 30);
  const yaw = pose.yaw;
  const right = [Math.cos(30 * DEG), 0, -Math.sin(30 * DEG)];
  turn(right, -15, 30);
  assert.ok(Math.abs(yaw - 30) < 1.5, 'turned left 30: ' + yaw.toFixed(2));
  assert.ok(Math.abs(pose.pitch + 15) < 1, 'tipped down the full 15: ' + pose.pitch.toFixed(2));
  assert.ok(Math.abs(pose.yaw - yaw) < 1, 'tipping does not turn: ' + (pose.yaw - yaw).toFixed(2));
});

// A phone without a gyroscope (accelerometer and compass only) aims by tilt, with GyroPose's signs:
// tipping the top toward the player is up, tipping it left is left, turning left on the compass is left.
test('no rotation rate for a second: tilt mode aims from gravity and the compass', () => {
  const mode = new SensorMode();
  const noGyro = { rotationRate: null }; // what such a phone sends
  for (let t = 0; t < TILT_AFTER; t += 16) assert.equal(mode.motion(t, deviceRates(noGyro.rotationRate) !== null), null);
  assert.equal(mode.motion(TILT_AFTER + 16, false), 'tilt');

  // Upright sword grip; gravity as Android reports it, phone turned by `a` deg around its x / z axis.
  const g = (x, z) => [9.81 * Math.sin(z * DEG), 9.81 * Math.cos(x * DEG) * Math.cos(z * DEG), -9.81 * Math.sin(x * DEG)];
  const settle = (p, v, t0) => { for (let t = t0; t < t0 + 1000; t += 16) p.read(v, t); return t0 + 1000; };
  const p = new TiltPose();
  let t = settle(p, g(0, 0), 0);
  assert.ok(Math.abs(p.yaw) < 1e-6 && Math.abs(p.pitch) < 1e-6);
  t = settle(p, g(20, 0), t);
  assert.ok(Math.abs(p.pitch - 20) < 0.5, 'top toward the player = up: ' + p.pitch);
  t = settle(p, g(0, 25), t);
  assert.ok(Math.abs(p.yaw - 25) < 0.5 && Math.abs(p.pitch) < 0.5, 'top tipped left = left (no compass): ' + p.yaw);

  // With a compass, yaw follows the heading instead, without a jump where it appears.
  const c = new TiltPose();
  c.orient(10, 90, 0);
  t = settle(c, g(0, 0), 0);
  assert.ok(Math.abs(c.yaw) < 1e-6);
  c.orient(40, 90, 0); // turned 30 degrees left
  settle(c, g(0, 0), t);
  assert.ok(Math.abs(c.yaw - 30) < 0.5, 'compass turn left = left: ' + c.yaw);
});

test('a normal gyro stream never enters tilt mode, and a late gyro takes over for good', () => {
  const mode = new SensorMode();
  for (let t = 0; t < 5000; t += 1000 / 60) {
    // Still at first (all zeros), then moving: both are a rotation rate.
    const event = { rotationRate: t < 2000 ? { alpha: 0, beta: 0, gamma: 0 } : { alpha: 40, beta: -12, gamma: 3 } };
    assert.equal(mode.motion(t, deviceRates(event.rotationRate) !== null), 'gyro');
  }
  const late = new SensorMode();
  for (let t = 0; t <= TILT_AFTER + 100; t += 16) late.motion(t, false);
  assert.equal(late.mode, 'tilt');
  assert.equal(late.motion(TILT_AFTER + 200, true), 'gyro');
  assert.equal(late.motion(TILT_AFTER + 216, false), 'gyro', 'a sample without a rate does not go back to tilt');
});
