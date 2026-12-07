import { OneEuro2D } from './blade.js';
import {POWERS,BOSSES,DOUBLE_OFFSET,pineappleZone} from './powers.js';
// World units are independent of the display. The visible playfield is ten units tall.
export const MODES = { arcade: 'Arcade', classic: 'Classic', duel: 'Duel' };
export const LIMIT = 10;
// Time Stop: about fifteen slices fill the meter; a stop lasts three seconds of real time.
export const STOP = { fill: 1 / 15, combo: 0.04, length: 3, crowdFrom: 20, trailerEvery: 20 };
// The screen bottom is y = -5. A fruit leaves play only once its whole model is below it.
const BOTTOM = -5.3;
// How far the drawn model reaches from the centre, in radii (crowns, stems, long lemons).
const reachOf = (f) => (f.kind === 'bomb' ? 1.6 : f.def?.reach || 1);
// The fruit's silhouette as drawn: its hull points (fruit space, in radii) rotated exactly like the
// renderer's Euler XYZ (0.22, angle * 0.8, angle), then flattened onto the screen and wrapped in a
// convex hull. Cached until the fruit moves.
export function outline(f) {
  const hull = f.def?.hull;
  if (!hull || f.kind === 'bomb' || f.kind === 'boss') return null;
  if (f.outline && f.outlineKey === f.x + ',' + f.y + ',' + f.angle + ',' + f.radius) return f.outline;
  const sa = Math.sin(0.22), ca = Math.cos(0.22), sb = Math.sin(f.angle * 0.8), cb = Math.cos(f.angle * 0.8),
    sc = Math.sin(f.angle), cc = Math.cos(f.angle);
  const pts = hull.map(([x, y, z]) => {
    const x1 = x * cc - y * sc, y1 = x * sc + y * cc;
    const x2 = x1 * cb + z * sb, z2 = -x1 * sb + z * cb;
    return [f.x + x2 * f.radius, f.y + (y1 * ca - z2 * sa) * f.radius];
  });
  f.outline = convexHull(pts);
  f.outlineKey = f.x + ',' + f.y + ',' + f.angle + ',' + f.radius;
  return f.outline;
}
function convexHull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
function inside(poly, x, y) {
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i];
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < 0) return false;
  }
  return poly.length > 2;
}
function crosses(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax), d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx), d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return d1 * d2 <= 0 && d3 * d4 <= 0;
}
// Does the blade segment from -> to touch the fruit anywhere on its drawn model?
export function touches(f, from, to) {
  const dx = to.x - from.x, dy = to.y - from.y, len2 = dx * dx + dy * dy || 1e-12;
  const t = Math.max(0, Math.min(1, ((f.x - from.x) * dx + (f.y - from.y) * dy) / len2));
  const d = Math.hypot(f.x - from.x - t * dx, f.y - from.y - t * dy);
  if (d <= f.radius) return true;
  if (d > f.radius * reachOf(f)) return false;
  const poly = outline(f);
  if (!poly) return false;
  if (inside(poly, from.x, from.y) || inside(poly, to.x, to.y)) return true;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++)
    if (crosses(from.x, from.y, to.x, to.y, poly[j][0], poly[j][1], poly[i][0], poly[i][1])) return true;
  return false;
}
export class Round {
  constructor({ mode, players, width, catalog, melon, bossIndex=0, trailer = false, event = () => {}, random = Math.random }) {
    this.mode = mode;
    this.players = players;
    this.width = width;
    this.catalog = catalog;
    this.melon = melon;
    this.trailer = trailer;
    this.bossInterval = trailer ? 15 : 30;
    this.nextBoss = this.bossInterval;
    this.bossIndex=bossIndex;
    this.powers=Object.fromEntries(players.map(p=>[p.id,{double:0,magnet:0,fire:0,shield:false,tip:null}]));
    this.comboXP=0;
    this.bestCombos = Object.fromEntries(players.map(p => [p.id, 0]));
    this.event = event;
    this.random = random;
    this.scores = Object.fromEntries(players.map((p) => [p.id, 0]));
    this.fruits = [];
    this.strokes = new Map();
    this.serial = 0;
    this.waveSerial = 0;
    this.lostWaves = new Set();
    this.elapsed = 0;
    this.lives = 3;
    this.waveIn = 0.1;
    this.freeze = 0;
    this.frenzy = 0;
    this.slow = 0;
    this.burstSlow=0;
    this.stop = 0;
    this.meters = Object.fromEntries(players.map((p) => [p.id, 0]));
    this.timeStop = null;
    this.strokeSerial = 0;
    this.nextStop = trailer ? STOP.trailerEvery : Infinity;
    this.crowdQueued = false;
    this.over = false;
  }
  pickup(f,playerId){
    if(f.kind==='frozen')this.freeze=3;
    if(f.kind==='golden'){this.frenzy=5;this.waveIn=.01}
    if(POWERS[f.kind]){
      this.powers[playerId][f.kind]=POWERS[f.kind].duration??true;
      this.event('power',{f,playerId});
    }
    if(this.powers[playerId].fire>0){
      for(const other of this.fruits)if(other!==f && other.kind==='fruit' && !other.ember && !other.marked && Math.hypot(other.x-f.x,other.y-f.y)<2.1)
        other.ember={playerId,left:.38};
    }
  }
  get space(){
    return LIMIT-this.fruits.reduce((n,f)=>n+(f.boss==='orange'?3**(2-f.depth):1),0);
  }
  fill(playerId, amount) {
    const before = this.meters[playerId],
      next = before + amount;
    this.meters[playerId] = next > 0.9999 ? 1 : next;
    if (before < 1 && this.meters[playerId] >= 1) this.event('meterFull', { playerId });
  }
  // Freezes the world for STOP.length seconds. Only the activating player's blade cuts meanwhile.
  activateStop(playerId, force = false) {
    if (this.over || this.timeStop || !Object.hasOwn(this.meters, playerId)) return false;
    if (!force && this.meters[playerId] < 1) return false;
    this.meters[playerId] = 0;
    this.timeStop = { playerId, left: STOP.length, marked: 0 };
    this.strokes.clear();
    this.event('stopStart', { playerId });
    return true;
  }
  // Time resumes: every marked fruit bursts at once and scores as one combo.
  resolveStop() {
    const ts = this.timeStop;
    if (!ts) return;
    this.timeStop = null;
    const marked = this.fruits.filter((f) => f.marked);
    const playerId = ts.playerId;
    if (this.over) {
      for (const f of marked) f.marked = false;
      this.event('stopEnd', { playerId, count: 0 });
      return;
    }
    this.event('stopEnd', { playerId, count: marked.length });
    let count = 0,
      last = null;
    for (const f of marked) {
      this.fruits.splice(this.fruits.indexOf(f), 1);
      f.marked = false;
      f.sliced = true;
      const critical = this.random() < 0.1;
      this.scores[playerId] += critical ? 2 : 1;
      this.pickup(f,playerId);
      const cut = f.marks.at(-1);
      last = f;
      this.event('slice', { f, playerId, ux: cut.ux, uy: cut.uy, critical, count: ++count, stop: true });
    }
    this.bestCombos[playerId] = Math.max(this.bestCombos[playerId], count);
    if (count >= 3) {
      const bonus = 3 + (count - 3);
      this.comboXP+=bonus;
      this.scores[playerId] += bonus;
      this.event('combo', { f: last, count, bonus, playerId, stop: true });
    }
    if (count) this.burstSlow = Math.max(this.burstSlow, 0.55);
  }
  // A tight cluster that flies as one block, with bombs tucked between the fruit.
  crowd() {
    const r = this.random,
      room = this.space;
    // The trailer leaves a slot free so a boss can still enter on schedule.
    const count = Math.min(this.trailer ? room - 1 : room, 7 + Math.floor(r() * 2));
    if (count < 5) return false;
    const cols = 3;
    const spacing = 1.06;
    const center = (r() - 0.5) * this.width * 0.3;
    const vx = -center * 0.2,
      vy = 10.9 + r() * 0.5;
    // Bomb slots in the 3-wide grid: always the centre plus one more, so they sit among the fruit.
    const layout = this.trailer ? [] : [[4, 1], [4, 3], [4, 5], [4, 7]][Math.floor(r() * 4)];
    for (let i = 0; i < count; i++) {
      const def = this.catalog[Math.floor(r() * this.catalog.length)];
      const row = Math.floor(i / cols),
        col = i % cols,
        inRow = Math.min(cols, count - row * cols);
      const bomb = layout.includes(i) || (count > 7 && !this.trailer && i === 6);
      const radius = Math.min(this.width * 0.095, def.radius, 0.62);
      const f = {
        id: ++this.serial,
        def,
        kind: bomb ? 'bomb' : 'fruit',
        radius: bomb ? Math.min(radius, 0.42) : radius,
        x: center + (col - (inRow - 1) / 2) * spacing + (row % 2 ? spacing * 0.28 : 0),
        y: -5.9 - row * spacing * 0.92,
        vx,
        vy,
        angle: r() * 6,
        spin: (r() - 0.5) * 3,
        crowd: true,
      };
      this.fruits.push(f);
      this.event('spawn', f);
    }
    this.event('crowd', { count });
    this.waveIn = 2 + r() * 0.4;
    return true;
  }
  wave() {
    if (!this.trailer && this.frenzy <= 0 && this.elapsed >= STOP.crowdFrom && this.random() < 0.3 && this.crowd())
      return;
    const r = this.random,
      width = this.width;
    const max = Math.min(5, 2 + Math.floor(this.elapsed / 12));
    const wave = ++this.waveSerial;
    const count = Math.min(this.space, this.trailer ? 4 + Math.floor(r()*2) : this.frenzy > 0 ? 5 : 1 + Math.floor(r() * max));
    const center = (r() - 0.5) * width * 0.55;
    const speed = 10.5 + r() * 1.8;
    for (let i = 0; i < count; i++) {
      const def = this.catalog[Math.floor(r() * this.catalog.length)];
      const chance = r();
      const kind =
        this.trailer || this.elapsed < 4 || this.frenzy > 0
          ? 'fruit'
          : chance < 0.09
            ? 'bomb'
            : chance < 0.125
              ? 'frozen'
              : chance < 0.15
                ? 'golden'
                : chance<.25 ? ['double','magnet','shield','fire'][Math.min(3,Math.floor((chance-.15)*40))] : 'fruit';
      const radius = Math.min(width * 0.095, def.radius);
      const x = Math.max(
        -width / 2 + radius,
        Math.min(width / 2 - radius, center + (i - (count - 1) / 2) * radius * 1.85)
      );
      const f = {
        id: ++this.serial,
        def,
        kind,
        radius,
        x,
        y: -5.8 - i * 0.09,
        vx: -x * 0.23 + (r() - 0.5) * 0.7,
        vy: speed + r() * 0.6,
        angle: r() * 6,
        spin: (r() - 0.5) * 4,
        wave,
      };
      this.fruits.push(f);
      this.event('spawn', f);
    }
    this.waveIn = this.frenzy > 0 ? 0.45 : Math.max(0.68, 1.65 - this.elapsed * 0.011) + r() * 0.4;
  }
  spawnBoss() {
    const species=BOSSES[this.bossIndex];
    const def = this.catalog.find(f => f.id.includes(species==='watermelon'?'melon':species)) || this.melon || this.catalog[0];
    this.bossIndex=(this.bossIndex+1)%BOSSES.length;
    const boss = {id: ++this.serial, kind:'boss', boss:species, depth:0, def, radius:Math.min(species==='pineapple'?1.15:1.65,this.width*.28),
      x:0, y:-7, vx:0, vy:2.1, angle:0, spin:species==='pineapple'?2.4:.15, hits:0, age:0};
    if(species==='orange')boss.family={cleared:0};
    this.fruits.push(boss);
    this.event('spawn',boss);
  }
  splitOrange(f,playerId,stroke){
    this.fruits.splice(this.fruits.indexOf(f),1);
    if(f.depth<2){
      this.event('orangeSplit',{f,playerId});
      for(let i=0;i<3;i++){
        const a=i*Math.PI*2/3+f.angle;
        const child={...f,id:++this.serial,depth:f.depth+1,age:0,radius:f.radius*.56,
          vx:Math.cos(a)*2.8,vy:Math.sin(a)*2.8,immune:stroke.id,
          x:f.x+Math.cos(a)*f.radius*.55,y:f.y+Math.sin(a)*f.radius*.55};
        this.fruits.push(child);this.event('spawn',child);
      }
    }else{
      this.scores[playerId]+=2;
      if(++f.family.cleared<9)this.event('orangePop',{f,playerId});
      else{this.scores[playerId]+=50;this.burstSlow=1.2;this.event('bossBurst',{f,playerId,ux:stroke.ux,uy:stroke.uy})}
    }
  }
  update(seconds) {
    if (this.over) return 0;
    if (this.timeStop) {
      // The world (fruit, clock, effect timers) is frozen; only the stopper's blade acts.
      this.timeStop.left -= seconds;
      if (this.timeStop.left <= 0) this.resolveStop();
      return 0;
    }
    this.elapsed += seconds;
    if (this.trailer) {
      if (!this.crowdQueued && this.elapsed >= this.nextStop - 1.15) {
        this.crowdQueued = true;
        this.crowd();
      }
      if (this.elapsed >= this.nextStop) {
        this.nextStop += STOP.trailerEvery;
        this.crowdQueued = false;
        this.activateStop(this.players[0].id, true);
        return 0;
      }
    }
    if (!this.trailer && this.mode !== 'classic' && this.elapsed >= 60) {
      this.finish('Time is up');
      return 0;
    }
    const dt =
      Math.max(0, Math.min(seconds, 0.05) - this.stop) *
      (this.burstSlow>0 ? .3 : this.freeze > 0 ? 0.52 : this.slow > 0 ? 0.62 : 1);
    this.stop = Math.max(0, this.stop - seconds);
    for (const key of ['freeze', 'frenzy', 'slow','burstSlow']) this[key] = Math.max(0, this[key] - seconds);
    for(const power of Object.values(this.powers))for(const k of ['double','magnet','fire'])power[k]=Math.max(0,power[k]-seconds);
    this.waveIn -= dt;
    const reserveOrange=this.mode==='arcade'&&BOSSES[this.bossIndex]==='orange'&&this.elapsed>=this.nextBoss-4;
    if(this.mode==='arcade' && this.elapsed>=this.nextBoss && this.space>=(reserveOrange?9:1)){
      this.spawnBoss();
      this.nextBoss=(Math.floor(this.elapsed/this.bossInterval)+1)*this.bossInterval;
    }
    // The trailer clears the air before each scheduled crowd so the whole cluster fits.
    const hold = this.trailer && !this.crowdQueued && this.elapsed > this.nextStop - 2.6;
    if (this.waveIn <= 0 && !hold && !reserveOrange) this.wave();
    let lostThisStep = false;
    for (let i = this.fruits.length - 1; i >= 0; i--) {
      const f = this.fruits[i];
      if(f.kind==='boss'){
        f.age+=dt;
        if(f.depth>0){
          f.x=Math.max(-this.width/2+f.radius,Math.min(this.width/2-f.radius,f.x+f.vx*dt));
          f.y+=f.vy*dt;f.vx*=Math.exp(-dt*1.2);f.vy*=Math.exp(-dt*1.2);f.angle+=dt;
          if(f.age>12)f.y+=dt*2;
          if(f.y>7){this.fruits.splice(i,1);this.event('remove',f)}continue;
        }
        f.x=Math.sin(f.age*.63)*Math.min(this.width*.1,1.2);
        f.y=Math.min(.55,-7+f.age*2.1)+.19*Math.sin(f.age*1.5)+Math.max(0,f.age-11)*1.85;
        f.angle+=f.spin*dt;
        if(f.y>7){this.fruits.splice(i,1);this.event('remove',f)}
        continue;
      }
      if(f.ember && (f.ember.left-=dt)<=0){
        const {playerId}=f.ember;this.fruits.splice(i,1);this.scores[playerId]++;
        this.fill(playerId,STOP.fill);this.event('firePop',{f,playerId});continue;
      }
      if(f.kind!=='bomb')for(const power of Object.values(this.powers)){
        if(power.magnet<=0||!power.tip)continue;
        const dx=power.tip.x-f.x,dy=power.tip.y-f.y,d=Math.hypot(dx,dy);
        if(d<3.2){const amount=dt*2.9*(1-d/3.2);f.x+=dx*amount;f.y+=dy*amount}
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy -= 8.9 * dt;
      f.angle += f.spin * dt;
      if (f.vy >= 0 || f.y + f.radius * reachOf(f) >= BOTTOM) continue;
      this.fruits.splice(i, 1);
      this.event('remove', f);
      // Crowded waves are optional risk: letting them fall costs no life. A sliced fruit is never
      // missed, and one event (a wave falling together, or several fruit in one step) costs one life.
      if (this.mode !== 'classic' || f.kind === 'bomb' || f.crowd || f.sliced) continue;
      const key = f.wave ?? 'fruit' + f.id;
      if (lostThisStep || this.lostWaves.has(key)) {
        this.lostWaves.add(key);
        continue;
      }
      lostThisStep = true;
      this.lostWaves.add(key);
      if (this.lostWaves.size > 64) this.lostWaves.delete(this.lostWaves.values().next().value);
      this.lives--;
      this.event('miss', f);
      if (!this.lives) {
        this.finish('Three fruits missed');
        break;
      }
    }
    return dt;
  }
  lift(id) {
    this.strokes.delete(id);
  }
  segment(playerId, from, to, time, sampleDt) {
    if (this.over || !Object.hasOwn(this.scores, playerId)) return;
    const ts = this.timeStop;
    if (ts && ts.playerId !== playerId) return;
    const dx = to.x - from.x,
      dy = to.y - from.y,
      length = Math.hypot(dx, dy);
    if (length < 0.006) return;
    if (length / Math.max(0.006, sampleDt) < 3.4) {
      this.lift(playerId);
      return;
    }
    let stroke = this.strokes.get(playerId);
    const ux = dx / length,
      uy = dy / length;
    if (!stroke || time - stroke.last > 0.16 || ux * stroke.ux + uy * stroke.uy < -0.15) {
      stroke = { count: 0, last: time, ux, uy, id: ++this.strokeSerial };
      this.strokes.set(playerId, stroke);
      this.event('swing', { playerId,speed:length/Math.max(.001,sampleDt) });
    }
    Object.assign(stroke, { last: time, ux, uy });
    const hits = [];
    const twin=this.powers[playerId].double>0;
    const a2=twin?{x:from.x,y:from.y+DOUBLE_OFFSET}:null,b2=twin?{x:to.x,y:to.y+DOUBLE_OFFSET}:null;
    for (const f of this.fruits) {
      const t = Math.max(
        0,
        Math.min(1, ((f.x - from.x) * dx + (f.y - from.y) * dy) / (length * length))
      );
      if(f.boss==='pineapple'){
        const zone=pineappleZone(f,from,to)||(twin&&pineappleZone(f,a2,b2));
        if(zone)hits.push({f,t,zone});
      }else if (touches(f, from, to)||(twin&&touches(f,a2,b2))) hits.push({ f, t });
    }
    hits.sort((a, b) => a.t - b.t);
    for (const { f,zone } of hits) {
      if(f.kind==='boss'){
        if(stroke.bossId===f.id||f.immune===stroke.id)continue;
        stroke.bossId=f.id;
        if(zone==='crown'){this.event('blocked',{f,playerId});continue}
        if(f.boss==='orange'){this.splitOrange(f,playerId,stroke);continue}
        this.stop=.04;
        if(++f.hits===5){
          this.fruits.splice(this.fruits.indexOf(f),1);
          this.scores[playerId]+=50;
          this.burstSlow=1.2;
          this.event('bossBurst',{f,playerId,ux,uy});
        }else this.event('bossHit',{f,playerId,ux,uy});
        continue;
      }
      if (ts && f.kind !== 'bomb') {
        // Frozen time: the cut is only marked. The fruit stays whole until time resumes.
        if (f.markStroke === stroke.id) continue;
        f.markStroke = stroke.id;
        if (!f.marked) {
          f.marked = true;
          f.marks = [];
          ts.marked++;
        }
        // Signed offset of the cut line from the fruit centre, in radii, along the normal (-uy, ux).
        const offset = ((f.x - from.x) * -uy + (f.y - from.y) * ux) / f.radius;
        if (f.marks.length < 4) f.marks.push({ ux, uy, offset: Math.max(-0.8, Math.min(0.8, -offset)) });
        this.event('mark', { f, playerId, ux, uy, count: ts.marked });
        continue;
      }
      const index = this.fruits.indexOf(f);
      if (index < 0) continue;
      this.fruits.splice(index, 1);
      f.sliced = true;
      if (f.kind === 'bomb') {
        if(this.powers[playerId].shield){
          this.powers[playerId].shield=false;this.event('shieldPop',{f,playerId});continue;
        }
        this.scores[playerId] = Math.max(0, this.scores[playerId] - 10);
        this.meters[playerId] = 0;
        this.event('bomb', { f, playerId });
        this.lift(playerId);
        if (this.mode === 'classic') this.finish('Bomb hit');
        // A bomb touched during a stop snaps time back at once.
        if (ts) {
          this.resolveStop();
          break;
        }
        if (this.over) break;
        stroke.count = 0;
        continue;
      }
      const critical = this.random() < 0.1;
      this.scores[playerId] += critical ? 2 : 1;
      this.stop = 0.04;
      this.pickup(f,playerId);
      ++stroke.count;
      this.fill(playerId, STOP.fill);
      this.bestCombos[playerId]=Math.max(this.bestCombos[playerId],stroke.count);
      this.event('slice', { f, playerId, ux, uy, critical, count:stroke.count });
      if (stroke.count >= 3) {
        const bonus = stroke.count === 3 ? 3 : 1;
        this.comboXP+=bonus;
        this.scores[playerId] += bonus;
        this.slow = Math.max(this.slow, 0.32);
        this.fill(playerId, STOP.combo);
        this.event('combo', { f, count: stroke.count, bonus, playerId });
      }
    }
  }
  finish(reason) {
    if (!this.over) {
      this.over = true;
      this.event('end', { reason, scores: { ...this.scores } });
    }
  }
}
// Phone aim. Packets carry the phone's own timestamp; each is One Euro filtered, mapped onto this
// console's clock, and the blade is shown a little behind real time (one packet interval plus the
// observed jitter) so every frame falls between two packets and moves smoothly even when packets
// arrive late or bunched. When the next packet is late, the blade coasts briefly, then holds.
const clock = () => performance.now() / 1000;
// Soft screen edge for the aim, in offsets from the center. 1:1 up to AIM_SOFT, then the blade
// eases into the edge (AIM_EDGE = the 0.012 margin) while the clamped offset runs on to AIM_REACH.
// The curve starts at slope 1 and keeps slope EASE/(2-EASE) = 1/4 at the clamp, so a reverse move
// always moves the blade at once.
const AIM_EDGE = 0.488,
  AIM_SOFT = 0.4,
  AIM_EASE = 0.4,
  AIM_REACH = AIM_SOFT + (AIM_EDGE - AIM_SOFT) * (2 - AIM_EASE);
function softEdge(o) {
  const m = Math.abs(o);
  if (m <= AIM_SOFT) return o;
  const u = Math.min(1, (m - AIM_SOFT) / (AIM_REACH - AIM_SOFT));
  return Math.sign(o) * (AIM_SOFT + (AIM_EDGE - AIM_SOFT) * (AIM_EASE * u + (1 - AIM_EASE) * u * (2 - u)));
}
export class Aim {
  constructor() {
    this.origin = null;
    this.sample = null;
    this.x = this.y = this.tx = this.ty = 0.5;
    this.filter = new OneEuro2D();
    this.ox = this.oy = 0; // integrated offset from the center, clamped just past the edges
    this.packets = [];
    this.offset = null;
    this.jitter = 0.004;
    this.interval = 1 / 60;
    this.vx=this.vy=0;
  }
  center() {
    this.origin = this.ref = this.sample;
    this.x = this.y = this.tx = this.ty = 0.5;
    this.ox = this.oy = 0;
    this.filter.reset();
    this.packets.length = 0;
    this.vx=this.vy=0;
  }
  settle() {
    const last = this.packets.at(-1);
    this.x = last ? last.x : this.tx;
    this.y = last ? last.y : this.ty;
    if (last) this.packets = [last];
    this.vx=this.vy=0;
  }
  read(sample, now = clock()) {
    if(sample.epoch!==undefined && sample.epoch!==this.epoch){
      this.center();this.origin=this.ref={alpha:0,beta:0};this.epoch=sample.epoch;
    }
    const previous=this.packets.at(-1);
    if(previous && Number.isFinite(sample.t)&&sample.t/1000<=previous.sensor)return;
    this.sample = sample;
    if (!this.origin) this.center();
    // Integrate the turn since the last packet and clamp the sum itself, not just the blade: past
    // an edge the extra turn is dropped, so the moment the hand reverses, the blade comes back.
    // Absolute angles kept piling up past the edge; the hand had to unwind them first.
    const delta = (a, b) => ((a - b + 540) % 360) - 180;
    const from = this.ref;
    this.ref = sample;
    this.ox = Math.max(-AIM_REACH, Math.min(AIM_REACH, this.ox - delta(sample.alpha, from.alpha) / 64));
    this.oy = Math.max(-AIM_REACH, Math.min(AIM_REACH, this.oy - delta(sample.beta, from.beta) / 52));
    this.tx = 0.5 + softEdge(this.ox);
    this.ty = 0.5 + softEdge(this.oy);
    const t = Number.isFinite(sample.t) ? sample.t / 1000 : now,
      lag = now - t;
    // The smallest lag seen is the clock offset; slow drift upward follows clock skew.
    if (this.offset === null || lag < this.offset) this.offset = lag;
    else this.offset += (lag - this.offset) * 0.004;
    this.jitter += (Math.min(0.08, lag - this.offset) - this.jitter) * 0.06;
    const at = Number.isFinite(sample.mapped)?Math.min(now,sample.mapped/1000):t + this.offset,
      prev = this.packets.at(-1);
    if (prev && at <= prev.t) return;
    if (prev) this.interval += (Math.min(0.1, at - prev.t) - this.interval) * 0.1;
    const [x, y] = this.filter.filter(this.tx, this.ty, t);
    this.packets.push({ t: at, sensor:t, x, y });
    if (this.packets.length > 16) this.packets.shift();
  }
  step(dt, now = clock()) {
    const p = this.packets;
    if (!p.length) {
      const k = 1 - Math.exp(-24 * dt);
      this.x += (this.tx - this.x) * k;
      this.y += (this.ty - this.y) * k;
      return;
    }
    const at = now - Math.min(0.040, Math.max(0.015, this.interval + 1.5 * this.jitter)),
      last = p.at(-1);
    let x, y;
    if (at <= p[0].t) ({ x, y } = p[0]);
    else if (at >= last.t) {
      const prev = p.at(-2),
        gap=at-last.t, ahead=Math.min(.035,gap)+.035*(1-Math.exp(-Math.max(0,gap-.035)/.035));
      const span = prev ? last.t - prev.t : 0;
      const velocity=axis=>span>0?Math.max(-5,Math.min(5,(last[axis]-prev[axis])/span)):0;
      x = last.x + velocity('x')*ahead;
      y = last.y + velocity('y')*ahead;
    } else {
      let i = p.length - 1;
      while (p[i - 1].t > at) i--;
      const a = p[i - 1],
        b = p[i],
        u = (at - a.t) / (b.t - a.t);
      x = a.x + (b.x - a.x) * u;
      y = a.y + (b.y - a.y) * u;
    }
    // Analytic underdamped spring, stable at both 30 and 144 Hz.
    const h=Math.min(.05,dt),decay=Math.exp(-63*h),c=Math.cos(52*h),s=Math.sin(52*h);
    for(const [axis,v,target] of [['x','vx',x],['y','vy',y]]){
      const offset=this[axis]-target,vel=this[v];
      this[axis]=Math.max(.012,Math.min(.988,target+decay*(offset*c+(vel+63*offset)*s/52)));
      this[v]=decay*(vel*c-(63*vel+(63*63+52*52)*offset)*s/52);
    }
  }
}
