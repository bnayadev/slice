import test from 'node:test';
import assert from 'node:assert/strict';
import { whitelist } from '../stats.js';

test('GoatCounter requests carry only our path, title, event flag, screen width and bot flag', () => {
  // What count.js itself would send for remote.html?room=K7QX2M#x, arriving from a chat link.
  const raw = { p: '/slice/remote.html?room=K7QX2M', r: 'https://chat.example/thread/123', t: 'SLICE · room K7QX2M',
    e: false, s: 390, b: 0, q: '?room=K7QX2M', ns: true };
  const sent = whitelist({ path: '/remote', title: 'SLICE controller' }, raw);
  assert.deepEqual(sent, { p: '/remote', t: 'SLICE controller', e: false, s: 390, b: 0 });
  const text = JSON.stringify(sent);
  for (const leak of ['K7QX2M', 'room', 'chat.example', '#', '?']) assert.ok(!text.includes(leak), leak);
});

test('events are flagged; a call without our path is never sent', () => {
  assert.deepEqual(whitelist({ path: 'round-start-duel', title: 'Round started: Duel', event: true }, { s: 1920, b: 0 }),
    { p: 'round-start-duel', t: 'Round started: Duel', e: true, s: 1920, b: 0 });
  assert.equal(whitelist({}, { p: '/slice/?room=ABC' }).p, null); // count.js skips a null path
});
