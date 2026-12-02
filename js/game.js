// ゲーム本体：プレイヤー・一般車・パトカー・カメラ・得点
import * as THREE from 'three';
import { CAR_TYPES, LANES, LANE_W, RAIL, KMH, NPC_COLORS, NPC_TYPES, PERSONALITIES, AORI, POLICE } from './config.js';
import { createCar, setHeadlights } from './car.js';
import { World, placeOnRoad, roadPoint, roadBasis } from './world.js';

const clamp = THREE.MathUtils.clamp;
const smooth = t => t * t * (3 - 2 * t);

function pickWeighted(list, r = Math.random()) {
  const total = list.reduce((a, x) => a + x[x.length - 1], 0);
  let k = r * total;
  for (const x of list) { k -= x[x.length - 1]; if (k <= 0) return x; }
  return list[list.length - 1];
}

const VIEWS = ['cockpit', 'chase', 'top', 'dashcam'];
export const VIEW_NAMES = { cockpit: '主観', chase: '追従', top: '俯瞰', dashcam: '相手のドラレコ' };

export class Game {
  constructor({ renderer, scene, camera, quality, sound, hud, input }) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;
    this.sound = sound;
    this.hud = hud;
    this.input = input;
    this.world = new World(scene, renderer, quality);
    this.vehicles = [];
    this.view = 'chase';
    this.seed = 1;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();
    this.shake = 0;

    // ルームミラー用
    this.mirrorRT = new THREE.WebGLRenderTarget(320, 100, { type: THREE.HalfFloatType });
    this.mirrorCam = new THREE.PerspectiveCamera(40, 3.2, 0.3, 400);
    this.frame = 0;
  }

  start(cfg) {
    this.cfg = cfg;
    this.world.reset();
    this.world.setAtmosphere(cfg.time, cfg.weather);
    setHeadlights(this.world.headlights);
    for (const v of this.vehicles) this.removeVehicle(v, true);
    this.vehicles = [];
    this.police = null;

    const def = CAR_TYPES[cfg.type];
    const car = createCar(cfg.type, cfg.color, cfg.finish, { interior: true, seed: 7 });
    this.scene.add(car.group);
    this.player = { kind: 'player', car, def, s: 40, d: LANES[0], v: 90 * KMH, psi: 0, L: def.L, W: def.W, accel: 0, lat: 0 };
    this.vehicles.push(this.player);

    if (car.interior) {
      const mm = car.interior.mirror.material;
      mm.map = this.mirrorRT.texture;
      mm.color.set(0xffffff);
      mm.map.repeat.x = -1; mm.map.offset.x = 1;
      mm.needsUpdate = true;
    }

    // 夜はヘッドライトで前を照らす
    this.headLight = null;
    if (this.world.headlights) {
      const sl = new THREE.SpotLight(0xfff2dd, 900, 160, 0.42, 0.55, 1.4);
      sl.position.set(0, 0.8, -def.L / 2);
      sl.target.position.set(0, -1.2, -def.L / 2 - 40);
      car.group.add(sl, sl.target);
      this.headLight = sl;
    }

    this.stats = { yields: 0, escapes: 0, dist: 0, maxSpeed: 0, time: 0, crashes: 0 };
    this.damage = 0;
    this.policeTimer = POLICE.firstDelay;
    this.arrest = 0;
    this.over = false;
    this.flashOn = false;
    this.hornOn = false;
    this.lastHornAt = -9;
    this.lastFlashAt = -9;
    this.guardContact = 0;
    this.target = null;
    this.world.update(0, this.player.s, this.camera);
    // 最初の車を並べる
    for (let i = 0; i < this.npcCount(); i++) this.spawnNPC(true);
    this.setView(this.view);
    this.snapCamera = true;
    this.hud.reset();
  }

  npcCount() { return this.quality === 'low' ? 11 : 16; }

  setView(v) {
    this.view = v;
    if (this.player) this.player.car.interior && (this.player.car.interior.group.visible = v === 'cockpit');
    this.snapCamera = true;
    this.hud.setView(VIEW_NAMES[v], v === 'dashcam');
  }

  nextView() {
    const i = VIEWS.indexOf(this.view);
    this.setView(VIEWS[(i + 1) % VIEWS.length]);
  }

  // ---------- 車の出し入れ ----------
  spawnNPC(initial = false, behind = false) {
    const p = this.player;
    const type = pickWeighted(NPC_TYPES)[0];
    let lane = Math.floor(Math.random() * 3);
    if (type === 'truck' && lane === 2) lane = Math.random() < 0.6 ? 0 : 1;
    let s;
    if (initial) s = p.s - 60 + Math.random() * 480;
    else if (behind) s = p.s - 130 - Math.random() * 40;
    else s = p.s + 260 + Math.random() * 200;
    const def = CAR_TYPES[type];
    // 近くに他の車がいたらやめる
    for (const o of this.vehicles) {
      if (Math.abs(o.d - LANES[lane]) < 2.5 && Math.abs(o.s - s) < 30 + def.L) return null;
    }
    if (initial && Math.abs(LANES[lane] - p.d) < 2.5 && Math.abs(s - p.s) < 45) return null;
    const [col, fin] = pickWeighted(NPC_COLORS);
    const car = createCar(type, col, fin, { seed: this.seed++, shadow: this.quality === 'high' });
    this.scene.add(car.group);
    const base = [76, 88, 100][lane] + (Math.random() - 0.5) * 14;
    const desired = (type === 'truck' ? Math.min(base, 86) : type === 'kei' ? base - 4 : base) * KMH;
    const pers = pickWeighted(Object.entries(PERSONALITIES).map(([k, v]) => [k, v.weight]))[0];
    const n = {
      kind: 'npc', car, def, type, s, d: LANES[lane], v: desired * (behind ? 1.15 : 1), desired, baseDesired: desired,
      lane, laneFrom: LANES[lane], laneTo: LANES[lane], laneT: 1, laneDur: 3,
      L: def.L, W: def.W, pers, P: PERSONALITIES[pers],
      pressure: 0, yielded: false, yielding: false, brakeCheck: 0, honkCD: 0, thinkT: Math.random() * 2,
      accel: 0, lat: 0, psi: 0, stuck: 0, hazardT: 0,
    };
    if (behind) n.desired = n.baseDesired = Math.max(desired, p.v + 12 * KMH);
    this.vehicles.push(n);
    return n;
  }

  spawnPolice() {
    const p = this.player;
    const car = createCar('sedan', '#0a0a0c', 'metallic', { police: true, seed: 999, shadow: this.quality === 'high' });
    this.scene.add(car.group);
    const def = CAR_TYPES.sedan;
    let lane = this.nearestLane(p.d);
    const s = p.s - 170;
    const pc = {
      kind: 'police', car, def, s, d: LANES[lane], v: p.v + 10 * KMH, desired: 200 * KMH,
      lane, laneFrom: LANES[lane], laneTo: LANES[lane], laneT: 1, laneDur: 1.4,
      L: def.L, W: def.W, accel: 0, lat: 0, psi: 0, thinkT: 0, chaseT: 0, active: true,
    };
    // 同じ車線の後ろに車がいたら空いてる車線へ
    for (const o of this.vehicles) if (Math.abs(o.s - s) < 15 && Math.abs(o.d - pc.d) < 2.5) { pc.d = pc.laneFrom = pc.laneTo = LANES[(lane + 1) % 3]; pc.lane = (lane + 1) % 3; }
    car.setHazard(false);
    this.vehicles.push(pc);
    this.police = pc;
    this.arrest = 0;
    this.hud.police(true);
    this.hud.flash('🚨 パトカーが来た！逃げろ！', 'warn');
    this.sound.alarm();
  }

  removeVehicle(v, silent) {
    this.scene.remove(v.car.group);
    v.car.dispose();
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
    if (v === this.police) this.police = null;
  }

  nearestLane(d) {
    let best = 0;
    for (let i = 1; i < 3; i++) if (Math.abs(LANES[i] - d) < Math.abs(LANES[best] - d)) best = i;
    return best;
  }

  // x の前にいる一番近い車（横に重なっているもの）
  leaderOf(x, dCheck = null, extra = 0.3) {
    let best = null, gap = Infinity;
    const dd = dCheck === null ? x.d : dCheck;
    for (const o of this.vehicles) {
      if (o === x || o.s <= x.s) continue;
      if (Math.abs(o.d - dd) > (o.W + x.W) / 2 + extra) continue;
      const g = o.s - x.s - (o.L + x.L) / 2;
      if (g < gap) { gap = g; best = o; }
    }
    return { car: best, gap };
  }

  laneFree(x, d, back, front) {
    for (const o of this.vehicles) {
      if (o === x) continue;
      if (Math.abs(o.d - d) > (o.W + x.W) / 2 + 0.5 && Math.abs((o.laneTo ?? o.d) - d) > 1.5) continue;
      const rel = o.s - x.s;
      if (rel > -back - (o.L + x.L) / 2 && rel < front + (o.L + x.L) / 2) return false;
    }
    return true;
  }

  startLaneChange(n, toD, dur) {
    n.laneFrom = n.d;
    n.laneTo = toD;
    n.laneT = 0;
    n.laneDur = dur;
  }

  // ---------- 毎フレーム ----------
  update(dt) {
    if (this.over) return;
    const inp = this.input.read(dt);
    const p = this.player;
    this.stats.time += dt;

    for (const v of this.vehicles) { v.ps = v.s; v.pd = v.d; }
    this.updatePlayer(dt, inp);
    this.updateAori(dt, inp);
    for (const v of this.vehicles) if (v.kind !== 'player') this.updateAI(v, dt);
    this.collisions(dt);
    this.updatePolice(dt);
    this.manageTraffic();

    // 配置
    for (const v of this.vehicles) {
      placeOnRoad(v.car.group, v.s, v.d, v.psi);
      v.car.update(dt, v.v, v === p ? inp.steer : v.psi * 4, v.accel, v.lat);
    }
    this.world.update(dt, p.s, this.camera);
    this.updateCamera(dt);
    this.updateSound(dt, inp);
    this.hud.update(this, dt);
  }

  updatePlayer(dt, inp) {
    const p = this.player, def = p.def;
    const rain = this.cfg.weather === 'rain';
    const top = def.topSpeed * KMH * 1.06;
    let a = 0;
    if (inp.throttle) a += def.accel * Math.max(0, 1 - Math.pow(p.v / top, 2.4)) * (p.v < 8 ? 1.15 : 1);
    if (inp.brake) a -= def.brake * (rain ? 0.8 : 1);
    a -= 0.2 + 0.00032 * p.v * p.v;
    if (!inp.throttle && !inp.brake) a -= 0.7;
    p.v = Math.max(0, p.v + a * dt);
    p.accel = a;
    if (p.v * 3.6 > this.stats.maxSpeed) this.stats.maxSpeed = p.v * 3.6;

    // ハンドル：道路に対する向きを、入力に合わせて素早く変える（スマホ向けの扱いやすさ優先）
    const psiMax = def.steer * 0.17 * clamp(25 / Math.max(p.v, 6), 0.55, 3.2);
    const target = inp.steer * psiMax;
    const grip = (rain ? 3.2 : 4.5) * def.steer;
    const prevPsi = p.psi;
    p.psi += (target - p.psi) * Math.min(1, dt * grip);
    if (p.v < 0.5) p.psi *= 0.9;
    p.lat = p.v * (p.psi - prevPsi) / Math.max(dt, 1e-4) * 0.5 + p.v * p.psi * 0.6;

    const ds = p.v * Math.cos(p.psi) * dt;
    p.s += ds;
    p.d += p.v * Math.sin(p.psi) * dt;
    this.stats.dist += ds;

    // ガードレール
    const lim = RAIL - 0.2 - p.W / 2;
    if (Math.abs(p.d) > lim) {
      const side = Math.sign(p.d);
      const latV = p.v * Math.sin(p.psi) * side;
      p.d = side * lim;
      if (latV > 0) p.psi *= -0.25;
      p.v *= Math.max(0, 1 - 0.35 * dt);
      if (latV > 2.5) {
        this.hit(latV * 1.6, 0.6);
        this.sound.crash(0.3);
      }
      this.guardContact += dt;
      if (this.guardContact > 0.18) { this.guardContact = 0; this.sound.scrape(); this.shake = Math.max(this.shake, 0.12); }
    }
    this.squealAmt = Math.abs(target - p.psi) * p.v * 0.15 + (inp.brake && p.v > 15 ? 0.5 : 0);
    p.car.setBrake(inp.brake > 0);
    if (p.car.interior) p.car.interior.wheel.rotation.z = -inp.steer * 2.2;

    // パッシング（ヘッドライト点滅）
    this.flashOn = inp.flash;
    p.car.setHeadlights(this.world.headlights || inp.flash);
    if (this.headLight) this.headLight.intensity = inp.flash ? 2600 : 900;
    if (inp.flash && !this.prevFlash) this.lastFlashAt = this.stats.time;
    this.prevFlash = inp.flash;
    this.hornOn = inp.horn;
    if (inp.horn) this.lastHornAt = this.stats.time;
  }

  hit(power, kind) {
    if (window.__hitlog) window.__hitlog.push([kind, +power.toFixed(1)]);
    const dmg = power / this.player.def.armor;
    this.damage = Math.min(100, this.damage + dmg);
    this.shake = Math.max(this.shake, Math.min(0.8, power * 0.03));
    this.hud.damageFlash();
    if (this.damage >= 100) this.gameOver('wreck');
  }

  // ---------- あおり判定 ----------
  updateAori(dt, inp) {
    const p = this.player;
    const { car: lead, gap } = this.leaderOf(p, null, -0.3);
    const prev = this.target;
    this.target = null;
    this.targetGap = gap;
    const kmh = p.v * 3.6;
    if (lead && lead.kind === 'npc' && !lead.yielded && gap < AORI.range && kmh > AORI.minSpeed) {
      this.target = lead;
      const closeness = Math.pow(1 - Math.max(0, gap) / AORI.range, 1.4) + (gap < 4 ? 0.5 : 0);
      let mult = p.def.intimidation;
      const hornRecent = this.stats.time - this.lastHornAt < 0.6;
      const flashRecent = this.stats.time - this.lastFlashAt < 0.8 || inp.flash;
      if (hornRecent) mult *= AORI.hornBoost;
      if (flashRecent) mult *= AORI.flashBoost;
      // 蛇行（左右に振る）も少し効く
      if (Math.abs(p.psi) > 0.05) mult *= 1.15;
      const rate = AORI.rate * closeness * mult / lead.P.resist;
      lead.pressure = Math.min(100, lead.pressure + rate * dt);
      lead.pressured = 1;
      // 仕返し
      if (lead.honkCD <= 0 && (hornRecent || flashRecent) && Math.random() < lead.P.honkBack) {
        lead.honkCD = 3 + Math.random() * 3;
        this.sound.honkBack(0.8);
        this.hud.flash(`${lead.P.face} プッ！プーッ！`, 'small');
      } else if (lead.honkCD <= 0 && (hornRecent || flashRecent)) lead.honkCD = 2;
      if (lead.pressure > 30 && lead.brakeCheck <= 0 && !lead.yielding && Math.random() < lead.P.brakeCheck * dt * 0.6) {
        lead.brakeCheck = 0.7 + Math.random() * 0.6;
        this.hud.flash('⚠ 急ブレーキ！', 'warn');
      }
      if (lead.pressure >= 100) this.tryYield(lead);
    }
    if (prev && prev !== this.target) prev.pressured = 0;
  }

  // ゲージ満タン → その場で屈服としてカウント。どける場所ができるまでは加速して逃げる。
  tryYield(n) {
    if (n.yielded) return;
    n.yielded = true;
    n.yieldPending = true;
    n.yieldWait = 0;
    n.car.setHazard(true);
    n.hazardT = 999;
    n.desired = Math.max(n.desired, n.baseDesired * 1.25);
    this.stats.yields++;
    this.sound.win();
    this.hud.yieldPopup(n, this.stats.yields);
    this.attemptYieldMove(n);
  }

  attemptYieldMove(n) {
    const p = this.player;
    const left = n.lane === 0 ? -6.4 : n.lane > 0 ? LANES[n.lane - 1] : null;
    const right = n.lane === 2 ? 6.4 : n.lane >= 0 ? LANES[n.lane + 1] : null;
    // 基本は左へ。プレイヤーが左側にいるときは右へ。
    const opts = (p.d < n.d - 1 ? [right, left] : [left, right]).filter(d => d !== null);
    // 待つほど、狭いすき間でも入る
    const back = Math.max(3, 7 - n.yieldWait * 2), front = Math.max(5, 10 - n.yieldWait * 2.5);
    for (const d of opts) {
      if (!this.laneFree(n, d, back, front)) continue;
      this.startLaneChange(n, d, 1.5);
      const shoulder = Math.abs(d) > 5;
      n.lane = shoulder ? -1 : this.nearestLane(d);
      n.desired = n.baseDesired * (shoulder ? 0.55 : 0.85);
      n.hazardT = shoulder ? 999 : 2.4;
      n.yieldPending = false;
      n.yielding = true;
      return true;
    }
    return false;
  }

  // ---------- 一般車とパトカーの動き ----------
  updateAI(n, dt) {
    const isPolice = n.kind === 'police';
    // 車線変更中の横移動
    if (n.laneT < 1) {
      const prevD = n.d;
      n.laneT = Math.min(1, n.laneT + dt / n.laneDur);
      n.d = n.laneFrom + (n.laneTo - n.laneFrom) * smooth(n.laneT);
      const vd = (n.d - prevD) / Math.max(dt, 1e-4);
      n.psi = Math.atan2(vd, Math.max(n.v, 1));
      n.lat = vd * 2;
    } else {
      n.psi *= 0.9; n.lat = 0;
      if (n.yieldPending) { n.yieldWait += dt; this.attemptYieldMove(n); }
    }

    // 前の車との間隔（IDM モデル）
    const L1 = this.leaderOf(n, n.d, 0.2);
    let lead = L1.car, gap = L1.gap;
    if (n.laneT < 1) {
      const L2 = this.leaderOf(n, n.laneTo, 0.2);
      if (L2.gap < gap) { lead = L2.car; gap = L2.gap; }
    }
    let v0 = n.desired;
    let aMax = isPolice ? 9 : 1.8, bComf = isPolice ? 5 : 2.6, T = isPolice ? 0.12 : 1.25, s0 = isPolice ? 1.2 : 3;
    if (!isPolice && n.pressured) {
      // あおられると焦る
      if (n.pers === 'meek') v0 *= 1.12;
      if (n.pers === 'stubborn') v0 *= 0.95;
    }
    let a = aMax * (1 - Math.pow(Math.max(n.v, 0) / Math.max(v0, 1), 4));
    if (lead) {
      const dv = n.v - lead.v;
      const sStar = s0 + Math.max(0, n.v * T + n.v * dv / (2 * Math.sqrt(aMax * bComf)));
      a -= aMax * Math.pow(sStar / Math.max(gap, 0.3), 2);
    }
    a = Math.max(a, isPolice ? -11 : -9);
    if (n.brakeCheck > 0) {
      n.brakeCheck -= dt;
      a = Math.min(a, -7.5);
    }
    n.v = Math.max(0, n.v + a * dt);
    n.accel = a;
    n.s += n.v * dt;
    n.car.setBrake(a < -1.2 || n.brakeCheck > 0);
    n.honkCD = (n.honkCD || 0) - dt;
    if (!isPolice) {
      if (!n.pressured) n.pressure = Math.max(0, n.pressure - AORI.decay * dt);
      if (n.hazardT > 0) { n.hazardT -= dt; if (n.hazardT <= 0 && n.lane !== -1) n.car.setHazard(false); }
      if (n.yielding && n.laneT >= 1) n.yielding = false;
    }

    // 車線変更の判断
    n.thinkT -= dt;
    if (n.thinkT > 0 || n.laneT < 1) return;
    n.thinkT = isPolice ? 0.2 : 1 + Math.random() * 1.5;
    if (isPolice) { this.policeLaneLogic(n); return; }
    if (n.lane === -1) return; // 路肩で止まりかけの車
    if (n.lane >= 0 && Math.abs(n.d - LANES[n.lane]) > 0.3) {
      if (this.laneFree(n, LANES[n.lane], 8, 12)) this.startLaneChange(n, LANES[n.lane], 1.6);
      return;
    }
    // パトカーに道を譲る
    const pc = this.police;
    if (pc && pc.active && pc.s < n.s && n.s - pc.s < 70 && Math.abs(pc.d - n.d) < 2.2 && Math.random() < 0.85) {
      // サイレンが後ろから来たら左へよける（いちばん左なら路肩へ）
      const opts = n.lane > 0 ? [LANES[n.lane - 1], n.lane < 2 ? LANES[n.lane + 1] : null] : [-6.4, LANES[1]];
      for (const d of opts) {
        if (d === null || !this.laneFree(n, d, 8, 8)) continue;
        this.startLaneChange(n, d, 1.8);
        n.lane = Math.abs(d) > 5 ? -1 : this.nearestLane(d);
        if (n.lane === -1) { n.desired = n.baseDesired * 0.6; n.car.setHazard(true); n.hazardT = 999; }
        return;
      }
    }
    // 遅い車を追い越す / 左に戻る
    if (lead && gap < 45 && lead.v < n.desired - 6 * KMH && n.lane < 2 && n.type !== 'truck' || (n.type === 'truck' && lead && gap < 30 && n.lane === 0 && lead.v < n.desired - 10 * KMH)) {
      const to = n.lane + 1;
      if (to <= 2 && this.laneFree(n, LANES[to], 25, 30)) { this.startLaneChange(n, LANES[to], 3); n.lane = to; return; }
    }
    if (n.lane > 0 && Math.random() < 0.18 && !n.pressured) {
      const to = n.lane - 1;
      if (this.laneFree(n, LANES[to], 30, 45)) { this.startLaneChange(n, LANES[to], 3.2); n.lane = to; }
    }
  }

  // パトカーのコース選び：5本のコース（左右の路肩＋3車線）を先まで見て、
  // 「前が空いている」「プレイヤーに近い」コースを選ぶ。一度に動くのは1車線ぶんまで。
  policeLaneLogic(pc) {
    const p = this.player;
    if (!pc.active) return;
    const dist = p.s - pc.s;
    const COURSES = [-6.4, LANES[0], LANES[1], LANES[2], 6.4];
    // 目指す横位置：近いときはプレイヤーそのもの。前に出てしまったらプレイヤーの前をふさぐ。
    const want = THREE.MathUtils.clamp(p.d, -6.6, 6.6);
    let best = null, bestScore = -1e9;
    for (const d of COURSES) {
      if (Math.abs(d - pc.d) > LANE_W + 0.6) continue;            // となりまで
      // そのコースの前方の空き（プレイヤーは除く。プレイヤーに近づくのが目的なので）
      let free = 150;
      for (const o of this.vehicles) {
        if (o === pc || o === p) continue;
        if (Math.abs(o.d - d) > (o.W + pc.W) / 2 + 0.3) continue;
        const g = o.s - pc.s - (o.L + pc.L) / 2;
        if (g > -2 && g < free) free = Math.max(0, g) - (pc.v - o.v) * 1.2;
      }
      const toPlayer = Math.abs(d - want);
      let score = Math.min(free, 120) - toPlayer * (dist < 60 ? 9 : 3) - (Math.abs(d) > 5 ? 6 : 0);
      if (Math.abs(d - pc.d) < 0.3) score += 4;                    // 今のコースを少しひいき（ふらつき防止）
      // 移る先が安全か（パトカーなので幅寄せ気味にせまい余裕で入る）
      if (Math.abs(d - pc.d) >= 0.3 && !this.laneFree(pc, d, 4, 8)) continue;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    // プレイヤーのすぐ近くでは、プレイヤーの横位置にぴったり合わせる
    if (Math.abs(dist) < 30 && Math.abs(pc.d - want) > 0.5 && Math.abs(want - pc.d) <= LANE_W + 0.6 && this.laneFree(pc, want, 3, 6)) best = want;
    if (best !== null && Math.abs(best - pc.d) > 0.3) {
      this.startLaneChange(pc, best, Math.max(0.6, Math.abs(best - pc.d) / 4));
      pc.lane = Math.abs(best) > 5.3 ? -1 : this.nearestLane(best);
    }
  }

  updatePolice(dt) {
    const p = this.player;
    const pc = this.police;
    if (!pc) {
      this.policeTimer -= dt;
      if (this.policeTimer <= 0) this.spawnPolice();
      return;
    }
    const dist = p.s - pc.s;
    if (pc.active) {
      pc.chaseT += dt;
      const top = Math.max(150, p.def.topSpeed * 1.04) * KMH;
      // 遠いときは全開、近づいたらプレイヤーの速度に合わせて真後ろにつく
      const gapBehind0 = dist - (pc.L + p.L) / 2;
      if (dist > 200) pc.desired = top * 1.2;          // 引き離されたら強めに追い上げる
      else if (dist > 70) pc.desired = top * 1.08;
      else if (gapBehind0 > -2) pc.desired = THREE.MathUtils.clamp(p.v + (gapBehind0 - 2.5) * 1.6, 0, top * 1.08);
      else {
        // 前に出てしまったら、プレイヤーの前をふさいで少し遅く走る（後ろに下がりすぎない）
        const gapAhead = -dist - (pc.L + p.L) / 2;
        pc.desired = Math.max(0, p.v + (gapAhead - 6) * 0.8 - 6 * KMH);
      }
      // 逮捕ゲージ
      const dd = Math.abs(pc.d - p.d);
      const gapBehind = dist - (pc.L + p.L) / 2;
      const close = (gapBehind > -1 && gapBehind < POLICE.arrestRange && dd < 2.8) || (Math.abs(dist) < 5 && dd < 3.2);
      // 前をふさがれて逃げられないときもゲージがたまる（少しゆっくり）
      const gapAheadP = -dist - (pc.L + p.L) / 2;
      const blocked = gapAheadP > -1 && gapAheadP < 9 && dd < 2.4;
      if (close && p.v < pc.v + 8 * KMH) this.arrest += dt / POLICE.arrestTime;
      else if (blocked) this.arrest += dt / (POLICE.arrestTime * 1.6);
      else this.arrest = Math.max(0, this.arrest - dt * 0.3);
      if (this.arrest >= 1) { this.gameOver('arrest'); return; }
      if (dist > POLICE.escapeDist) this.endChase('escape');
      else if (pc.chaseT > POLICE.chaseTime) this.endChase('giveup');
    } else {
      pc.desired = 60 * KMH;
      if (dist > 260 || dist < -260) { this.removeVehicle(pc); this.police = null; }
    }
  }

  endChase(why) {
    const pc = this.police;
    pc.active = false;
    pc.car.lightbar && (pc.car.lightbar.visible = false);
    this.arrest = 0;
    this.stats.escapes++;
    this.policeTimer = POLICE.interval[0] + Math.random() * (POLICE.interval[1] - POLICE.interval[0]);
    this.hud.police(false);
    this.hud.flash(why === 'escape' ? '😎 パトカーを振り切った！' : '😮‍💨 パトカーが追跡をあきらめた', 'good');
  }

  // 車が斜めを向いているぶん、当たり判定の箱を広げる
  extents(v) {
    const c = Math.abs(Math.cos(v.psi || 0)), sn = Math.abs(Math.sin(v.psi || 0));
    return { hl: v.L / 2 * c + v.W / 2 * sn, hw: v.W / 2 * c + v.L / 2 * sn };
  }

  // プレイヤーと各車が「最後に離れていたとき、どちら向きに離れていたか」を覚えておく
  rememberSeparation() {
    const p = this.player, ep = this.extents(p);
    for (const o of this.vehicles) {
      if (o === p) continue;
      const eo = this.extents(o);
      const ds = o.s - p.s, dd = o.d - p.d;
      const gs = Math.abs(ds) - (ep.hl + eo.hl), gd = Math.abs(dd) - (ep.hw + eo.hw);
      if (gs > 0.3 || gd > 0.3) o.touching = false;   // 30cm 以上離れたら「離れた」とみなす
      if (gs >= 0 || gd >= 0) {
        const axis = gs >= 0 && gd >= 0 ? (gs / (p.L + o.L) > gd / (p.W + o.W) ? 's' : 'd') : gs >= 0 ? 's' : 'd';
        o.sepMem = { axis, sgnS: Math.sign(ds) || 1, sgnD: Math.sign(dd) || 1 };
      }
    }
  }

  collisions(dt) {
    const p = this.player;
    // 何台かに同時に当たったときの押し合いを解消するため、数回くり返す
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      for (const o of this.vehicles) {
        if (o === p) continue;
        if (this.resolvePlayerHit(p, o, pass === 0)) any = true;
      }
      if (!any) break;
    }
    this.separateNPCs();
    this.rememberSeparation();
    if (this.sideCD) this.sideCD = Math.max(0, this.sideCD - dt);
    if (this.rearCD) this.rearCD = Math.max(0, this.rearCD - dt);
  }

  // 前後・左右のどちら向きの衝突かは「1ステップ前にどちら向きに離れていたか」で決める。
  // 押し出す向きも1ステップ前の位置関係から決めるので、めり込んでも反対側へワープしない。
  collisionAxis(a, b) {
    const pds = (b.ps ?? b.s) - (a.ps ?? a.s), pdd = (b.pd ?? b.d) - (a.pd ?? a.d);
    const wasApartS = Math.abs(pds) >= (a.L + b.L) / 2 - 0.02;
    const wasApartD = Math.abs(pdd) >= (a.W + b.W) / 2 - 0.02;
    const ds = b.s - a.s, dd = b.d - a.d;
    let axis;
    if (wasApartD && !wasApartS) axis = 'd';
    else if (wasApartS && !wasApartD) axis = 's';
    else {
      const ox = (a.L + b.L) / 2 - Math.abs(ds), oy = (a.W + b.W) / 2 - Math.abs(dd);
      axis = ox / (a.L + b.L) < oy / (a.W + b.W) ? 's' : 'd';
    }
    const sgnS = Math.sign(wasApartS ? pds : ds) || 1;
    const sgnD = Math.sign(wasApartD ? pdd : dd) || 1;
    return { axis, sgnS, sgnD };
  }

  resolvePlayerHit(p, o, effects) {
    const ds = o.s - p.s, dd = o.d - p.d;
    const ep = this.extents(p), eo = this.extents(o);
    const sumL = ep.hl + eo.hl, sumW = ep.hw + eo.hw;
    const ox = sumL - Math.abs(ds);
    const oy = sumW - Math.abs(dd);
    if (ox <= 0 || oy <= 0) return false;
    const massP = p.def.armor, massO = o.def.armor;
    // 向きは「最後に離れていたときの位置関係」で決める（めり込んでも反対側へ抜けない）
    const { axis, sgnS, sgnD } = o.sepMem || this.collisionAxis(p, o);
    // ぶつかった瞬間だけ衝突として数える（くっついて押しているあいだは数えない）
    const firstTouch = !o.touching;
    o.touching = true;
    if (axis === 's') {
      // 前後の衝突（sgnS>0 なら相手が前）
      const front = sgnS > 0;
      const pen = sumL - sgnS * ds;   // 正しい向きで測っためり込み量
      const sep = pen + 0.05;
      p.s -= sgnS * sep * 0.7; o.s += sgnS * sep * 0.3;
      const rel = front ? p.v - o.v : o.v - p.v;
      if (rel > 0) {
        const k = massO / (massP + massO);
        const vp = p.v, vo = o.v;
        p.v = Math.max(0, front ? vp - rel * k * 1.1 : vp + rel * k * 0.9);
        o.v = Math.max(0, front ? vo + rel * (1 - k) * 0.9 : vo - rel * (1 - k) * 1.1);
        if (effects && rel > 1.5 && !this.rearCD && (firstTouch || rel > 4)) {
          this.rearCD = 0.5;
          this.hit(Math.min(40, rel * 2.2), 1);
          this.sound.crash(rel / 10);
          this.stats.crashes++;
          if (o.kind === 'npc') { o.pressure = Math.min(100, o.pressure + 25); o.car.setHazard(true); o.hazardT = 3; }
          if (o.kind === 'police' && o.active) this.arrest = Math.min(0.99, this.arrest + 0.35);
        }
      }
      // ぶつかった相手の車線変更はやめさせる（めり込み続けないように）
      if (o.laneT !== undefined && o.laneT < 1) { o.laneFrom = o.laneTo = o.d; o.laneT = 1; }
    } else {
      // 横の接触（sgnD>0 なら相手が右）
      const pen = sumW - sgnD * dd;
      const sep = pen + 0.05;
      // ガードレールに押しつけられているときは、相手の方を全部押し戻す
      const lim = RAIL - 0.2 - p.W / 2;
      const atWall = Math.abs(p.d) >= lim - 0.02 && Math.sign(p.d) === -sgnD;
      const kp = atWall ? 0 : 0.7;
      p.d -= sgnD * sep * kp;
      o.d += sgnD * sep * (1 - kp);
      p.d = THREE.MathUtils.clamp(p.d, -lim, lim);
      if (o.laneT !== undefined) this.steerAway(o, p, sgnD);
      const latV = Math.abs(p.v * Math.sin(p.psi));
      if (Math.sign(p.psi) === sgnD) p.psi *= -0.3;
      p.v *= 0.97;
      if (effects && !this.sideCD && (firstTouch || latV > 3)) {
        this.hit(1.5 + latV * 2.5, 2);
        this.sound.crash(0.4);
        this.sideCD = 0.4;
        if (o.kind === 'npc') { o.pressure = Math.min(100, o.pressure + 20); if (o.honkCD <= 0) { this.sound.honkBack(1); o.honkCD = 2; } }
        if (o.kind === 'police' && o.active) this.arrest = Math.min(0.99, this.arrest + 0.25);
      }
    }
    return true;
  }

  // 横から当たられた車は、相手から離れる側の車線（なければ路肩）へ逃げる
  steerAway(o, p, side) {
    const minGap = (o.W + p.W) / 2 + 0.3;
    const cands = [...LANES, -6.4].filter(c => (c - p.d) * side >= minGap).sort((a, b) => Math.abs(a - o.d) - Math.abs(b - o.d));
    o.laneFrom = o.laneTo = o.d; o.laneT = 1;
    if (cands.length) {
      const t = cands[0];
      if (Math.abs(t - o.d) > 0.05) this.startLaneChange(o, t, Math.max(0.8, Math.abs(t - o.d) / 2.5));
      if (o.kind === 'npc' || o.kind === 'police') o.lane = t < -5 ? -1 : this.nearestLane(t);
    }
    o.thinkT = Math.max(o.thinkT || 0, 1.5);
  }

  // 一般車どうし・パトカーが重ならないようにする（ダメージなし）
  separateNPCs() {
    const vs = this.vehicles;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i];
      if (a.kind === 'player') continue;
      for (let j = i + 1; j < vs.length; j++) {
        const b = vs[j];
        if (b.kind === 'player') continue;
        const ds = b.s - a.s, dd = b.d - a.d;
        const ox = (a.L + b.L) / 2 - Math.abs(ds), oy = (a.W + b.W) / 2 - Math.abs(dd);
        if (ox <= 0 || oy <= 0) continue;
        const { axis, sgnS, sgnD } = this.collisionAxis(a, b);
        if (axis === 's') {
          const pen = (a.L + b.L) / 2 - sgnS * ds + 0.05;
          a.s -= sgnS * pen * 0.5; b.s += sgnS * pen * 0.5;
          const back = sgnS > 0 ? a : b, fwd = sgnS > 0 ? b : a;
          back.v = Math.min(back.v, fwd.v);
        } else {
          const pen = (a.W + b.W) / 2 - sgnD * dd + 0.05;
          a.d -= sgnD * pen * 0.5; b.d += sgnD * pen * 0.5;
          for (const c of [a, b]) if (c.laneT < 1) { c.laneFrom = c.laneTo = c.d; c.laneT = 1; }
        }
      }
    }
  }

  manageTraffic() {
    const p = this.player;
    for (const v of [...this.vehicles]) {
      if (v.kind !== 'npc') continue;
      if (v.s < p.s - 220 || v.s > p.s + 800) this.removeVehicle(v);
    }
    const npcs = this.vehicles.filter(v => v.kind === 'npc').length;
    if (npcs < this.npcCount()) {
      const behind = p.v < 75 * KMH && Math.random() < 0.3;
      this.spawnNPC(false, behind);
    }
  }

  // ---------- カメラ ----------
  updateCamera(dt) {
    const p = this.player, car = p.car;
    const cam = this.camera;
    car.group.updateMatrixWorld(true);
    let fov = 62;
    let view = this.view;
    let dashTarget = null;
    if (view === 'dashcam') {
      let best = null, bd = 90;
      for (const o of this.vehicles) {
        if (o.kind === 'player') continue;
        const g = o.s - p.s;
        if (g > 0 && g < bd && Math.abs(o.d - p.d) < 6) { bd = g; best = o; }
      }
      dashTarget = best;
      if (!best) view = 'chase';
      this.hud.dashcamStatus(!!best);
    }
    const kmh = p.v * 3.6;
    if (view === 'cockpit') {
      const e = car.eye;
      this.tmp.set(e.x, e.y, e.z);
      car.body.localToWorld(this.tmp);
      cam.position.copy(this.tmp);
      cam.quaternion.copy(car.group.quaternion);
      cam.quaternion.multiply(this.tmpQ || (this.tmpQ = new THREE.Quaternion()).setFromEuler(new THREE.Euler(-0.07 + car.body.rotation.x, 0, car.body.rotation.z)));
      fov = 68 + kmh * 0.03;
    } else if (view === 'dashcam') {
      const o = dashTarget;
      o.car.group.updateMatrixWorld(true);
      const t = o.def;
      const y = t.truck ? 2.2 : t.hb + (t.H - t.hb) * 0.55;
      const z = t.truck ? t.L / 2 - 0.3 : t.L / 2 - (t.rb || 0) - 0.35;
      this.tmp.set(0.2, y, z);
      o.car.group.localToWorld(this.tmp);
      cam.position.copy(this.tmp);
      cam.quaternion.copy(o.car.group.quaternion);
      cam.quaternion.multiply(this.tmpQ2 || (this.tmpQ2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)));
      cam.quaternion.multiply(this.tmpQ3 || (this.tmpQ3 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.06)));
      fov = 92;
    } else {
      const top = view === 'top';
      const back = top ? 14 + p.L * 0.5 : 5.8 + p.L * 0.65;
      const up = top ? 10 + p.def.H : 2.1 + p.def.H * 1.0;
      const b = roadBasis(p.s);
      const fwd = this.tmp2.copy(b.T);
      // 車の向きにも少し追従
      fwd.applyAxisAngle(new THREE.Vector3(0, 1, 0), -p.psi * 0.6);
      const want = this.tmp.copy(car.group.position).addScaledVector(fwd, -back);
      want.y += up;
      const look = car.group.position.clone().addScaledVector(fwd, top ? 10 : 14);
      look.y += top ? 0 : 0.6;
      if (this.snapCamera) { this.camPos.copy(want); this.camLook.copy(look); }
      const k = 1 - Math.exp(-dt * (top ? 4 : 7));
      this.camPos.lerp(want, k);
      this.camLook.lerp(look, 1 - Math.exp(-dt * 12));
      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      fov = (top ? 55 : 60) + kmh * 0.06;
    }
    this.snapCamera = false;
    if (this.shake > 0) {
      cam.position.x += (Math.random() - 0.5) * this.shake * 0.4;
      cam.position.y += (Math.random() - 0.5) * this.shake * 0.4;
      this.shake = Math.max(0, this.shake - dt * 1.5);
    }
    // 高速の振動
    if (view === 'cockpit' && kmh > 120) cam.position.y += (Math.random() - 0.5) * 0.004 * (kmh - 120) / 60;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix(); }
    this.renderView = view;
  }

  renderMirror() {
    const p = this.player;
    if (this.renderView !== 'cockpit' || !p.car.interior) return;
    this.frame++;
    if (this.quality !== 'high' && this.frame % 2) return;
    const car = p.car;
    const e = car.eye;
    this.tmp.set(0.0, e.y + 0.1, e.z + 0.3);
    car.body.localToWorld(this.tmp);
    this.mirrorCam.position.copy(this.tmp);
    this.mirrorCam.quaternion.copy(car.group.quaternion);
    this.mirrorCam.quaternion.multiply(this.tmpQ2 || (this.tmpQ2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)));
    this.mirrorCam.rotateX(-0.04);
    car.interior.group.visible = false;
    const vis = car.body.visible;
    car.body.visible = false;
    this.renderer.setRenderTarget(this.mirrorRT);
    this.renderer.render(this.scene, this.mirrorCam);
    this.renderer.setRenderTarget(null);
    car.body.visible = vis;
    car.interior.group.visible = true;
  }

  updateSound(dt, inp) {
    const s = this.sound;
    if (!s.ready) return;
    const p = this.player;
    this.gear = s.engine(p.v, inp.throttle, p.def);
    s.horn(inp.horn);
    s.squeal(clamp(this.squealAmt - 0.4, 0, 1));
    const pc = this.police;
    if (pc && pc.active) {
      const dist = Math.hypot(p.s - pc.s, p.d - pc.d);
      s.siren(true, dist, (pc.d - p.d) / 8, dt);
    } else s.siren(false);
  }

  gameOver(why) {
    if (this.over) return;
    this.over = true;
    this.sound.stopLoops();
    if (why === 'wreck') this.sound.crash(1.5);
    this.hud.gameOver(why, this.stats);
  }
}
