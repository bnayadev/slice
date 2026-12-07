// Console effects use Web Audio. The round call can use a local voice recording.
//
//   const sfx = createSfx();
//   sfx.unlock();          // call from any click / key press; browsers keep audio muted until then
//   sfx.play('strike');
//
// Every sound is short (under about 1.4 s) and routed through one compressor so stacked
// sounds (a strike plus a cheer) stay punchy instead of clipping.

export const SFX_NAMES = ['click', 'whoosh', 'swing', 'slice', 'combo', 'bomb', 'end', 'hit', 'strike', 'cheer', 'countdown', 'hajime', 'win', 'fail', 'stopIn', 'tick', 'mark', 'resume', 'ready'];

export function createSfx({ context } = {}) {
  let ctx = context || null;
  let master = null;
  let noiseBuffer = null;
  let volume = 0.8;
  let muted = false;
  let hajimeClip;
  function loadVoice(c){
    return hajimeClip??=fetch(new URL('./assets/audio/hajime.mp3',import.meta.url)).then(r=>{
      if(!r.ok)throw Error('No recording');
      return r.arrayBuffer();
    }).then(bytes=>c.decodeAudioData(bytes)).catch(()=>null);
  }

  function ensure() {
    if (!ctx) {
      const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContextClass) return null;
      ctx = new AudioContextClass({ latencyHint: 'interactive' });
    }
    if (!master) {
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 12;
      compressor.ratio.value = 6;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.12;
      master.connect(compressor).connect(ctx.destination);
      const length = Math.floor(ctx.sampleRate * 1.2);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    }
    return ctx;
  }

  // Gain envelope: points are [secondsFromT, level]; ramps are exponential so decays sound natural.
  function envelope(param, t, points) {
    param.setValueAtTime(Math.max(points[0][1], 0.0001), t + points[0][0]);
    for (const [at, level] of points.slice(1)) param.exponentialRampToValueAtTime(Math.max(level, 0.0001), t + at);
  }

  function tone(c, t, { type = 'square', from, to = from, dur = 0.1, gain = 0.2, attack = 0.004, detune = 0 }) {
    const osc = c.createOscillator();
    const amp = c.createGain();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(from, t);
    if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t + dur);
    envelope(amp.gain, t, [[0, 0.0001], [attack, gain], [dur, 0.0001]]);
    osc.connect(amp).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.03);
    return amp;
  }

  function noise(c, t, { dur = 0.2, gain = 0.3, type = 'bandpass', from = 1000, to = from, q = 1, attack = 0.005, offset = 0 }) {
    const source = c.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const amp = c.createGain();
    envelope(amp.gain, t, [[0, 0.0001], [attack, gain], [dur, 0.0001]]);
    source.connect(filter).connect(amp).connect(master);
    source.start(t, Math.min(offset, 0.9));
    source.stop(t + dur + 0.03);
    return amp;
  }

  const sounds = {
    hajime(c,t){
      for(const [ratio,gain] of [[1,.55],[1.48,.22],[2.31,.14],[3.79,.08],[5.16,.04]])
        tone(c,t,{type:'sine',from:126*ratio,to:117*ratio,dur:1.35,gain,attack:.012});
      const speak=()=>{
        if(muted||!window.speechSynthesis||!window.SpeechSynthesisUtterance)return;
        const call=new SpeechSynthesisUtterance('はじめ！');call.lang='ja-JP';
        const voice=speechSynthesis.getVoices().find(v=>/^ja\b/i.test(v.lang));if(voice)call.voice=voice;
        call.rate=1.12;speechSynthesis.speak(call);
      };
      let announced=false;
      const fallback=()=>{if(!announced){announced=true;speak()}};
      const timer=setTimeout(fallback,450);
      loadVoice(c).then(buffer=>{
        clearTimeout(timer);
        if(muted || announced)return;
        if(!buffer){fallback();return}
        announced=true;
        const source=c.createBufferSource();source.buffer=buffer;source.connect(master);source.start();
      });
    },
    slice(c,t) {
      const pitch=.78+Math.random()*.56;
      noise(c,t,{from:1150*pitch,to:6900*pitch,q:1.5,dur:.11,attack:.014,gain:.68,offset:Math.random()*.6});
      noise(c,t+.028,{type:'lowpass',from:1600,to:160,dur:.11,gain:.6});
      tone(c,t+.025,{type:'sine',from:260*pitch,to:48,dur:.095,gain:.45});
    },
    combo(c,t,{count=3}) {
      [0,4,7,12].forEach((n,i)=>tone(c,t+i*.052,{type:'triangle',from:420*2**((n+Math.min(count,10)-3)/12),dur:.21,gain:.25}));
    },
    bomb(c,t) {
      noise(c,t,{type:'lowpass',from:5600,to:65,dur:.68,gain:1.1});
      tone(c,t,{type:'sine',from:145,to:32,dur:.5,gain:.95});
    },
    end(c,t) {
      [587.33,440,293.66].forEach((f,i)=>{
        tone(c,t+i*.14,{type:'triangle',from:f,to:f*.992,dur:.54,gain:.27});
        tone(c,t+i*.14,{type:'sine',from:f*2.01,dur:.36,gain:.12});
      });
    },
    // Crisp UI tick.
    click(c, t) {
      tone(c, t, { type: 'square', from: 1900, to: 1250, dur: 0.04, gain: 0.36 });
      noise(c, t, { type: 'highpass', from: 5000, dur: 0.02, gain: 0.22 });
    },
    // Soft air sweep for transitions.
    whoosh(c, t) {
      noise(c, t, { type: 'bandpass', from: 300, to: 2400, q: 1.1, dur: 0.34, gain: 1.0, attack: 0.12 });
    },
    // Sharp slash: rises then falls, like a racket or glove cutting the air.
    swing(c, t,{speed=10}={}) {
      const pitch=.75+Math.min(.85,speed*.029);
      noise(c, t, { type: 'bandpass', from: 700*pitch, to: 3400*pitch, q: 1.7, dur: 0.09, gain: 0.42, attack: 0.025 });
      noise(c, t + 0.075, { type: 'bandpass', from: 3400*pitch, to: 800*pitch, q: 1.7, dur: 0.1, gain: 0.3, attack: 0.01 });
    },
    // Thump: pitch-dropping body plus a noise crack.
    hit(c, t) {
      tone(c, t, { type: 'sine', from: 190, to: 48, dur: 0.18, gain: 0.85, attack: 0.002 });
      noise(c, t, { type: 'lowpass', from: 2600, to: 400, dur: 0.12, gain: 0.55, attack: 0.001 });
      tone(c, t, { type: 'square', from: 900, to: 300, dur: 0.03, gain: 0.12 });
    },
    // Big hit, pins clattering everywhere, then a rising sparkle.
    strike(c, t) {
      sounds.hit(c, t);
      for (let i = 0; i < 9; i++) {
        const at = t + 0.03 + i * 0.045 + Math.random() * 0.03;
        noise(c, at, { type: 'bandpass', from: 1800 + Math.random() * 3200, q: 4, dur: 0.05 + Math.random() * 0.04, gain: 0.22 + Math.random() * 0.2, attack: 0.002, offset: Math.random() });
        tone(c, at, { type: 'triangle', from: 1200 + Math.random() * 1800, dur: 0.06, gain: 0.07 });
      }
      [784, 988, 1175, 1568].forEach((f, i) => tone(c, t + 0.32 + i * 0.075, { type: 'triangle', from: f, dur: 0.22, gain: 0.16 }));
    },
    // Crowd: a swell of band-passed noise with two vowel-ish formants and some claps on top.
    cheer(c, t) {
      for (const [freq, gain] of [[750, 0.34], [2300, 0.22]]) {
        const amp = noise(c, t, { type: 'bandpass', from: freq, q: 1.4, dur: 1.2, gain, attack: 0.18, offset: 0.1 });
        const lfo = c.createOscillator();
        const depth = c.createGain();
        lfo.frequency.value = 6 + Math.random() * 3;
        depth.gain.value = gain * 0.35;
        lfo.connect(depth).connect(amp.gain);
        lfo.start(t);
        lfo.stop(t + 1.25);
      }
      for (let i = 0; i < 7; i++) {
        noise(c, t + 0.12 + i * 0.13 + Math.random() * 0.06, { type: 'bandpass', from: 1500 + Math.random() * 2500, q: 0.8, dur: 0.05, gain: 0.2, attack: 0.002, offset: Math.random() });
      }
    },
    // Time stop: a glassy downward sweep that lands on a low bell.
    stopIn(c, t) {
      noise(c, t, { type: 'bandpass', from: 4200, to: 380, q: 2.2, dur: 0.5, gain: 0.7, attack: 0.02 });
      tone(c, t, { type: 'sine', from: 1320, to: 220, dur: 0.42, gain: 0.32 });
      for (const [f, g] of [[220, 0.4], [330.5, 0.16], [661, 0.08]])
        tone(c, t + 0.36, { type: 'sine', from: f, dur: 1.1, gain: g, attack: 0.008 });
    },
    // Soft clock tick while time is frozen. { tock: true } is the lower half of the pair.
    tick(c, t, { tock = false } = {}) {
      tone(c, t, { type: 'sine', from: tock ? 1180 : 1560, to: tock ? 900 : 1250, dur: 0.035, gain: 0.2, attack: 0.001 });
      noise(c, t, { type: 'highpass', from: 6000, dur: 0.018, gain: 0.08, attack: 0.001 });
    },
    // A frozen cut: a bright, short shimmer instead of a splat.
    mark(c, t) {
      const pitch = 0.9 + Math.random() * 0.25;
      tone(c, t, { type: 'triangle', from: 2350 * pitch, to: 3100 * pitch, dur: 0.12, gain: 0.12 });
      noise(c, t, { type: 'highpass', from: 5200, to: 8200, dur: 0.08, gain: 0.22, attack: 0.004 });
    },
    // Time resumes: a deep reversed whoosh into a sub drop.
    resume(c, t) {
      noise(c, t, { type: 'lowpass', from: 180, to: 2600, q: 0.9, dur: 0.32, gain: 1.0, attack: 0.28 });
      noise(c, t + 0.3, { type: 'lowpass', from: 1800, to: 90, dur: 0.6, gain: 0.9, attack: 0.004 });
      tone(c, t + 0.3, { type: 'sine', from: 95, to: 34, dur: 0.6, gain: 1.0, attack: 0.004 });
    },
    // Meter full: two rising chimes.
    ready(c, t) {
      tone(c, t, { type: 'triangle', from: 988, dur: 0.14, gain: 0.2 });
      tone(c, t + 0.09, { type: 'triangle', from: 1480, dur: 0.24, gain: 0.2 });
    },
    // Beep. Pass { go: true } for the higher, longer final beep.
    countdown(c, t, options) {
      if (options.go) tone(c, t, { type: 'square', from: 1480, dur: 0.38, gain: 0.42, attack: 0.006 });
      else tone(c, t, { type: 'square', from: 740, dur: 0.14, gain: 0.52, attack: 0.004 });
    },
    // Quick major arpeggio finished with a held chord.
    win(c, t) {
      [523, 659, 784, 1047].forEach((f, i) => {
        tone(c, t + i * 0.1, { type: 'triangle', from: f, dur: 0.16, gain: 0.26 });
        tone(c, t + i * 0.1, { type: 'square', from: f * 2, dur: 0.1, gain: 0.05 });
      });
      for (const f of [1047, 1319, 1568]) tone(c, t + 0.4, { type: 'triangle', from: f, dur: 0.55, gain: 0.15, attack: 0.01 });
    },
    // Sad trombone: two sagging "wah"s through a closing low-pass.
    fail(c, t) {
      for (const [at, from, to, dur] of [[0, 330, 300, 0.2], [0.22, 294, 190, 0.5]]) {
        const osc = c.createOscillator();
        const filter = c.createBiquadFilter();
        const amp = c.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(from, t + at);
        osc.frequency.exponentialRampToValueAtTime(to, t + at + dur);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1400, t + at);
        filter.frequency.exponentialRampToValueAtTime(300, t + at + dur);
        envelope(amp.gain, t + at, [[0, 0.0001], [0.015, 0.3], [dur, 0.0001]]);
        osc.connect(filter).connect(amp).connect(master);
        osc.start(t + at);
        osc.stop(t + at + dur + 0.03);
      }
    },
  };

  return {
    names: SFX_NAMES,
    // Call from a user gesture. Returns true once audio is actually running.
    unlock() {
      const c = ensure();
      if(c){loadVoice(c);window.speechSynthesis?.getVoices()}
      if (c?.state === 'suspended') c.resume().catch(() => {});
      return c?.state === 'running';
    },
    play(name, options = {}) {
      if(!ctx && globalThis.navigator?.userActivation?.hasBeenActive===false)return;
      const sound = sounds[name];
      if (!sound || muted) return;
      const c = ensure();
      if (!c) return;
      if (c.state === 'suspended' && globalThis.navigator?.userActivation?.hasBeenActive===false)return;
      if (c.state === 'suspended') c.resume().catch(() => {});
      try {
        sound(c, c.currentTime + 0.005, options || {});
      } catch (error) {
        console.warn('sfx failed:', name, error);
      }
    },
    setMuted(value) {
      muted = Boolean(value);
      if (master) master.gain.value = muted ? 0 : volume;
    },
    get muted() { return muted; },
    get state() { return ctx?.state ?? 'suspended'; },
    get context() { return ctx; },
  };
}
