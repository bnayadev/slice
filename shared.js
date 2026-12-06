// Constants and helpers shared by the console (index.html) and the phone remote (remote.html).

// Room codes are 80 random bits (20 hex characters) from crypto.getRandomValues.
export const ROOM_PATTERN = /^[A-F0-9]{20}$/;
export const peerId = (room) => 'slice-dojo-' + room;
// What a phone may use as its reconnect id: letters, digits, dash and underscore, 8-80 characters.
export const CLIENT_ID_PATTERN = /^[\w-]{8,80}$/;
export const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export const MAX_PLAYERS = 4;

// Slot order is join order: the first free slot always goes to the next player.
export const PLAYER_SLOTS = Object.freeze([
  Object.freeze({ id: 'p1', name: 'P1', color: '#ff4b4b', colorName: 'Red' }),
  Object.freeze({ id: 'p2', name: 'P2', color: '#3d8bff', colorName: 'Blue' }),
  Object.freeze({ id: 'p3', name: 'P3', color: '#2fcf6b', colorName: 'Green' }),
  Object.freeze({ id: 'p4', name: 'P4', color: '#ffd426', colorName: 'Yellow' }),
]);

// Buttons games can receive. "home" is reserved for the platform (pause / quit).
export const GAME_BUTTONS = Object.freeze(['A', 'B', 'up', 'down', 'left', 'right', 'plus', 'minus']);
export const REMOTE_BUTTONS = Object.freeze([...GAME_BUTTONS, 'home']);

export function setStatus(element, message, state = 'waiting') {
  element.textContent = message;
  element.dataset.state = state;
}

// Readable text color for a given player color (yellow needs dark text).
export function onColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#13201f' : '#ffffff';
}

// Tiny event emitter. A throwing listener never breaks the others.
export function createEmitter() {
  const listeners = new Map();
  return {
    on(event, fn) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, set = new Set());
      set.add(fn);
      return () => set.delete(fn);
    },
    emit(event, data) {
      const set = listeners.get(event);
      if (!set) return;
      for (const fn of [...set]) {
        try { fn(data); } catch (error) { console.error(error); }
      }
    },
  };
}
