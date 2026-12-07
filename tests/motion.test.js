// The blade must follow the hand in every grip: left = left, up = up.
// Each grip is a phone pose in the world (X = player's right, Y = up, Z = toward the player). A
// world-frame turn of the hand is turned into the device-frame rotationRate and gravity a real
// phone would report (DeviceMotionEvent axes: x right, y top, z out of the screen), run through
// GyroPose, and the packet it makes is fed to the console's Aim, which places the blade.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GyroPose, deviceRates } from '../motion.js';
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

function run(g, move, { sign = 1, seconds = 0.25, rest = 0.5 } = {}) {
  const pose = new GyroPose(),
    aim = new Aim();
  let R = g.R,
    t = 0,
    packet;
  const sample = (worldRate) => {
    const toDevice = transpose(R),
      w = apply(toDevice, worldRate),
      gravity = apply(toDevice, [0, 9.81 * sign, 0]);
    // What the browser hands the page: rotationRate alpha/beta/gamma = x/y/z (W3C), as an event.
    const event = { rotationRate: { alpha: w[0], beta: w[1], gamma: w[2] } };
    pose.read(deviceRates(event.rotationRate), t, gravity, g.angle);
    packet = { type: 'motion', epoch: 1, t, alpha: (pose.yaw % 360 + 360) % 360, beta: pose.pitch, gamma: 0 };
    aim.read(packet, t / 1000);
    t += 1000 / 60;
  };
  // Hold still so the gravity filter settles, then press B (recenter), then move.
  for (let i = 0; i < rest * 60; i++) sample([0, 0, 0]);
  pose.reset();
  aim.center();
  for (let i = 0; i < seconds * 60; i++) {
    sample(move);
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
