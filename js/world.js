// 高速道路・景色・空・天気
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { LANE_W, ROAD_EDGE, SHOULDER, RAIL } from './config.js';
import { rng, makeAsphalt, makeGrass, makeConcrete, makeRadial, makeSign, makeStarsGeometry } from './textures.js';

// ---------- 道路の形（ゆるいカーブとアップダウン） ----------
export function roadX(s) {
  return 60 * Math.sin(s / 700) + 25 * Math.sin(s / 310 + 1.3) + 8 * Math.sin(s / 130 + 0.4);
}
export function roadDX(s) {
  return 60 / 700 * Math.cos(s / 700) + 25 / 310 * Math.cos(s / 310 + 1.3) + 8 / 130 * Math.cos(s / 130 + 0.4);
}
export function roadDDX(s) {
  return -60 / 490000 * Math.sin(s / 700) - 25 / 96100 * Math.sin(s / 310 + 1.3) - 8 / 16900 * Math.sin(s / 130 + 0.4);
}
export function roadY(s) {
  return 7 * Math.sin(s / 520) + 3 * Math.sin(s / 240 + 2.0);
}
export function roadDY(s) {
  return 7 / 520 * Math.cos(s / 520) + 3 / 240 * Math.cos(s / 240 + 2.0);
}

const _T = new THREE.Vector3(), _R = new THREE.Vector3(), _U = new THREE.Vector3(), _Z = new THREE.Vector3();
const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _Y = new THREE.Vector3(0, 1, 0);

// 道路座標 (s=進んだ距離, d=横位置 右が+) → ワールド座標
export function roadPoint(s, d, out = new THREE.Vector3()) {
  const fp = roadDX(s);
  const n = Math.hypot(1, fp);
  return out.set(roadX(s) + d / n, roadY(s), -s + d * fp / n);
}

export function roadBasis(s) {
  const fp = roadDX(s), gp = roadDY(s);
  _T.set(fp, gp, -1).normalize();
  _R.set(1, 0, fp).normalize();
  _Z.copy(_T).negate();
  _U.crossVectors(_Z, _R);
  return { T: _T, R: _R, U: _U, Z: _Z };
}

// 物体を道路の上に置く（psi = 道路に対する向き、右向きが+）
export function placeOnRoad(obj, s, d, psi = 0, y = 0) {
  roadPoint(s, d, obj.position);
  obj.position.y += y;
  const b = roadBasis(s);
  _M.makeBasis(b.R, b.U, b.Z);
  obj.quaternion.setFromRotationMatrix(_M);
  if (psi) obj.quaternion.multiply(_Q.setFromAxisAngle(_Y, -psi));
}

// ---------- チャンク（道路を120mずつ作っては消す） ----------
const CH = 120;
const STEP = 4;

function ribbon(s0, s1, cols, uFn, vScale) {
  const rows = Math.round((s1 - s0) / STEP) + 1;
  const nc = cols.length;
  const pos = new Float32Array(rows * nc * 3);
  const uv = new Float32Array(rows * nc * 2);
  const p = new THREE.Vector3();
  for (let i = 0; i < rows; i++) {
    const s = s0 + i * STEP;
    for (let j = 0; j < nc; j++) {
      const [d, y] = cols[j];
      roadPoint(s, d, p);
      const k = i * nc + j;
      pos[k * 3] = p.x; pos[k * 3 + 1] = p.y + y; pos[k * 3 + 2] = p.z;
      uv[k * 2] = uFn(d, j);
      uv[k * 2 + 1] = s / vScale;
    }
  }
  const idx = [];
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < nc - 1; j++) {
      const a = i * nc + j, b = a + 1, c = a + nc, e = c + 1;
      idx.push(a, b, c, b, e, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function stripQuads(list) {
  // list: [ [s0, s1, d0, d1, y], ... ] を平たい四角形の集まりにする
  const pos = [], idx = [], nor = [], uvs = [];
  const p = new THREE.Vector3();
  let k = 0;
  for (const [s0, s1, d0, d1, y] of list) {
    const segs = Math.max(1, Math.ceil((s1 - s0) / STEP));
    for (let i = 0; i <= segs; i++) {
      const s = s0 + (s1 - s0) * i / segs;
      for (const d of [d0, d1]) {
        roadPoint(s, d, p);
        pos.push(p.x, p.y + y, p.z);
        nor.push(0, 1, 0);
        uvs.push(0, 0);
      }
    }
    for (let i = 0; i < segs; i++) {
      const a = k + i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    k += (segs + 1) * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  return g;
}

const SIGN_TEXTS = [
  [['屈服台', '8 km'], ['譲谷 JCT', '15 km']],
  [['車間', '3 km'], ['煽田', '21 km']],
  [['パッシング', '5 km'], ['クラクション', '12 km']],
  [['逃走 IC', '2 km'], ['安全運転', '99 km']],
];

// ---------- 木のジオメトリ生成（頂点カラー付き・共有用） ----------
function vertexNoise(x, y, z, seed) {
  return (
    Math.sin(x * 4.3 + y * 2.7 + seed) * 0.45 +
    Math.cos(y * 5.1 - z * 3.9 + seed * 1.7) * 0.35 +
    Math.sin(z * 6.2 + x * 3.4 - seed * 2.3) * 0.2
  );
}

function weldGeometry(geo) {
  const pos = geo.attributes.position;
  const srcIdx = geo.index;
  const count = srcIdx ? srcIdx.count : pos.count;
  const map = new Map();
  const newPos = [];
  const newIdx = [];
  for (let i = 0; i < count; i++) {
    const vi = srcIdx ? srcIdx.getX(i) : i;
    const x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi);
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let ni = map.get(key);
    if (ni === undefined) {
      ni = newPos.length / 3;
      map.set(key, ni);
      newPos.push(x, y, z);
    }
    newIdx.push(ni);
  }
  geo.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(newPos, 3));
  out.setIndex(newIdx);
  return out;
}

function colorGeometry(geo, fn) {
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    fn(pos.getX(i), pos.getY(i), pos.getZ(i), c, i);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

function mergeParts(parts) {
  let totalVerts = 0, totalIdx = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const idx = new (totalVerts > 65535 ? Uint32Array : Uint16Array)(totalIdx);
  let vOff = 0, iOff = 0;
  for (const g of parts) {
    const vc = g.attributes.position.count;
    pos.set(g.attributes.position.array, vOff * 3);
    nor.set(g.attributes.normal.array, vOff * 3);
    col.set(g.attributes.color.array, vOff * 3);
    if (g.index) {
      const gi = g.index.array;
      for (let i = 0; i < gi.length; i++) idx[iOff++] = gi[i] + vOff;
    } else {
      for (let i = 0; i < vc; i++) idx[iOff++] = vOff + i;
    }
    vOff += vc;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

function normalizeTreeHeight(geo) {
  const pa = geo.attributes.position;
  let maxY = 0;
  for (let i = 0; i < pa.count; i++) if (pa.getY(i) > maxY) maxY = pa.getY(i);
  if (maxY > 0) {
    const inv = 1 / maxY;
    for (let i = 0; i < pa.count; i++) {
      pa.setXYZ(i, pa.getX(i) * inv, pa.getY(i) * inv, pa.getZ(i) * inv);
    }
    pa.needsUpdate = true;
    geo.computeBoundingSphere();
  }
  return geo;
}

function makeBranchGeo(p0, p1, r0, r1, segs, cBot, cTop) {
  const dir = new THREE.Vector3().subVectors(p1, p0);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, segs, 1, true);
  g.translate(0, len * 0.5, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(_Y, dir.clone().normalize());
  const m = new THREE.Matrix4().compose(p0, q, new THREE.Vector3(1, 1, 1));
  g.applyMatrix4(m);
  g.computeVertexNormals();
  const y0 = Math.min(p0.y, p1.y), dy = Math.max(1e-4, Math.abs(p1.y - p0.y));
  return colorGeometry(g, (x, y, z, out) => {
    const t = THREE.MathUtils.clamp((y - y0) / dy, 0, 1);
    out.copy(cBot).lerp(cTop, t);
  });
}

// スギ / ヒノキ（高さ1に正規化、約264三角形）
function makeCedarGeometry() {
  const r = rng(101);
  const parts = [];
  const cTrunkBot = new THREE.Color(0x3a281c);
  const cTrunkTop = new THREE.Color(0x523b2a);
  const cDark = new THREE.Color(0x1b2e18);
  const cMid = new THREE.Color(0x2f4d26);
  const cLight = new THREE.Color(0x4f7337);

  parts.push(makeBranchGeo(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0.86, 0),
    0.032, 0.008, 6, cTrunkBot, cTrunkTop
  ));

  const tiers = 7;
  const segs = 9;
  const c = new THREE.Color();
  for (let t = 0; t < tiers; t++) {
    const u = t / (tiers - 1);
    const yBase = 0.17 + u * 0.65;
    const tierH = (0.24 - u * 0.065) * (0.92 + r() * 0.16);
    const rad = (0.245 * (1 - u * 0.72) + 0.025) * (0.9 + r() * 0.2);
    const yaw = t * 1.15 + r() * 0.65;
    const ox = (r() - 0.5) * 0.016 * (1 - u * 0.5);
    const oz = (r() - 0.5) * 0.016 * (1 - u * 0.5);

    const pos = [];
    const col = [];
    const idx = [];

    // 頂点
    pos.push(ox, yBase + tierH, oz);
    c.copy(cMid).lerp(cLight, 0.25 + u * 0.65);
    col.push(c.r, c.g, c.b);

    const lobes = [];
    for (let j = 0; j < segs; j++) {
      lobes.push(0.84 + 0.28 * (0.5 + 0.5 * Math.sin(j * 2.4 + t * 1.7)) + (r() - 0.5) * 0.12);
    }

    // 中間リング
    for (let j = 0; j < segs; j++) {
      const a = yaw + (j / segs) * Math.PI * 2;
      const mr = rad * 0.56 * (0.9 + 0.12 * lobes[j]);
      const my = yBase + tierH * (0.48 + (r() - 0.5) * 0.06);
      pos.push(ox + Math.cos(a) * mr, my, oz + Math.sin(a) * mr);
      c.copy(cDark).lerp(cMid, 0.55 + u * 0.35).lerp(cLight, u * 0.25);
      col.push(c.r, c.g, c.b);
    }

    // 外側の垂れるふち
    for (let j = 0; j < segs; j++) {
      const a = yaw + (j / segs) * Math.PI * 2 + (r() - 0.5) * 0.08;
      const or = rad * lobes[j];
      const droop = (0.022 + 0.014 * lobes[j]) * (1 - u * 0.45);
      pos.push(ox + Math.cos(a) * or, yBase - droop, oz + Math.sin(a) * or);
      const tipBright = THREE.MathUtils.clamp(0.42 + u * 0.45 + (lobes[j] - 0.85) * 0.55, 0.25, 1);
      c.copy(cMid).lerp(cLight, tipBright);
      col.push(c.r, c.g, c.b);
    }

    // 下側中心（暗い影）
    const botIdx = 1 + segs * 2;
    pos.push(ox, yBase + tierH * 0.14, oz);
    col.push(cDark.r, cDark.g, cDark.b);

    for (let j = 0; j < segs; j++) {
      const jn = (j + 1) % segs;
      const m0 = 1 + j, m1 = 1 + jn;
      const o0 = 1 + segs + j, o1 = 1 + segs + jn;
      idx.push(0, m1, m0);
      idx.push(m0, m1, o0, m1, o1, o0);
      idx.push(botIdx, o0, o1);
    }

    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    tg.setIndex(idx);
    tg.computeVertexNormals();
    parts.push(tg);
  }

  return normalizeTreeHeight(mergeParts(parts));
}

// 広葉樹（高さ1に正規化、約534三角形）
function makeBroadleafGeometry() {
  const r = rng(202);
  const parts = [];
  const cTrunkBot = new THREE.Color(0x3a2c22);
  const cTrunkTop = new THREE.Color(0x574436);
  const cDark = new THREE.Color(0x233819);
  const cMid = new THREE.Color(0x42662b);
  const cLight = new THREE.Color(0x6e9140);

  const p0 = new THREE.Vector3(0, 0, 0);
  const pMid = new THREE.Vector3(0.015, 0.25, -0.01);
  const pTop = new THREE.Vector3(-0.008, 0.46, 0.012);
  parts.push(makeBranchGeo(p0, pMid, 0.064, 0.048, 6, cTrunkBot, cTrunkTop));
  parts.push(makeBranchGeo(pMid, pTop, 0.048, 0.036, 6, cTrunkBot.clone().lerp(cTrunkTop, 0.5), cTrunkTop));

  const branchStarts = [
    new THREE.Vector3(0.0, 0.42, 0.0),
    new THREE.Vector3(-0.005, 0.4, 0.008),
    new THREE.Vector3(-0.005, 0.44, 0.005),
  ];
  const branchTips = [
    new THREE.Vector3(0.21, 0.67, 0.04),
    new THREE.Vector3(-0.15, 0.63, 0.17),
    new THREE.Vector3(-0.06, 0.69, -0.19),
  ];
  for (let b = 0; b < branchTips.length; b++) {
    parts.push(makeBranchGeo(branchStarts[b], branchTips[b], 0.03, 0.014, 5, cTrunkTop, cTrunkBot));
  }

  const clumps = [
    { c: [0.0, 0.81, 0.0], rx: 0.27, ry: 0.2, rz: 0.26 },
    { c: [0.22, 0.67, 0.05], rx: 0.24, ry: 0.19, rz: 0.22 },
    { c: [-0.17, 0.63, 0.18], rx: 0.23, ry: 0.18, rz: 0.23 },
    { c: [-0.07, 0.7, -0.2], rx: 0.23, ry: 0.18, rz: 0.22 },
    { c: [0.14, 0.76, -0.13], rx: 0.2, ry: 0.16, rz: 0.2 },
    { c: [-0.16, 0.75, -0.02], rx: 0.2, ry: 0.16, rz: 0.19 },
  ];
  const crownCenter = new THREE.Vector3(0, 0.68, 0);

  for (let k = 0; k < clumps.length; k++) {
    const cl = clumps[k];
    const seed = 1.7 + k * 3.1;
    const g = weldGeometry(new THREE.IcosahedronGeometry(1, 1));
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const ux = pa.getX(i), uy = pa.getY(i), uz = pa.getZ(i);
      const bump = 1 + vertexNoise(ux, uy, uz, seed) * 0.2;
      pa.setXYZ(i, cl.c[0] + ux * cl.rx * bump, cl.c[1] + uy * cl.ry * bump, cl.c[2] + uz * cl.rz * bump);
    }
    pa.needsUpdate = true;
    g.computeVertexNormals();

    const clumpTint = (r() - 0.5) * 0.12;
    colorGeometry(g, (x, y, z, out) => {
      const dist = Math.hypot(x - crownCenter.x, (y - crownCenter.y) * 1.1, z - crownCenter.z);
      const radial = THREE.MathUtils.clamp(dist / 0.44, 0, 1);
      const hFac = THREE.MathUtils.clamp((y - 0.46) / 0.54, 0, 1);
      const localUp = THREE.MathUtils.clamp(((y - cl.c[1]) / cl.ry) * 0.5 + 0.5, 0, 1);
      const shade = THREE.MathUtils.clamp(0.18 + hFac * 0.42 + radial * 0.24 + localUp * 0.2 + clumpTint, 0, 1);
      if (shade < 0.5) out.copy(cDark).lerp(cMid, shade * 2);
      else out.copy(cMid).lerp(cLight, (shade - 0.5) * 2);
    });
    parts.push(g);
  }

  return normalizeTreeHeight(mergeParts(parts));
}

// 低木・植え込み・笹のやぶ（高さ1に正規化、約168三角形）
function makeShrubGeometry() {
  const r = rng(303);
  const parts = [];
  const cDark = new THREE.Color(0x1d3317);
  const cMid = new THREE.Color(0x375c26);
  const cLight = new THREE.Color(0x61853a);

  const clumps = [
    { c: [0.0, 0.34, 0.0], rx: 0.72, ry: 0.44, rz: 0.66 },
    { c: [0.56, 0.25, 0.28], rx: 0.58, ry: 0.34, rz: 0.52 },
    { c: [-0.54, 0.27, 0.22], rx: 0.6, ry: 0.36, rz: 0.54 },
    { c: [-0.14, 0.24, -0.44], rx: 0.56, ry: 0.32, rz: 0.48 },
  ];

  for (let k = 0; k < clumps.length; k++) {
    const cl = clumps[k];
    const seed = 4.1 + k * 2.7;
    const g = weldGeometry(new THREE.SphereGeometry(1, 7, 4));
    const pa = g.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const ux = pa.getX(i), uy = pa.getY(i), uz = pa.getZ(i);
      const bump = 1 + vertexNoise(ux, uy, uz, seed) * 0.22;
      const x = cl.c[0] + ux * cl.rx * bump;
      let y = cl.c[1] + uy * cl.ry * bump;
      const z = cl.c[2] + uz * cl.rz * bump;
      if (y < -0.05) y = -0.05 + (y + 0.05) * 0.2;
      pa.setXYZ(i, x, y, z);
    }
    pa.needsUpdate = true;
    g.computeVertexNormals();

    const clumpTint = (r() - 0.5) * 0.14;
    colorGeometry(g, (x, y, z, out) => {
      const radial = THREE.MathUtils.clamp(Math.hypot(x, z) / 1.15, 0, 1);
      const hFac = THREE.MathUtils.clamp((y + 0.05) / 0.85, 0, 1);
      const localUp = THREE.MathUtils.clamp(((y - cl.c[1]) / cl.ry) * 0.5 + 0.5, 0, 1);
      const shade = THREE.MathUtils.clamp(0.12 + hFac * 0.48 + radial * 0.22 + localUp * 0.18 + clumpTint, 0, 1);
      if (shade < 0.5) out.copy(cDark).lerp(cMid, shade * 2);
      else out.copy(cMid).lerp(cLight, (shade - 0.5) * 2);
    });
    parts.push(g);
  }

  return normalizeTreeHeight(mergeParts(parts));
}

export class World {
  constructor(scene, renderer, quality) {
    this.scene = scene;
    this.renderer = renderer;
    this.quality = quality;
    this.chunks = new Map();
    this.group = new THREE.Group();
    scene.add(this.group);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.initMaterials();
    this.initSky();
    this.initLights();
    this.initRain();
  }

  initMaterials() {
    const a = makeAsphalt(this.quality === 'low' ? 256 : 512);
    a.map.repeat.set(1, 1);
    this.asphalt = a;
    this.mat = {
      road: new THREE.MeshStandardMaterial({ map: a.map, normalMap: a.normal, roughnessMap: a.rough, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.6, 0.6) }),
      line: new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      grass: new THREE.MeshStandardMaterial({ map: makeGrass(), roughness: 1 }),
      rail: new THREE.MeshStandardMaterial({ color: 0xd8dadc, roughness: 0.35, metalness: 0.8, side: THREE.DoubleSide }),
      post: new THREE.MeshStandardMaterial({ color: 0x9a9da0, roughness: 0.5, metalness: 0.7 }),
      hedge: new THREE.MeshStandardMaterial({ color: 0x2b4a24, roughness: 1 }),
      curb: new THREE.MeshStandardMaterial({ color: 0xa8a8a2, roughness: 0.9 }),
      wall: new THREE.MeshStandardMaterial({ map: makeConcrete(), roughness: 0.9, side: THREE.DoubleSide }),
      pole: new THREE.MeshStandardMaterial({ color: 0x8d9196, roughness: 0.4, metalness: 0.8 }),
      lamp: new THREE.MeshStandardMaterial({ color: 0x777777, emissive: 0xffc37a, emissiveIntensity: 0 }),
      pool: new THREE.MeshBasicMaterial({ map: makeRadial('rgba(255,190,110,0.32)', 'rgba(255,170,80,0)'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      tree: new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.9, metalness: 0, flatShading: false }),
    };
    this.treeUniforms = { uTime: { value: 0 } };
    this.mat.tree.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.treeUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float windPhase = 0.0;
          #ifdef USE_INSTANCING
            windPhase = instanceMatrix[3].x * 0.17 + instanceMatrix[3].z * 0.13;
          #endif
          float swayH = max(position.y, 0.0);
          float gust = sin(uTime * 1.4 + windPhase) + 0.45 * sin(uTime * 2.9 + windPhase * 1.7);
          transformed.x += gust * 0.012 * swayH;
          transformed.z += cos(uTime * 1.1 + windPhase * 1.3) * 0.006 * swayH;`
        );
    };
    this.mat.tree.customProgramCacheKey = () => 'tree-wind-v1';
    this.mat.grass.map.repeat.set(1, 1);
    this.mat.wall.map.repeat.set(1, 1);

    this.geo = {
      post: new THREE.BoxGeometry(0.12, 0.85, 0.12).translate(0, 0.42, 0),
      pole: new THREE.CylinderGeometry(0.09, 0.14, 10, 8).translate(0, 5, 0),
      arm: new THREE.BoxGeometry(3.2, 0.12, 0.12).translate(1.6, 9.9, 0),
      lamp: new THREE.BoxGeometry(0.7, 0.16, 0.32).translate(3.1, 9.8, 0),
      pool: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      cedar: makeCedarGeometry(),
      broadleaf: makeBroadleafGeometry(),
      shrub: makeShrubGeometry(),
    };
  }

  initSky() {
    this.sky = new Sky();
    this.sky.scale.setScalar(2400);
    this.scene.add(this.sky);
    this.sun = new THREE.Vector3();
    this.stars = new THREE.Points(makeStarsGeometry(), new THREE.PointsMaterial({ color: 0x8a8f99, size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
    this.stars.visible = false;
    this.scene.add(this.stars);

    // 遠くの山（いつもプレイヤーを中心に置く）
    const segs = 160, rad = 1500;
    const pos = [], col = [], idx = [];
    const r = rng(3);
    const heights = [];
    for (let i = 0; i <= segs; i++) {
      const a = i / segs * Math.PI * 2;
      const h = 60 + 90 * Math.abs(Math.sin(a * 3 + 1)) + 60 * Math.sin(a * 7) ** 2 + r() * 25;
      heights.push(i === segs ? heights[0] : h);
    }
    for (let i = 0; i <= segs; i++) {
      const a = i / segs * Math.PI * 2;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
      pos.push(x, -20, z, x * 0.98, heights[i], z * 0.98);
      col.push(0, 0, 0, 1, 1, 1);
      if (i < segs) { const k = i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    mg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    mg.setIndex(idx);
    this.mountainMat = new THREE.ShaderMaterial({
      uniforms: { cLow: { value: new THREE.Color() }, cHigh: { value: new THREE.Color() } },
      vertexShader: 'attribute vec3 color; varying float vh; void main(){ vh = color.r; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 cLow; uniform vec3 cHigh; varying float vh; void main(){ gl_FragColor = vec4(mix(cLow, cHigh, vh), 1.0); }',
      side: THREE.DoubleSide, fog: false, depthWrite: true,
    });
    this.mountains = new THREE.Mesh(mg, this.mountainMat);
    this.scene.add(this.mountains);
  }

  initLights() {
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a4234, 1);
    this.scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight(0xffffff, 3);
    const sh = this.quality === 'high' ? 2048 : 1024;
    if (this.quality !== 'low') {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(sh, sh);
      const c = this.sunLight.shadow.camera;
      c.left = -38; c.right = 38; c.top = 38; c.bottom = -38; c.near = 1; c.far = 260;
      this.sunLight.shadow.bias = -0.0004;
      this.sunLight.shadow.normalBias = 0.03;
    }
    this.scene.add(this.sunLight, this.sunLight.target);
  }

  initRain() {
    const N = this.quality === 'low' ? 700 : 1500;
    const pos = new Float32Array(N * 6);
    this.rainData = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      this.rainData[i * 3] = (Math.random() - 0.5) * 60;
      this.rainData[i * 3 + 1] = Math.random() * 30;
      this.rainData[i * 3 + 2] = (Math.random() - 0.5) * 60;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaab4c0, transparent: true, opacity: 0.45 }));
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    this.scene.add(this.rain);
  }

  // 時間帯と天気を設定
  setAtmosphere(time, weather) {
    this.time = time; this.weather = weather;
    const rainy = weather === 'rain';
    const P = {
      day: { elev: 40, az: 25, turb: 2, ray: 1.6, exp: 0.42, sun: 3.4, sunCol: 0xfff2e0, hemi: 0.9, sky: 0xbcd6ff, gnd: 0x5a5040, fog: 0xa9bdd2, near: 220, far: 1150, lights: false, mLow: 0x6f8494, mHigh: 0x9fb3c2 },
      dusk: { elev: 3.5, az: 245, turb: 6, ray: 2.6, exp: 0.62, sun: 2.2, sunCol: 0xffa060, hemi: 0.5, sky: 0xd6a080, gnd: 0x403028, fog: 0xc8957a, near: 90, far: 850, lights: true, mLow: 0x4a3c40, mHigh: 0x8a6a68 },
      night: { elev: -12, az: 200, turb: 1, ray: 0.3, exp: 0.95, sun: 0.22, sunCol: 0x8fa8ff, hemi: 0.12, sky: 0x3a4c70, gnd: 0x101010, fog: 0x0b101a, near: 60, far: 650, lights: true, mLow: 0x05070c, mHigh: 0x0d1220 },
    }[time];
    const p = { ...P };
    if (rainy) {
      p.turb = 18; p.ray = 0.4; p.sun *= 0.25; p.hemi *= time === 'night' ? 1.2 : 1.1;
      p.fog = time === 'night' ? 0x080b10 : time === 'dusk' ? 0x6e6a6a : 0x8a939b;
      p.near = 30; p.far = time === 'night' ? 320 : 420;
      p.mLow = p.fog; p.mHigh = p.fog;
      p.exp *= 1.1;
    }
    this.params = p;
    const u = this.sky.material.uniforms;
    u.turbidity.value = p.turb;
    u.rayleigh.value = p.ray;
    u.mieCoefficient.value = rainy ? 0.02 : 0.003;
    u.mieDirectionalG.value = 0.8;
    const phi = THREE.MathUtils.degToRad(90 - p.elev), theta = THREE.MathUtils.degToRad(p.az);
    this.sun.setFromSphericalCoords(1, phi, theta);
    u.sunPosition.value.copy(this.sun);
    this.sky.visible = !(time === 'night');
    this.renderer.toneMappingExposure = p.exp;

    this.scene.fog = new THREE.Fog(p.fog, p.near, p.far);
    this.scene.background = new THREE.Color(p.fog);
    this.sunLight.intensity = p.sun;
    this.sunLight.color.set(p.sunCol);
    this.hemi.intensity = p.hemi;
    this.hemi.color.set(p.sky);
    this.hemi.groundColor.set(p.gnd);
    this.lightDir = time === 'night'
      ? new THREE.Vector3(0.3, 0.8, 0.4).normalize()
      : this.sun.clone().setY(Math.max(0.25, this.sun.y)).normalize();
    this.stars.visible = time === 'night' && !rainy;
    this.mountainMat.uniforms.cLow.value.set(p.mLow);
    this.mountainMat.uniforms.cHigh.value.set(p.mHigh);
    this.mountains.visible = !(rainy && time === 'night');
    this.mat.lamp.emissiveIntensity = p.lights ? 8 : 0;
    this.mat.pool.visible = p.lights;
    this.mat.pool.opacity = time === 'night' ? 1 : 0.35;
    this.rain.visible = rainy;
    // 濡れた路面
    this.mat.road.roughness = rainy ? 0.42 : 1;
    this.mat.road.color.set(rainy ? 0x9a9a9a : 0xffffff);
    this.mat.road.envMapIntensity = rainy ? 1.6 : 1;
    this.headlights = p.lights || rainy;
    this.buildEnvMap();
  }

  buildEnvMap() {
    const env = new THREE.Scene();
    const p = this.params;
    if (this.time === 'night') {
      const sph = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 12), new THREE.MeshBasicMaterial({ color: 0x0a0e18, side: THREE.BackSide }));
      env.add(sph);
      const lm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc080).multiplyScalar(6) });
      for (let i = 0; i < 14; i++) {
        const a = i / 14 * Math.PI * 2;
        const l = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.6, 2.5), lm);
        l.position.set(Math.cos(a) * 30, 14 + (i % 3) * 4, Math.sin(a) * 30);
        env.add(l);
      }
    } else {
      const sky = new Sky();
      sky.scale.setScalar(80);
      Object.keys(this.sky.material.uniforms).forEach(k => {
        const v = this.sky.material.uniforms[k].value;
        sky.material.uniforms[k].value = v && v.clone ? v.clone() : v;
      });
      env.add(sky);
      if (this.weather === 'rain') {
        const o = new THREE.Mesh(new THREE.SphereGeometry(40, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(p.fog).multiplyScalar(1.4), side: THREE.BackSide }));
        env.add(o);
      }
    }
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(this.time === 'night' ? 0x050505 : 0x3c3c36) }));
    ground.position.y = -2;
    env.add(ground);
    const rt = this.pmrem.fromScene(env, 0.02, 0.1, 200);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
    env.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }

  buildChunk(i) {
    const s0 = i * CH, s1 = s0 + CH;
    const r = rng(i * 2654435761 + 17);
    const g = new THREE.Group();
    const M = this.mat;
    const shadowsOn = this.quality !== 'low';

    // 路面
    const road = new THREE.Mesh(ribbon(s0, s1, [[-SHOULDER - 0.6, 0], [-ROAD_EDGE, 0], [0, 0], [ROAD_EDGE, 0], [SHOULDER + 0.6, 0]], d => (d + ROAD_EDGE) / LANE_W, LANE_W), M.road);
    road.receiveShadow = shadowsOn;
    g.add(road);

    // 白線
    const lines = [
      [s0, s1, -ROAD_EDGE - 0.1, -ROAD_EDGE + 0.1, 0.012],
      [s0, s1, ROAD_EDGE - 0.1, ROAD_EDGE + 0.1, 0.012],
    ];
    for (const ld of [-LANE_W / 2, LANE_W / 2]) {
      for (let s = s0; s < s1; s += 20) lines.push([s, s + 8, ld - 0.075, ld + 0.075, 0.012]);
    }
    const lineMesh = new THREE.Mesh(stripQuads(lines), M.line);
    lineMesh.receiveShadow = shadowsOn;
    g.add(lineMesh);

    // 地面（ガードレールの外は少し下がる）
    const L = ribbon(s0, s1, [[-260, -6], [-40, -3], [-14, -1.6], [-SHOULDER - 0.5, -0.06]], d => d / 7, 7);
    const Rg = ribbon(s0, s1, [[SHOULDER + 0.5, -0.06], [11.2, -0.05], [14, -1.2], [40, -2.5], [260, -6]], d => d / 7, 7);
    for (const gm of [L, Rg]) {
      const m = new THREE.Mesh(gm, M.grass);
      m.receiveShadow = shadowsOn;
      g.add(m);
    }

    // ガードレール（左右）
    for (const sd of [-1, 1]) {
      const d = sd * RAIL;
      const rail = new THREE.Mesh(ribbon(s0, s1, [[d, 0.55], [d, 0.92]], (_, j) => j, 4), M.rail);
      g.add(rail);
    }
    const posts = new THREE.InstancedMesh(this.geo.post, M.post, Math.ceil(CH / 4) * 2);
    const obj = new THREE.Object3D();
    let n = 0;
    for (let s = s0; s < s1; s += 4) {
      for (const sd of [-1, 1]) {
        placeOnRoad(obj, s, sd * (RAIL + 0.08));
        obj.updateMatrix();
        posts.setMatrixAt(n++, obj.matrix);
      }
    }
    posts.count = n;
    g.add(posts);

    // 中央分離帯の植え込み
    const hedge = new THREE.Mesh(ribbon(s0, s1, [[9.0, 0], [9.2, 1.0], [10.6, 1.05], [10.8, 0]], (d, j) => j * 0.5, 3), M.hedge);
    hedge.castShadow = shadowsOn;
    g.add(hedge);

    // 防音壁（ところどころ）
    if (r() < 0.35) {
      const wall = new THREE.Mesh(ribbon(s0, s1, [[-9.6, -0.2], [-9.6, 3.4]], (_, j) => j, 12), M.wall);
      wall.castShadow = shadowsOn;
      wall.receiveShadow = shadowsOn;
      g.add(wall);
      g.userData.wall = true;
    }

    // 街灯
    const nl = Math.round(CH / 60);
    const poles = new THREE.InstancedMesh(this.geo.pole, M.pole, nl);
    const arms = new THREE.InstancedMesh(this.geo.arm, M.pole, nl);
    const lamps = new THREE.InstancedMesh(this.geo.lamp, M.lamp, nl);
    const pools = new THREE.InstancedMesh(this.geo.pool, M.pool, nl);
    for (let k = 0; k < nl; k++) {
      const s = s0 + k * 60 + 10;
      placeOnRoad(obj, s, -9.0);
      obj.updateMatrix();
      poles.setMatrixAt(k, obj.matrix); arms.setMatrixAt(k, obj.matrix); lamps.setMatrixAt(k, obj.matrix);
      placeOnRoad(obj, s, -5.4, 0, 0.03);
      obj.scale.set(11, 1, 15);
      obj.updateMatrix();
      pools.setMatrixAt(k, obj.matrix);
      obj.scale.set(1, 1, 1);
    }
    poles.castShadow = shadowsOn;
    pools.renderOrder = 1;
    g.add(poles, arms, lamps, pools);

    // 木（スギ・広葉樹・低木）
    const nTree = this.quality === 'low' ? 24 : 50;
    const cedars = new THREE.InstancedMesh(this.geo.cedar, M.tree, nTree);
    const broadleaves = new THREE.InstancedMesh(this.geo.broadleaf, M.tree, nTree);
    const shrubs = new THREE.InstancedMesh(this.geo.shrub, M.tree, nTree);
    let nc = 0, nb = 0, ns = 0;
    const col = new THREE.Color();
    const dropFn = (dd) => { const a = Math.abs(dd); return a < 14 ? -1.4 : a < 40 ? -1.6 - (a - 14) / 26 * 1.0 : -2.6 - (a - 40) / 220 * 3.4; };
    for (let k = 0; k < nTree; k++) {
      const side = r() < 0.5 ? -1 : 1;
      const s = s0 + r() * CH;
      const kind = r();
      if (kind < 0.28) {
        const near = r() < 0.8;
        const d = side * (near ? 14 + r() * 11 : 25 + r() ** 1.4 * 50);
        placeOnRoad(obj, s, d, r() * 6, dropFn(d));
        obj.rotation.y = r() * 6;
        const h = 1.1 + r() * 1.3;
        const w = h * (0.9 + r() * 0.4);
        obj.scale.set(w, h, w * (0.85 + r() * 0.3));
        obj.updateMatrix();
        shrubs.setMatrixAt(ns, obj.matrix);
        const v = 0.8 + r() * 0.36;
        shrubs.setColorAt(ns, col.setRGB(v * (0.94 + r() * 0.12), v * (0.96 + r() * 0.08), v * (0.9 + r() * 0.1)));
        ns++;
      } else {
        const d = side * (16 + r() ** 1.6 * 120);
        placeOnRoad(obj, s, d, r() * 6, dropFn(d));
        obj.rotation.y = r() * 6;
        if (kind < 0.68) {
          const h = 7 + r() * 9;
          const w = h * (0.88 + r() * 0.24);
          obj.scale.set(w, h, w);
          obj.updateMatrix();
          cedars.setMatrixAt(nc, obj.matrix);
          const v = 0.8 + r() * 0.36;
          cedars.setColorAt(nc, col.setRGB(v * (0.94 + r() * 0.1), v * (0.97 + r() * 0.08), v * (0.92 + r() * 0.1)));
          nc++;
        } else {
          const h = 5.5 + r() * 5;
          const w = h * (0.85 + r() * 0.32);
          obj.scale.set(w, h, w * (0.88 + r() * 0.24));
          obj.updateMatrix();
          broadleaves.setMatrixAt(nb, obj.matrix);
          const v = 0.8 + r() * 0.38;
          broadleaves.setColorAt(nb, col.setRGB(v * (0.92 + r() * 0.18), v * (0.96 + r() * 0.1), v * (0.88 + r() * 0.12)));
          nb++;
        }
      }
    }
    cedars.count = nc; broadleaves.count = nb; shrubs.count = ns;
    cedars.castShadow = broadleaves.castShadow = shrubs.castShadow = shadowsOn;
    g.add(cedars, broadleaves, shrubs);

    // 案内標識（ときどき）
    if (i % 9 === 4) {
      const s = s0 + 50;
      const gantry = new THREE.Group();
      placeOnRoad(gantry, s, 0);
      const pm = M.pole;
      for (const d of [-9.2, 9.2]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.35, 7.2, 0.35), pm);
        p.position.set(d, 3.6, 0);
        gantry.add(p);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(18.8, 0.45, 0.45), pm);
      beam.position.set(0, 6.9, 0);
      gantry.add(beam);
      const tex = makeSign(SIGN_TEXTS[(i / 9 | 0) % SIGN_TEXTS.length]);
      const board = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.7, 0.1), [pm, pm, pm, pm, pm, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.05 })]);
      // BoxGeometry の面順: +x,-x,+y,-y,+z,-z。-Z が進行方向なので、手前(+Z)に文字面を向ける
      board.position.set(-2.4, 6.0, 0.3);
      gantry.add(board);
      gantry.userData.signTex = tex;
      gantry.traverse(o => { if (o.isMesh) o.castShadow = shadowsOn; });
      g.add(gantry);
    }

    this.group.add(g);
    return g;
  }

  disposeChunk(g) {
    g.traverse(o => {
      if (o.isMesh && !o.isInstancedMesh && o.geometry && !Object.values(this.geo).includes(o.geometry)) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    if (g.children) g.children.forEach(c => c.userData.signTex && c.userData.signTex.dispose());
    this.group.remove(g);
  }

  reset() {
    for (const [, g] of this.chunks) this.disposeChunk(g);
    this.chunks.clear();
  }

  update(dt, playerS, camera) {
    this.treeUniforms.uTime.value += dt;
    const ci = Math.floor(playerS / CH);
    const want = new Set();
    const ahead = this.quality === 'low' ? 6 : 8;
    for (let k = ci - 2; k <= ci + ahead; k++) want.add(k);
    for (const [k, g] of this.chunks) if (!want.has(k)) { this.disposeChunk(g); this.chunks.delete(k); }
    // 1フレームに作るのは1つまで（カクつき防止）。足りないときは近い順。
    let built = 0;
    for (let k = ci - 2; k <= ci + ahead; k++) {
      if (!this.chunks.has(k) && (built < 1 || k <= ci + 1)) { this.chunks.set(k, this.buildChunk(k)); built++; }
    }

    const cp = camera.position;
    this.sky.position.copy(cp);
    this.stars.position.copy(cp);
    this.mountains.position.set(cp.x, roadY(playerS) - 25, cp.z);

    // 影のライトをプレイヤーの近くに
    const c = roadPoint(playerS + 12, 0, new THREE.Vector3());
    this.sunLight.target.position.copy(c);
    this.sunLight.position.copy(c).addScaledVector(this.lightDir, 120);

    if (this.rain.visible) {
      const arr = this.rain.geometry.attributes.position.array;
      const N = this.rainData.length / 3;
      for (let k = 0; k < N; k++) {
        let y = this.rainData[k * 3 + 1] - dt * 24;
        if (y < 0) y += 30;
        this.rainData[k * 3 + 1] = y;
        const x = cp.x + this.rainData[k * 3], z = cp.z + this.rainData[k * 3 + 2];
        const by = cp.y - 6 + y;
        arr[k * 6] = x; arr[k * 6 + 1] = by; arr[k * 6 + 2] = z;
        arr[k * 6 + 3] = x + 0.02; arr[k * 6 + 4] = by + 0.7; arr[k * 6 + 5] = z + 0.25;
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
  }
}
