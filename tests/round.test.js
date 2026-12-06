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
  a.read({ alpha: 358, beta: 20 });
  a.read({ alpha: 2, beta: 24 });
  a.step(0.03);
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
  const events=[];const r=new Round({mode:'arcade',players:[{id:'local'}],width:16,catalog:[def],trailer:true,random:()=>.5,event:(k,d)=>{if(k==='spawn'&&d.kind==='boss')events.push(r.elapsed)}});
  const blade=new TrailerBlade();
  for(let i=0;i<70*60;i++){r.update(1/60);blade.update(r,1/60);assert.ok(r.fruits.length<=10)}
  assert.equal(r.over,false);assert.equal(events.length,4);
  events.forEach((at,i)=>assert.ok(Math.abs(at-(i+1)*15)<.05));
  assert.ok(r.scores.local>=4*50);assert.ok(r.bestCombos.local>=4);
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
