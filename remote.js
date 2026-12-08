import { Peer } from 'peerjs';
import { SwingDetector } from './swing.js';
import {GyroPose,SensorMode,TiltPose,deviceRates,motionChannel,packetAngles,wrapDegrees} from './motion.js';
import { validCard, shareButton } from './share.js';
import { pageview } from './stats.js';
import { PLAYER_SLOTS, ROOM_PATTERN, CLIENT_ID_PATTERN, onColor, peerId, setStatus } from './shared.js';

const $ = (id) => document.getElementById(id);
const room = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
pageview('/remote', 'SLICE controller');
const status = $('rm-status');
const detector = new SwingDetector();

// A per-tab id: a reload (or a Wi-Fi blip) gets the same player slot back.
// sessionStorage, not localStorage, so two tabs on one computer count as two phones.
let clientId = (() => {
  const make = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    let id = sessionStorage.getItem('slice-client');
    if (!CLIENT_ID_PATTERN.test(id || '')) sessionStorage.setItem('slice-client', id = make());
    return id;
  } catch {
    return make();
  }
})();

let peer = null;
let conn = null;
let retries = 0;
let retryTimer = null;
let started = false;
let identity = null;
let stream=null,epoch=0,sequence=0;

function send(message) {
  if (!conn?.open) return false;
  try { conn.send(message); return true; } catch { return false; }
}

// ---------- feedback: click sound + vibration ----------

let audio = null;
function unlockAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
  } catch { /* no audio, fine */ }
}

function click(strong) {
  if (!audio || audio.state !== 'running') return;
  const t = audio.currentTime;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(strong ? 1500 : 1100, t);
  osc.frequency.exponentialRampToValueAtTime(strong ? 880 : 660, t + 0.03);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.13, t + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + 0.06);
}

const canVibrate = typeof navigator.vibrate === 'function';
const buzz = (ms) => { if (canVibrate) navigator.vibrate(ms); };
const feedback = (name) => { click(name === 'A'); buzz(15); };

// ---------- buttons ----------

const held = new Set();

function press(name, el) {
  if (held.has(name)) return;
  held.add(name);
  el?.classList.add('pressed');
  feedback(name);
  if(name==='B'){
    const heldOrientation=previousOrientation;
    epoch++;resetPose();previousOrientation=heldOrientation;
  }
  send({ type: 'button', button: name, pressed: true, ...(name==='B'?{epoch}:{}) });
}

function release(name, el) {
  if (!held.delete(name)) return;
  el?.classList.remove('pressed');
  send({ type: 'button', button: name, pressed: false });
}

function releaseAll() {
  for (const name of [...held]) release(name, document.querySelector(`[data-btn="${name}"]`));
  setDirections(new Set());
}

for (const el of document.querySelectorAll('[data-btn]')) {
  const name = el.dataset.btn;
  el.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    try { el.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
    press(name, el);
  });
  const up = () => release(name, el);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
}

// The D-pad is one touch surface, so a thumb can slide between directions and hit diagonals.
const dpad = $('dpad');
let dpadPointer = null;
const DIRECTIONS = ['up', 'down', 'left', 'right'];

function setDirections(next) {
  for (const name of DIRECTIONS) {
    const arm = dpad.querySelector('.' + name);
    if (next.has(name)) press(name, arm); else release(name, arm);
  }
}

function directionsAt(event) {
  const box = dpad.getBoundingClientRect();
  const nx = ((event.clientX - box.left) / box.width - 0.5) * 2;
  const ny = ((event.clientY - box.top) / box.height - 0.5) * 2;
  const next = new Set();
  if (Math.hypot(nx, ny) < 0.22) return next;
  if (ny < -0.38) next.add('up');
  if (ny > 0.38) next.add('down');
  if (nx < -0.38) next.add('left');
  if (nx > 0.38) next.add('right');
  return next;
}

dpad.addEventListener('pointerdown', (event) => {
  if (dpadPointer !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
  event.preventDefault();
  dpadPointer = event.pointerId;
  try { dpad.setPointerCapture(event.pointerId); } catch { /* pointer already gone */ }
  setDirections(directionsAt(event));
});
dpad.addEventListener('pointermove', (event) => {
  if (event.pointerId === dpadPointer) setDirections(directionsAt(event));
});
const dpadUp = (event) => {
  if (event.pointerId !== dpadPointer) return;
  dpadPointer = null;
  setDirections(new Set());
};
dpad.addEventListener('pointerup', dpadUp);
dpad.addEventListener('pointercancel', dpadUp);
dpad.addEventListener('lostpointercapture', dpadUp);

// Desktop convenience (and handy for testing with two browser windows).
const KEYS = { Space: 'A', KeyB: 'B', ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Minus: 'minus', Equal: 'plus', KeyH: 'home' };
window.addEventListener('keydown', (event) => {
  const name = KEYS[event.code];
  if (!name || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  press(name, document.querySelector(`[data-btn="${name}"]`) || dpad.querySelector('.' + name));
});
window.addEventListener('keyup', (event) => {
  const name = KEYS[event.code];
  if (name) release(name, document.querySelector(`[data-btn="${name}"]`) || dpad.querySelector('.' + name));
});

for (const event of ['contextmenu', 'gesturestart', 'selectstart']) document.addEventListener(event, (e) => e.preventDefault());
window.addEventListener('blur', releaseAll);

// ---------- identity ----------

// The console only gets to say which seat (0-3) this phone has. Name and color come from our own
// table, so a hostile console can't put text or CSS into this page.
function showIdentity(seat) {
  const index = Number.isInteger(seat?.index) && seat.index >= 0 && seat.index < PLAYER_SLOTS.length ? seat.index : null;
  if (index === null) return false;
  const player = PLAYER_SLOTS[index];
  identity = { ...player, index };
  $('rm-name').textContent = player.name;
  $('rm-color').textContent = player.colorName.toUpperCase();
  document.body.style.setProperty('--pc', player.color);
  document.body.style.setProperty('--on-pc', onColor(player.color));
  document.querySelectorAll('#rm-leds li').forEach((led, i) => led.classList.toggle('on', i === index));
  document.title = `SLICE | ${player.name} ${player.colorName}`;
  return true;
}

function showOverlay(title, text, canRetry = true) {
  $('rm-overlay-title').textContent = title;
  $('rm-overlay-text').textContent = text;
  $('rm-reconnect').hidden = !canRetry;
  $('rm-overlay').hidden = false;
}

function setConn(state, text) {
  document.body.dataset.conn = state;
  setStatus(status, text, state === 'connected' ? 'connected' : state === 'lost' ? 'error' : 'waiting');
}

// ---------- connection ----------

function connect() {
  clearTimeout(retryTimer);
  const previous = peer;
  peer = null;
  try { previous?.destroy(); } catch { /* ignore */ }
  conn = null;
  setConn('connecting', retries ? 'Reconnecting…' : 'Connecting to console…');
  const attempt = new Peer();
  peer = attempt;
  const timeout = setTimeout(() => lost('Connection timed out'), 12000);

  function lost(message) {
    if (peer !== attempt) return;
    clearTimeout(timeout);
    peer = null;
    releaseAll();
    conn = null;
    try { attempt.destroy(); } catch { /* ignore */ }
    setConn('lost', message);
    if (++retries <= 6) retryTimer = setTimeout(connect, Math.min(1000 * retries, 5000));
    else showOverlay('Can’t reach the console', 'Check that the console is open and you are online, then try again.');
  }

  attempt.on('open', () => {
    const channel = attempt.connect(peerId(room), { reliable: true, serialization: 'json' });
    conn = channel;
    channel.on('open', () => {
      if(attempt!==peer)return;
      epoch=sequence=0;resetPose();stream=motionChannel(channel);
      channel.send({ type: 'hello', clientId,motionVersion:2 });
    });
    channel.on('data', (message) => {
      if (peer !== attempt || !message) return;
      if(message.type==='clock' && Number.isFinite(message.at)){
        const received=performance.now();send({type:'clock',at:message.at,received,sent:performance.now()});return;
      }
      if (message.type === 'full' || message.type === 'locked') {
        clearTimeout(timeout);
        peer = null;
        conn = null;
        retries = 99;
        const full = message.type === 'full';
        setConn('lost', full ? 'Room is full' : 'Room is locked');
        showOverlay(full ? 'Room is full' : 'Room is locked', full ? 'Four players are already in. Wait for a spot, then try again.' : 'The host has locked this room to new players.');
      } else if (message.type === 'replaced') {
        clearTimeout(timeout);
        peer = null;
        conn = null;
        retries = 99;
        setConn('lost', 'Opened on another page');
        showOverlay('Opened somewhere else', 'This controller was taken over by another tab or device.');
      } else if (message.type === 'welcome') {
        clearTimeout(timeout);
        retries = 0;
        if (typeof message.clientId === 'string' && CLIENT_ID_PATTERN.test(message.clientId)) {
          clientId = message.clientId;
          try { sessionStorage.setItem('slice-client', clientId); } catch { /* private mode */ }
        }
        if (!showIdentity(message.player)) return;
        $('rm-overlay').hidden = true;
        setConn('connected', 'Connected');
      } else if (message.type === 'phase') {
        const shelf=$('rm-share');shelf.replaceChildren();
        if(message.phase==='results'&&validCard(message.card))shelf.append(shareButton(message.card,true));
        if (typeof message.text === 'string' && message.text) setStatus(status, message.text.slice(0, 120), 'connected');
      } else if (message.type === 'vibrate') {
        const ms = Number(message.ms);
        if (Number.isFinite(ms) && ms > 0) buzz(Math.min(ms, 2000));
      }
    });
    channel.on('close', () => lost('Disconnected from console'));
    channel.on('error', () => lost('Connection failed'));
  });
  attempt.on('error', (error) => lost(error?.type === 'peer-unavailable' ? 'Room not found. Rescan the QR code.' : 'Could not reach the console'));
}

setInterval(() => send({ type: 'ping' }), 2000);

// Tell the console right away when this page closes, so it frees the seat instead of waiting for a timeout.
window.addEventListener('pagehide', () => send({ type: 'bye' }));

$('rm-reconnect').addEventListener('click', () => {
  retries = 0;
  $('rm-overlay').hidden = true;
  connect();
});

// ---------- motion ----------

let motionListening = false;
let motionReady = false;
let gravity = null;
const gyro=new GyroPose(),tilt=new TiltPose(),sensors=new SensorMode();
let tiltNote=false,tiltNoted=false;
let latest=null,previousOrientation=null,lastGyro=-Infinity,lastSensor=null,period=1000/60,lastSent=null,pumpTimer;
function resetPose(){
  gyro.reset();tilt.reset();latest=null;lastSent=null;previousOrientation=null;lastSensor=null;
}
function samplePose(t,yaw,pitch,source){
  const interval=t-lastSensor;
  if(lastSensor!==null && interval>2 && interval<100)period+=(interval-period)*.14;
  lastSensor=t;motionReady=true;if(!tiltNote)motionBadge.hidden=true;
  latest={type:'motion',source,grip:source==='gyro'?gyro.grip:'tilt',epoch,t,...packetAngles({yaw,pitch}),gamma:0,...acceleration,hz:Math.round(1000/period)};
}
function pump(){
  if(document.hidden)return;
  if(latest && latest!==lastSent && stream?.readyState==='open' && stream.bufferedAmount<2048){
    try{stream.send(JSON.stringify({...latest,seq:sequence++}));lastSent=latest}catch{}
  }
  // Reserve capacity for reliable controls under the shared 150-message/s room limit.
  pumpTimer=setTimeout(pump,Math.max(1000/120,Math.min(50,period)));
}
let acceleration = { ax: 0, ay: 0, az: 0 };
const motionBadge = $('rm-motion');

// The page's rotation: tells the gyro which edge of the phone is the screen's right when it lies flat.
const screenAngle = () => {
  const a = screen.orientation?.angle ?? window.orientation;
  return Number.isFinite(a) ? a : 0;
};
const vector = (d) => (d && [d.x, d.y, d.z].every(Number.isFinite) ? [d.x, d.y, d.z] : null);

function onMotion(event) {
  let accel = vector(event.acceleration);
  const raw = vector(event.accelerationIncludingGravity);
  if (!accel && raw) {
    // No linear-acceleration sensor: strip gravity with a slow low-pass filter.
    gravity = gravity ? gravity.map((g, i) => g * 0.92 + raw[i] * 0.08) : raw;
    accel = raw.map((value, i) => value - gravity[i]);
  }
  const rates = deviceRates(event.rotationRate);
  const hasRotation = rates !== null;
  const mode = sensors.motion(event.timeStamp, hasRotation);
  if (!accel && !hasRotation) return;
  const [ax, ay, az] = accel || [0, 0, 0];
  const [rx, ry, rz] = rates || [0, 0, 0];

  // Swings are detected here, on every sample, so a fast peak can never be lost to throttling.
  const swing = detector.push(event.timeStamp, ax, ay, az, rx, ry, rz);
  if (swing) send({ type: 'swing', speed: swing.speed, direction: swing.direction });

  acceleration = { ax, ay, az };
  if(hasRotation && gyro.read([rx,ry,rz],event.timeStamp,raw,screenAngle())){
    lastGyro=event.timeStamp;
    samplePose(lastGyro,gyro.yaw,gyro.pitch,'gyro');
  } else if(mode==='tilt' && tilt.read(raw,event.timeStamp,screenAngle())){
    noteTilt();
    samplePose(event.timeStamp,tilt.yaw,tilt.pitch,'tilt');
  }
}

// Shown once, when a phone without a gyroscope starts aiming by tilt.
function noteTilt(){
  if(tiltNoted)return;
  tiltNoted=tiltNote=true;
  showMotionBadge('No gyroscope: tilt mode');
  setTimeout(()=>{tiltNote=false;if(motionReady)motionBadge.hidden=true},4000);
}

function onOrientation(event) {
  gyro.orient(event.beta,event.gamma);
  if(event.absolute)tilt.orient(event.alpha,event.beta,event.gamma);
  if(event.absolute || sensors.mode==='tilt' || lastGyro!==-Infinity || ![event.alpha,event.beta].every(Number.isFinite))return;
  const old=previousOrientation;
  previousOrientation={alpha:event.alpha,beta:event.beta};
  if(old){
    gyro.yaw+=wrapDegrees(event.alpha-old.alpha);
    gyro.pitch+=wrapDegrees(event.beta-old.beta);
  }
  samplePose(event.timeStamp,gyro.yaw,gyro.pitch,'relative');
}

const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const MOTION_HINT = IOS ? 'iPhone: open in Safari, tap Allow.' : 'Android: open in Chrome, allow Motion sensors.';

function showMotionBadge(text) {
  motionBadge.textContent = text;
  motionBadge.hidden = false;
}

async function enableMotion() {
  if (!window.DeviceMotionEvent && !window.DeviceOrientationEvent) {
    showMotionBadge('This browser has no motion sensors. Buttons still work.');
    return false;
  }
  if (!window.isSecureContext) {
    showMotionBadge('Motion needs a secure (https) page. Buttons still work.');
    return false;
  }
  try {
    // Must be requested straight from a tap on iOS, so no awaits before this line.
    const asks = [window.DeviceMotionEvent, window.DeviceOrientationEvent]
      .filter((api) => typeof api?.requestPermission === 'function')
      .map((api) => api.requestPermission());
    if ((await Promise.all(asks)).includes('denied')) throw new Error('denied');
  } catch {
    showMotionBadge('Motion is blocked. Tap to try again.');
    return false;
  }
  if (!motionListening) {
    motionListening = true;
    window.addEventListener('devicemotion', onMotion);
    window.addEventListener('deviceorientation', onOrientation);
    // Chrome sends the compass only here; tilt mode turns it into yaw.
    window.addEventListener('deviceorientationabsolute', (e) => tilt.orient(e.alpha, e.beta, e.gamma));
    pump();
  }
  setTimeout(() => { if (!motionReady) showMotionBadge(MOTION_HINT); }, 2500);
  return true;
}

motionBadge.addEventListener('click', () => { motionBadge.hidden = true; enableMotion(); });

// ---------- start gate (a tap is required to unlock motion, sound and vibration) ----------

let wakeLock = null,requestingWake=false;
async function keepAwake() {
  if(requestingWake||document.hidden||wakeLock&&!wakeLock.released)return;
  requestingWake=true;
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
    wakeLock?.addEventListener('release',()=>{if(started&&!document.hidden)setTimeout(keepAwake,1500)},{once:true});
  } catch { /* browser or OS denied it */ }
  finally{requestingWake=false}
}

document.addEventListener('visibilitychange', () => {
  clearTimeout(pumpTimer);
  if (document.hidden){releaseAll();gyro.time=tilt.time=null;lastSensor=null;latest=null}
  else if (started){keepAwake();if(motionListening)pump()}
});

$('rm-start').addEventListener('click', () => {
  enableMotion();              // first, so iOS sees it inside the tap
  unlockAudio();
  buzz(15);
  started = true;
  $('rm-gate').hidden = true;
  keepAwake();
  document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('portrait')).catch(() => {});
});

if (ROOM_PATTERN.test(room)) {
  $('rm-gate-note').textContent = 'Keep this controller tab in front while playing.';
  connect();
} else {
  $('rm-start').hidden = true;
  $('rm-gate-note').textContent = 'Scan the QR code on the SLICE console to join.';
  setConn('lost', 'No room. Scan the QR code on the console.');
}
