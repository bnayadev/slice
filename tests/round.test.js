import assert from 'node:assert/strict';
import test from 'node:test';
import { Round, Aim } from '../round.js';
const def = { id: 'test', radius: 0.5, juice: '#ff0000' };
function setup(mode = 'arcade', random = () => 0.5) {
  const events = [];
  const r = new Round({
    mode,
    width: 16,
    catalog: [def],
    players: [{ id: 'p1' }, { id: 'p2' }],
    random,
    event: (kind, data) => events.push([kind, data]),
  });
  r.waveIn = 999;
  return { r, events };
}
function place(r, x, kind = 'fruit') {
  r.fruits.push({ id: ++r.serial, kind, def, x, y: 0, radius: 0.4, vx: 0, vy: 0, angle: 0, spin: 1 });
}
function cut(r, x = -5, end = 5, id = 'p1', time = 1) {
  r.segment(id, { x, y: 0 }, { x: end, y: 0 }, time, 0.03);
}
test('one continuous slash scores every intersection plus the combo, and ownership is exclusive', () => {
  const { r, events } = setup('duel');
  [-2, 0, 2].forEach((x) => place(r, x));
  cut(r, -4, -1);
  cut(r, -1, 3, 'p1', 1.04);
  cut(r, -4, 3, 'p2');
  assert.deepEqual(r.scores, { p1: 6, p2: 0 });
  assert.equal(events.filter(([e]) => e === 'combo').length, 1);
});
test('slow motion input and a lifted stroke cannot create a combo', () => {
  const { r } = setup();
  place(r, 0);
  r.segment('p1', { x: -0.1, y: 0 }, { x: 0.1, y: 0 }, 1, 1);
  assert.equal(r.fruits.length, 1);
  cut(r);
  r.lift('p1');
  place(r, 1);
  place(r, 2);
  cut(r);
  assert.equal(r.scores.p1, 3);
});
test('critical, hit-stop, specials and arcade bomb penalty', () => {
  const { r } = setup('arcade', () => 0.05);
  place(r, 0, 'frozen');
  cut(r);
  assert.equal(r.freeze, 3);
  assert.equal(r.update(0.035), 0);
  assert.equal(r.scores.p1, 2);
  place(r, 0, 'golden');
  cut(r);
  assert.equal(r.frenzy, 5);
  r.scores.p1 = 21;
  place(r, 0, 'bomb');
  cut(r);
  assert.equal(r.scores.p1, 11);
  assert.equal(r.over, false);
});
test('classic misses and bomb end a round exactly once', () => {
  const { r, events } = setup('classic');
  for (let i = 0; i < 3; i++) {
    place(r, 0);
    Object.assign(r.fruits[0], { y: -7, vy: -2 });
    r.update(0.02);
  }
  assert.equal(r.lives, 0);
  assert.equal(r.over, true);
  r.finish('again');
  assert.equal(events.filter(([e]) => e === 'end').length, 1);
  const bomb = setup('classic').r;
  place(bomb, 0, 'bomb');
  cut(bomb);
  assert.equal(bomb.over, true);
});
test('frenzy caps live fruit, clock advances through hit-stop and freeze', () => {
  const { r } = setup();
  r.frenzy = 5;
  for (let i = 0; i < 8; i++) r.wave();
  assert.equal(r.fruits.length, 10);
  r.elapsed = 59.98;
  r.stop = 0.04;
  r.freeze = 2;
  r.update(0.021);
  assert.equal(r.over, true);
});
test('yaw wraps through north, smooths and recenters without a slash', () => {
  const a = new Aim();
  a.read({ alpha: 358, beta: 20 }, 0);
  a.read({ alpha: 2, beta: 24 }, 0.02);
  a.step(0.03, 0.05);
  assert.ok(a.x < 0.5 && a.x > 0.4 && a.y < 0.5);
  a.center();
  assert.equal(a.x, 0.5);
  assert.equal(a.tx, 0.5);
});

import {Highlight,TrailerBlade} from '../cinema.js';
test('Arcade boss requires five distinct slashes and awards exactly fifty points',()=>{
  const {r,events}=setup();r.elapsed=29.99;r.update(.02);
  const f=r.fruits.find(f=>f.kind==='boss');assert.ok(f);f.y=0;f.x=0;
  for(let i=0;i<5;i++){
    r.lift('p1');r.segment('p1',{x:-3,y:0},{x:0,y:0},i,.02);
    r.segment('p1',{x:0,y:0},{x:3,y:0},i+.01,.01);
    assert.equal(f.hits,i+1);
  }
  assert.equal(r.fruits.includes(f),false);assert.equal(r.scores.p1,50);
  assert.equal(r.burstSlow,1.2);assert.equal(events.filter(([k])=>k==='bossHit').length,4);
  assert.equal(events.filter(([k])=>k==='bossBurst').length,1);
  for(const mode of ['classic','duel']){const other=setup(mode).r;other.elapsed=30;other.update(.01);assert.equal(other.fruits.length,0)}
});
test('highlight keeps the strongest moment and its actual pre/post positions after the ring rolls over',()=>{
  const reel=new Highlight(),f={x:7,y:2,radius:1};
  const tick=()=>reel.sample(.04,()=>({actors:new Map([[1,{x:reel.time,y:3,r:1}]])}));
  for(let i=0;i<50;i++)tick();
  reel.mark(f,4,'4× combo');for(let i=0;i<100;i++)tick();reel.mark(f,3,'3× combo');
  assert.equal(reel.clip().title,'4× combo');
  reel.mark(f,Infinity,'Boss burst');const at=reel.time;
  for(let i=0;i<1800;i++)tick();reel.mark(f,9,'9× combo');
  const clip=reel.clip();assert.equal(clip.title,'Boss burst');assert.ok(clip.frames[0].time<at-1);
  assert.ok(clip.frames.at(-1).time>at+.8);assert.ok(clip.frames.length<72);assert.ok(reel.recent.length<40);
  assert.equal(clip.frames[0].actors.get(1).x,clip.frames[0].time);
});
test('trailer keeps playing past a minute, sweeps combos and bursts a boss every fifteen seconds',()=>{
  const events=[];const r=new Round({mode:'arcade',players:[{id:'local'}],width:16,catalog:[def],trailer:true,random:()=>.5,event:(k,d)=>{if(k==='spawn'&&d.kind==='boss'&&!d.depth)events.push(r.elapsed)}});
  const blade=new TrailerBlade();
  for(let i=0;i<70*60;i++){r.update(1/60);blade.update(r,1/60);assert.ok(r.fruits.length<=10)}
  assert.equal(r.over,false);assert.equal(events.length,4);
  events.forEach((at,i)=>assert.ok(Math.abs(at-(i+1)*15)<.05));
  assert.ok(r.scores.local>=4*50);assert.ok(r.bestCombos.local>=4);
});

import { threshold,levelAt,validateProfile,earn,loadProfile,saveProfile } from '../looks.js';
import { DOUBLE_OFFSET } from '../powers.js';
test('saved looks recover from broken storage, respect unlock levels and cap at 30',()=>{
  const storage=new Map();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});
  try {
    storage.set('slice.progress.1','{');const p=loadProfile();
    assert.deepEqual(p,{xp:0,trail:'steel',theme:'night',boss:0});
    assert.deepEqual(validateProfile({xp:Infinity,boss:21,theme:'snow',trail:'aurora'}),p);
    const a=earn(p,threshold(6)-8,3);assert.equal(levelAt(p.xp),6);
    assert.deepEqual(a.unlocks.map(i=>i.id),['flame','ice','cherry']);
    p.theme='cherry';p.trail='aurora';saveProfile(p);
    assert.equal(loadProfile().theme,'cherry');assert.equal(loadProfile().trail,'steel');
    assert.equal(earn(p,99999,0).unlocks.at(-1).id,'aurora');assert.equal(p.xp,threshold(30));
    assert.deepEqual(earn(p,10,0).unlocks,[]);
  }finally{delete globalThis.localStorage}
});
test('Double Blade cuts the parallel path for its owner for eight seconds',()=>{
  const {r}=setup();place(r,0,'double');cut(r);
  place(r,0);r.fruits[0].y=DOUBLE_OFFSET;cut(r,-3,3,'p2');assert.equal(r.fruits.length,1);
  cut(r);assert.equal(r.fruits.length,0);assert.equal(r.powers.p1.double,8);
  r.update(8);place(r,0);r.fruits[0].y=DOUBLE_OFFSET;cut(r);assert.equal(r.fruits.length,1);
});
test('Magnet pulls nearby fruit for five seconds and leaves bombs alone',()=>{
  const {r}=setup();place(r,0,'magnet');cut(r);const p=r.powers.p1;
  assert.equal(p.magnet,5);p.tip={x:2,y:0};place(r,0);place(r,0,'bomb');
  r.stop=0;r.update(.05);assert.ok(r.fruits[0].x>0);assert.equal(r.fruits[1].x,0);r.update(5);assert.equal(p.magnet,0);
});
test('Bomb Shield absorbs exactly one Classic bomb for the player who earned it',()=>{
  const {r,events}=setup('classic');place(r,0,'shield');cut(r);place(r,0,'bomb');cut(r);
  assert.equal(r.over,false);assert.equal(r.scores.p1,1);assert.equal(r.powers.p1.shield,false);
  assert.equal(events.filter(([k])=>k==='shieldPop').length,1);place(r,0,'bomb');cut(r);assert.ok(r.over);
});
test('Fire Slash ignites close fruit, then bursts it once with owner credit',()=>{
  const {r,events}=setup();place(r,-4,'fire');cut(r,-5,-3);place(r,0);place(r,1.4);place(r,5);
  cut(r,-1,.5);assert.ok(r.fruits[0].ember);assert.ok(!r.fruits[1].ember);
  for(let i=0;i<35;i++)r.update(.02);
  assert.equal(events.filter(([k])=>k==='firePop').length,1);assert.equal(r.scores.p1,3);assert.equal(r.scores.p2,0);
});
test('Pineapple King blocks the crown and takes five separate body hits',()=>{
  const {r,events}=setup();r.bossIndex=1;r.spawnBoss();const f=r.fruits[0];f.y=0;
  r.segment('p1',{x:-3,y:f.radius*1.55},{x:3,y:f.radius*1.55},1,.03);
  assert.ok(events.some(([k])=>k==='blocked'));assert.equal(f.hits,0);
  for(let i=0;i<5;i++){r.lift('p1');cut(r)}
  assert.equal(r.scores.p1,50);assert.equal(r.bossIndex,2);
});
test('Golden Orange splits 1 to 3 to 9 within the fruit budget and awards one finale',()=>{
  const {r,events}=setup();r.bossIndex=2;r.spawnBoss();const root=r.fruits[0];root.y=0;
  r.frenzy=5;r.wave();assert.equal(r.fruits.length,2);
  const hit=f=>{r.lift('p1');r.segment('p1',{x:f.x-.05,y:f.y},{x:f.x+.05,y:f.y},1,.004)};
  hit(root);const children=r.fruits.filter(f=>f.depth===1);assert.equal(children.length,3);
  children.forEach((f,i)=>{f.x=i*6;f.y=2;hit(f)});
  const leaves=r.fruits.filter(f=>f.depth===2);assert.equal(leaves.length,9);assert.equal(r.space,0);
  for(const f of leaves)if(r.fruits.includes(f))hit(f);
  assert.equal(r.scores.p1,68);assert.equal(events.filter(([k])=>k==='bossBurst').length,1);assert.equal(r.bossIndex,0);
});
import { STOP } from '../round.js';
const kinds = (events, k) => events.filter(([e]) => e === k);
test('time stop meter fills from slices and combos, fills in about fifteen fruit, and a bomb empties it', () => {
  const { r, events } = setup('arcade', () => 0.5);
  for (let i = 0; i < 14; i++) {
    place(r, 0);
    cut(r, -5, 5, 'p1', i);
  }
  assert.ok(r.meters.p1 > 0.9 && r.meters.p1 < 1);
  assert.equal(r.activateStop('p1'), false);
  place(r, 0);
  cut(r, -5, 5, 'p1', 20);
  assert.equal(r.meters.p1, 1);
  assert.equal(kinds(events, 'meterFull').length, 1);
  const combo = setup().r;
  [-2, 0, 2].forEach((x) => place(combo, x));
  cut(combo);
  assert.ok(Math.abs(combo.meters.p1 - (3 * STOP.fill + STOP.combo)) < 1e-9);
  place(r, 0, 'bomb');
  cut(r, -5, 5, 'p1', 30);
  assert.equal(r.meters.p1, 0);
});
test('time stop freezes the world, marks cuts without slicing, then bursts them as one combo', () => {
  const { r, events } = setup('arcade', () => 0.5);
  r.meters.p1 = 1;
  [-3, -1, 1, 3].forEach((x) => place(r, x));
  r.fruits.forEach((f) => (f.vy = 4));
  assert.equal(r.activateStop('p1'), true);
  assert.equal(r.meters.p1, 0);
  assert.equal(r.activateStop('p1', true), false);
  const before = r.fruits.map((f) => [f.x, f.y]);
  assert.equal(r.update(0.5), 0);
  assert.deepEqual(r.fruits.map((f) => [f.x, f.y]), before);
  assert.equal(r.elapsed, 0);
  cut(r, -5, 0, 'p1', 1);
  cut(r, 0, 5, 'p1', 1.02);
  r.segment('p1', { x: 5, y: 0.1 }, { x: -5, y: 0.1 }, 1.1, 0.03);
  assert.equal(r.fruits.length, 4);
  assert.equal(r.scores.p1, 0);
  assert.ok(r.fruits.every((f) => f.marked));
  assert.equal(r.fruits[0].marks.length, 2);
  assert.equal(kinds(events, 'slice').length, 0);
  r.update(2.6);
  assert.equal(r.timeStop, null);
  assert.equal(r.fruits.length, 0);
  const slices = kinds(events, 'slice');
  assert.equal(slices.length, 4);
  assert.ok(slices.every(([, d]) => d.stop));
  const [[, combo]] = kinds(events, 'combo');
  assert.equal(combo.count, 4);
  assert.equal(combo.bonus, 4);
  assert.equal(r.scores.p1, 4 + 4);
  assert.equal(r.bestCombos.p1, 4);
  assert.equal(kinds(events, 'stopEnd')[0][1].count, 4);
  assert.equal(r.meters.p1, 0);
});
test('a bomb touched during a stop still counts and snaps time back', () => {
  const { r, events } = setup('arcade', () => 0.5);
  r.scores.p1 = 30;
  place(r, -2);
  place(r, 2, 'bomb');
  r.activateStop('p1', true);
  cut(r);
  assert.equal(r.scores.p1, 20 + 1);
  assert.equal(r.timeStop, null);
  assert.equal(kinds(events, 'bomb').length, 1);
  assert.equal(r.fruits.length, 0);
  const classic = setup('classic').r;
  place(classic, 0, 'bomb');
  place(classic, 2);
  classic.activateStop('p1', true);
  cut(classic);
  assert.equal(classic.over, true);
  assert.equal(classic.timeStop, null);
});
test('in a duel only the player who stopped time can cut', () => {
  const { r } = setup('duel');
  place(r, 0);
  r.activateStop('p2', true);
  cut(r, -5, 5, 'p1');
  assert.equal(r.fruits[0].marked, undefined);
  assert.equal(r.activateStop('p1', true), false);
  cut(r, -5, 5, 'p2');
  assert.equal(r.fruits[0].marked, true);
  r.update(3.1);
  assert.deepEqual(r.scores, { p1: 0, p2: 1 });
});
test('crowded waves start at twenty seconds: a packed block of fruit with bombs between them', () => {
  const early = setup('arcade', () => 0.1).r;
  early.elapsed = 19;
  early.wave();
  assert.ok(early.fruits.every((f) => !f.crowd));
  const { r, events } = setup('arcade', () => 0.1);
  r.elapsed = 21;
  r.wave();
  assert.equal(kinds(events, 'crowd').length, 1);
  assert.ok(r.fruits.length >= 7 && r.fruits.length <= 8);
  const bombs = r.fruits.filter((f) => f.kind === 'bomb');
  assert.ok(bombs.length >= 2);
  const xs = r.fruits.map((f) => f.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 3.5);
  assert.ok(new Set(r.fruits.map((f) => f.vy)).size === 1);
  // Letting a crowd fall costs no life in Classic.
  const c = setup('classic', () => 0.1).r;
  c.elapsed = 21;
  c.wave();
  assert.ok(c.fruits.length >= 7);
  c.waveIn = 999;
  for (let i = 0; i < 400; i++) c.update(0.02);
  assert.equal(c.fruits.length, 0);
  assert.equal(c.lives, 3);
});
test('trailer stops time every twenty seconds and the blade marks a crowded wave', () => {
  const events = [];
  const r = new Round({ mode: 'arcade', players: [{ id: 'local' }], width: 16, catalog: [def], trailer: true, random: () => 0.5,
    event: (k, d) => events.push([k, d]) });
  const blade = new TrailerBlade();
  for (let i = 0; i < 26 * 60; i++) {
    r.update(1 / 60);
    blade.update(r, 1 / 60);
  }
  const starts = kinds(events, 'stopStart'), ends = kinds(events, 'stopEnd');
  assert.equal(starts.length, 1);
  assert.equal(ends.length, 1);
  assert.ok(ends[0][1].count >= 5, 'marked ' + ends[0][1].count);
  assert.ok(kinds(events, 'combo').some(([, d]) => d.stop));
});
test('highlight holds every frame of a time stop until it is marked', () => {
  const reel = new Highlight(), f = { x: 0, y: 0, radius: 1 };
  const tick = () => reel.sample(0.04, () => ({ actors: new Map() }));
  for (let i = 0; i < 60; i++) tick();
  reel.hold();
  const from = reel.time;
  for (let i = 0; i < 80; i++) tick();
  reel.mark(f, 2004, 'Time stop');
  reel.release();
  for (let i = 0; i < 40; i++) tick();
  const clip = reel.clip();
  assert.ok(clip.frames[0].time <= from - 1.1);
  assert.ok(clip.frames.at(-1).time >= from + 3.2 + 0.9);
  assert.ok(reel.recent.length < 40);
});

// A pineapple-like fruit: a unit body plus a crown that reaches 2.6 radii above the centre.
const ring8 = Array.from({ length: 8 }, (_, i) => [Math.cos(i * Math.PI / 4), Math.sin(i * Math.PI / 4), 0]);
const crowned = { id: 'pineapple', radius: 0.5, juice: '#ffd23f', reach: 2.6,
  hull: [...ring8, [0, 0, 1], [0, 0, -1], [0, 2.6, 0], [-0.45, 2.1, 0], [0.45, 2.1, 0], [-0.3, 1.3, 0.2], [0.3, 1.3, -0.2]] };
function placeCrowned(r, x, y, angle = 0, extra = {}) {
  const f = { id: ++r.serial, kind: 'fruit', def: crowned, x, y, radius: 0.4, vx: 0, vy: 0, angle, spin: 0, ...extra };
  r.fruits.push(f);
  return f;
}
test('the crown is part of the fruit: a cut through the leaves slices it, wherever the crown points', () => {
  const { r } = setup('classic');
  placeCrowned(r, 0, 0);
  r.segment('p1', { x: -3, y: 0.85 }, { x: 3, y: 0.85 }, 1, 0.03);
  assert.equal(r.fruits.length, 0);
  assert.equal(r.scores.p1, 1);
  // Upside down: the crown now hangs below, so above the body is empty air.
  const down = setup('classic').r;
  placeCrowned(down, 0, 0, Math.PI);
  down.segment('p1', { x: -3, y: 0.85 }, { x: 3, y: 0.85 }, 1, 0.03);
  assert.equal(down.fruits.length, 1);
  down.segment('p1', { x: -3, y: -0.85 }, { x: 3, y: -0.85 }, 2, 0.03);
  assert.equal(down.fruits.length, 0);
  // A short stroke that starts and ends inside the crown still counts.
  const tip = setup('classic').r;
  placeCrowned(tip, 0, 0);
  tip.segment('p1', { x: -0.08, y: 0.7 }, { x: 0.08, y: 0.7 }, 1, 0.01);
  assert.equal(tip.fruits.length, 0);
});
test('a sliced fruit is never counted as missed, and a visible crown keeps the fruit in play', () => {
  const { r, events } = setup('classic');
  // Body below the screen edge, crown still showing: the fruit must not be removed yet.
  const f = placeCrowned(r, 0, -5.6, 0, { vy: -0.5 });
  r.update(0.02);
  assert.ok(r.fruits.includes(f));
  r.segment('p1', { x: -3, y: -4.75 }, { x: 3, y: -4.75 }, 1, 0.03);
  assert.equal(f.sliced, true);
  for (let i = 0; i < 200; i++) r.update(0.02);
  assert.equal(r.lives, 3);
  assert.equal(kinds(events, 'miss').length, 0);
  // Even if a sliced fruit somehow stayed in the list, falling out costs nothing.
  const g = setup('classic').r;
  const ghost = placeCrowned(g, 0, -9, 0, { vy: -2, sliced: true });
  g.update(0.02);
  assert.equal(g.fruits.includes(ghost), false);
  assert.equal(g.lives, 3);
});
test('one event takes at most one life: a whole wave, or several fruit in one step', () => {
  const { r, events } = setup('classic', () => 0.9);
  r.elapsed = 24;
  r.wave();
  r.waveIn = 999;
  assert.ok(r.fruits.length >= 3, 'wave size ' + r.fruits.length);
  for (let i = 0; i < 400; i++) r.update(0.02);
  assert.equal(r.fruits.length, 0);
  assert.equal(r.lives, 2);
  assert.equal(kinds(events, 'miss').length, 1);
  // Two unrelated fruit leaving in the same step: still one life.
  place(r, -2);
  place(r, 2);
  for (const f of r.fruits) Object.assign(f, { y: -7, vy: -2 });
  r.update(0.02);
  assert.equal(r.lives, 1);
  // A later, separate miss costs the next life.
  place(r, 0);
  Object.assign(r.fruits[0], { y: -7, vy: -2 });
  r.update(0.02);
  assert.equal(r.lives, 0);
  assert.equal(r.over, true);
});

import { BladePath, OneEuro } from '../blade.js';
test('the blade path is a smooth curve through every sample, and the cut follows that curve', () => {
  const path = new BladePath();
  const samples = [[-3, 0], [0, 2], [3, 0]];
  const cuts = samples.flatMap(([x, y], i) => path.add(x, y, i * 0.016));
  const pts = path.drawn;
  for (const [x, y] of samples) assert.ok(pts.some((p) => Math.hypot(p.x - x, p.y - y) < 1e-9));
  for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) < 0.2);
  // A fruit on the curve but well off the straight chord between the samples is still cut.
  // (The first piece of a stroke is straight: there is no earlier sample to bend it.)
  const mid = pts[Math.floor((pts.length * 3) / 4)];
  const chordGap = Math.abs(mid.y - (2 - mid.x * (2 / 3)));
  assert.ok(chordGap > 0.15, 'curve leaves the chord by ' + chordGap);
  const { r } = setup();
  r.fruits.push({ id: 99, kind: 'fruit', def, x: mid.x, y: mid.y, radius: 0.06, vx: 0, vy: 0, angle: 0, spin: 0 });
  // The cut pieces are what was on screen when they were cut: they run sample to sample and stay
  // within a hair of the final drawn curve.
  assert.deepEqual([cuts[0][0].x, cuts.at(-1)[1].x], [-3, 3]);
  for (const step of [0.3, 1.2]) {
    // Around a circle at up to 1.2 units (about a ninth of the screen) per sample.
    const ring = new BladePath(), pieces = [];
    for (let i = 0; i < 40; i++) pieces.push(...ring.add(Math.cos((i * step) / 2.2) * 2.2, Math.sin((i * step) / 2.2) * 2.2, i / 60));
    const drawn = ring.drawn,
      gap = Math.max(...pieces.map(([, b]) => Math.min(...drawn.map((p) => Math.hypot(p.x - b.x, p.y - b.y)))));
    assert.ok(gap < step * 0.05, 'cut strays ' + gap + ' from the drawn trail');
  }
  for (const [a, b] of cuts) r.segment('p1', a, b, b.t, b.t - a.t || 0.002);
  assert.equal(r.scores.p1, 1);
  // A bomb that appears where the blade already passed is safe: old pieces are never cut again.
  const late = new BladePath();
  late.add(-3, 0, 0);
  late.add(0, 0, 0.016);
  const wake = setup();
  wake.r.fruits.push({ id: 7, kind: 'bomb', def, x: -1.5, y: 0, radius: 0.3, vx: 0, vy: 0, angle: 0, spin: 0 });
  for (const [a, b] of late.add(3, 0, 0.032)) wake.r.segment('p1', a, b, b.t, b.t - a.t);
  assert.equal(kinds(wake.events, 'bomb').length, 0);
  // Joins are smooth: no corner where the curve passes through the middle sample.
  const at = pts.findIndex((p) => p.x === 0 && p.y === 2);
  const turn = (a, b, c) => Math.abs(Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x));
  assert.ok(turn(pts[at - 1], pts[at], pts[at + 1]) < 0.35, 'turn at sample ' + turn(pts[at - 1], pts[at], pts[at + 1]));
  // A lifted blade starts a fresh stroke instead of bridging the gap.
  path.break();
  assert.deepEqual(path.add(5, 5, 1), []);
  assert.equal(path.points.at(-1).start, true);
  path.prune(2);
  assert.equal(path.points.length, 0);
});
test('One Euro filter is steady when still and quick when moving fast', () => {
  const f = new OneEuro();
  let wobble = 0;
  for (let i = 0; i < 120; i++) {
    const out = f.filter(0.5 + (i % 2 ? 0.004 : -0.004), i / 60);
    if (i > 30) wobble = Math.max(wobble, Math.abs(out - 0.5));
  }
  assert.ok(wobble < 0.0015, 'still wobble ' + wobble);
  const g = new OneEuro();
  let out = 0;
  for (let i = 0; i <= 12; i++) out = g.filter(i * 0.05, i / 60); // three screen widths per second
  assert.ok(0.6 - out < 0.05, 'fast lag ' + (0.6 - out));
});
test('aim interpolates between late or bunched packets so the blade moves every frame', () => {
  const a = new Aim();
  a.read({ alpha: 0, beta: 0, t: 0 }, 0.05);
  const xs = [];
  let sent = 1;
  // The phone measures at 60 Hz while the yaw sweeps steadily; the network delivers in pairs.
  for (let frame = 1; frame <= 90; frame++) {
    const now = 0.05 + frame / 60;
    if (frame % 2 === 0)
      for (; sent <= frame; sent++) a.read({ alpha: -sent * 0.25, beta: 0, t: (sent / 60) * 1000 }, now);
    a.step(1 / 60, now);
    xs.push(a.x);
  }
  const steps = xs.slice(30).map((x, i, all) => (i ? x - all[i - 1] : null)).slice(1);
  assert.ok(steps.every((d) => d > 0), 'the blade never stalls or jumps back');
  const mean = steps.reduce((s, d) => s + d, 0) / steps.length;
  assert.ok(steps.every((d) => Math.abs(d - mean) < mean * 0.35), 'even spacing ' + steps.map((d) => d.toFixed(4)));
});
