// World units are independent of the display. The visible playfield is ten units tall.
export const MODES = { arcade: 'Arcade', classic: 'Classic', duel: 'Duel' };
export const LIMIT = 10;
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
    this.over = false;
  }
  wave() {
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
    this.elapsed += seconds;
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
    if (this.waveIn <= 0) this.wave();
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
      if (this.mode === 'classic' && f.kind !== 'bomb') {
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
      stroke = { count: 0, last: time, ux, uy };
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
      this.fruits.splice(this.fruits.indexOf(f), 1);
      if (f.kind === 'bomb') {
        this.scores[playerId] = Math.max(0, this.scores[playerId] - 10);
        this.event('bomb', { f, playerId });
        this.lift(playerId);
        if (this.mode === 'classic') {
          this.finish('Bomb hit');
          break;
        }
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
      this.bestCombos[playerId]=Math.max(this.bestCombos[playerId],stroke.count);
      this.event('slice', { f, playerId, ux, uy, critical, count:stroke.count });
      if (stroke.count >= 3) {
        const bonus = stroke.count === 3 ? 3 : 1;
        this.scores[playerId] += bonus;
        this.slow = Math.max(this.slow, 0.32);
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
