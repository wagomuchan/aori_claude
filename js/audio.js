// 効果音はすべて Web Audio で合成する（音声ファイルなし）
export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    // ノイズ素材
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // エンジン
    const eg = this.engineGain = ctx.createGain();
    eg.gain.value = 0;
    const lp = this.engineLP = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 600; lp.Q.value = 2;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.5); }
    shaper.curve = curve;
    this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator(); this.osc2.type = 'square';
    this.osc3 = ctx.createOscillator(); this.osc3.type = 'sawtooth';
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    const g3 = ctx.createGain(); g3.gain.value = 0.25;
    this.osc1.connect(shaper); this.osc2.connect(g2).connect(shaper); this.osc3.connect(g3).connect(shaper);
    shaper.connect(lp).connect(eg).connect(this.master);
    this.osc1.start(); this.osc2.start(); this.osc3.start();

    // 風切り・ロードノイズ
    const wn = ctx.createBufferSource(); wn.buffer = this.noiseBuf; wn.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windBP = bp;
    wn.connect(bp).connect(this.windGain).connect(this.master);
    wn.start();

    // タイヤのスキール音
    const sq = ctx.createBufferSource(); sq.buffer = this.noiseBuf; sq.loop = true;
    const sbp = ctx.createBiquadFilter(); sbp.type = 'bandpass'; sbp.frequency.value = 1800; sbp.Q.value = 8;
    this.squealGain = ctx.createGain(); this.squealGain.gain.value = 0;
    sq.connect(sbp).connect(this.squealGain).connect(this.master);
    sq.start();

    // クラクション
    this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0;
    const hlp = ctx.createBiquadFilter(); hlp.type = 'lowpass'; hlp.frequency.value = 2200;
    for (const f of [415, 523]) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const g = ctx.createGain(); g.gain.value = 0.18;
      o.connect(g).connect(hlp); o.start();
    }
    hlp.connect(this.hornGain).connect(this.master);

    // サイレン
    this.sirenOsc = ctx.createOscillator(); this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 700;
    const so2 = ctx.createOscillator(); so2.type = 'sine';
    so2.frequency.value = 700;
    this.sirenOsc2 = so2;
    this.sirenGain = ctx.createGain(); this.sirenGain.gain.value = 0;
    const sg2 = ctx.createGain(); sg2.gain.value = 0.5;
    this.sirenOsc.connect(this.sirenGain);
    so2.connect(sg2).connect(this.sirenGain);
    this.sirenPan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (this.sirenPan) this.sirenGain.connect(this.sirenPan).connect(this.master);
    else this.sirenGain.connect(this.master);
    this.sirenOsc.start(); so2.start();
    this.sirenT = 0;
  }

  get ready() { return !!this.ctx && this.enabled; }

  setMuted(m) {
    this.enabled = !m;
    if (this.master) this.master.gain.value = m ? 0 : 0.55;
  }

  engine(speed, throttle, def, gear) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const e = def.engine;
    const top = def.topSpeed / 3.6;
    const gears = e.gears;
    const ratio = Math.min(0.999, speed / top);
    const gi = Math.min(gears - 1, Math.floor(Math.pow(ratio, 0.8) * gears));
    const lo = gi === 0 ? 0 : Math.pow(gi / gears, 1 / 0.8);
    const hi = Math.pow((gi + 1) / gears, 1 / 0.8);
    const inGear = (ratio - lo) / (hi - lo);
    const rpm = 900 + (gi === 0 ? inGear * 5200 : 2400 + inGear * 3600);
    const f = rpm / 60 * e.cyl / 2 * e.base * 0.5;
    this.osc1.frequency.setTargetAtTime(f, t, 0.05);
    this.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.osc3.frequency.setTargetAtTime(f * 1.01, t, 0.05);
    this.engineLP.frequency.setTargetAtTime(300 + throttle * 1600 + rpm * 0.12, t, 0.08);
    this.engineGain.gain.setTargetAtTime(0.1 + throttle * 0.12, t, 0.1);
    this.windGain.gain.setTargetAtTime(Math.min(0.35, (speed / 60) ** 2 * 0.3), t, 0.2);
    this.windBP.frequency.setTargetAtTime(300 + speed * 12, t, 0.2);
    return gi + 1;
  }

  squeal(amount) {
    if (!this.ctx) return;
    this.squealGain.gain.setTargetAtTime(Math.min(0.12, amount * 0.12), this.ctx.currentTime, 0.05);
  }

  horn(on) {
    if (!this.ctx) return;
    this.hornGain.gain.setTargetAtTime(on ? 0.6 : 0, this.ctx.currentTime, 0.01);
  }

  // 相手のクラクション（短く2回）
  honkBack(vol = 0.5) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.value = 0;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
    for (const f of [330, 392]) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
      o.connect(lp); o.start(t); o.stop(t + 0.9);
    }
    lp.connect(g).connect(this.master);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22 * vol, t + 0.02);
    g.gain.setValueAtTime(0.22 * vol, t + 0.22);
    g.gain.linearRampToValueAtTime(0, t + 0.26);
    g.gain.setValueAtTime(0, t + 0.36);
    g.gain.linearRampToValueAtTime(0.22 * vol, t + 0.38);
    g.gain.setValueAtTime(0.22 * vol, t + 0.75);
    g.gain.linearRampToValueAtTime(0, t + 0.85);
  }

  // 日本のパトカーっぽい「ウー」という上がり下がり
  siren(on, dist, pan, dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!on) { this.sirenGain.gain.setTargetAtTime(0, t, 0.3); return; }
    this.sirenT += dt;
    const ph = (this.sirenT % 4.2) / 4.2;
    const k = ph < 0.55 ? ph / 0.55 : 1 - (ph - 0.55) / 0.45;
    const f = 620 + k * 520;
    this.sirenOsc.frequency.setTargetAtTime(f, t, 0.03);
    this.sirenOsc2.frequency.setTargetAtTime(f * 2, t, 0.03);
    const vol = Math.max(0.02, Math.min(0.35, 22 / Math.max(8, dist)));
    this.sirenGain.gain.setTargetAtTime(vol, t, 0.1);
    if (this.sirenPan) this.sirenPan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, pan)), t, 0.1);
  }

  crash(power = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.min(1, 0.35 + power * 0.4), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    src.connect(lp).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.8);
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.6, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.4);
  }

  scrape() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3000; bp.Q.value = 3;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.3);
  }

  // 屈服させたときのチャイム
  win() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [784, 988, 1319].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t + i * 0.08);
      g.gain.linearRampToValueAtTime(0.25, t + i * 0.08 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.08 + 0.5);
      o.connect(g).connect(this.master); o.start(t + i * 0.08); o.stop(t + i * 0.08 + 0.55);
    });
  }

  alarm() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 880;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.12, t + i * 0.18); g.gain.setValueAtTime(0, t + i * 0.18 + 0.1);
      o.connect(g).connect(this.master); o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.12);
    }
  }

  stopLoops() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, t, 0.1);
    this.windGain.gain.setTargetAtTime(0, t, 0.1);
    this.squealGain.gain.setTargetAtTime(0, t, 0.05);
    this.hornGain.gain.setTargetAtTime(0, t, 0.02);
    this.sirenGain.gain.setTargetAtTime(0, t, 0.2);
  }
}
