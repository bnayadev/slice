const paths = {
  looks: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 0 1 5 .4c0 1.8-2.6 2.1-2.6 4M12 16.5v.1"/>',
  volume: '<path d="M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m2-11q7 7 0 14"/>',
  muted: '<path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  players:
    '<circle cx="9" cy="8" r="3"/><path d="M3 19v-2a6 6 0 0 1 12 0v2m1-13a3 3 0 0 1 0 6m2 2q3 1 3 5"/>',
  motion: '<path d="m9 6 5-2 4 13-5 2zM5 7q-2.5 4 0 8m-3-9q-3 6 0 11m16-14q4 3 4 7"/>',
  phone: '<rect x="6.5" y="2" width="11" height="20" rx="2"/><path d="M10 5h4m-3 14h2"/>',
  gamepad:
    '<path d="M7 6h10q3 0 4 4l1 6q0 4-3 3l-4-3H9l-4 3q-3 1-3-3l1-6q1-4 4-4Z"/><path d="M7 9v5m-2.5-2.5h5m6 .5h.1m2.4-2h.1"/>',
  bolt: '<path d="m14 2-10 12h7l-2 8 12-14h-8z" fill="currentColor" stroke-linejoin="round"/>',
  heart: '<path d="M12 20 3.6 12A5.3 5.3 0 0 1 12 5.6 5.3 5.3 0 0 1 20.4 12z" fill="currentColor"/>',
  duel: '<path d="m3 2 4 1 11 12-2 2L4 6zM21 2l-1 4-6 6-2-3 5-6zM8 14 6 17l2 1 2-2M13.8 18.8l5-5m-2.3 2.3L21 21M5.2 13.8l5 5m-2.5-2.5L3 21"/>',
  play: '<path d="m5 3 15 9-15 9z" fill="currentColor"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  mouse: '<rect x="6" y="2" width="12" height="20" rx="6"/><path d="M12 6v4"/>',
  controller: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="4"/>',
  close: '<path d="m5 5 14 14m0-14L5 19"/>',
};
export function icon(el, name) {
  // All SVG markup comes from the fixed local dictionary.
  el.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    paths[name] +
    '</svg>';
}
document.querySelectorAll('[data-icon]').forEach((el) => icon(el, el.dataset.icon));
