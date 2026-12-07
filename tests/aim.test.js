// The console's Aim, fed motion packets at 60 Hz the way a phone sends them, and stepped every
// frame the way the game draws: the blade must follow a diagonal on both axes at once, and must
// come back from the screen edge the moment the hand reverses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Aim } from '../round.js';

const FRAME = 1 / 60;
// Screen offset the hand asks for: Aim maps 64 degrees of yaw across the width, 52 of pitch.
const want = (yaw, pitch) => [-yaw / 64, -pitch / 52];

function play(moves) {
  const aim = new Aim();
  let t = 0,
    yaw = 0,
    pitch = 0;
  const frames = [];
  for (const [seconds, yawRate, pitchRate] of moves) {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) {
      yaw += yawRate * FRAME;
      pitch += pitchRate * FRAME;
      const packet = { type: 'motion', epoch: 1, t: t * 1000, alpha: ((yaw % 360) + 360) % 360, beta: pitch, gamma: 0 };
      const now = t + 0.02; // a little network delay
      aim.read(packet, now);
      aim.step(FRAME, now);
      frames.push({ t, yaw, pitch, x: aim.x, y: aim.y, tx: aim.tx, ty: aim.ty });
      t += FRAME;
    }
  }
  return frames;
}
const angle = (dx, dy) => (Math.atan2(dy, dx) * 180) / Math.PI;
const gap = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

for (const [label, heading, speed] of [
  ['shallow, slow', 25, 14],
  ['45 degrees, slow', 45, 12],
  ['steep', 70, 30],
  ['nearly vertical, slow', 80, 20],
  ['45 degrees, fast', 45, 90],
  ['steep, fast, down-right', -110, 80],
]) {
  test('diagonal ' + label + ': the blade moves on both axes at once, along the hand', () => {
    const r = (heading * Math.PI) / 180,
      yawRate = speed * Math.cos(r),
      pitchRate = speed * Math.sin(r);
    const frames = play([[0.2, 0, 0], [0.5, yawRate, pitchRate]]).slice(12 + 6);
    for (const f of frames) {
      const dx = f.x - 0.5,
        dy = f.y - 0.5,
        [wx, wy] = want(f.yaw, f.pitch);
      if (Math.hypot(wx, wy) > 0.45) break; // stay clear of the edges
      // Both axes are already moving, in the hand's direction. (Slow moves lag on purpose: the
      // filter smooths them. What must not happen is one axis lagging more than the other.)
      assert.ok(Math.sign(dx) === Math.sign(wx) && Math.abs(dx) > 1e-4, 'x moves at ' + f.t.toFixed(2) + 's');
      assert.ok(Math.sign(dy) === Math.sign(wy) && Math.abs(dy) > 1e-4, 'y moves at ' + f.t.toFixed(2) + 's');
      assert.ok(gap(angle(dx, dy), angle(wx, wy)) < 4, 'heading at ' + f.t.toFixed(2) + 's: ' + angle(dx, dy).toFixed(1) + ' vs ' + angle(wx, wy).toFixed(1));
    }
  });
}

test('past the top edge, a downward move responds within one frame', () => {
  // Up at 60 deg/s for a second: 60 degrees, far past the top edge (26 degrees).
  const up = play([[0.1, 0, 0], [1, 0, 60]]);
  const top = up.at(-1);
  assert.ok(top.y < 0.06, 'at the top: ' + top.y);
  const frames = play([[0.1, 0, 0], [1, 0, 60], [0.3, 0, -60]]),
    turn = up.length,
    before = frames[turn - 1],
    first = frames[turn],
    next = frames[turn + 1];
  // The aim leaves the edge on the first downward packet. The drawn blade shows it on the next
  // frame: Aim draws about one packet behind the newest one to hide network jitter, for every
  // move, not just this one. (Before the fix it stayed pinned for half a second, 34 degrees.)
  assert.ok(first.ty > before.ty + 0.004, 'target leaves the edge on the first downward packet');
  assert.ok(next.y > before.y + 0.0002, 'blade moves down within one frame: ' + before.y + ' -> ' + next.y);
  assert.ok(frames[turn + 3].y > before.y + 0.005, 'and keeps going: ' + frames[turn + 3].y);
  // A quarter second down (15 degrees) brings it well clear of the edge.
  assert.ok(frames.at(-1).y > 0.25, 'well clear after 0.3 s: ' + frames.at(-1).y);
  for (const f of frames) assert.ok(f.y >= 0.012 && f.y <= 0.988 && f.x >= 0.012 && f.x <= 0.988);
});

test('the same for the left edge, and the middle of the screen keeps its 1:1 mapping', () => {
  const frames = play([[0.1, 0, 0], [1.2, 70, 0], [0.1, -60, 0]]),
    turn = frames.length - 6;
  assert.ok(frames[turn].tx > frames[turn - 1].tx + 0.004, 'target leaves the left edge at once');
  assert.ok(frames[turn + 1].x > frames[turn - 1].x + 0.0002, 'blade moves right within one frame');
  const middle = play([[0.1, 0, 0], [0.25, 40, 20], [0.4, 0, 0]]).at(-1);
  const [wx, wy] = want(10, 5);
  assert.ok(Math.abs(middle.tx - 0.5 - wx) < 1e-9 && Math.abs(middle.ty - 0.5 - wy) < 1e-9);
  assert.ok(Math.abs(middle.x - middle.tx) < 0.003 && Math.abs(middle.y - middle.ty) < 0.003);
});

test('B recenters the clamped aim', () => {
  const aim = new Aim();
  for (let i = 0; i < 60; i++) aim.read({ type: 'motion', epoch: 1, t: i * 16, alpha: 0, beta: i * 2, gamma: 0 }, i * 0.016);
  assert.ok(aim.ty < 0.05);
  aim.read({ type: 'motion', epoch: 2, t: 1000, alpha: 0, beta: 0, gamma: 0 }, 1);
  assert.equal(aim.tx, 0.5);
  assert.equal(aim.ty, 0.5);
  aim.read({ type: 'motion', epoch: 2, t: 1016, alpha: 0, beta: -5, gamma: 0 }, 1.016);
  assert.ok(Math.abs(aim.ty - (0.5 + 5 / 52)) < 1e-9);
});
