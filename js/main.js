import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { CAR_TYPES, PAINTS, FINISHES } from './config.js';
import { createCar, setCarQuality, setHeadlights } from './car.js';
import { Game } from './game.js';
import { HUD } from './hud.js';
import { Input } from './input.js';
import { Sound } from './audio.js';

const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem('aori.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('aori.' + k, JSON.stringify(v)); } catch (e) { } },
};

const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

window.addEventListener('error', e => showError(e.message));
window.addEventListener('unhandledrejection', e => showError(String(e.reason)));
function showError(msg) {
  const el = $('#error');
  el.textContent = 'エラー: ' + msg;
  el.classList.remove('hidden');
}

// ---------- 設定 ----------
const cfg = Object.assign({
  type: 'sedan', color: '#b0101a', finish: 'solid', time: 'day', weather: 'clear',
  quality: 'auto',
}, store.get('cfg', {}));
const quality = cfg.quality === 'auto' ? (isTouch ? 'mid' : 'high') : cfg.quality;
setCarQuality(quality);

// ---------- 描画の準備 ----------
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = quality !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const maxDPR = quality === 'high' ? Math.min(devicePixelRatio, 2) : quality === 'mid' ? Math.min(devicePixelRatio, 1.5) : 1;
let dpr = maxDPR;
renderer.setPixelRatio(dpr);

const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 3000);
const scene = new THREE.Scene();

let composer = null, bloom = null;
if (quality === 'high') {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.5, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  garageCam.aspect = w / h;
  garageCam.updateProjectionMatrix();
  if (composer) { composer.setPixelRatio(dpr); composer.setSize(w, h); }
  const portrait = h > w;
  $('#rotate-hint').classList.toggle('hidden', !(portrait && isTouch && state === 'play'));
}

// ---------- ガレージ ----------
const garageScene = new THREE.Scene();
const garageCam = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
function buildGarage() {
  garageScene.background = new THREE.Color(0x0d0f14);
  garageScene.fog = new THREE.Fog(0x0d0f14, 14, 40);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.BoxGeometry(40, 16, 40), new THREE.MeshBasicMaterial({ color: 0x15171c, side: THREE.BackSide })));
  const panel = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(3) });
  const p1 = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), panel); p1.position.set(0, 7.8, 0); p1.rotation.x = Math.PI / 2; env.add(p1);
  const p2 = new THREE.Mesh(new THREE.PlaneGeometry(10, 4), panel); p2.position.set(-19.8, 4, 0); p2.rotation.y = Math.PI / 2; env.add(p2);
  const p3 = new THREE.Mesh(new THREE.PlaneGeometry(10, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd2b0).multiplyScalar(2) })); p3.position.set(19.8, 3, 4); p3.rotation.y = -Math.PI / 2; env.add(p3);
  const p4 = new THREE.Mesh(new THREE.PlaneGeometry(30, 1.2), panel); p4.position.set(0, 2.5, -19.8); env.add(p4);
  garageScene.environment = pm.fromScene(env, 0.03).texture;

  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.35, metalness: 0.2 }));
  floor.receiveShadow = true;
  garageScene.add(floor);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.3, 0.08, 64), new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.25, metalness: 0.7 }));
  disc.position.y = 0.04;
  disc.receiveShadow = true;
  garageScene.add(disc);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.25, 0.025, 8, 96).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
  ring.position.y = 0.085;
  garageScene.add(ring);
  garageScene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 0.6));
  const key = new THREE.SpotLight(0xffffff, 380, 30, 0.6, 0.6, 1.6);
  key.position.set(3, 9, 4);
  key.castShadow = quality !== 'low';
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0003;
  garageScene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc0ff, 1.2);
  rim.position.set(-5, 4, -6);
  garageScene.add(rim);
  garageScene.userData.turn = new THREE.Group();
  garageScene.userData.turn.position.y = 0.08;
  garageScene.add(garageScene.userData.turn);
}

let previewCar = null;
let orbit = { yaw: 0.7, pitch: 0.18, auto: true, dragging: false, lx: 0 };
function updatePreview() {
  const turn = garageScene.userData.turn;
  if (previewCar) { turn.remove(previewCar.group); previewCar.dispose(); }
  setHeadlights(false);
  previewCar = createCar(cfg.type, cfg.color, cfg.finish, { seed: 7 });
  previewCar.group.traverse(o => { if (o.isMesh) o.castShadow = true; });
  previewCar.setHeadlights(true);
  turn.add(previewCar.group);
}

function garageFrame(dt) {
  const t = CAR_TYPES[cfg.type];
  if (orbit.auto) orbit.yaw += dt * 0.25;
  const dist = (t.L * 1.6 + 4.5) * (innerHeight > innerWidth ? 1.5 : 1);
  const panelShift = innerHeight > innerWidth ? 0 : 1;
  const tgt = new THREE.Vector3(0, t.H * 0.42, 0);
  garageCam.position.set(Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * dist, tgt.y + Math.sin(orbit.pitch) * dist, Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * dist);
  garageCam.lookAt(tgt);
  // パネルの分だけ車を左に寄せる
  garageCam.setViewOffset(innerWidth, innerHeight, panelShift ? innerWidth * 0.21 : 0, innerHeight > innerWidth ? innerHeight * 0.2 : 0, innerWidth, innerHeight);
  if (previewCar) previewCar.update(dt, 0, 0, 0, 0);
  renderer.toneMappingExposure = 1.0;
  renderer.render(garageScene, garageCam);
}

canvas.addEventListener('pointerdown', e => { if (state !== 'garage') return; orbit.dragging = true; orbit.auto = false; orbit.lx = e.clientX; orbit.ly = e.clientY; });
addEventListener('pointermove', e => {
  if (!orbit.dragging) return;
  orbit.yaw -= (e.clientX - orbit.lx) * 0.008;
  orbit.pitch = THREE.MathUtils.clamp(orbit.pitch + (e.clientY - orbit.ly) * 0.004, 0.02, 0.8);
  orbit.lx = e.clientX; orbit.ly = e.clientY;
});
addEventListener('pointerup', () => { orbit.dragging = false; });

// ---------- ガレージUI ----------
function chips(el, items, current, onPick) {
  el.innerHTML = '';
  for (const [key, label] of items) {
    const b = document.createElement('button');
    b.textContent = label;
    b.classList.toggle('on', key === current);
    b.onclick = () => { onPick(key); [...el.children].forEach(c => c.classList.toggle('on', c === b)); };
    el.appendChild(b);
  }
}

function renderStats() {
  const t = CAR_TYPES[cfg.type];
  $('#type-desc').textContent = t.desc;
  const rows = [
    ['最高速', t.topSpeed / 260], ['加速', t.accel / 12], ['ハンドル', t.steer / 1.2], ['威圧感', t.intimidation / 1.9], ['頑丈さ', t.armor / 2.3],
  ];
  $('#stats').innerHTML = rows.map(([n, v]) => `<span>${n}</span><div class="sb"><i style="width:${Math.round(v * 100)}%"></i></div>`).join('');
}

function initGarageUI() {
  chips($('#types'), Object.entries(CAR_TYPES).map(([k, v]) => [k, v.name]), cfg.type, k => { cfg.type = k; save(); renderStats(); updatePreview(); });
  renderStats();
  const sw = $('#colors');
  sw.innerHTML = '';
  for (const p of PAINTS) {
    const b = document.createElement('button');
    b.style.background = p.finish === 'matte' ? p.color : `radial-gradient(circle at 35% 30%, #ffffff88, ${p.color} 45%, ${p.color})`;
    b.title = p.name;
    b.classList.toggle('on', p.color === cfg.color);
    b.onclick = () => {
      cfg.color = p.color; cfg.finish = p.finish; save();
      [...sw.children].forEach(c => c.classList.toggle('on', c === b));
      $('#color-pick').value = p.color;
      renderFinish();
      updatePreview();
    };
    sw.appendChild(b);
  }
  $('#color-pick').value = cfg.color;
  $('#color-pick').addEventListener('input', e => {
    cfg.color = e.target.value; save();
    [...sw.children].forEach(c => c.classList.remove('on'));
    updatePreview();
  });
  renderFinish();
  chips($('#times'), [['day', '☀️ 昼'], ['dusk', '🌇 夕方'], ['night', '🌙 夜']], cfg.time, k => { cfg.time = k; save(); });
  chips($('#weathers'), [['clear', '晴れ'], ['rain', '☔ 雨']], cfg.weather, k => { cfg.weather = k; save(); });
  chips($('#qualities'), [['auto', 'おまかせ'], ['low', '軽い'], ['mid', 'ふつう'], ['high', 'きれい']], cfg.quality, k => {
    cfg.quality = k; save();
    // 画質は作り直しが必要なので再読み込み
    location.reload();
  });
  const best = store.get('best', 0);
  $('#best').textContent = best ? `自己ベスト ${best}台` : '';
}
function renderFinish() {
  chips($('#finishes'), Object.entries(FINISHES), cfg.finish, k => { cfg.finish = k; save(); updatePreview(); });
}
function save() { store.set('cfg', cfg); }

// ---------- ゲーム ----------
const hud = new HUD();
const input = new Input();
const sound = new Sound();
input.bindTouch(document);
const game = new Game({ renderer, scene, camera, quality, sound, hud, input });
let state = 'loading';

function show(id, on) { $(id).classList.toggle('hidden', !on); }

function startGame() {
  sound.init();
  input.reset();
  show('#garage', false);
  show('#gameover', false);
  show('#pause', false);
  show('#hud', true);
  state = 'play';
  game.start({ ...cfg });
  if (bloom) {
    bloom.strength = cfg.time === 'night' ? 0.85 : cfg.time === 'dusk' ? 0.55 : 0.28;
    bloom.threshold = cfg.time === 'night' ? 0.75 : 0.92;
  }
  resize();
  tryFullscreen();
}

function tryFullscreen() {
  if (!isTouch) return;
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen) {
    el.requestFullscreen({ navigationUI: 'hide' }).then(() => {
      if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => { });
    }).catch(() => { });
  }
}

function toGarage() {
  sound.stopLoops();
  state = 'garage';
  show('#hud', false); show('#gameover', false); show('#pause', false);
  show('#garage', true);
  const best = store.get('best', 0);
  $('#best').textContent = best ? `自己ベスト ${best}台` : '';
  updatePreview();
  resize();
}

function pause(on) {
  if (state !== 'play' && state !== 'paused') return;
  if (game.over) return;
  state = on ? 'paused' : 'play';
  show('#pause', on);
  if (on) sound.stopLoops();
  input.reset();
}

$('#btn-start').onclick = startGame;
$('#btn-retry').onclick = startGame;
$('#btn-garage').onclick = toGarage;
$('#btn-quit').onclick = toGarage;
$('#btn-resume').onclick = () => pause(false);
$('#btn-pause').onclick = () => pause(state === 'play');
$('#btn-view').onclick = () => game.nextView();
$('#btn-mute').onclick = () => {
  const m = !store.get('muted', false);
  store.set('muted', m);
  sound.setMuted(m);
  $('#btn-mute').textContent = m ? '🔇 音なし' : '🔊 音あり';
};
if (store.get('muted', false)) { sound.setMuted(true); $('#btn-mute').textContent = '🔇 音なし'; }
input.onView = () => { if (state === 'play') game.nextView(); };
input.onPause = () => pause(state === 'play');
document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') pause(true); });
addEventListener('resize', resize);

// ---------- ループ ----------
let last = performance.now();
let fpsAcc = 0, fpsN = 0, fpsT = 0;
function loop(now) {
  requestAnimationFrame(loop);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  if (state === 'garage') { garageFrame(dt); return; }
  if (state === 'play' || state === 'paused' || game.over) {
    if (state === 'play') {
      // 物理は細かく刻む
      const steps = Math.ceil(dt / (1 / 60));
      for (let i = 0; i < steps; i++) game.update(dt / steps);
    }
    game.renderMirror();
    if (composer) composer.render(); else renderer.render(scene, camera);
    // 重いときは解像度を下げる
    fpsAcc += dt; fpsN++;
    fpsT += dt;
    if (fpsT > 2) {
      const fps = fpsN / fpsAcc;
      if (fps < 42 && dpr > 0.75) { dpr = Math.max(0.75, dpr - 0.15); renderer.setPixelRatio(dpr); resize(); }
      else if (fps > 57 && dpr < maxDPR) { dpr = Math.min(maxDPR, dpr + 0.1); renderer.setPixelRatio(dpr); resize(); }
      fpsAcc = 0; fpsN = 0; fpsT = 0;
    }
  }
}

buildGarage();
initGarageUI();
resize();
updatePreview();
state = 'garage';
show('#loading', false);
show('#garage', true);
requestAnimationFrame(loop);

// デバッグ用（ブラウザのコンソールから触れる）
window.__aori = { game, cfg, startGame, toGarage };
