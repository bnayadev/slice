// Visitor counts with GoatCounter (https://www.goatcounter.com): page views and a few game events.
// No cookies and nothing personal. GoatCounter's script (vendored, unmodified) builds its request
// from the page URL, referrer and title; `whitelist` replaces that with a fixed path and title of
// our own, so no query string (room codes), hash, referrer or page title ever leaves the browser.
// If the script or the endpoint is blocked (ad blockers, offline), every call is a silent no-op.
const ENDPOINT = 'https://bnayadev.goatcounter.com/count';
const SCRIPT = new URL('./vendor/goatcounter-count.js', import.meta.url).href;
// Fields that may be sent: path, title, event flag, screen width, bot flag.
export function whitelist(vars = {}, data = {}) {
  return {
    p: typeof vars.path === 'string' ? vars.path : null,
    t: typeof vars.title === 'string' ? vars.title : '',
    e: !!vars.event,
    s: Number.isFinite(data.s) ? data.s : undefined,
    b: Number.isFinite(data.b) ? data.b : undefined,
  };
}
// Trailer recordings (?trailer=1) are not visits; the flag is read here and never sent.
const off = (() => {
  try {
    return new URLSearchParams(location.search).get('trailer') === '1';
  } catch {
    return true;
  }
})();
let gc = null,
  state = 'idle'; // idle → loading → ready | failed
const queue = [];
function send(vars) {
  try {
    if (gc.filter()) return; // localhost, frames, prerender, opted out: skip without console noise
    gc.count(vars);
  } catch {}
}
function load() {
  state = 'loading';
  try {
    window.goatcounter = { endpoint: ENDPOINT, no_onload: true, no_events: true };
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => {
      const api = window.goatcounter;
      if (typeof api?.count !== 'function' || typeof api.get_data !== 'function' || typeof api.filter !== 'function') {
        state = 'failed';
        queue.length = 0;
        return;
      }
      const raw = api.get_data;
      api.get_data = (vars) => whitelist(vars, raw(vars));
      gc = api;
      state = 'ready';
      for (const vars of queue.splice(0)) send(vars);
    };
    s.onerror = () => {
      state = 'failed';
      queue.length = 0;
    };
    document.head.append(s);
  } catch {
    state = 'failed';
  }
}
function count(vars) {
  if (off || state === 'failed') return;
  if (state === 'idle') load();
  if (state === 'ready') send(vars);
  else if (queue.length < 20) queue.push(vars);
}
export const pageview = (path, title) => count({ path, title });
export const track = (name, title = name) => count({ path: name, title, event: true });
