// Test-only local signaling. The browser runs the shipped PeerJS, controller and game modules.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const express = require('express');
const { ExpressPeerServer } = require('peer');
const { chromium } = require('playwright-core');

async function main() {
  const root = path.resolve(__dirname, '..');
  const app = express(),
    server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port,
    base = 'http://127.0.0.1:' + port;
  app.use('/signal', ExpressPeerServer(server, { path: '/' }));
  app.get('/vendor/test-peer.js', (_, res) => res.sendFile(path.join(root, 'vendor/peerjs-1.5.5.js')));
  app.get('/vendor/peerjs-1.5.5.js', (_, res) =>
    res
      .type('js')
      .send(
        "import Base from './test-peer.js'; export class Peer extends Base { constructor(id){super(id||undefined,{host:'127.0.0.1',port:" +
          port +
          ",path:'/signal',secure:false,config:{iceServers:[]}})} } export default Peer;"
      )
  );
  let manifestReady = false;
  let realModels=false;
  app.get('/assets/manifest.json', (_, res,next) => {
    if(realModels)return next();
    if (!manifestReady) return res.sendStatus(404);
    const model = 'fixture.gltf';
    res.json({
      fruits: [
        { id: 'fixture', whole: model, halfA: model, halfB: model, juice: '#ff8844', radius: 0.5 },
      ],
      katana: model,
      bomb: model,
    });
  });
  app.get('/assets/fixture.gltf', (_, res) => {
    const bytes = Buffer.from(new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
    res.json({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      buffers: [
        { byteLength: 36, uri: 'data:application/octet-stream;base64,' + bytes.toString('base64') },
      ],
      bufferViews: [{ buffer: 0, byteLength: 36 }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, 0, 0], max: [1, 1, 0] },
      ],
    });
  });
  app.use(express.static(root, { dotfiles: 'deny' }));
  const gpuArgs = process.env.SLICE_HARDWARE
    ? []
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = await chromium.launch({
    channel: process.env.SLICE_BROWSER || 'chrome',
    headless: true,
    args: [...gpuArgs, '--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });
  try {
    const errors = [],
      ctx = await browser.newContext({ viewport: { width: 1365, height: 850 } });
    const host = await ctx.newPage();
    host.on('pageerror', (e) => errors.push(String(e)));
    await host.route('**/assets/audio/hajime.mp3',route=>route.fulfill({status:404,body:''}));
    await host.addInitScript(()=>{
      if(window.speechSynthesis)Object.defineProperty(speechSynthesis,'speak',{value:u=>{window.spokenLanguage=u.lang}});
    });
    await host.goto(base);
    await host.waitForSelector('.cinematic #skip-film',{timeout:10000});
    await host.waitForFunction(()=>!document.documentElement.classList.contains('opening'));
    await host.waitForFunction(
      () => document.querySelector('#pair-state').textContent === 'Waiting for players',
      {},
      { timeout: 20000 }
    );
    // Instrument the normal round update for deterministic target placement and observation.
    await host.evaluate(async () => {
      const { Round } = await import('./round.js'),
        update = Round.prototype.update;
      Round.prototype.update = function (dt) {
        window.testRound = this;
        const v = update.call(this, dt);
        if (window.holdTarget)
          for (const f of this.fruits) {
            f.x = 0;
            f.y = 0;
            f.vx = f.vy = 0;
          }
        return v;
      };
      const { Dojo } = await import('./scene.js'),
        set = Dojo.prototype.setModels;
      Dojo.prototype.setModels = function (m) {
        window.modelId = m.fruits[0].id;
        return set.call(this, m);
      };
    });
    await host.screenshot({ path: path.join(os.tmpdir(), 'slice-lobby.png') });
    await host.locator('#looks').click();
    assert.ok(await host.getByRole('button',{name:/Secret trail/}).isDisabled());
    await host.getByRole('button',{name:'Done',exact:true}).click();
    await host.locator('#help').click();
    assert.equal(await host.locator('dialog h2').innerText(), 'How to play');
    await host.getByText('Got it', { exact: true }).click();
    await host.locator('[data-mode=duel]').click();
    await host.locator('#start').click();
    assert.equal(await host.locator('dialog h2').innerText(), 'Connect two phones');
    await host.getByText('Back to lobby', { exact: true }).click();
    await host.locator('[data-mode=arcade]').click();
    await host.locator('#local-play').click();
    await host.waitForFunction(()=>document.querySelector('#callout').textContent==='HAJIME!');
    await host.waitForFunction(()=>window.spokenLanguage==='ja-JP');
    await host.waitForFunction(() => window.testRound?.fruits.length > 0);
    // Target a naturally launched fruit near its apex using an actual mouse drag. On a slow software
    // renderer the fruit can drift between reading its position and the drag, so retry a few launches.
    for (let attempt = 0; attempt < 6; attempt++) {
      await host.waitForFunction(() =>
        window.testRound.fruits.some((f) => f.y > -0.9 && Math.abs(f.vy) < 4.5)
      , {}, { timeout: 30000 });
      const pos = await host.evaluate(() => {
        const f = testRound.fruits.find((f) => f.y > -0.9 && Math.abs(f.vy) < 4.5) || testRound.fruits[0];
        return {
          x: innerWidth / 2 + (f.x * innerHeight) / 10,
          y: innerHeight / 2 - (f.y * innerHeight) / 10,
        };
      });
      await host.mouse.move(pos.x - 140, pos.y);
      await host.mouse.down();
      await host.mouse.move(pos.x + 140, pos.y, { steps: 3 });
      await host.mouse.up();
      if (await host.waitForFunction(() => testRound.scores.local > 0, {}, { timeout: 1500 }).then(() => true, () => false)) break;
    }
    await host.waitForFunction(() => testRound.scores.local > 0, {}, { timeout: 1000 });
    await host.screenshot({ path: path.join(os.tmpdir(), 'slice-round.png') });
    console.log('PASS mouse drag cuts a live airborne fruit');
    await host.evaluate(()=>{
      for(const f of testRound.fruits)testRound.event('remove',f);
      testRound.fruits=[];testRound.waveIn=999;testRound.elapsed=29.99;
    });
    await host.waitForFunction(()=>testRound.fruits.some(f=>f.kind==='boss'&&f.y>-1.6));
    const beforeBoss=await host.evaluate(()=>testRound.scores.local);
    for(let i=0;i<5;i++){
      const point=await host.evaluate(()=>{
        const f=testRound.fruits.find(f=>f.kind==='boss');
        return {x:innerWidth/2+f.x*innerHeight/10,y:innerHeight/2-f.y*innerHeight/10};
      });
      await host.mouse.move(point.x-195,point.y+25);await host.mouse.down();
      await host.mouse.move(point.x+195,point.y-25,{steps:4});await host.mouse.up();
      if(i<4)assert.equal(await host.evaluate(()=>testRound.fruits.find(f=>f.kind==='boss').hits),i+1);
      if(i===3)await host.screenshot({path:path.join(os.tmpdir(),'slice-boss-cracks.png')});
    }
    assert.equal(await host.evaluate(()=>testRound.scores.local),beforeBoss+50);
    await host.locator('#pause').click();
    assert.equal(await host.locator('dialog h2').innerText(), 'Paused');
    await host.getByRole('button', { name: 'Resume', exact: true }).click();
    await host.evaluate(() => (testRound.elapsed = 59.98));
    await host.waitForSelector('#cinema-title:visible');
    assert.match(await host.locator('#cinema-title').innerText(),/BOSS BURST/);
    await host.waitForTimeout(1600);await host.screenshot({path:path.join(os.tmpdir(),'slice-boss-replay.png')});
    await host.waitForFunction(
      () => document.querySelector('#dialog-title').textContent === 'Round complete'
    );
    assert.ok(await host.evaluate(() => Number(localStorage.getItem('slice.best.arcade')) > 0));
    await host.waitForSelector('.unlock-pop');assert.match(await host.locator('.unlock-pop').innerText(),/Flame/);
    await host.locator('.unlock-pop button').click();
    assert.ok(await host.locator('.xp-panel progress').isVisible());
    await host.evaluate(()=>Object.defineProperty(navigator,'canShare',{value:()=>false,configurable:true}));
    const [download]=await Promise.all([host.waitForEvent('download'),host.getByRole('button',{name:'Share',exact:true}).click()]);
    const png=fs.readFileSync(await download.path());assert.equal(png.readUInt32BE(16),1080);assert.equal(png.readUInt32BE(20),1920);
    fs.writeFileSync(path.join(os.tmpdir(),'slice-verified-card.png'),png);
    console.log('PASS five mouse strokes, boss award, best-moment replay, 1080×1920 PNG download');
    await host.getByRole('button', { name: 'Return to lobby' }).click();
    await host.locator('#looks').click();
    await host.getByRole('button',{name:/Flame Equip/}).click();
    assert.equal(await host.evaluate(()=>JSON.parse(localStorage.getItem('slice.progress.1')).trail),'flame');
    await host.getByRole('button',{name:'Done',exact:true}).click();
    console.log('PASS HAJIME, round XP, Flame unlock and saved equipment');
    const url = await host.locator('#pair-link').getAttribute('href');
    const controllers = [];
    async function addPhone() {
      const phoneContext = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const phone = await phoneContext.newPage();
      phone.on('pageerror', (e) => errors.push(String(e)));
      await phone.addInitScript(() => {
        Object.defineProperty(navigator,'canShare',{value:()=>true});
        Object.defineProperty(navigator,'share',{value:async({files})=>{window.sharedFile={type:files[0].type,name:files[0].name,size:files[0].size}}});
        window.buzzes = [];
        Object.defineProperty(navigator, 'vibrate', {
          value: (ms) => {
            buzzes.push(ms);
            return true;
          },
        });
      });
      await phone.goto(url);
      await phone.locator('#rm-start').click();
      await phone.waitForFunction(() => document.body.dataset.conn === 'connected');
      controllers.push(phone);
    }
    await addPhone();
    await addPhone();
    await host.waitForFunction(
      () => document.querySelector('#connected').textContent === '2 CONTROLLERS'
    );
    const [p1, p2] = controllers;
    await p1.keyboard.press('ArrowLeft');
    await host.waitForFunction(
      () => document.querySelector('[data-mode=duel]').getAttribute('aria-pressed') === 'true'
    );
    await p1.keyboard.press('Space');
    await host.waitForFunction(() => testRound.mode === 'duel' && testRound.fruits.length > 0);
    async function aim(phone, alpha, beta = 0) {
      await phone.evaluate(
        ({ alpha, beta }) =>
          window.dispatchEvent(
            new DeviceOrientationEvent('deviceorientation', { alpha, beta, gamma: 0 })
          ),
        { alpha, beta }
      );
    }
    async function target(kind='fruit') {
      await host.evaluate(kind => {
        window.holdTarget = true;
        testRound.fruits.forEach((f) => testRound.event('remove', f));
        testRound.fruits = [];
        testRound.wave();
        testRound.waveIn = 999;
        const extra = testRound.fruits.splice(1);
        extra.forEach((f) => testRound.event('remove', f));
        testRound.fruits[0].kind = kind;
      },kind);
    }
    await aim(p1, 180);
    await aim(p2, 180);
    await p1.keyboard.press('KeyB');
    for (const p of controllers) {
      await aim(p, 205);
      await p.waitForTimeout(100);
      await aim(p, 205);
    }
    await host.waitForTimeout(400);
    await target();
    await aim(p1, 155);
    await host.waitForFunction(() => testRound.scores.p1 > 0);
    await aim(p2, 155);
    await host.waitForTimeout(240);
    assert.equal(await host.evaluate(() => testRound.scores.p2), 0);
    await p1.waitForFunction(() => buzzes.includes(35));
    await host.evaluate(()=>{
      const r=testRound,def=r.catalog[0];r.lift('p1');
      const add=(x,kind)=>{const f={id:++r.serial,kind,boss:kind==='boss'?'watermelon':null,def,x,y:2,radius:.3,vx:0,vy:0,spin:0,angle:0,hits:0};r.fruits.push(f);r.event('spawn',f);return f};
      for(const x of [-1,0,1])add(x,'fruit');
      const slash=()=>r.segment('p1',{x:-2,y:2},{x:2,y:2},performance.now()/1000,.02);
      slash();const f=add(0,'boss');f.boss='watermelon';r.lift('p1');slash();
      r.fruits.splice(r.fruits.indexOf(f),1);r.event('remove',f);
    });
    await p1.waitForFunction(()=>buzzes.filter(n=>n===35).length>=4&&buzzes.includes(85)&&buzzes.includes(52));
    await target();
    await aim(p2, 205);
    await host.waitForFunction(() => testRound.scores.p2 > 0);
    await host.waitForTimeout(350);
    await target('bomb');
    await aim(p1, 205);
    await p1.waitForFunction(() => buzzes.includes(320));
    console.log(
      'PASS two real WebRTC channels, remote D-pad/A, orientation slicing, exclusive Duel scoring, vibration'
    );
    await p1.keyboard.press('KeyH');
    await host.waitForFunction(() => document.querySelector('dialog').open);
    await p1.keyboard.press('Space');
    await host.waitForFunction(() => !document.querySelector('dialog').open);
    await p1.reload();
    await p1.locator('#rm-start').click();
    await p1.waitForFunction(() => document.body.dataset.conn === 'connected');
    assert.equal(await p1.locator('#rm-name').innerText(), 'P1');
    await host.getByRole('button', { name: 'Resume', exact: true }).click();
    await host.evaluate(() => (testRound.elapsed = 59.99));
    await host.waitForFunction(
      () => document.querySelector('#dialog-kicker').textContent === 'DUEL RESULTS'
    );
    await p2.getByRole('button',{name:'Share',exact:true}).click();
    assert.equal(await p2.evaluate(()=>sharedFile.type),'image/png');
    assert.equal(await p2.evaluate(()=>sharedFile.name),'SLICE-duel-'+await host.evaluate(()=>testRound.scores.p2)+'.png');
    console.log('PASS paired phone receives personal share card and passes a PNG File to native share stub');
    await host.getByRole('button', { name: 'Return to lobby' }).click();
    await addPhone();
    await addPhone();
    await host.waitForFunction(
      () => document.querySelector('#connected').textContent === '4 CONTROLLERS'
    );
    await host.locator('#start').click();
    await host.waitForFunction(() => testRound.players.length === 4);
    for (const [index, phone] of controllers.entries()) {
      await aim(phone, 180);
      await phone.waitForTimeout(60);
      await phone.keyboard.press('KeyB');
      await aim(phone, 205);
      await host.waitForTimeout(320);
      await target();
      await aim(phone, 155);
      await host.waitForFunction((id) => testRound.scores[id] > 0, 'p' + (index + 1));
    }
    console.log('PASS four connected phones each score with their own blade');
    const timings = await host.evaluate(async () => {
      window.holdTarget = false;
      testRound.frenzy = 5;
      testRound.waveIn = 0;
      const samples = [];
      let last = performance.now();
      const start = last;
      await new Promise((done) => {
        function measure(t) {
          if (t > last) samples.push(t - last);
          last = t;
          if (t - start >= 2500) done();
          else requestAnimationFrame(measure);
        }
        requestAnimationFrame(measure);
      });
      const gl = document.querySelector('#stage canvas:last-child').getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_debug_renderer_info');
      return {
        fps: Math.round((samples.length * 1000) / (last - start)),
        renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '2D fallback',
      };
    });
    console.log('Four-phone frenzy sample:', timings);
    await host.locator('#pause').click();
    await host.getByRole('button', { name: 'Return to lobby' }).click();
    await host.setViewportSize({ width: 390, height: 844 });
    await host.locator('[data-mode=classic]').click();
    await host.locator('#local-play').click();
    await host.waitForFunction(() => testRound.mode === 'classic' && testRound.fruits.length > 0);
    await target();
    await host.waitForTimeout(80);
    const touch = await ctx.newCDPSession(host);
    await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    for (const [type, x] of [
      ['touchStart', 65],
      ['touchMove', 310],
      ['touchEnd', 0],
    ]) {
      await touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: 422 }],
      });
    }
    await host.waitForFunction(() => testRound.scores.local > 0);
    console.log('PASS native browser touch swipe on a phone-sized playfield');
    await target('bomb');
    await host.waitForTimeout(80);
    for (const [type, x] of [
      ['touchStart', 65],
      ['touchMove', 310],
      ['touchEnd', 0],
    ]) {
      await touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: 422 }],
      });
    }
    await host.waitForFunction(
      () => document.querySelector('#dialog-kicker').textContent === 'CLASSIC RESULTS'
    );
    assert.ok((await host.locator('#dialog-body').innerText()).includes('Bomb hit'));
    await host.getByRole('button', { name: 'Return to lobby' }).click();
    await host.screenshot({ path: path.join(os.tmpdir(), 'slice-mobile.png') });
    manifestReady = true;
    await host.waitForFunction(() => window.modelId === 'fixture', null, { timeout: 20000 });
    console.log('PASS seat recovery, stored results, manifest arriving after startup, GLTFLoader');
    await host.setViewportSize({ width: 390, height: 844 });
    assert.ok(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log('PASS mobile layout and browser error checks');
    realModels=true;
    const film=await ctx.newPage();film.on('pageerror',e=>errors.push(String(e)));
    await film.addInitScript(()=>localStorage.setItem('slice.progress.1',JSON.stringify({xp:9999,theme:'neon',trail:'aurora'})));
    await film.goto(base+'/?trailer=1');await film.waitForSelector('.trailer #scores');
    assert.equal(await film.locator('#stage').getAttribute('data-theme'),'neon');
    assert.equal(await film.locator('.hud-right').isVisible(),false);
    assert.equal(await film.locator('#callout').isVisible(),false);
    await film.evaluate(async()=>{
      const {Dojo}=await import('./scene.js'),render=Dojo.prototype.render,shatter=Dojo.prototype.shatter;
      window.framesDuringBurst=[];window.burstAt=0;window.bursts=0;
      Dojo.prototype.shatter=function(f){window.burstAt=performance.now();window.bursts++;return shatter.call(this,f)};
      Dojo.prototype.render=function(...args){
        const now=performance.now();
        if(window.burstAt && now-window.burstAt<2000)window.framesDuringBurst.push(now);
        window.filmCatalog=this.models.fruits.map(f=>f.id).join(',');
        return render.apply(this,args);
      };
    });
    await film.waitForFunction(()=>window.bursts===1,null,{timeout:40000});
    await film.screenshot({path:path.join(os.tmpdir(),'slice-trailer-burst.png')});
    await film.waitForTimeout(2050);
    const sample=await film.evaluate(()=>({frames:framesDuringBurst.length,fps:Math.round((framesDuringBurst.length-1)*1000/(framesDuringBurst.at(-1)-framesDuringBurst[0])),catalog:filmCatalog}));
    console.log('PASS automatic trailer boss burst with live catalog; two-second render sample:',sample);
    await film.close();
    await host.reload();await host.waitForFunction(()=>!document.documentElement.classList.contains('opening'));
    await host.locator('#looks').click();
    for(const [name,id] of [['Cherry Blossom Garden','cherry'],['Snowy Temple','snow'],['Neon City','neon']]){
      await host.getByRole('button',{name:new RegExp(name)}).click();
      assert.equal(await host.locator('#stage').getAttribute('data-theme'),id);
      assert.ok(await host.evaluate(async id=>{const image=new Image();image.src='./media/'+id+'.webp';await image.decode();return image.naturalWidth>0},id));
    }
    await host.getByRole('button',{name:'Done',exact:true}).click();
    await host.evaluate(async()=>{
      const {Round}=await import('./round.js'),update=Round.prototype.update;
      Round.prototype.update=function(dt){window.testRound=this;return update.call(this,dt)};
    });
    await host.locator('#local-play').click();
    await host.waitForFunction(()=>window.testRound?.catalog.some(f=>f.id==='pineapple'));
    await host.evaluate(()=>{
      const r=testRound;
      for(const f of r.fruits)r.event('remove',f);r.fruits=[];r.waveIn=999;
      r.bossIndex=1;r.spawnBoss();let f=r.fruits[0];f.y=0;
      const hit=(x,y)=>{r.lift('local');r.segment('local',{x:x-1,y},{x:x+1,y},performance.now()/1000,.02)};
      hit(0,1.75*f.radius);if(f.hits!==0)throw Error('Crown failed to block');
      for(let i=0;i<5;i++)hit(0,0);
      r.spawnBoss();f=r.fruits[0];f.y=0;hit(0,0);
      if(r.fruits.filter(f=>f.depth===1).length!==3)throw Error('Missing gold split');
      for(const kind of ['double','magnet','shield','fire']){
        const fruit={...f,id:++r.serial,kind,boss:null,x:3,y:0,radius:.25};
        r.fruits.push(fruit);r.event('spawn',fruit);hit(3,0);
      }
    });
    await host.waitForFunction(()=>['Double Blade','Magnet','Bomb Shield','Fire Slash'].every(n=>document.querySelector('#effect-status').textContent.includes(n)));
    await host.waitForTimeout(120);
    console.log('PASS theme selection and images, real pineapple crown and body, golden split and all four power HUDs');
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
}
main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
