// キーボードとタッチ操作をまとめる
export class Input {
  constructor() {
    this.keys = new Set();
    this.touchSteer = 0;
    this.touch = { throttle: false, brake: false, horn: false, flash: false };
    this.steer = 0;
    this.onView = null;
    this.onPause = null;
    this.steerPointer = null;

    addEventListener('keydown', e => {
      if (e.repeat) { if (this.isGameKey(e.code)) e.preventDefault(); return; }
      this.keys.add(e.code);
      if (e.code === 'KeyV' || e.code === 'KeyC') this.onView && this.onView();
      if (e.code === 'KeyP' || e.code === 'Escape') this.onPause && this.onPause();
      if (this.isGameKey(e.code)) e.preventDefault();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); });
  }

  isGameKey(c) {
    return ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(c);
  }

  bindTouch(root) {
    const zone = root.querySelector('#steer-zone');
    const knob = root.querySelector('#steer-knob');
    const base = root.querySelector('#steer-base');
    let ox = 0;
    // iPhone の Safari では指を離した通知が届かないことがあるので、
    // 新しい指が触れたら、いつでもその指に乗りかえる（前の指の情報が残って固まるのを防ぐ）
    zone.addEventListener('pointerdown', e => {
      e.preventDefault();
      this.steerPointer = e.pointerId;
      try { zone.setPointerCapture(e.pointerId); } catch (err) { }
      ox = e.clientX;
      const r = zone.getBoundingClientRect();
      base.style.left = (e.clientX - r.left) + 'px';
      base.style.top = (e.clientY - r.top) + 'px';
      base.classList.add('active');
      this.touchSteer = 0;
      knob.style.transform = 'translate(-50%,-50%)';
    });
    const move = e => {
      if (e.pointerId !== this.steerPointer) return;
      const max = Math.min(90, innerWidth * 0.09);
      const dx = Math.max(-max, Math.min(max, e.clientX - ox));
      this.touchSteer = dx / max;
      knob.style.transform = `translate(calc(-50% + ${dx}px),-50%)`;
    };
    const up = e => {
      if (e.pointerId !== this.steerPointer) return;
      this.steerPointer = null;
      this.touchSteer = 0;
      base.classList.remove('active');
    };
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    zone.addEventListener('lostpointercapture', up);
    // 念のため、画面のどこで指が離れても拾う
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    // Safari の長押しメニュー・選択・スクロールを止める
    for (const ev of ['touchstart', 'touchmove']) zone.addEventListener(ev, e => e.preventDefault(), { passive: false });
    zone.addEventListener('contextmenu', e => e.preventDefault());

    const hold = (id, key) => {
      const el = root.querySelector(id);
      const on = e => { e.preventDefault(); this.touch[key] = true; el.classList.add('down'); try { el.setPointerCapture(e.pointerId); } catch (err) { } };
      const off = e => { this.touch[key] = false; el.classList.remove('down'); };
      el.addEventListener('pointerdown', on);
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('lostpointercapture', off);
      el.addEventListener('contextmenu', e => e.preventDefault());
      for (const ev of ['touchstart', 'touchmove']) el.addEventListener(ev, e => e.preventDefault(), { passive: false });
    };
    hold('#btn-gas', 'throttle');
    hold('#btn-brake', 'brake');
    hold('#btn-horn', 'horn');
    hold('#btn-flash', 'flash');
  }

  reset() {
    this.keys.clear();
    this.touchSteer = 0;
    this.steer = 0;
    for (const k in this.touch) this.touch[k] = false;
  }

  read(dt) {
    const k = this.keys;
    const left = k.has('ArrowLeft') || k.has('KeyA');
    const right = k.has('ArrowRight') || k.has('KeyD');
    let target = this.touchSteer;
    if (left || right) target = (right ? 1 : 0) - (left ? 1 : 0);
    // キーボードは少しずつ切れる。タッチはそのまま。
    if (left || right || target === 0) {
      const rate = target === 0 ? 6 : 3.2;
      this.steer += Math.sign(target - this.steer) * Math.min(Math.abs(target - this.steer), rate * dt);
    } else {
      this.steer = target;
    }
    return {
      steer: this.steer,
      throttle: (k.has('ArrowUp') || k.has('KeyW') || this.touch.throttle) ? 1 : 0,
      brake: (k.has('ArrowDown') || k.has('KeyS') || this.touch.brake) ? 1 : 0,
      horn: k.has('KeyH') || k.has('Space') || this.touch.horn,
      flash: k.has('KeyF') || k.has('ShiftLeft') || k.has('ShiftRight') || this.touch.flash,
    };
  }
}
