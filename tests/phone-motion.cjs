// Real console and controller with loopback signaling. Only motion datagrams are impaired.
const assert = require('node:assert/strict');
const http = require('node:http'),
  path = require('node:path');
const express = require('express'),
  { ExpressPeerServer } = require('peer'),
  { chromium } = require('playwright-core');
async function main() {
  const root = path.resolve(__dirname, '..'),
    app = express(),
    server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port,
    base = 'http://127.0.0.1:' + port;
  app.use('/signal', ExpressPeerServer(server, { path: '/' }));
  app.get('/vendor/raw-peer.js', (_, res) => res.sendFile(path.join(root, 'vendor/peerjs-1.5.5.js')));
  app.get('/vendor/peerjs-1.5.5.js', (_, res) =>
    res
      .type('js')
      .send(
        "import Base from './raw-peer.js';export class Peer extends Base{constructor(id){super(id||undefined,{host:'127.0.0.1',port:" +
          port +
          ",path:'/signal',secure:false,config:{iceServers:[]}})}} export default Peer;",
      ),
  );
  app.use(express.static(root, { dotfiles: 'deny' }));
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-timer-throttling', '--disable-renderer-backgrounding'],
  });
  try {
    const host = await browser.newPage({
        viewport: { width: 1280, height: 720 },
        reducedMotion: 'reduce',
      }),
      errors = [];
    host.on('pageerror', (e) => errors.push(String(e)));
    await host.goto(base + '/?debug=1');
    await host.waitForFunction(
      () => document.querySelector('#pair-state').textContent === 'Waiting for players',
    );
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
    phone.on('pageerror', (e) => errors.push(String(e)));
    await phone.addInitScript(() => {
      let n = 0,
        seed = 17;
      window.network = { dropped: 0, sent: 0 };
      const send = RTCDataChannel.prototype.send;
      RTCDataChannel.prototype.send = function (payload) {
        if (this.label !== 'slice-motion') return send.call(this, payload);
        Object.assign(network, { ordered: this.ordered, retries: this.maxRetransmits, sent: ++n });
        if (n % 5 === 2) {
          network.dropped++;
          return;
        }
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        setTimeout(
          () => {
            if (this.readyState === 'open') send.call(this, payload);
          },
          8 + (80 * seed) / 4294967296,
        );
      };
    });
    await phone.goto(await host.locator('#pair-link').getAttribute('href'));
    await phone.locator('#rm-start').click();
    await phone.waitForFunction(() => document.body.dataset.conn === 'connected');
    await host.evaluate(async () => {
      const { Aim, Round } = await import('./round.js'),
        step = Aim.prototype.step,
        update = Round.prototype.update;
      window.trace = [];
      Round.prototype.update = function (dt) {
        window.inRound = true;
        return update.call(this, dt);
      };
      Aim.prototype.step = function (dt, t) {
        step.call(this, dt, t);
        if (window.measure) trace.push({ x: this.x, y: this.y, t });
      };
    });
    await phone.keyboard.press('Space');
    await host.waitForFunction(() => window.inRound);
    await phone.evaluate(() => {
      const begin = performance.now();
      window.sensor = setInterval(() => {
        const t = (performance.now() - begin) / 1000;
        window.dispatchEvent(
          new DeviceMotionEvent('devicemotion', {
            // Sword grip, as the W3C spec labels rotationRate: beta = around the phone's long (y)
            // axis = turning left/right, alpha = around x = tipping up/down.
            rotationRate: { beta: 22 * Math.cos(t * 1.6), alpha: 13 * Math.sin(t * 1.6), gamma: 0 },
            acceleration: { x: 0, y: 0, z: 0 },
            accelerationIncludingGravity: { x: 0, y: 9.81, z: 0 },
          }),
        );
        window.dispatchEvent(
          new DeviceOrientationEvent('deviceorientation', {
            absolute: true,
            alpha: (Math.floor(t * 4) % 2) * 120,
            beta: 0,
            gamma: 0,
          }),
        );
      }, 1000 / 60);
    });
    await host.waitForTimeout(700);
    await host.evaluate(() => (window.measure = true));
    await host.waitForTimeout(5500);
    await host.evaluate(() => (window.measure = false));
    const metrics = await host.evaluate(() => {
      const steps = trace.slice(1).map((v, i) => Math.hypot(v.x - trace[i].x, v.y - trace[i].y));
      return {
        fps: Math.round((trace.length - 1) / (trace.at(-1).t - trace[0].t)),
        stationaryFrames: steps.filter((d) => d < 1e-8).length,
        maxStep: Math.max(...steps),
        travel: steps.reduce((a, b) => a + b, 0),
      };
    });
    const network = await phone.evaluate(() => window.network),
      telemetry = await host.locator('#motion-debug').innerText();
    console.log({ metrics, network, telemetry });
    assert.equal(network.ordered, false);
    assert.equal(network.retries, 0);
    assert.ok(network.sent > 150);
    assert.equal(metrics.stationaryFrames, 0);
    assert.ok(metrics.travel > 0.5 && metrics.maxStep < 0.12);
    assert.ok(metrics.fps >= 60);
    assert.match(telemetry, /gyro/);
    assert.match(telemetry, /grip upright/);
    assert.match(telemetry, /RTT \d+ms/);
    await phone.evaluate(()=>{
      clearInterval(window.sensor);
      let n=0;
      window.sensor=setInterval(()=>{
        window.dispatchEvent(new DeviceMotionEvent('devicemotion',{rotationRate:{alpha:0,beta:0,gamma:0}}));
        window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{absolute:true,alpha:(++n%2)*140,beta:60,gamma:20}));
      },16);
    });
    await phone.keyboard.press('KeyB');
    await host.waitForTimeout(350);
    await host.evaluate(()=>{window.trace=[];window.measure=true});
    await host.waitForTimeout(400);
    assert.ok(await host.evaluate(()=>trace.length>12 && trace.every(p=>Math.hypot(p.x-.5,p.y-.5)<.00001)));
    console.log('PASS recenter with in-flight packets and stationary gyro during 140-degree compass jumps');
    await phone.keyboard.press('KeyH');
    await host.waitForFunction(() => document.querySelector('#dialog-title').textContent === 'Paused');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
}
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
