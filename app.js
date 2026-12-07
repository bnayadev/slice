import { icon } from './icons.js';
import { loadProfile,saveProfile,levelAt,earn,wardrobe,xpPanel,unlockPanel } from './looks.js';
import { POWERS,BOSS_NAMES } from './powers.js';
import { createRoom } from './net.js';
import { createInput } from './input.js';
import { createSfx } from './sfx.js';
import { Aim, MODES, Round, STOP } from './round.js';
import { placeholders, watchModels } from './models.js';
import { Dojo } from './scene.js';
import {Highlight,TrailerBlade} from './cinema.js';
import {snapshot,ReplayView} from './replay.js';
import {shareButton} from './share.js';
import { pageview, track } from './stats.js';

const $ = (id) => document.getElementById(id);
const room = createRoom(),
  input = createInput(room, { keyboard: false }),
  sfx = createSfx();
let models = placeholders();
const fallbackMelon=models.fruits.find(f=>f.id==='melon');
const trailer=new URLSearchParams(location.search).get('trailer')==='1';
pageview('/', 'SLICE');
const autoBlade=trailer?new TrailerBlade():null;
let reel=null,replay=null,intro=null;
const dojo = new Dojo($('showcase'), $('stage'), $('fx'), models);
const profile=loadProfile();
dojo.setLooks(profile);
let modelsReady = false;
watchModels((next) => {
  models = next;
  modelsReady = true;
  dojo.setModels(next);
  if (round) round.catalog = next.fruits;
});
const local = { id: 'local', name: 'You', color: '#44eed7' };
const audioGate = document.createElement('button');
audioGate.id = 'audio-gate';
audioGate.textContent = 'Enable sound';
audioGate.hidden = true;
$('arena').append(audioGate);
audioGate.onclick = () => {
  sfx.unlock();
  audioGate.hidden = true;
};
const aims = new Map(),
  modes = Object.keys(MODES),
  dialog = $('dialog');
let mode = 'arcade',
  phase = 'lobby',
  round = null,
  remaining = 0,
  lastTick = 0,
  pointer = null,
  modal = '',
  previous = performance.now();
let scoreFields = [],
  lastHud = '',
  finished = null,
  stopClock = 0,
  stopTicks = 0;
const PLAY_TEXT = 'Point at the center • B to recenter • A: time stop • Home to pause';
const phones = () => room.players().filter((r) => r.source === 'phone');
const soundUnlock = () => sfx.unlock();
window.addEventListener('pointerdown', soundUnlock, { once: true });
window.addEventListener('keydown', soundUnlock, { once: true });

function setMode(next, beep = true) {
  mode = next;
  document
    .querySelectorAll('[data-mode]')
    .forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.mode === mode)));
  $('start').querySelector('span').textContent = 'Start ' + MODES[mode];
  if (beep) sfx.play('click');
}
document.querySelectorAll('[data-mode]').forEach((el) => (el.onclick = () => setMode(el.dataset.mode)));
function pairing() {
  const n = phones().length;
  $('connected').textContent = n + ' CONTROLLER' + (n === 1 ? '' : 'S');
  document.querySelector('.online-dot').classList.toggle('live', n > 0);
  if (n) {
    $('pair-state').textContent = n + ' connected';
    $('pair-state').dataset.state = 'ready';
  } else if (roomState === 'ready') $('pair-state').textContent = 'Waiting for players';
}
let roomState = 'opening';
room.on('room', ({ url, qr }) => {
  $('pair-link').href = url;
  if (qr) {
    $('qr').src = qr;
    $('qr').hidden = false;
  }
});
room.on('status', ({ state }) => {
  roomState = state;
  $('pair-state').dataset.state = state;
  $('pair-state').textContent =
    state === 'ready' ? 'Waiting for players' : state === 'error' ? 'Pairing offline' : 'Opening room';
  $('retry').hidden = state !== 'error';
  document.querySelector('.signal').classList.toggle('live', state === 'ready');
  pairing();
});
room.on('join', () => track('phone-connected', 'Phone connected'));
for (const e of ['join', 'leave', 'disconnect', 'reconnect'])
  room.on(e, (r) => {
    aims.delete(r.id);
    round?.lift(r.id);
    dojo.lift(r.id);
    pairing();
    if (
      e === 'disconnect' &&
      round?.players.some((p) => p.id === r.id) &&
      ['play', 'countdown'].includes(phase)
    )
      pause('Controller disconnected');
  });
$('retry').onclick = () => room.open();
if(!trailer)room.open();
function text(tag, value) {
  const el = document.createElement(tag);
  el.textContent = value;
  return el;
}
function openModal(type, kicker, title, lines, actions, closable = true) {
  modal = type;
  $('dialog-actions').inert=false;
  $('dialog-kicker').textContent = kicker;
  $('dialog-title').textContent = title;
  $('dialog-body').replaceChildren(
    ...lines.map((line) => (typeof line === 'string' ? text('p', line) : line))
  );
  $('dialog-actions').replaceChildren(
    ...actions.map(([name, fn], i) => {
      const b = text('button', name);
      b.className = i ? 'secondary' : 'primary';
      b.onclick = fn;
      return b;
    })
  );
  $('dismiss').hidden = !closable;
  if (!dialog.open) dialog.showModal();
  $('dialog-actions').querySelector('button')?.focus();
}
function closeModal() {
  modal = '';
  if (dialog.open) dialog.close();
}
$('dismiss').onclick = closeModal;
dialog.addEventListener('cancel', (e) => {
  e.preventDefault();
  if (modal === 'pause') resume();
  else if (modal === 'results') lobby();
  else closeModal();
});
$('looks').onclick = () => openModal('looks','LEVEL '+levelAt(profile.xp),'Looks',
  [wardrobe(profile,()=>{dojo.setLooks(profile);sfx.play('click')})],[['Done',closeModal]]);
$('help').onclick = () =>
  openModal(
    'help',
    'CONTROLS',
    'How to play',
    [
      'On this device, hold the mouse button or touch the screen and swipe through fruit.',
      'With a phone, scan the room code and enable motion. Aim at the middle and press B to center. Move quickly to slash. The D-pad selects a mode and A starts.',
      'Cut three fruits in one stroke for a combo. Blue fruit slows time and gold fruit starts a frenzy. Avoid bombs.',
      'Fill the meter, press A: stop time.',
    ],
    [['Got it', closeModal]]
  );
$('sound').onclick = () => {
  sfx.setMuted(!sfx.muted);
  icon($('sound').firstElementChild, sfx.muted ? 'muted' : 'volume');
  $('sound').setAttribute('aria-label', sfx.muted ? 'Unmute sound' : 'Mute sound');
  $('sound').title = $('sound').getAttribute('aria-label');
  $('sound').setAttribute('aria-pressed', String(sfx.muted));
  if (!sfx.muted) sfx.play('click');
};
if (!document.fullscreenEnabled) $('fullscreen').hidden = true;
$('fullscreen').onclick = () => {
  const operation = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  operation.catch(() => {});
};

function start(forceLocal = false) {
  const joined = phones();
  if (mode === 'duel' && (forceLocal || joined.length < 2)) {
    if (phase === 'results') lobby();
    openModal(
      'pair',
      'DUEL',
      'Connect two phones',
      [
        'Scan the pairing code on each phone. Two to four players share the fruit for a 60-second round.',
      ],
      [
        ['Back to lobby', closeModal],
        [
          'Play Arcade on this device',
          () => {
            setMode('arcade');
            start(true);
          },
        ],
      ]
    );
    return;
  }
  closeModal();
  const players =
    mode === 'duel' ? joined.map((r) => r.pub) : [!forceLocal && joined.length ? joined[0].pub : local];
  $('arena').hidden = false;
  $('lobby').hidden = true;
  dojo.play();
  phase = 'countdown';
  remaining = 3;
  lastTick = 3;
  pointer = null;
  round = new Round({ mode, players, width: dojo.width, catalog: models.fruits, melon:fallbackMelon, trailer, bossIndex:trailer?0:profile.boss, event: onRound });
  dojo.powers=round.powers;
  track('round-start-' + mode, 'Round started: ' + MODES[mode]);
  reel=trailer?null:new Highlight();
  for (const p of players) aims.get(p.id)?.settle();
  room.setLocked(true);
  room.setPhase('play', PLAY_TEXT);
  document.body.classList.remove('timestop');
  $('mode-label').textContent = MODES[mode].toUpperCase();
  $('scores').replaceChildren();
  scoreFields = players.map((p) => {
    const el = document.createElement('b'),
      meter = document.createElement('span'),
      num = text('span', '0');
    el.style.color = players.length > 1 ? p.color : 'white';
    if (players.length > 1) el.append(text('small', p.name));
    // The Time Stop meter is a ring around the score, in the player's colour.
    meter.className = 'meter';
    meter.dataset.key = p.id === local.id ? 'SPACE' : 'A';
    meter.style.setProperty('--c', p.color);
    meter.style.setProperty('--fill', '0');
    meter.append(num);
    el.append(meter);
    $('scores').append(el);
    return { id: p.id, num, meter, shown: 0, fill: 0, full: false, active: false };
  });
  lastHud = '';
  hud(0);
  if(trailer)phase='play';
  else {label('3');sfx.play('countdown')}
  audioGate.hidden = sfx.muted || sfx.state === 'running' || players[0].id === local.id;
}
$('start').onclick = () => start();
$('local-play').onclick = () => start(true);
function lobby() {
  closeModal();
  document.body.classList.remove('timestop');
  round = null;
  dojo.powers=null;
  reel=null;
  pointer = null;
  phase = 'lobby';
  $('arena').hidden = true;
  $('lobby').hidden = false;
  dojo.lobby();
  room.setPhase('lobby', 'D-pad to select • A to start');
  room.setLocked(false);
  $('start').focus({ preventScroll: true });
}
let beforePause = 'play';
function pause(title = 'Paused') {
  if(trailer)return;
  if (!['play', 'countdown'].includes(phase)) return;
  beforePause = phase;
  phase = 'pause';
  pointer = null;
  round.strokes.clear();
  dojo.trails.clear();
  room.setPhase('pause', 'A to resume • Home to leave');
  openModal(
    'pause',
    'ROUND PAUSED',
    title,
    [
      title === 'Paused'
        ? 'Take a breath. Your round is on hold.'
        : 'Reconnect the phone to continue this round.',
    ],
    [
      ['Resume', resume],
      ['Return to lobby', lobby],
    ],
    false
  );
}
function resume() {
  if (round.players.some((p) => p.id !== local.id && !phones().some((r) => r.id === p.id))) {
    $('dialog-title').textContent = 'Controller disconnected';
    $('dialog-body').replaceChildren(text('p', 'Reconnect the phone to continue this round.'));
    return;
  }
  closeModal();
  phase = beforePause;
  previous = performance.now();
  for (const aim of aims.values()) aim.settle();
  room.setPhase('play', PLAY_TEXT);
}
$('pause').onclick = () => pause();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
function results(reason, scores) {
  phase = 'results';
  pointer = null;
  sfx.play('end');
  const cards=Object.fromEntries(round.players.map(p=>[p.id,{mode,score:scores[p.id],combo:round.bestCombos[p.id]}]));
  room.setPhase('results', 'Share your card • A to play again • Home for lobby',cards);
  const rank = [...round.players].sort((a, b) => scores[b.id] - scores[a.id]),
    high = scores[rank[0].id],
    key = 'slice.best.' + mode;
  let best = high;
  try {
    best = Math.max(high, Number(localStorage.getItem(key)) || 0);
    localStorage.setItem(key, String(best));
  } catch {}
  const award=earn(profile,Object.values(scores).reduce((sum,n)=>sum+n,0),round.comboXP);
  const title =
    mode === 'duel'
      ? scores[rank[1].id] === high
        ? 'Duel tied'
        : rank[0].name + ' wins'
      : 'Round complete';
  const rows = rank.map((p) => {
    const row = document.createElement('div');
    row.className = 'score-row';
    row.append(text('span', p.name), text('strong', scores[p.id] + ' pts'));
    return row;
  });
  openModal(
    'results',
    MODES[mode].toUpperCase() + ' RESULTS',
    title,
    [reason,...rows,'Best combo · '+cards[rank[0].id].combo+'×','Personal best · '+best+' pts',xpPanel(award),...(award.unlocks.length?[unlockPanel(award.unlocks)]:[])],
    [
      ['Play again', () => start(round.players[0].id === local.id)],
      ['Return to lobby', lobby],
    ],
    false
  );
  $('dialog-actions').append(shareButton(cards[rank[0].id]));
}
function label(value, color = '#f6fffc') {
  if(trailer)return;
  const el = $('callout');
  el.textContent = value;
  el.style.color = color;
  el.classList.remove('pop');
  void el.offsetWidth;
  el.classList.add('pop');
}
const ctx = {
  vibrate: (id, ms) => {
    if(trailer)return;
    if (id === local.id) navigator.vibrate?.(ms);
    else room.vibrate(id, ms);
  },
};
function timeStop(id) {
  if (phase === 'play' && round) round.activateStop(id);
}
$('stop-btn').onclick = () => timeStop(local.id);
// Where the frozen cuts are: the replay frames on their centre.
function markedFocus() {
  const marked = round.fruits.filter((f) => f.marked);
  if (!marked.length) return null;
  const x = marked.reduce((s, f) => s + f.x, 0) / marked.length,
    y = marked.reduce((s, f) => s + f.y, 0) / marked.length;
  const radius = Math.max(...marked.map((f) => Math.hypot(f.x - x, f.y - y) + f.radius)) * 0.75;
  return { x, y, radius };
}
function onRound(event, data) {
  switch (event) {
    case 'meterFull':
      sfx.play('ready');
      ctx.vibrate(data.playerId, 90);
      if (round.players.length === 1) label('TIME STOP READY', '#bfe9ff');
      break;
    case 'stopStart': {
      const p = round.players.find((q) => q.id === data.playerId);
      document.body.classList.add('timestop');
      dojo.frozen = true;
      stopClock = 0;
      stopTicks = 0;
      reel?.hold();
      sfx.play('stopIn');
      ctx.vibrate(data.playerId, 120);
      if (round.players.length > 1) label(p.name, p.color);
      break;
    }
    case 'mark':
      sfx.play('mark');
      ctx.vibrate(data.playerId, 18);
      break;
    case 'stopEnd': {
      const focus = data.count ? markedFocus() : null;
      if (focus) reel?.mark(focus, 2000 + data.count, 'Time stop · ' + data.count + ' fruit');
      reel?.release();
      document.body.classList.remove('timestop');
      dojo.frozen = false;
      sfx.play('resume');
      dojo.shake = Math.max(dojo.shake, data.count ? 0.24 : 0.08);
      $('flash').animate([{ opacity: 0.75, background: '#e4f6ff' }, { opacity: 0, background: '#e4f6ff' }], { duration: 480 });
      // The other duel blades were frozen in place: snap them to where the phones point now.
      for (const p of round.players)
        if (p.id !== data.playerId) {
          aims.get(p.id)?.settle();
          round.lift(p.id);
          dojo.lift(p.id);
        }
      break;
    }
    case 'crowd':
      if (round.elapsed < STOP.crowdFrom + 8) label('CROWD!', '#ffe3a6');
      break;
    case 'spawn':
      dojo.spawn(data);
      if(data.kind==='boss' && !data.depth){
        label(BOSS_NAMES[data.boss].toUpperCase(), '#ffdf88');
        if(!trailer){profile.boss=round.bossIndex;saveProfile(profile)}
      }
      break;
    case 'power': {
      const power=POWERS[data.f.kind];
      label(power.icon+' '+power.name.toUpperCase(),power.color);break;
    }
    case 'blocked':
      label('CROWN BLOCKED','#ffdf88');dojo.burst(data.f,'#ffdf88',8);break;
    case 'orangeSplit':
    case 'orangePop':
    case 'firePop':
      dojo.split(data.f,1,0);dojo.burst(data.f,event==='firePop'?'#ff802f':'#ffd457',16);
      sfx.play('slice');ctx.vibrate(data.playerId,event==='firePop'?35:90);break;
    case 'shieldPop':
      dojo.remove(data.f);dojo.ripple={x:data.f.x,y:data.f.y,life:.38};
      dojo.burst(data.f,POWERS.shield.color,32);sfx.play('ready');ctx.vibrate(data.playerId,95);
      label('SHIELD POP',POWERS.shield.color);break;
    case 'swing':
      sfx.play('swing',{speed:data.speed});
      break;
    case 'remove':
      dojo.remove(data);
      break;
    case 'miss':
      label(round.lives + ' ' + (round.lives === 1 ? 'LIFE' : 'LIVES'), '#ff927d');
      break;
    case 'slice':
      if (data.stop) {
        // Time resumed: every marked fruit bursts at once, with all its juice.
        dojo.split(data.f, data.ux, data.uy);
        dojo.burst(data.f, data.f.def.juice, 22);
        if (data.count <= 5) dojo.lens.splash(data.f.def.juice, 3);
        if (data.count <= 3) sfx.play('slice');
        if (data.count === 1) ctx.vibrate(data.playerId, 140);
        break;
      }
      reel?.mark(data.f,data.count,data.count>=3?data.count+'× combo':'Best slice');
      dojo.split(data.f, data.ux, data.uy);
      sfx.play('slice');
      ctx.vibrate(data.playerId, 35);
      if (data.f.kind === 'golden') label('FRENZY!', '#ffd875');
      else if (data.f.kind === 'frozen') label('FROZEN!', '#a2edff');
      else if (!POWERS[data.f.kind] && data.critical) label('CRITICAL ×2', '#ffe396');
      break;
    case 'combo':
      ctx.vibrate(data.playerId,85);
      if(data.count===4)dojo.lens.splash(data.f.def.juice,14);
      label(data.stop ? 'TIME COMBO ×' + data.count : data.count + '× COMBO', data.stop ? '#bfe9ff' : '#6effde');
      sfx.play('combo', { count: data.count });
      break;
    case 'bossHit':
      dojo.burst(data.f,data.f.def.juice,12+data.f.hits*3);
      dojo.shake=.06+.035*data.f.hits;
      sfx.play('slice');if(!trailer)ctx.vibrate(data.playerId,40+data.f.hits*12);
      label((5-data.f.hits)+' TO BURST','#ffcc89');break;
    case 'bossBurst':
      reel?.mark(data.f,Infinity,'Boss burst');
      dojo.shatter(data.f);sfx.play('bomb');sfx.play('combo',{count:7});
      if(!trailer)ctx.vibrate(data.playerId,160);
      label('BOSS BURST +50','#ffab98');break;
    case 'bomb':
      dojo.remove(data.f);
      dojo.burst(data.f, '#ffbc80', 45);
      dojo.shake = 0.2;
      sfx.play('bomb');
      ctx.vibrate(data.playerId, 320);
      $('flash').animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 260 });
      label(mode === 'classic' ? 'BOMB!' : '−10', '#ffafa1');
      break;
    case 'end':
      track('round-finish-' + mode, 'Round finished: ' + MODES[mode]);
      phase = 'finish';
      pointer = null;
      remaining = 0.65;
      finished = data;
      break;
  }
}
function hud(dt) {
  if (!round) return;
  const str =
    mode === 'classic'
      ? '♥ ' + round.lives
      : '0:' + String(Math.ceil(Math.max(0, 60 - round.elapsed))).padStart(2, '0');
  const clock = str === '0:60' ? '1:00' : str;
  if (clock !== lastHud) {
    $('clock').textContent = clock;
    lastHud = clock;
  }
  const effect = [
    ...round.players.flatMap(p=>Object.entries(POWERS).filter(([k])=>round.powers[p.id][k]>0).map(([k,power])=>
      (round.players.length>1?p.name+' ':'')+power.icon+' '+power.name+(power.duration?' '+Math.ceil(round.powers[p.id][k])+'s':''))),
    round.freeze > 0 ? 'FROZEN  ' + Math.ceil(round.freeze) + 's' : '',
    round.frenzy > 0 ? 'FRENZY  ' + Math.ceil(round.frenzy) + 's' : '',
  ]
    .filter(Boolean)
    .join('    ');
  if ($('effect-status').textContent !== effect) $('effect-status').textContent = effect;
  const ts = round.timeStop;
  for (const field of scoreFields) {
    field.shown += (round.scores[field.id] - field.shown) * Math.min(1, dt * 15);
    const value = String(Math.round(field.shown));
    if (field.num.textContent !== value) field.num.textContent = value;
    // While a stop runs, the stopper's ring drains with the time that is left.
    const active = ts?.playerId === field.id,
      fill = Math.round((active ? Math.max(0, ts.left / STOP.length) : round.meters[field.id]) * 100) / 100,
      full = !ts && round.meters[field.id] >= 1;
    if (fill !== field.fill) field.meter.style.setProperty('--fill', String((field.fill = fill)));
    if (full !== field.full) field.meter.classList.toggle('full', (field.full = full));
    if (active !== field.active) field.meter.classList.toggle('active', (field.active = active));
  }
  const ready = phase === 'play' && !trailer && !ts && round.players[0].id === local.id && round.meters[local.id] >= 1;
  if ($('stop-btn').hidden === ready) $('stop-btn').hidden = !ready;
}
function home() {
  if (modal === 'results' || modal === 'pause') lobby();
  else if (modal) closeModal();
  else pause();
}
function controlsRound(id) {
  return phase === 'lobby' || round?.players.some((p) => p.id === id);
}
input.on('home', ({ playerId }) => {
  if (controlsRound(playerId)) home();
});
function button(name) {
  if(phase==='replay'&&name==='A'){endCinema();return}
  if (modal) {
    if (name === 'A') (dialog.querySelector('.unlock-pop:not([hidden]) button') || $('dialog-actions').firstElementChild)?.click();
    if (name === 'B' && modal !== 'results' && modal !== 'pause') closeModal();
    return;
  }
  if (phase === 'lobby') {
    if (name === 'A') start();
    if (['left', 'up', 'right', 'down'].includes(name))
      setMode(modes[(modes.indexOf(mode) + (['left', 'up'].includes(name) ? 2 : 1)) % 3]);
  }
}
input.on('button', ({ playerId, button: name, pressed }) => {
  if (!pressed || !controlsRound(playerId)) return;
  if (name === 'A' && !modal && phase === 'play') {
    timeStop(playerId);
    return;
  }
  if (name === 'B' && !modal && ['lobby', 'countdown', 'play'].includes(phase)) {
    aims.get(playerId)?.center();
    dojo.trails.delete(playerId);
    round?.lift(playerId);
    return;
  }
  button(name);
});
input.on('motion', (sample) => {
  let a = aims.get(sample.playerId);
  if (!a) aims.set(sample.playerId, (a = new Aim()));
  a.read(sample);
});
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || dialog.open) return;
  if (e.key === 'Escape') {
    home();
    return;
  }
  if (e.code === 'Space' && phase === 'play' && round?.players[0].id === local.id) {
    e.preventDefault();
    timeStop(local.id);
    return;
  }
  if (phase === 'lobby' && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
    e.preventDefault();
    button(e.key.slice(5).toLowerCase());
  }
});
function pointerPos(e) {
  const rect = $('fx').getBoundingClientRect();
  return dojo.coords({
    x: (e.clientX - rect.left) / rect.width,
    y: (e.clientY - rect.top) / rect.height,
  });
}
// Extends a player's blade and cuts along the very points that will be drawn (the smoothed curve,
// not the raw samples). `sampleDt` overrides the time per piece when samples share a timestamp.
function bladeTo(id, p, color, t, sampleDt) {
  if(round?.powers[id])round.powers[id].tip=p;
  const cuts = dojo.point(id, p, color, true, t);
  for (const [a, b] of cuts) {
    round.segment(id, a, b, b.t, sampleDt !== undefined ? sampleDt / cuts.length : b.t - a.t);
    if (!round || round.over) break;
  }
}
$('fx').onpointerdown = (e) => {
  if (trailer || phase !== 'play' || round.players[0].id !== local.id || pointer || e.button !== 0) return;
  const p = pointerPos(e);
  round.powers[local.id].tip=p;
  pointer = { id: e.pointerId };
  $('fx').setPointerCapture(e.pointerId);
  round.lift(local.id);
  dojo.point(local.id, p, local.color, false);
  dojo.point(local.id, p, local.color, true, e.timeStamp / 1000);
};
// Every coalesced sample since the last event is used, so no movement between frames is lost; the
// predicted samples only extend the drawn tip so the blade keeps up with the finger.
function movePointer(e) {
  if (phase !== 'play' || pointer?.id !== e.pointerId) return;
  const samples = e.getCoalescedEvents?.() || [];
  for (const v of samples.length ? samples : [e]) {
    bladeTo(local.id, pointerPos(v), local.color, v.timeStamp / 1000);
    if (!pointer) return;
  }
  const ahead = e.getPredictedEvents?.().at(-1);
  dojo.predict(local.id, ahead ? pointerPos(ahead) : null, e.timeStamp / 1000);
}
$('fx').onpointermove = movePointer;
function lift(e) {
  if (pointer?.id === e.pointerId) {
    pointer = null;
    if(round)round.powers[local.id].tip=null;
    round?.lift(local.id);
    dojo.lift(local.id);
  }
}
$('fx').onpointerup = (e) => {
  movePointer(e);
  lift(e);
};
$('fx').onpointercancel = lift;
$('fx').onlostpointercapture = lift;
function endCinema(){
  document.body.classList.remove('cinematic');$('cinema-title').hidden=true;$('skip-film').hidden=true;
  if(phase==='intro'){
    intro=null;document.documentElement.classList.remove('opening');lobby();
  }else if(phase==='replay'){
    replay.close();replay=null;results(finished.reason,finished.scores);finished=null;
  }
}
$('skip-film').onclick=endCinema;
function titleHook(){
  phase='intro';$('arena').hidden=false;$('lobby').hidden=true;dojo.play();
  // The fruit is spawned once the Blender models arrive (or after 1.6 s, with the placeholders).
  intro={age:0,wait:0,fruit:null,cut:false};
  document.body.classList.add('cinematic');$('skip-film').hidden=false;
}
function openingFrame(dt){
  if(!intro.fruit){
    intro.wait+=dt;
    if(!modelsReady&&intro.wait<1.6){if(dojo.heroBlade)dojo.heroBlade.visible=false;dojo.render(dt,0);return}
    const def=models.fruits.find(f=>/melon/i.test(f.id))||fallbackMelon;
    intro.fruit={id:0,def,kind:'fruit',radius:Math.min(1.35,dojo.width*.23),x:0,y:5.5,angle:-.3,vx:0,vy:-2,spin:.4};
    dojo.spawn(intro.fruit);
  }
  const f=intro.fruit,t=intro.age+=dt;
  const swing=Math.min(1,Math.max(0,(t-.60)/.70)),ease=swing*swing*(3-2*swing);
  const span=Math.min(dojo.width*.51,5.6),x=-span+ease*span*1.68,y=-1.95+ease*3.4;
  if(!intro.cut){
    f.y=4.5-4.2*t*t;f.angle+=dt*.53;
    if(t>=.94){intro.cut=true;dojo.split(f,.94,.34);sfx.play('slice')}
  }
  const blade=dojo.heroBlade,scale=Math.min(2.15,dojo.width*.31);
  if(blade){
    blade.visible=t>.33;blade.position.set(x,y,1.55);blade.scale.setScalar(scale);
    blade.rotation.set(-.24,0,.12+ease*.51);
  }
  if(t>.64&&t<1.29)dojo.point('intro',{x:x+scale*.93,y:y+scale*.38},'#55ffe7');
  dojo.render(dt,dt*(intro.cut?.36:.76));
  if(!blade&&t>.33){
    const c=dojo.ctx;c.strokeStyle='#defffb';c.lineWidth=5;c.beginPath();
    c.moveTo(dojo.px(x-scale*.7),dojo.py(y-scale*.22));c.lineTo(dojo.px(x+scale),dojo.py(y+scale*.42));c.stroke();
  }
  if(t>=2.35)endCinema();
}
function frame(stamp) {
  const real = Math.max(0, (stamp - previous) / 1000),
    dt = Math.min(0.05, real);
  previous = stamp;
  let sim = 0;
  if(phase==='intro'){openingFrame(dt);requestAnimationFrame(frame);return}
  if(phase==='replay'){if(replay.draw(dt))endCinema();requestAnimationFrame(frame);return}
  if (phase === 'countdown') {
    for (const p of round.players) {
      const a = aims.get(p.id);
      if (!a) continue;
      a.step(dt, stamp / 1000);
      dojo.point(p.id, dojo.coords(a), p.color, false);
    }
    remaining -= real;
    const tick = Math.ceil(remaining);
    if (tick !== lastTick) {
      lastTick = tick;
      label(tick <= 0 ? 'HAJIME!' : String(tick));
      sfx.play(tick <= 0 ? 'hajime' : 'countdown');
    }
    if (remaining <= 0) phase = 'play';
  } else if (phase === 'finish') {
    sim = dt;
    remaining -= real;
    hud(real);
    if (remaining <= 0) {
      const clip=reel?.clip();
      if(clip){
        phase='replay';replay=new ReplayView(dojo,clip);document.body.classList.add('cinematic');
        $('cinema-title').textContent='REPLAY  /  '+clip.title.toUpperCase();$('cinema-title').hidden=false;$('skip-film').hidden=false;
        room.setPhase('replay','Best moment • A to skip');
        requestAnimationFrame(frame);return;
      }else{results(finished.reason,finished.scores);finished=null}
    }
  } else if (phase === 'play') {
    round.width = dojo.width;
    sim = round.update(real);
    if (round.timeStop) {
      // Soft clock: tick, tock, every half second of frozen time.
      stopClock += real;
      const n = Math.floor(stopClock / 0.5);
      if (n > stopTicks) {
        stopTicks = n;
        sfx.play('tick', { tock: n % 2 === 0 });
      }
    }
    if(trailer){
      autoBlade.update(round,dt,(to,piece)=>bladeTo('local',to,local.color,stamp/1000,piece),()=>dojo.lift('local'));dojo.panX=.18*Math.sin(round.elapsed*.31);dojo.panY=.09*Math.cos(round.elapsed*.26);
      if(dojo.camera)dojo.camera.position.set(dojo.panX,dojo.panY,16);
    }
    const frozenFor = round.timeStop?.playerId;
    for (const p of round.players) {
      const a = aims.get(p.id);
      if (!a) continue;
      if (frozenFor !== undefined && frozenFor !== p.id) {
        // Duel: only the player who stopped time moves; the others' blades hang where they were.
        dojo.point(p.id, dojo.coords(a), p.color, false);
        continue;
      }
      a.step(dt, stamp / 1000);
      bladeTo(p.id, dojo.coords(a), p.color, stamp / 1000);
    }
    hud(real);
  }
  dojo.render(dt, sim, phase !== 'pause' && phase !== 'results');
  if(reel && (phase==='play'||phase==='finish'))reel.sample(dt,()=>snapshot(dojo));
  requestAnimationFrame(frame);
}
if(trailer){document.documentElement.classList.remove('opening');document.body.classList.add('trailer');start(true)}
else if(matchMedia('(prefers-reduced-motion: reduce)').matches)document.documentElement.classList.remove('opening');
else titleHook();
previous=performance.now();requestAnimationFrame(frame);
window.addEventListener('pagehide', () => room.close(), { once: true });
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
