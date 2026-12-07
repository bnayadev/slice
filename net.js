// The room: PeerJS signaling + WebRTC data channels, and the four player slots.
//
// Phone -> console messages (all JSON, every field is validated before use):
//   { type: 'hello', clientId }                          first message; claims or reclaims a slot
//   { type: 'button', button, pressed }                  A B up down left right plus minus home
//   { type: 'swing', speed, direction: {x,y,z} }         discrete swing, detected on the phone
//   { type: 'motion', alpha, beta, gamma, ax, ay, az }   orientation + linear acceleration + phone time t (ms), up to ~100 Hz
//   { type: 'ping' } / { type: 'bye' }                   keep-alive / page closing
// Console -> phone:
//   { type: 'welcome', player: { id, name, color, colorName, index }, clientId? }   clientId only if the phone must switch to a new one
//   { type: 'replaced' }                                 another page took over this seat
//   { type: 'full' } / { type: 'locked' }                no seat available / room is locked
//   { type: 'phase', phase, text }                       what the console is doing, for the phone's status line
//   { type: 'vibrate', ms }
//
// Security model: the room code (80 random bits, from crypto) is the only secret. Anyone holding the
// current code can knock; everything a stranger can do is bounded here (see LIMITS) and nothing a peer
// sends is ever treated as markup. A phone cannot choose its own seat or id: seats come from slots.
//
// Events: 'status' {state, text}, 'room' {code, url, qr}, 'join' record, 'leave' record,
//         'disconnect' record, 'reconnect' record, 'message' {record, msg}, 'lock' boolean

import { CLIENT_ID_PATTERN, MAX_PLAYERS, PLAYER_SLOTS, clamp, createEmitter, peerId } from './shared.js';

import {motionChannel, MotionStats, validMotion} from './motion.js';
const LIMITS = {
  helloTimeout: 5000,     // ms a new connection has to say hello before it is dropped (it never gets a seat for free)
  maxPending: 6,          // connections that have not said hello yet
  maxConnections: 16,     // everything open at once: seated phones, pending, and rejected ones saying goodbye
  messagesPerSecond: 150, // a real phone sends up to about 105 (motion is capped near 100 Hz); the rest is flood
  strikes: 3,             // consecutive seconds over the limit before the connection is cut
};
const SILENCE_LIMIT = 9000;
const LIVE_WINDOW = 2500; // a connection heard from this recently is considered alive

const randomHex = (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
const closeQuietly = (conn) => { try { conn.close(); } catch { /* already closed */ } };

export function createRoom() {
  const bus = createEmitter();
  const slots = Array(MAX_PLAYERS).fill(null);
  const open$ = new Set();    // every connection we are currently holding
  let pending = 0;
  let peer = null;
  let generation = 0;
  let sweeper = null;
  let phase = 'lobby';
  let phaseText = '';
  let cards = null;
  const phaseMessage = record => ({type:'phase',phase,text:phaseText,card:cards?.[record.id]});
  let locked = false;
  const info = { code: '', url: '', qr: '' };

  function makeRecord(index, source, clientId) {
    const slot = PLAYER_SLOTS[index];
    return {
      index,
      id: slot.id,
      name: slot.name,
      color: slot.color,
      colorName: slot.colorName,
      source,                 // 'phone' | 'keyboard'
      clientId,
      conn: null,
      connected: true,
      lastSeen: performance.now(),
      // The object games receive in ctx.players. It stays the same object for the whole session.
      pub: { id: slot.id, name: slot.name, color: slot.color },
    };
  }

  const identity = (record) => ({ id: record.id, name: record.name, color: record.color, colorName: record.colorName, index: record.index });

  function send(record, message) {
    const conn = record?.conn;
    if (!conn?.open) return false;
    try { conn.send(message); return true; } catch { return false; }
  }

  function reject(conn, type) {
    try { conn.send({ type }); } catch { /* ignore */ }
    setTimeout(() => closeQuietly(conn), 600);
  }

  function freeSlotIndex() {
    const empty = slots.findIndex((record) => !record);
    if (empty !== -1) return empty;
    // A phone that dropped mid-game keeps its slot for reconnecting; once the game is over it's fair game.
    // (accept() never gets here while locked, so held seats stay held.)
    if (phase === 'lobby' || phase === 'library') return slots.findIndex((record) => record && !record.connected);
    return -1;
  }

  // Seats a validated hello. Returns the record, or null if the phone was turned away.
  function accept(conn, clientIdIn) {
    let clientId = clientIdIn;
    let existing = slots.find((record) => record?.source === 'phone' && record.clientId === clientId);
    // Same id but the first connection is still talking: that's a duplicated browser tab (it copies
    // sessionStorage), not a reconnect. Seat it as a new player and hand it its own id.
    let issuedId = null;
    if (existing?.conn && existing.conn !== conn && existing.conn.open && performance.now() - existing.lastSeen < LIVE_WINDOW) {
      clientId = issuedId = 'dup-' + randomHex(6);
      existing = null;
    }
    if (existing) {
      const old = existing.conn;
      if (old && old !== conn) {
        // Tell the old page it was replaced so it doesn't fight to get the seat back.
        try { old.send({ type: 'replaced' }); } catch { /* already closed */ }
        setTimeout(() => closeQuietly(old), 300);
      }
      existing.conn = conn;
      existing.connected = true;
      existing.lastSeen = performance.now();
      send(existing, { type: 'welcome', player: identity(existing) });
      send(existing, phaseMessage(existing));
      bus.emit('reconnect', existing);
      return existing;
    }
    // A locked room only lets back in phones it already knows.
    if (locked) { reject(conn, 'locked'); return null; }
    const index = freeSlotIndex();
    if (index === -1) { reject(conn, 'full'); return null; }
    if (slots[index]) bus.emit('leave', slots[index]);
    const record = makeRecord(index, 'phone', clientId);
    record.conn = conn;
    slots[index] = record;
    send(record, { type: 'welcome', player: identity(record), ...(issuedId ? { clientId: issuedId } : {}) });
    send(record, phaseMessage(record));
    bus.emit('join', record);
    return record;
  }

  function dropped(record) {
    if (!record || !record.connected) return;
    record.connected = false;
    record.conn = null;
    bus.emit('disconnect', record);
    // Keep the slot while a game is running (or the room is locked) so the phone can come back to the
    // same player. Otherwise a locked room would lose anyone whose phone reloads.
    if ((phase === 'lobby' || phase === 'library') && !locked) release(record);
  }

  function releaseAbsent() {
    for (const record of [...slots]) if (record && !record.connected) release(record);
  }

  function release(record) {
    const index = slots.indexOf(record);
    if (index === -1) return;
    slots[index] = null;
    bus.emit('leave', record);
  }

  function onConnection(conn) {
    // Only our own phones speak JSON. Anything else (binary, raw) is a stranger or a probe.
    if (open$.size >= LIMITS.maxConnections || pending >= LIMITS.maxPending || conn.serialization !== 'json') {
      closeQuietly(conn);
      return;
    }
    // PeerJS 1.5.5 reads `.__peerData` off every parsed message before we see it, so a literal JSON
    // `null` from a stranger throws inside the library. Contain it: that message is simply dropped.
    if (typeof conn._handleDataMessage === 'function') {
      const handle = conn._handleDataMessage.bind(conn);
      conn._handleDataMessage = (event) => { try { handle(event); } catch { /* malformed frame */ } };
    }
    open$.add(conn);
    pending++;
    let record = null;
    let settled = false;      // hello handled, no longer counted as pending
    let rejected = false;
    let windowStart = performance.now();
    let inWindow = 0;
    let strikes = 0;
    let stream,probeTimer,probeAt;

    const settle = () => { if (!settled) { settled = true; pending--; } };
    const helloTimer = setTimeout(() => { if (!record) { rejected = true; settle(); closeQuietly(conn); } }, LIMITS.helloTimeout);

    const flooding = () => {
      const now = performance.now();
      if (now - windowStart >= 1000) {
        strikes = inWindow > LIMITS.messagesPerSecond ? strikes + 1 : 0;
        windowStart = now;
        inWindow = 0;
        if (strikes >= LIMITS.strikes) return 'cut';
      }
      return ++inWindow > LIMITS.messagesPerSecond ? 'drop' : null;
    };

    conn.on('data', (msg) => {
      try {
        if (rejected) return;
        const verdict = flooding();
        if (verdict === 'cut') { rejected = true; if (record?.conn === conn) dropped(record); closeQuietly(conn); return; }
        if (verdict === 'drop') return;
        if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') return;
        if (!record) {
          if (msg.type !== 'hello') return;
          clearTimeout(helloTimer);
          settle();
          if (typeof msg.clientId !== 'string' || !CLIENT_ID_PATTERN.test(msg.clientId)) { rejected = true; closeQuietly(conn); return; }
          record = accept(conn, msg.clientId);
          if (!record) rejected = true;
          if(record && msg.motionVersion===2){
            const stats=record.motionStats=new MotionStats();
            stream=motionChannel(conn);
            stream.onmessage=({data})=>{
              if(rejected||record.conn!==conn)return;
              const limit=flooding();
              if(limit==='cut'){rejected=true;closeQuietly(conn);return}
              if(limit||typeof data!=='string'||data.length>600)return;
              let sample;try{sample=JSON.parse(data)}catch{return}
              const now=performance.now();
              if(!validMotion(sample)||sample.epoch!==record.motionEpoch||!stats.receive(sample,now))return;
              record.lastSeen=now;
              bus.emit('message',{record,msg:{...sample,mapped:stats.offset===null?undefined:sample.t+stats.offset}});
            };
            record.motionEpoch=0;
            const probe=()=>{if(record.conn===conn){probeAt=performance.now();send(record,{type:'clock',at:probeAt})}};
            probe();probeTimer=setInterval(probe,1000);
          }
          return;
        }
        if (record.conn !== conn) return; // a newer connection replaced this one
        record.lastSeen = performance.now();
        if(msg.type==='clock' && Number.isFinite(probeAt) && msg.at===probeAt && [msg.received,msg.sent].every(t=>Number.isFinite(t)&&t>=0&&t<1e11)){
          record.motionStats?.sync(probeAt,msg.received,msg.sent,record.lastSeen);probeAt=null;return;
        }
        if(stream && msg.type==='motion')return;
        if(stream && msg.type==='button' && msg.button==='B' && msg.pressed===true && Number.isSafeInteger(msg.epoch) && msg.epoch>record.motionEpoch)record.motionEpoch=msg.epoch;
        if (msg.type === 'bye') {
          // The phone page is closing. Free the seat now, and close the channel so a page that
          // survives (back/forward cache) notices and reconnects instead of talking to nobody.
          dropped(record);
          closeQuietly(conn);
          return;
        }
        if (msg.type === 'button' || msg.type === 'swing' || msg.type === 'motion') bus.emit('message', { record, msg });
        // 'ping' only refreshes lastSeen above; any other type is ignored.
      } catch (error) {
        console.warn('Dropped a bad message:', error);
      }
    });
    const gone = () => {
      clearInterval(probeTimer);if(stream){stream.onmessage=null;closeQuietly(stream)}
      clearTimeout(helloTimer);
      settle();
      open$.delete(conn);
      if (record && record.conn === conn) dropped(record);
    };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  function emitStatus(state, text) { bus.emit('status', { state, text }); }

  async function open() {
    const mine = ++generation;
    clearInterval(sweeper);
    try { peer?.destroy(); } catch { /* ignore */ }
    peer = null;
    emitStatus('opening', 'Opening room…');
    let PeerClass;
    let QRCode;
    try {
      [{ Peer: PeerClass }, { default: QRCode }] = await Promise.all([import('peerjs'), import('qrcode')]);
    } catch {
      if (mine === generation) emitStatus('error', 'Could not load pairing. Check your internet connection.');
      return;
    }
    if (mine !== generation) return;

    // 80 random bits from the browser's CSPRNG, fresh on every page load and every retry.
    info.code = randomHex(10).toUpperCase();
    const url = new URL('./remote.html', location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('room', info.code);
    info.url = url.href;
    try {
      info.qr = await QRCode.toDataURL(info.url, { width: 360, margin: 2, color: { dark: '#0d2b29', light: '#ffffff' } });
    } catch {
      info.qr = '';
    }
    if (mine !== generation) return;

    bus.emit('room', { ...info });
    let opened = false;
    const attempt = new PeerClass(peerId(info.code));
    peer = attempt;
    const fail = (text) => {
      if (mine !== generation || opened) return;
      clearTimeout(timeout);
      emitStatus('error', text);
      try { attempt.destroy(); } catch { /* ignore */ }
    };
    const timeout = setTimeout(() => fail('Could not open a room. Check your internet connection.'), 12000);
    attempt.on('open', () => {
      if (mine !== generation) return;
      opened = true;
      clearTimeout(timeout);
      bus.emit('room', { ...info });
      emitStatus('ready', 'Waiting for players');
    });
    attempt.on('connection', onConnection);
    // Existing phone connections survive a signaling drop; just ask the broker to take us back.
    attempt.on('disconnected', () => {
      if (mine !== generation || attempt.destroyed) return;
      if (!opened) return fail('Could not open a room. Check your internet connection.');
      setTimeout(() => { try { if (mine === generation) attempt.reconnect(); } catch { /* ignore */ } }, 1500);
    });
    attempt.on('error', (error) => {
      if (!opened) fail(error?.type === 'unavailable-id' ? 'Room code clash. Retry pairing.' : 'Could not open a room. Check your internet connection.');
      else console.warn('peer error', error?.type);
    });

    // Phones that vanish (battery died, walked out of Wi-Fi) don't always close their channel.
    sweeper = setInterval(() => {
      const now = performance.now();
      for (const record of slots) {
        if (record?.source === 'phone' && record.connected && now - record.lastSeen > SILENCE_LIMIT) {
          const conn = record.conn;
          dropped(record);
          if (conn) closeQuietly(conn);
        }
      }
    }, 2000);
  }

  return {
    on: bus.on,
    open,
    get info() { return info; },
    get phase() { return phase; },
    get slots() { return slots; },
    get locked() { return locked; },
    // A locked room turns away every phone it hasn't met. Phones already seated can still reconnect.
    setLocked(value) {
      locked = Boolean(value);
      if (!locked && (phase === 'lobby' || phase === 'library')) releaseAbsent();
      bus.emit('lock', locked);
    },
    // Connected players in slot order.
    players() { return slots.filter((record) => record?.connected); },
    record(index) { return slots[index] || null; },
    // In the lobby and library anyone can still join; once a game starts the roster is fixed.
    canJoin() { return phase === 'lobby' || phase === 'library'; },
    claimKeyboard(index) {
      if (slots[index]) return slots[index];
      const record = makeRecord(index, 'keyboard', 'keyboard-' + index);
      slots[index] = record;
      bus.emit('join', record);
      return record;
    },
    setPhase(next, text = '', scoreCards = null) {
      phase = next;
      phaseText = text;
      cards=next==='results'?scoreCards:null;
      if ((phase === 'lobby' || phase === 'library') && !locked) releaseAbsent();
      for (const record of slots) if(record)send(record, phaseMessage(record));
    },
    vibrate(playerId, ms) {
      const record = slots.find((r) => r?.id === playerId);
      if (!record || record.source !== 'phone') return;
      send(record, { type: 'vibrate', ms: clamp(Math.round(Number(ms) || 0), 0, 2000) });
    },
    close() {
      generation++;
      clearInterval(sweeper);
      try { peer?.destroy(); } catch { /* ignore */ }
    },
  };
}
