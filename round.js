// World units are independent of the display. The visible playfield is ten units tall.
export const MODES = { arcade: 'Arcade', classic: 'Classic', duel: 'Duel' };
export const LIMIT = 10;
// Time Stop: about fifteen slices fill the meter; a stop lasts three seconds of real time.
export const STOP = { fill: 1 / 15, combo: 0.04, length: 3, crowdFrom: 20, trailerEvery: 20 };
export class Round {
  constructor({ mode, players, width, catalog, melon, trailer = false, event = () => {}, random = Math.random }) {
    this.mode = mode;
    this.players = players;
    this.width = width;
    this.catalog = catalog;
    this.melon = melon;
    this.trailer = trailer;
    this.bossInterval = trailer ? 15 : 30;
    this.nextBoss = this.bossInterval;
    this.bestCombos = Object.fromEntries(players.map(p => [p.id, 0]));
    this.event = event;
    this.random = random;
    this.scores = Object.fromEntries(players.map((p) => [p.id, 0]));
    this.fruits = [];
    this.strokes = new Map();
    this.serial = 0;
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
      const critical = this.random() < 0.1;
      this.scores[playerId] += critical ? 2 : 1;
      if (f.kind === 'frozen') this.freeze = 3;
      if (f.kind === 'golden') {
        this.frenzy = 5;
        this.waveIn = 0.01;
      }
      const cut = f.marks.at(-1);
      last = f;
      this.event('slice', { f, playerId, ux: cut.ux, uy: cut.uy, critical, count: ++count, stop: true });
    }
    this.bestCombos[playerId] = Math.max(this.bestCombos[playerId], count);
    if (count >= 3) {
      const bonus = 3 + (count - 3);
      this.scores[playerId] += bonus;
      this.event('combo', { f: last, count, bonus, playerId, stop: true });
    }
    if (count) this.burstSlow = Math.max(this.burstSlow, 0.55);
  }
  // A tight cluster that flies as one block, with bombs tucked between the fruit.
  crowd() {
    const r = this.random,
      room = LIMIT - this.fruits.length;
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
    const count = Math.min(LIMIT - this.fruits.length, this.trailer ? 4 + Math.floor(r()*2) : this.frenzy > 0 ? 5 : 1 + Math.floor(r() * max));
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
                : 'fruit';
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
      };
      this.fruits.push(f);
      this.event('spawn', f);
    }
    this.waveIn = this.frenzy > 0 ? 0.45 : Math.max(0.68, 1.65 - this.elapsed * 0.011) + r() * 0.4;
  }
  spawnBoss() {
    const def = this.catalog.find(f => /melon/i.test(f.id)) || this.melon || this.catalog[0];
    const boss = {id: ++this.serial, kind:'boss', def, radius:Math.min(1.65,this.width*.28),
      x:0, y:-7, vx:0, vy:2.1, angle:0, spin:.15, hits:0, age:0};
    this.fruits.push(boss);
    this.event('spawn',boss);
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
    this.waveIn -= dt;
    if(this.mode==='arcade' && this.elapsed>=this.nextBoss && this.fruits.length<LIMIT){
      this.spawnBoss();
      this.nextBoss=(Math.floor(this.elapsed/this.bossInterval)+1)*this.bossInterval;
    }
    // The trailer clears the air before each scheduled crowd so the whole cluster fits.
    const hold = this.trailer && !this.crowdQueued && this.elapsed > this.nextStop - 2.6;
    if (this.waveIn <= 0 && !hold) this.wave();
    for (let i = this.fruits.length - 1; i >= 0; i--) {
      const f = this.fruits[i];
      if(f.kind==='boss'){
        f.age+=dt;
        f.x=Math.sin(f.age*.63)*Math.min(this.width*.1,1.2);
        f.y=Math.min(.55,-7+f.age*2.1)+.19*Math.sin(f.age*1.5)+Math.max(0,f.age-11)*1.85;
        f.angle+=f.spin*dt;
        if(f.y>7){this.fruits.splice(i,1);this.event('remove',f)}
        continue;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.vy -= 8.9 * dt;
      f.angle += f.spin * dt;
      if (f.y >= -6.1 || f.vy >= 0) continue;
      this.fruits.splice(i, 1);
      this.event('remove', f);
      // Crowded waves are optional risk: letting them fall costs no life.
      if (this.mode === 'classic' && f.kind !== 'bomb' && !f.crowd) {
        this.lives--;
        this.event('miss', f);
        if (!this.lives) {
          this.finish('Three fruits missed');
          break;
        }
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
      this.event('swing', { playerId });
    }
    Object.assign(stroke, { last: time, ux, uy });
    const hits = [];
    for (const f of this.fruits) {
      const t = Math.max(
        0,
        Math.min(1, ((f.x - from.x) * dx + (f.y - from.y) * dy) / (length * length))
      );
      if (Math.hypot(f.x - from.x - t * dx, f.y - from.y - t * dy) <= f.radius) hits.push({ f, t });
    }
    hits.sort((a, b) => a.t - b.t);
    for (const { f } of hits) {
      if(f.kind==='boss'){
        if(stroke.bossId===f.id)continue;
        stroke.bossId=f.id;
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
      this.fruits.splice(this.fruits.indexOf(f), 1);
      if (f.kind === 'bomb') {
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
      if (f.kind === 'frozen') this.freeze = 3;
      if (f.kind === 'golden') {
        this.frenzy = 5;
        this.waveIn = 0.01;
      }
      ++stroke.count;
      this.fill(playerId, STOP.fill);
      this.bestCombos[playerId]=Math.max(this.bestCombos[playerId],stroke.count);
      this.event('slice', { f, playerId, ux, uy, critical, count:stroke.count });
      if (stroke.count >= 3) {
        const bonus = stroke.count === 3 ? 3 : 1;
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
export class Aim {
  constructor() {
    this.origin = null;
    this.sample = null;
    this.x = this.y = this.tx = this.ty = 0.5;
  }
  center() {
    this.origin = this.sample;
    this.x = this.y = this.tx = this.ty = 0.5;
  }
  settle() {
    this.x = this.tx;
    this.y = this.ty;
  }
  read(sample) {
    this.sample = sample;
    if (!this.origin) this.center();
    const delta = (a, b) => ((a - b + 540) % 360) - 180;
    const bound = (v) => Math.max(0.012, Math.min(0.988, v));
    this.tx = bound(0.5 - delta(sample.alpha, this.origin.alpha) / 64);
    this.ty = bound(0.5 - delta(sample.beta, this.origin.beta) / 52);
  }
  step(dt) {
    const k = 1 - Math.exp(-24 * dt);
    this.x += (this.tx - this.x) * k;
    this.y += (this.ty - this.y) * k;
  }
}
