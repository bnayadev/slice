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
