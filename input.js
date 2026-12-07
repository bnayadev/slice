// Input hub: phone messages and keyboard keys become one stream of events.
//
//   button { playerId, button, pressed }   A B up down left right plus minus   (press AND release)
//   swing  { playerId, speed, direction }
//   motion { playerId, alpha, beta, gamma, ax, ay, az, t? }
//   home   { playerId }                    platform only, never reaches games
//
// Keyboard fallback: P1 = Space (A) + arrows, P2 = Enter (A) + WASD. A short tap on an A key
// also counts as a medium swing. Pressing a player's key in the lobby or library joins that slot.

import { GAME_BUTTONS, REMOTE_BUTTONS, createEmitter } from './shared.js';

import {motionOverlay} from './motion.js';
const KEYMAPS = [
  { index: 0, A: 'Space', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', B: 'Slash', plus: 'Equal', minus: 'Minus' },
  { index: 1, A: 'Enter', up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', B: 'KeyF', plus: 'KeyE', minus: 'KeyQ' },
];
const HOME_KEYS = new Set(['Escape', 'KeyH']);
const TAP_MS = 250;
const TAP_SWING = Object.freeze({ speed: 0.55, direction: Object.freeze({ x: 0, y: 0, z: -1 }) });
const GAME_EVENTS = new Set(['button', 'swing', 'motion']);

const KEY_LOOKUP = new Map();
for (const map of KEYMAPS) {
  for (const button of GAME_BUTTONS) if (map[button]) KEY_LOOKUP.set(map[button], { index: map.index, button });
}

// Anything a phone sends is untrusted: only real numbers count, and each is held to a sane range.
const num = (value, min, max, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const axis = (value) => num(value, -1000, 1000);
const unit = (x, y, z) => {
  const length = Math.hypot(x, y, z);
  return length > 0 ? { x: x / length, y: y / length, z: z / length } : { x: 0, y: 0, z: -1 };
};

export function createInput(room, { keyboard = true } = {}) {
  if(new URLSearchParams(location.search).get('debug')==='1')motionOverlay(room);
  const bus = createEmitter();
  const held = new Map();     // playerId -> Set of buttons currently down
  const keyDown = new Map();  // key code -> time it went down

  function button(playerId, name, pressed) {
    let set = held.get(playerId);
    if (!set) held.set(playerId, set = new Set());
    if (pressed === set.has(name)) return; // ignore repeats and stray releases
    if (pressed) set.add(name); else set.delete(name);
    bus.emit('button', { playerId, button: name, pressed });
  }

  // Lifts every held button for one player (or everyone) so nothing stays stuck down.
  function releaseAll(playerId) {
    for (const [id, set] of held) {
      if (playerId && id !== playerId) continue;
      for (const name of [...set]) button(id, name, false);
    }
  }

  room.on('message', ({ record, msg }) => {
    const playerId = record.id;
    switch (msg.type) {
      case 'button':
        if (!REMOTE_BUTTONS.includes(msg.button) || typeof msg.pressed !== 'boolean') return;
        if (msg.button === 'home') { if (msg.pressed) bus.emit('home', { playerId }); return; }
        button(playerId, msg.button, msg.pressed);
        return;
      case 'swing': {
        const d = msg.direction && typeof msg.direction === 'object' ? msg.direction : {};
        if (![msg.speed, d.x, d.y, d.z].every(Number.isFinite)) return;
        bus.emit('swing', {
          playerId,
          speed: num(msg.speed, 0, 1),
          direction: unit(axis(d.x), axis(d.y), axis(d.z)),
        });
        return;
      }
      case 'motion':
        if (![msg.alpha, msg.beta, msg.gamma, msg.ax, msg.ay, msg.az].every(Number.isFinite)) return;
        bus.emit('motion', {
          playerId,
          alpha: num(msg.alpha, 0, 360), beta: num(msg.beta, -180, 180), gamma: num(msg.gamma, -90, 90),
          ax: num(msg.ax, -200, 200), ay: num(msg.ay, -200, 200), az: num(msg.az, -200, 200),
          // The phone's own sample time (ms); lets the console space packets by when they were measured.
          ...(Number.isFinite(msg.t) ? { t: num(msg.t, 0, 1e10) } : {}),
          ...(Number.isSafeInteger(msg.seq)?{epoch:msg.epoch,seq:msg.seq,mapped:msg.mapped}:{}),
        });
        return;
      default:
    }
  });
  room.on('disconnect', (record) => releaseAll(record.id));
  room.on('leave', (record) => releaseAll(record.id));

  window.addEventListener('keydown', (event) => {
    if (!keyboard) return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (HOME_KEYS.has(event.code)) {
      if (!event.repeat) bus.emit('home', { playerId: 'keyboard' });
      return;
    }
    const mapped = KEY_LOOKUP.get(event.code);
    if (!mapped) return;
    event.preventDefault();
    if (event.repeat) return;
    let record = room.record(mapped.index);
    if (!record) {
      // First key press from an unseated keyboard player just sits them down.
      if (room.canJoin()) room.claimKeyboard(mapped.index);
      return;
    }
    keyDown.set(event.code, performance.now());
    button(record.id, mapped.button, true);
  });

  window.addEventListener('keyup', (event) => {
    if (!keyboard) return;
    const mapped = KEY_LOOKUP.get(event.code);
    if (!mapped) return;
    const record = room.record(mapped.index);
    if (!record) return;
    button(record.id, mapped.button, false);
    const startedAt = keyDown.get(event.code);
    keyDown.delete(event.code);
    if (mapped.button === 'A' && startedAt !== undefined && performance.now() - startedAt < TAP_MS) {
      bus.emit('swing', { playerId: record.id, speed: TAP_SWING.speed, direction: { ...TAP_SWING.direction } });
    }
  });

  // Losing window focus can swallow key-up events, so lift keyboard players' buttons. Phones are unaffected.
  window.addEventListener('blur', () => {
    keyDown.clear();
    for (const record of room.slots) if (record?.source === 'keyboard') releaseAll(record.id);
  });

  return {
    on: bus.on,
    releaseAll,
    // A game's private view of the input. Closing it removes every listener the game registered,
    // whether or not the game bothered to unsubscribe. Only the players in `playerIds` get through.
    scoped(playerIds, onError) {
      const allowed = new Set(playerIds);
      const offs = new Set();
      let closed = false;
      let muted = false;

      // Hold-over from the menu: if A was already down when the game started, its release
      // must not reach the game. This listener is registered first, so it sees each event
      // before any game listener and records whether the game should get it.
      const down = new Set();
      const deliver = new WeakMap();
      offs.add(bus.on('button', (data) => {
        const key = data.playerId + ':' + data.button;
        if (data.pressed) { down.add(key); deliver.set(data, true); } else deliver.set(data, down.delete(key));
      }));

      return {
        api: {
          on(event, fn) {
            if (closed || typeof fn !== 'function') return () => {};
            if (!GAME_EVENTS.has(event)) console.warn('Unknown input event:', event);
            const off = bus.on(event, (data) => {
              if (muted || closed || !allowed.has(data.playerId)) return;
              if (event === 'button' && deliver.get(data) === false) return;
              try { fn(data); } catch (error) { onError?.(error); }
            });
            const unsubscribe = () => { off(); offs.delete(unsubscribe); };
            offs.add(unsubscribe);
            return unsubscribe;
          },
        },
        mute() { muted = true; },
        unmute() { muted = false; },
        close() {
          closed = true;
          for (const off of [...offs]) off();
        },
      };
    },
  };
}
