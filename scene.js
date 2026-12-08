import * as T from 'three';
import {Lens, cracks, watermelonChunk} from './juice.js';
import { BladePath, TRAIL_LIFE, drawRibbon } from './blade.js';
import { dress } from './models.js';
import {look,accents} from './looks.js';
import {POWERS,DOUBLE_OFFSET} from './powers.js';

const WIDTH = 10,
  TAU = Math.PI * 2;
const glowColor = { golden: '#ffcf4a', frozen: '#83deff',...Object.fromEntries(Object.entries(POWERS).map(([k,v])=>[k,v.color])) };
// Colour of all juice while time is stopped, matching the grey-blue world.
const FROST = '#9fb8d6';
export const juice = (f) => (f.kind === 'golden' || f.kind === 'frozen' ? glowColor[f.kind] : f.def.juice);
// Orientation of a flying half: roll about the cut normal, tilt the cut face toward the camera,
// then align local +X with the separation direction. Chunks without a cut keep a free tumble.
export function pieceRotation(obj, s) {
  if (s.base === undefined) {
    obj.rotation.order = 'XYZ';
    obj.rotation.set(0.8 + s.angle * 0.54, s.angle, s.angle * 0.8);
    return;
  }
  const age = s.age || 0;
  obj.rotation.order = 'ZYX';
  obj.rotation.set(s.roll + age * s.rollSpin, s.sign * Math.min(1.05, age * 2.6), s.base + s.angle * 0.35);
}
// A time-stop cut, in world units: the chord of the fruit along the slash, offset along its normal.
export function markLine(x, y, r, m) {
  const cx = x - m.uy * m.offset * r,
    cy = y + m.ux * m.offset * r,
    half = r * Math.sqrt(1 - m.offset * m.offset) * 1.12;
  return [cx - m.ux * half, cy - m.uy * half, cx + m.ux * half, cy + m.uy * half];
}
// Glowing line drawn over a frozen fruit; `pulse` (0..1) breathes the glow.
export function strokeMark(c, x1, y1, x2, y2, width, pulse) {
  c.save();
  c.lineCap = 'round';
  c.globalCompositeOperation = 'lighter';
  for (const [color, w, a] of [['#5fd8ff', 5.5, 0.32 + 0.2 * pulse], ['#bdf3ff', 2.4, 0.85], ['#ffffff', 1, 1]]) {
    c.globalAlpha = a;
    c.strokeStyle = color;
    c.lineWidth = w * width;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
  }
  c.restore();
}
const ring = (count) => Array.from({ length: count }, () => ({ life: 0 }));
// Reflections for the models: a dark wooden room lit by the wall's paper lantern (up and to the right,
// in front of the wall, so faces turned toward the player catch it), an overhead glow and a cool window
// on the left. Prefiltered once into a small PMREM texture.
function lanternRoom(renderer) {
  const room = new T.Scene(),
    pm = new T.PMREMGenerator(renderer);
  room.background = new T.Color('#0c0806');
  const panels = [
    ['#ffad62', 7, 2.4, 3.2, [5, 3, 7]],
    ['#ffe9cf', 2.2, 7, 1.4, [-1, 8, 4]],
    ['#6db3d6', 1.3, 3, 5, [-8, 1, -1]],
    ['#4a2c18', 0.9, 30, 30, [0, -9, 0]],
  ];
  for (const [color, power, w, h, at] of panels) {
    const m = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide })
    );
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    room.add(m);
  }
  const env = pm.fromScene(room, 0.03).texture;
  pm.dispose();
  room.traverse((m) => {
    m.geometry?.dispose();
    m.material?.dispose();
  });
  return env;
}
// Shades a juice colour toward black (k < 0) or white (k > 0).
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16),
    to = k < 0 ? 0 : 255,
    a = Math.abs(k);
  const ch = (v) => Math.round(v + (to - v) * a).toString(16).padStart(2, '0');
  return '#' + ch(n >> 16) + ch((n >> 8) & 255) + ch(n & 255);
}
const droplets = new Map();
// A drop of juice: a translucent bead with a darker edge, light refracted into its lower half and a
// small sharp highlight up-left (where the lantern and key light sit). Drawn stretched along its
// velocity, with normal (not additive) blending, so it reads as liquid rather than a glowing dot.
const DROP = 64;
function droplet(color) {
  if (droplets.has(color)) return droplets.get(color);
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = DROP;
  const c = sprite.getContext('2d'),
    h = DROP / 2,
    r = h * 0.9;
  const body = c.createRadialGradient(h - r * 0.2, h - r * 0.25, r * 0.1, h, h, r);
  body.addColorStop(0, shade(color, 0.18) + 'e6');
  body.addColorStop(0.55, color + 'e0');
  body.addColorStop(0.86, shade(color, -0.35) + 'f0');
  body.addColorStop(1, shade(color, -0.55) + 'f5');
  c.fillStyle = body;
  c.beginPath();
  c.arc(h, h, r, 0, TAU);
  c.fill();
  const caustic = c.createRadialGradient(h + r * 0.25, h + r * 0.4, 0, h + r * 0.25, h + r * 0.4, r * 0.55);
  caustic.addColorStop(0, shade(color, 0.55) + 'b0');
  caustic.addColorStop(1, shade(color, 0.55) + '00');
  c.fillStyle = caustic;
  c.fill();
  c.fillStyle = '#ffffffee';
  c.beginPath();
  c.ellipse(h - r * 0.36, h - r * 0.4, r * 0.24, r * 0.14, -0.7, 0, TAU);
  c.fill();
  c.fillStyle = '#ffffffaa';
  c.beginPath();
  c.arc(h + r * 0.3, h + r * 0.5, r * 0.07, 0, TAU);
  c.fill();
  droplets.set(color, sprite);
  return sprite;
}
function canvas(parent) {
  const c = document.createElement('canvas');
  Object.assign(c.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    pointerEvents: 'none',
  });
  parent.append(c);
  return c;
}
// The game falls back to flat 2D drawing; say why, so the player can switch browsers.
function noWebGL() {
  const note = document.createElement('p');
  note.setAttribute('role', 'alert');
  note.textContent = "Your browser can't run 3D. Try Chrome.";
  Object.assign(note.style, {
    position: 'fixed',
    left: '50%',
    bottom: '16px',
    transform: 'translateX(-50%)',
    zIndex: 1000,
    margin: '0',
    padding: '8px 14px',
    borderRadius: '8px',
    background: '#071019eb',
    color: '#fff',
    font: '600 15px system-ui, sans-serif',
    pointerEvents: 'none',
  });
  document.body.append(note);
}
export class Dojo {
  constructor(hero, stage, fx, models) {
    this.hero = hero;
    this.stage = stage;
    this.fx = fx;
    this.models = models;
    this.ctx = fx.getContext('2d');
    this.wall = canvas(stage);
    this.wallCtx = this.wall.getContext('2d');
    this.objects = new Map();
    this.pool = new Map();
    this.halves = ring(40);
    this.chunk=watermelonChunk();
    this.lens=new Lens();
    this.panX=this.panY=0;
    this.drops = ring(260);
    this.stains = ring(28);
    this.trails = new Map();
    this.halfIndex = this.dropIndex = this.stainIndex = 0;
    this.time = 0;
    this.worldTime = 0;
    // The wall (stains, drips, dust) changes slowly: it is redrawn at 30 Hz, or at once when dirty.
    this.wallClock = 0;
    this.wallDirty = true;
    this.frozen = false;
    this.shake = 0;
    this.tipVec = new T.Vector3();
    try {
      this.renderer = new T.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      this.renderer = null;
      noWebGL();
    }
    if (this.renderer) {
      const r = this.renderer;
      r.setClearColor(0, 0);
      r.toneMapping = T.ACESFilmicToneMapping;
      r.toneMappingExposure = 1.28;
      r.shadowMap.enabled = true;
      r.shadowMap.type = T.PCFSoftShadowMap;
      this.scene = new T.Scene();
      this.camera = new T.OrthographicCamera(-8, 8, 5, -5, 0.1, 60);
      this.camera.position.z = 16;
      this.env = lanternRoom(r);
      this.scene.add(new T.HemisphereLight(0xcff5ff, 0x80625a, 2));
      const key = new T.DirectionalLight(0xffdcac, 3.2);
      key.position.set(4, 6, 8);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      Object.assign(key.shadow.camera, { left: -12, right: 12, top: 7, bottom: -7 });
      key.shadow.normalBias = 0.03;
      key.shadow.bias = -0.0002;
      this.scene.add(key);
      const rim = new T.DirectionalLight(0x63fff4, 2);
      rim.position.set(-6, 2, 4);
      this.scene.add(rim);
      this.lights={key,rim};
      const shadow = new T.Mesh(new T.PlaneGeometry(60, 24), new T.ShadowMaterial({ opacity: 0.24 }));
      shadow.position.z = -1.2;
      shadow.receiveShadow = true;
      this.scene.add(shadow);
      this.shadow = shadow;
      this.heroBlade = new T.Group();
      this.scene.add(this.heroBlade);
      this.renderer.domElement.style.position = 'absolute';
      this.renderer.domElement.style.inset = '0';
      this.setModels(models);
    }
    this.lobby();
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(hero);
    this.observer.observe(stage);
  }
  setLooks(profile){
    this.trailLook=look(profile.trail);this.theme=profile.theme;
    this.stage.dataset.theme=profile.theme;
    this.stage.style.backgroundImage="url('./media/"+look(profile.theme).image+".webp')";
    const [key,rim]={night:[0xffdcac,0x63fff4],cherry:[0xffe1d9,0xff8ab7],snow:[0xe4f4ff,0x83baff],neon:[0xffa4db,0x44f9ff]}[profile.theme];
    this.lights?.key.color.setHex(key);this.lights?.rim.color.setHex(rim);
    this.wallDirty=true;
  }
  fuseTip(obj, f) {
    const t = this.models.bombTip || { x: 0, y: 1.4, z: 0 };
    if (!obj) {
      const c = Math.cos(f.angle), s = Math.sin(f.angle);
      return { x: f.x + (t.x * c - t.y * s) * f.radius, y: f.y + (t.x * s + t.y * c) * f.radius };
    }
    obj.updateMatrixWorld();
    return this.tipVec.set(t.x, t.y, t.z).applyMatrix4(obj.matrixWorld);
  }
  setModels(models) {
    this.models = models;
    if (!this.renderer) return;
    const r = this.renderer,
      materials = dress(models, { envMap: this.env, anisotropy: Math.min(8, r.capabilities.getMaxAnisotropy()) });
    this.heroBlade.clear();
    this.heroBlade.add(models.katana.clone(true));
    // Compile every program and upload every texture now, in the lobby, so the first fruit, cut or
    // bomb of a round never stalls a frame.
    const warm = new T.Group();
    for (const f of models.fruits) warm.add(f.whole.clone(), f.halfA.clone(), f.halfB.clone());
    warm.add(models.bomb.clone(), this.chunk);
    try {
      r.compile(warm, this.camera, this.scene);
      for (const m of materials)
        for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'clearcoatMap', 'clearcoatNormalMap'])
          if (m[slot]) r.initTexture(m[slot]);
    } catch {}
    warm.remove(this.chunk);
  }
  lobby() {
    this.clear();
    this.playing = false;
    if (this.renderer) {
      this.hero.append(this.renderer.domElement);
      this.heroBlade.visible = true;
      this.shadow.visible = false;
    }
    this.resize();
  }
  play() {
    this.clear();
    this.playing = true;
    if (this.renderer) {
      this.stage.append(this.renderer.domElement);
      this.heroBlade.visible = false;
      this.shadow.visible = true;
    }
    this.resize();
  }
  resize() {
    const host = this.playing ? this.stage : this.hero;
    this.w = Math.max(1, host.clientWidth);
    this.h = Math.max(1, host.clientHeight);
    this.width = (WIDTH * this.w) / this.h;
    this.ppu = this.h / WIDTH;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
    this.dpr = dpr;
    if (this.renderer) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(this.w, this.h, false);
      this.camera.left = -this.width / 2;
      this.camera.right = this.width / 2;
      this.camera.updateProjectionMatrix();
    }
    this.wallDirty = true;
    if (this.playing)
      for (const c of [this.fx, this.wall]) {
        c.width = Math.round(this.w * dpr);
        c.height = Math.round(this.h * dpr);
        c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
      }
  }
  take(template) {
    if (!this.renderer) return null;
    const stash = this.pool.get(template);
    const obj = stash?.pop() || new T.Group().add(template.clone(true));
    this.scene.add(obj);
    return obj;
  }
  put(template, obj) {
    if (!obj) return;
    obj.removeFromParent();
    if (!this.pool.has(template)) this.pool.set(template, []);
    this.pool.get(template).push(obj);
  }
  spawn(f) {
    let template = f.kind === 'bomb' ? this.models.bomb : f.def.whole;
    if(f.boss==='orange' && this.renderer){
      this.goldModels??=new WeakMap();
      if(!this.goldModels.has(template)){
        const gold=template.clone(true);
        gold.traverse(obj=>{if(obj.isMesh){
          const tint=m=>{const v=m.clone();v.color?.setHex(0xffcd42);v.emissive?.setHex(0x624711);if('metalness' in v)v.metalness=.48;return v};
          obj.material=Array.isArray(obj.material)?obj.material.map(tint):tint(obj.material);
        }});
        this.goldModels.set(template,gold);
      }
      template=this.goldModels.get(template);
    }
    const obj = this.take(template);
    this.objects.set(f.id, { template, obj, f });
  }
  remove(f) {
    const entry = this.objects.get(f.id);
    if (entry) {
      this.put(entry.template, entry.obj);
      this.objects.delete(f.id);
    }
  }
  // (ux, uy) is the slash direction. The cut plane contains it, so the halves separate along the
  // normal n = (-uy, ux). Half models are cut on local x = 0 (A = -X side, cut face +X; B = +X side,
  // cut face -X), so local +X is aligned with n and each cut face turns toward the camera as it flies.
  split(f, ux, uy) {
    this.remove(f);
    const nx = -uy,
      ny = ux,
      base = Math.atan2(ny, nx),
      roll = Math.random() * TAU;
    for (const [i, template] of [f.def.halfA, f.def.halfB].entries()) {
      const s = this.halves[this.halfIndex++ % this.halves.length],
        sign = i ? 1 : -1;
      this.put(s.template, s.obj);
      Object.assign(s, {
        key:'piece'+this.halfIndex,z:.15,vz:0,
        life: 1.7,
        age: 0,
        template,
        obj: this.take(template),
        x: f.x + nx * sign * 0.12 * f.radius,
        y: f.y + ny * sign * 0.12 * f.radius,
        vx: f.vx * 0.6 + nx * sign * 2.6 + ux * 0.6,
        vy: f.vy * 0.28 + 1 + ny * sign * 2.6 + uy * 0.6,
        angle: 0,
        spin: sign * (1.2 + Math.random() * 1.6),
        base,
        roll,
        rollSpin: (Math.random() - 0.5) * 2,
        r: f.radius,
        color: juice(f),
        sign,
      });
    }
    this.burst(f, juice(f), 24);
    this.stain(f);
    this.shake = 0.045;
  }
  stain(f){
    this.wallDirty = true;
    const stain = this.stains[this.stainIndex++ % this.stains.length];
    Object.assign(stain, {
      life: 6.5,
      x: f.x,
      y: f.y,
      r: f.radius,
      color: juice(f),
      angle: Math.random() * TAU,
    });
  }
  shatter(f){
    if(f.boss && f.boss!=='watermelon'){
      this.split(f,1,0);this.burst(f,juice(f),125);this.lens.splash(juice(f),25);this.shake=.25;return;
    }
    this.remove(f);
    for(let i=0;i<18;i++){
      const a=i*2.39996, speed=1.7+Math.random()*3.6;
      const s=this.halves[this.halfIndex++%this.halves.length];this.put(s.template,s.obj);
      Object.assign(s,{key:'piece'+this.halfIndex,life:2.5,base:undefined,age:0,template:this.chunk,obj:this.take(this.chunk),
        x:f.x+Math.cos(a)*f.radius*.42,y:f.y+Math.sin(a)*f.radius*.42,z:Math.sin(i)*.35,
        vx:Math.cos(a)*speed,vy:1.9+Math.sin(a)*speed,vz:(Math.random()-.38)*3,
        angle:a,spin:(Math.random()-.5)*8,r:f.radius*(.58+Math.random()*.36),color:juice(f)});
    }
    this.burst(f,juice(f),155);this.stain(f);this.lens.splash(juice(f),25);this.shake=.25;
  }
  burst(f, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU,
        speed = 1.2 + Math.random() * 6;
      Object.assign(this.drops[this.dropIndex++ % this.drops.length], {
        key:this.dropIndex,
        x: f.x,
        y: f.y,
        life: 0.35 + Math.random() * 0.46,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed + 1.6,
        r: 0.018 + Math.random() * 0.065,
        sprite: droplet(color),
      });
    }
  }
  clear() {
    for (const { f } of this.objects.values()) this.remove(f);
    for (const s of this.halves) {
      this.put(s.template, s.obj);
      s.obj = null;
      s.life = 0;
    }
    for (const s of [...this.drops, ...this.stains]) s.life = 0;
    this.trails.clear();
    this.ripple=null;
    this.lens.clear();
    this.panX=this.panY=0;
    if(this.camera){this.camera.position.set(0,0,16);this.camera.lookAt(0,0,0);this.camera.zoom=1;this.camera.updateProjectionMatrix()}
    this.shake = 0;
    this.frozen = false;
    this.wallDirty = true;
    this.stage.style.transform = '';
  }
  // Moves a blade. Active points extend its smoothed path and return the [from, to] pieces to cut,
  // which are exactly what is drawn. Inactive points only move the cursor and end the stroke.
  point(id, p, color, active = true, t = performance.now() / 1000) {
    let b = this.trails.get(id);
    if (!b) {
      b = { path: new BladePath(), x: p.x, y: p.y, color, tip: null };
      this.trails.set(id, b);
    }
    b.color = color;
    b.x = p.x;
    b.y = p.y;
    b.seen = this.time;
    if (!active) {
      b.path.break();
      return [];
    }
    return b.path.add(p.x, p.y, t);
  }
  // Where the finger is predicted to be next: drawn as the blade tip, never cut.
  predict(id, p, t) {
    const b = this.trails.get(id),
      head = b?.path.head;
    if (!b || !p || !head) {
      if (b) b.tip = null;
      return;
    }
    // Never let a prediction run far ahead of the real finger.
    const dx = p.x - head.x,
      dy = p.y - head.y,
      k = Math.min(1, 0.35 / (Math.hypot(dx, dy) || 1));
    b.tip = { x: head.x + dx * k, y: head.y + dy * k, t };
  }
  lift(id) {
    const b = this.trails.get(id);
    if (b) {
      b.seen = -10;
      b.tip = null;
      b.path.break();
    }
  }
  coords(p) {
    return { x: (p.x - 0.5) * this.width, y: (0.5 - p.y) * WIDTH };
  }
  px(x) {
    return this.w / 2 + (x-this.panX) * this.ppu;
  }
  py(y) {
    return this.h / 2 - (y-this.panY) * this.ppu;
  }
  stainsAndDust(dt) {
    const c = this.wallCtx;
    c.clearRect(0, 0, this.w, this.h);
    for (const s of this.stains) {
      if (s.life <= 0) continue;
      s.life -= dt;
      c.save();
      c.translate(this.px(s.x), this.py(s.y));
      c.rotate(s.angle);
      c.scale(s.r * this.ppu, s.r * this.ppu);
      c.fillStyle = s.color;
      c.globalAlpha = Math.min(0.4, s.life * 0.18);
      c.beginPath();
      for (let i = 0; i < 22; i++) {
        const a = (i * TAU) / 22,
          r = i % 3 === 0 ? 1.25 : 0.63 + 0.17 * Math.sin(i * 39);
        c.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.68);
      }
      c.closePath();
      c.fill();
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.arc(Math.sin(i * 9) * 1.4, Math.cos(i * 13) * 0.98, 0.045 + i * 0.011, 0, TAU);
        c.fill();
      }
      c.restore();
      const age=6.5-s.life;
      c.save();c.strokeStyle=s.color;c.fillStyle=s.color;c.lineCap='round';c.globalAlpha=Math.min(.56,Math.max(0,s.life*.22));
      for(let i=0;i<3;i++){
        const x=this.px(s.x+(i-1)*s.r*.43), y=this.py(s.y)+s.r*this.ppu*.16;
        const len=Math.min(1.6,Math.max(0,age-.18*i)*(.23+.08*Math.sin(s.angle+i)))*this.ppu;
        c.lineWidth=Math.max(1,s.r*this.ppu*.045);c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+2,y+len*.6,x+1,y+len);c.stroke();
        c.beginPath();c.arc(x+1,y+len,c.lineWidth*.86,0,TAU);c.fill();
      }
      c.restore();
    }
    for (let i = 0; i < 38; i++) {
      const t = this.worldTime,
        x = (i * 197.33 + t * (3 + (i % 5))) % this.w,
        y = (i * 133.7 + 12 * Math.sin(t * 0.45 + i) + (this.theme==='night'?0:t*(this.theme==='neon'?72:16))) % this.h;
      if(this.theme==='cherry'||this.theme==='snow'){
        c.fillStyle=this.theme==='cherry'?'#ffb5ce99':'#eaf9ff99';c.beginPath();
        c.ellipse(x,y,this.theme==='cherry'?3:1.7,1.4,t*.6+i,0,TAU);c.fill();continue;
      }
      if(this.theme==='neon'){c.fillStyle=i%2?'#fe8ce663':'#8dfff64d';c.fillRect(x,y,1,8);continue}
      c.fillStyle = 'rgba(255,214,153,' + (0.18 + 0.13 * Math.sin(i + t)) + ')';
      c.fillRect(x, y, 1.7, 1.7);
    }
  }
  ball2d(c, x, y, r, color, half = false) {
    const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, 0, x, y, r);
    g.addColorStop(0, '#fff5da');
    g.addColorStop(0.22, color);
    g.addColorStop(1, '#34262d');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, half ? Math.PI : 0, TAU);
    c.fill();
  }
  render(wallDt, dt, animate = true) {
    this.time += wallDt;
    if (!this.playing) {
      if (this.renderer) {
        const h = this.heroBlade;
        h.scale.setScalar(Math.min(3.55, this.width * 0.18));
        h.position.set(this.width * 0.23, -0.95, 0);
        h.rotation.set(
          -0.24 + 0.24 * Math.sin(this.time * 0.55),
          0.2 * Math.sin(this.time * 0.38),
          0.32
        );
        this.renderer.render(this.scene, this.camera);
      }
      return;
    }
    const c = this.ctx,
      p = this.ppu,
      flow = animate && !this.frozen ? wallDt : 0;
    this.worldTime += flow;
    c.clearRect(0, 0, this.w, this.h);
    this.wallClock += flow;
    if (this.wallDirty || this.wallClock >= 1 / 30) {
      this.stainsAndDust(this.wallClock);
      this.wallClock = 0;
      this.wallDirty = false;
    }
    const shake = this.shake * Math.sin(this.time * 180) * p;
    this.stage.style.transform =
      Math.abs(shake) > 0.2 ? 'translate(' + shake + 'px,' + -shake * 0.5 + 'px)' : '';
    this.shake = Math.max(0, this.shake - wallDt * 0.54);
    for (const { obj, f } of this.objects.values()) {
      if (obj) {
        obj.position.set(f.x, f.y, 0);
        obj.scale.setScalar(f.radius);
        if(f.boss==='pineapple')obj.rotation.set(0,f.angle,Math.sin(f.angle)*.18,'ZYX');
        else obj.rotation.set(.22,f.angle*.8,f.angle,'XYZ');
      }
      const x = this.px(f.x),
        y = this.py(f.y),
        r = f.radius * p;
      if (!obj) this.ball2d(c, x, y, r, f.kind === 'bomb' ? '#354254' : juice(f));
      if(f.boss==='watermelon')cracks(c,x,y,r,f.hits,f.angle);
      // A fruit lit by Fire Slash pulses before it pops. The bosses carry no outline: the models
      // read on their own (the pineapple's crown is its leaves).
      if(f.ember){
        c.save();c.strokeStyle='#ff792d';c.lineWidth=2.4;c.beginPath();
        c.arc(x,y,r*(1.08+.05*Math.sin(this.time*14)),0,TAU);
        c.stroke();c.restore();
      }
      if (glowColor[f.kind]) {
        c.save();
        c.strokeStyle = glowColor[f.kind];
        c.lineWidth = 2;
        c.shadowColor = c.strokeStyle;
        c.shadowBlur = 12;
        c.beginPath();
        c.arc(x, y, r * 1.15, 0, TAU);
        c.stroke();
        c.restore();
        c.fillStyle = glowColor[f.kind];
        c.font = 'bold 10px monospace';
        c.textAlign = 'center';
        c.fillText(POWERS[f.kind]?POWERS[f.kind].icon+' '+POWERS[f.kind].name:f.kind.toUpperCase(), x, y - r * 1.4);
      }
      if (f.kind === 'bomb') {
        const tip = this.fuseTip(obj, f),
          sparkX = this.px(tip.x),
          sparkY = this.py(tip.y);
        c.strokeStyle = '#ffbc51';
        c.lineWidth = 2;
        c.beginPath();
        for (let i = 0; i < 7; i++) {
          const a = (i * TAU) / 7 + this.worldTime * 12;
          c.moveTo(sparkX, sparkY);
          c.lineTo(sparkX + Math.cos(a) * r * 0.38, sparkY + Math.sin(a) * r * 0.38);
        }
        c.stroke();
      }
      if (f.marked) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 9 + f.id);
        for (const m of f.marks) {
          const [x1, y1, x2, y2] = markLine(f.x, f.y, f.radius, m);
          strokeMark(c, this.px(x1), this.py(y1), this.px(x2), this.py(y2), Math.max(1, p * 0.022), pulse);
        }
      }
    }
    for (const s of this.halves) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.age = (s.age || 0) + dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.vy -= 8.9 * dt;
      s.angle += s.spin * dt;
      if (s.life <= 0) {
        this.put(s.template, s.obj);
        s.obj = null;
        continue;
      }
      if (s.obj) {
        s.obj.position.set(s.x, s.y, s.z);
        s.obj.scale.setScalar(s.r);
        pieceRotation(s.obj, s);
      } else {
        c.save();
        c.translate(this.px(s.x), this.py(s.y));
        c.rotate(s.angle);
        this.ball2d(c, 0, 0, s.r * p, s.color, true);
        c.restore();
      }
    }
    if (this.renderer) this.renderer.render(this.scene, this.camera);
    c.save();
    const frost = droplet(FROST),
      k = this.dpr || 1;
    for (const d of this.drops) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy -= 7 * dt;
      const x = this.px(d.x),
        y = this.py(d.y),
        r = d.r * p * 1.15,
        speed = Math.hypot(d.vx, d.vy) || 1,
        cos = d.vx / speed,
        sin = -d.vy / speed,
        // Fast drops stretch along their flight and thin out; slow ones are round beads.
        long = this.frozen ? 1 : 1 + Math.min(0.85, speed * 0.075),
        thin = 1 / Math.sqrt(long);
      c.globalAlpha = Math.min(1, Math.max(0, d.life * 3));
      c.setTransform(k * cos * long, k * sin * long, -k * sin * thin, k * cos * thin, k * x, k * y);
      c.drawImage(this.frozen ? frost : d.sprite, -r, -r, r * 2, r * 2);
    }
    c.restore();
    const now = performance.now() / 1000,
      project = (x, y) => [this.px(x), this.py(y)],
      width = Math.max(2, p * 0.05);
    if(this.ripple?.life>0){
      const q=this.ripple;q.life-=wallDt;c.save();c.globalAlpha=Math.max(0,q.life/.38);c.strokeStyle='#a6edff';c.lineWidth=3;c.beginPath();
      c.arc(this.px(q.x),this.py(q.y),p*(.6+(.38-q.life)*3),0,TAU);c.stroke();c.restore();
    }
    for (const [id,b] of this.trails) {
      b.path.prune(now);
      const tip = b.tip && now - b.tip.t < 0.05 ? { x: b.tip.x, y: b.tip.y, t: now } : null;
      const color=this.trailLook?.id!=='steel'&&this.trailLook&&Object.keys(this.powers||{}).length===1?this.trailLook.color:b.color;
      const paint=projection=>{
        drawRibbon(c,b.path.drawn,now,projection,width,color,TRAIL_LIFE,tip);
        if(this.trailLook)accents(c,this.trailLook.id,b.path.drawn,projection,width,now);
      };
      paint(project);
      if(this.powers?.[id]?.double>0)paint((x,y)=>project(x,y+DOUBLE_OFFSET));
      if (this.time - b.seen < 0.3) {
        const x = this.px(b.x),
          y = this.py(b.y);
        c.strokeStyle = b.color;
        c.lineWidth = 1.8;
        c.beginPath();
        c.arc(x, y, 7, 0, TAU);
        c.stroke();
        c.fillStyle = 'white';
        c.fillRect(x - 1, y - 1, 2, 2);
      }
    }
    this.lens.draw(c,this.w,this.h,flow,this.frozen?FROST:null);
  }
}
