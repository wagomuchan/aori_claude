// 車の3Dモデルをコードで組み立てる。
// 車のローカル座標: 前が -Z、右が +X、上が +Y。原点は車の中心の真下（地面）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_TYPES } from './config.js';
import { makePlate, makeBlob, makeCargo } from './textures.js';

let quality = 'high';
export function setCarQuality(q) { quality = q; paintCache.clear(); }

// ---------- 共有マテリアル ----------
const shared = {};
function sharedMats() {
  if (shared.glass) return shared;
  shared.glass = new THREE.MeshPhysicalMaterial({
    color: 0x0c1014, metalness: 0.2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02,
    envMapIntensity: 1.6, transparent: true, opacity: 0.9,
  });
  shared.trim = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.55, metalness: 0.1 });
  shared.rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92, metalness: 0 });
  shared.rim = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.22, metalness: 1.0 });
  shared.chrome = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.12, metalness: 1.0 });
  shared.headOff = new THREE.MeshStandardMaterial({ color: 0xcfd6dd, roughness: 0.05, metalness: 0.6, emissive: 0xffffff, emissiveIntensity: 0.05 });
  shared.headOn = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0.2, emissive: 0xfff4e0, emissiveIntensity: 6 });
  shared.interior = new THREE.MeshStandardMaterial({ color: 0x2a2b2f, roughness: 0.85, metalness: 0 });
  shared.headliner = new THREE.MeshStandardMaterial({ color: 0x3a3936, roughness: 0.95, side: THREE.DoubleSide });
  shared.cargo = new THREE.MeshStandardMaterial({ map: makeCargo(), roughness: 0.55, metalness: 0.25, envMapIntensity: 0.6 });
  shared.blob = new THREE.MeshBasicMaterial({ map: makeBlob(), transparent: true, depthWrite: false, opacity: 0.8 });
  shared.white = new THREE.MeshPhysicalMaterial({ color: 0xf4f4f2, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.04 });
  shared.plates = {};
  return shared;
}
export function setHeadlights(on) {
  sharedMats();
  shared.headOff.emissiveIntensity = on ? 0 : 0.05;
  headlightsOn = on;
}
let headlightsOn = false;

const paintCache = new Map();
export function paintMaterial(color, finish) {
  const key = color + finish + quality;
  if (paintCache.has(key)) return paintCache.get(key);
  const p = { color: new THREE.Color(color) };
  let m;
  if (quality === 'low') {
    m = new THREE.MeshStandardMaterial({
      ...p, metalness: finish === 'metallic' ? 0.6 : 0.1,
      roughness: finish === 'matte' ? 0.75 : 0.28,
    });
  } else {
    const opts = { ...p, envMapIntensity: 1.2 };
    if (finish === 'solid') Object.assign(opts, { metalness: 0.0, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.03 });
    if (finish === 'metallic') Object.assign(opts, { metalness: 0.75, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03 });
    if (finish === 'pearl') Object.assign(opts, { metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 0.5, iridescenceIOR: 1.6, sheen: 0.4, sheenColor: new THREE.Color(0xffe8f0) });
    if (finish === 'matte') Object.assign(opts, { metalness: 0.2, roughness: 0.8, clearcoat: 0 });
    m = new THREE.MeshPhysicalMaterial(opts);
  }
  paintCache.set(key, m);
  return m;
}

// ---------- 形状ユーティリティ ----------
function extrudeSide(shape, width, bevel = 0.08, segs = 4) {
  const depth = Math.max(0.01, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9,
    bevelSegments: segs, curveSegments: 14,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2);        // 形状の x(前方) → -Z
  return g.toNonIndexed();
}

function box(w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return g.toNonIndexed();
}

// 2点を結ぶ細い棒（ピラー用）
function strut(a, b, thick, depthX) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.BoxGeometry(depthX, thick, len);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
  g.applyQuaternion(q);
  const m = a.clone().add(b).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g.toNonIndexed();
}

function merge(list) {
  const clean = list.filter(Boolean).map(g => {
    if (g.index) g = g.toNonIndexed();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g;
  });
  return mergeGeometries(clean, false);
}

function deformX(geo, scaleFn) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    pos.setX(i, x * scaleFn(y, z));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

// ---------- 乗用車 ----------
function buildCarGeometry(t) {
  const { L, W, H, c, wb, R, xOff, hf, hb, hr, ws, rf, rr, rb, cabW, hatch } = t;
  const b = 0.08;                // ベベル分の内側オフセット
  const fx = L / 2 - b, rx = -L / 2 + b;
  const xr = -wb / 2 + xOff, xf = wb / 2 + xOff;
  const Ra = R + 0.07 + b;
  const yb = c + b;
  const del = Math.asin(Math.min(0.99, (R - yb) / Ra));

  const halfL = L / 2;
  const yMid = c + (hb - c) * 0.45;
  const endZScale = (z) => {
    const distEnd = Math.max(0, halfL - Math.abs(z));
    const endT = Math.max(0, 1 - distEnd / 0.5);
    return 1 - 0.08 * endT * endT;
  };
  const bodyScaleX = (y, z) => {
    const ty = THREE.MathUtils.clamp((y - yMid) / (hb - yMid), 0, 1);
    const tb = THREE.MathUtils.clamp((yMid - y) / (yMid - c), 0, 1);
    return endZScale(z) * (1 - 0.05 * ty * ty - 0.02 * tb * tb);
  };

  // 下半分のボディ（横から見た形）
  const s = new THREE.Shape();
  s.moveTo(rx, yb + 0.22);
  s.lineTo(rx + 0.12, yb);
  s.lineTo(xr - Ra * Math.cos(del), yb);
  s.absarc(xr, R, Ra, Math.PI + del, -del, true);
  s.lineTo(xf - Ra * Math.cos(del), yb);
  s.absarc(xf, R, Ra, Math.PI + del, -del, true);
  s.lineTo(fx - 0.16, yb);
  s.quadraticCurveTo(fx, yb, fx, yb + 0.16);
  s.lineTo(fx, hf - 0.22);
  s.quadraticCurveTo(fx, hf - b, fx - 0.3, hf - b);               // 鼻先の丸み
  s.quadraticCurveTo(L / 2 - ws * 0.55, hb - b + 0.01, L / 2 - ws, hb - b); // ボンネット
  const rearBase = -L / 2 + rb;
  if (hatch) {
    s.lineTo(rx + 0.06, hb - b);
    s.quadraticCurveTo(rx, hb - b, rx, hb - b - 0.08);
  } else {
    s.lineTo(rearBase, hb - b);
    s.quadraticCurveTo(rx + 0.3, hr - b, rx + 0.06, hr - b);         // トランク
    s.quadraticCurveTo(rx, hr - b, rx, hr - b - 0.1);
  }
  s.lineTo(rx, yb + 0.22);
  const body = deformX(extrudeSide(s, W, b, 4), bodyScaleX);

  // キャビン（窓の部分）
  const cw = W * cabW;
  const yb2 = hb - 0.06;
  const cabinScaleX = (y, z) => {
    const ty = THREE.MathUtils.clamp((y - yb2) / (H - yb2), 0, 1);
    return endZScale(z) * (1 - 0.15 * ty);
  };
  const wsBase = L / 2 - ws, roofF = L / 2 - rf, roofR = -L / 2 + rr, rbx = -L / 2 + rb;
  const g = new THREE.Shape();
  const bc = 0.04;
  g.moveTo(rbx + (hatch ? 0.02 : 0.0), yb2);
  g.lineTo(wsBase, yb2);
  g.quadraticCurveTo(roofF + (wsBase - roofF) * 0.25, H - bc - 0.02, roofF, H - bc);
  g.quadraticCurveTo((roofF + roofR) / 2, H - bc + 0.03, roofR, H - bc);
  g.quadraticCurveTo(rbx + (roofR - rbx) * 0.2, H - bc - 0.03, rbx + (hatch ? 0.02 : 0), yb2);
  const cabin = deformX(extrudeSide(g, cw, bc, 3), cabinScaleX);

  // 屋根（ボディ色）
  const rs = new THREE.Shape();
  const rF = roofF - 0.06, rR = roofR + 0.06;
  rs.moveTo(rR, H - 0.07);
  rs.lineTo(rF, H - 0.07);
  rs.quadraticCurveTo(rF + 0.02, H + 0.0, rF - 0.08, H + 0.005);
  rs.quadraticCurveTo((rF + rR) / 2, H + 0.035, rR + 0.06, H + 0.005);
  rs.quadraticCurveTo(rR - 0.02, H, rR, H - 0.07);
  const roof = deformX(extrudeSide(rs, cw + 0.03, 0.02, 2), cabinScaleX);

  // ピラー
  const hz = cw / 2 + 0.015;
  const zA = (x) => -x;   // 形状x → ローカルZ
  const pillars = [];
  for (const sx of [-1, 1]) {
    pillars.push(deformX(strut(new THREE.Vector3(sx * hz, yb2, zA(wsBase - 0.03)), new THREE.Vector3(sx * hz, H - 0.04, zA(roofF - 0.02)), 0.09, 0.05), cabinScaleX));
    pillars.push(deformX(strut(new THREE.Vector3(sx * hz, yb2, zA(rbx + 0.05)), new THREE.Vector3(sx * hz, H - 0.04, zA(roofR + 0.06)), hatch ? 0.12 : 0.22, 0.05), cabinScaleX));
  }
  // ミラー
  const mirrorY = hb + 0.12, mirrorZ = zA(wsBase - 0.18);
  const mirrorBaseX = (W / 2) * bodyScaleX(hb, mirrorZ);
  const mirrors = [-1, 1].flatMap(sx => [
    box(0.17, 0.10, 0.08, sx * (mirrorBaseX + 0.07), mirrorY + 0.02, mirrorZ, 0, sx * 0.25, 0),
    box(0.14, 0.04, 0.05, sx * (mirrorBaseX - 0.01), mirrorY - 0.04, mirrorZ),
  ]);

  const paint = merge([body, roof, ...pillars, ...mirrors]);

  // 黒い部品：Bピラー、グリル、下部エアインテーク、バンパー下、ドア分割線、シャークフィンアンテナ
  const midZ = zA((wsBase + rbx) / 2 + 0.1);
  const fogY = Math.min(c + 0.25, hf - 0.29);
  const doorBottom = c + 0.14, doorTop = hb - 0.06;
  const doorH = Math.max(0.1, doorTop - doorBottom);
  const doorY = (doorBottom + doorTop) / 2;
  const zDoorF = Math.max(zA(wsBase), -(xf - Ra) + 0.05);
  const doorSeams = [-1, 1].flatMap(sx => [zDoorF, midZ].map(dz => {
    const seam = new THREE.BoxGeometry(0.006, doorH, 0.006, 1, 6, 1);
    seam.translate(sx * (W / 2 + 0.005), doorY, dz);
    return deformX(seam.toNonIndexed(), bodyScaleX);
  }));
  const antX = roofR + 0.22;
  const fin = new THREE.Shape();
  fin.moveTo(antX - 0.085, H - 0.01);
  fin.lineTo(antX + 0.085, H - 0.01);
  fin.lineTo(antX + 0.085, H + 0.005);
  fin.quadraticCurveTo(antX - 0.01, H + 0.045, antX - 0.065, H + 0.072);
  fin.lineTo(antX - 0.085, H + 0.065);
  fin.lineTo(antX - 0.085, H - 0.01);
  const antenna = extrudeSide(fin, 0.036, 0.006, 1);

  const trim = merge([
    ...[-1, 1].map(sx => deformX(box(0.03, (H - yb2) * 0.82, 0.12, sx * (cw / 2 + 0.012), (yb2 + H) / 2 - 0.02, midZ), cabinScaleX)),
    box(W * 0.46, 0.14, 0.05, 0, hf - 0.23, -L / 2 + 0.024),                       // グリル
    box(W * 0.52, 0.15, 0.05, 0, c + 0.27, -L / 2 + 0.023),                        // 下部エアインテーク（ナンバー周り）
    ...[-1, 1].map(sx => box(W * 0.15, 0.10, 0.05, sx * W * 0.33, fogY, -L / 2 + 0.026, 0, -sx * 0.12, 0)), // 左右インテーク
    box(W * 0.78, 0.08, 0.07, 0, c + 0.13, -L / 2 + 0.035),                        // 前バンパー下
    box(W * 0.78, 0.1, 0.08, 0, c + 0.16, L / 2 - 0.035),                          // 後バンパー下
    ...[-1, 1].map(sx => box(0.02, 0.03, wb * 0.95, sx * ((W / 2) * bodyScaleX(c + 0.09, -xOff) + 0.004), c + 0.09, -xOff)), // サイドステップ
    ...doorSeams,
    antenna,
  ]);
  const handleY = hb - 0.12;
  const chrome = merge([
    ...[-1, 1].flatMap(sx => [midZ - 0.4, midZ + 0.55].map(hz2 =>
      box(0.03, 0.025, 0.14, sx * ((W / 2) * bodyScaleX(handleY, hz2) + 0.008), handleY, hz2)
    )),
  ]);
  const head = merge([
    ...[-1, 1].map(sx => box(W * 0.2, 0.095, 0.09, sx * W * 0.31, hf - 0.17, -L / 2 + 0.055, -0.15, -sx * 0.1, 0)),
    ...[-1, 1].map(sx => box(W * 0.07, 0.05, 0.05, sx * W * 0.33, fogY, -L / 2 + 0.022, 0, -sx * 0.12, 0)), // フォグランプ
  ]);
  const tailY = (hatch ? hb : hr) - 0.17;
  const tail = merge([
    ...[-1, 1].map(sx => box(W * 0.25, 0.085, 0.055, sx * W * 0.29, tailY, L / 2 - 0.025, 0, sx * 0.08, 0)),
    box(W * 0.56, 0.04, 0.05, 0, tailY + 0.022, L / 2 - 0.022),                    // 横長連結テールバー
  ]);
  const amber = merge([
    ...[-1, 1].map(sx => box(0.06, 0.055, 0.06, sx * W * 0.42, hf - 0.22, -L / 2 + 0.08, 0, -sx * 0.14, 0)),
    ...[-1, 1].map(sx => box(0.07, 0.05, 0.05, sx * W * 0.42, tailY - 0.08, L / 2 - 0.02, 0, sx * 0.1, 0)),
  ]);

  return {
    paint, glass: cabin, trim, chrome, head, tail, amber,
    wheels: [[-1, xf], [1, xf], [-1, xr], [1, xr]].map(([sx, x]) => ({ x: sx * (W / 2 - 0.15), z: -x, front: x > 0 })),
    plateFront: { y: c + 0.33, z: -L / 2 - 0.005 },
    plateRear: { y: tailY - 0.08, z: L / 2 + 0.005 },
    eye: { x: W * 0.21, y: hb + (H - hb) * 0.42, z: -(roofF - 0.68) },
    dims: { wsBase, roofF, roofR, rbx, cw, yb2 },
  };
}

// ---------- トラック ----------
function buildTruckGeometry(t) {
  const { L, W, H, c, R } = t;
  const cabL = 2.0, cabH = 2.75, cargoL = L - cabL - 0.25;
  const frontX = L / 2, cabRear = L / 2 - cabL;
  const s = new THREE.Shape();
  const b = 0.08;
  s.moveTo(cabRear + b, 0.62);
  s.lineTo(frontX - b - 0.05, 0.62);
  s.lineTo(frontX - b, 0.9);
  s.lineTo(frontX - b - 0.05, cabH - 0.2);
  s.quadraticCurveTo(frontX - b - 0.12, cabH - b, frontX - 0.4, cabH - b);
  s.lineTo(cabRear + b, cabH - b);
  s.lineTo(cabRear + b, 0.62);
  const cab = extrudeSide(s, W, b, 3);
  // フロントガラス（前面の大きな窓）
  const glass = merge([
    box(W * 0.86, 0.95, 0.04, 0, 1.92, -frontX + 0.06, 0.06, 0, 0),
    ...[-1, 1].map(sx => box(0.03, 0.75, 0.9, sx * (W / 2 + 0.005), 1.95, -frontX + 0.75)),
  ]);
  const cargo = box(W + 0.04, 2.55, cargoL, 0, 1.05 + 2.55 / 2, -(cabRear - 0.15 - cargoL / 2));
  const trim = merge([
    box(W * 0.9, 0.35, 0.06, 0, 0.62, -frontX + 0.02),                 // バンパー
    box(W * 0.6, 0.3, 0.04, 0, 1.15, -frontX + 0.01),                  // グリル
    box(1.0, 0.25, L - 0.8, 0, 0.75, 0.2),                             // フレーム
    ...[-1, 1].map(sx => box(0.06, 0.5, 0.06, sx * (W / 2 + 0.25), 2.0, -frontX + 0.3)), // ミラー支柱
    ...[-1, 1].map(sx => box(0.1, 0.4, 0.2, sx * (W / 2 + 0.28), 1.85, -frontX + 0.3)),  // ミラー
    box(W * 0.95, 0.15, 0.06, 0, 0.75, L / 2 - 0.1),                   // 後ろの突入防止
  ]);
  const head = merge([-1, 1].map(sx => box(0.4, 0.18, 0.06, sx * W * 0.34, 0.9, -frontX + 0.02)));
  const tail = merge([-1, 1].map(sx => box(0.35, 0.12, 0.06, sx * W * 0.36, 0.95, L / 2 - 0.05)));
  const amber = merge([
    ...[-1, 1].map(sx => box(0.1, 0.15, 0.06, sx * W * 0.47, 0.9, -frontX + 0.03)),
    ...[-1, 1].map(sx => box(0.12, 0.1, 0.06, sx * W * 0.47, 0.82, L / 2 - 0.05)),
  ]);
  const fz = -(frontX - 1.0), rz = -(cabRear - 0.15 - cargoL + 1.4);
  return {
    paint: cab, glass, trim, chrome: null, head, tail, amber, cargo,
    wheels: [
      { x: -W / 2 + R * 0.5, z: fz, front: true }, { x: W / 2 - R * 0.5, z: fz, front: true },
      { x: -W / 2 + R * 0.5, z: rz, front: false }, { x: W / 2 - R * 0.5, z: rz, front: false },
      { x: -W / 2 + R * 0.5, z: rz - 1.1, front: false }, { x: W / 2 - R * 0.5, z: rz - 1.1, front: false },
    ],
    plateFront: { y: 0.45, z: -frontX - 0.01 },
    plateRear: { y: 0.7, z: L / 2 + 0.01 },
    eye: { x: W * 0.24, y: 2.05, z: -(frontX - 0.85) },
    dims: null,
  };
}

const geoCache = new Map();
function getGeometry(type) {
  if (!geoCache.has(type)) {
    const t = CAR_TYPES[type];
    geoCache.set(type, t.truck ? buildTruckGeometry(t) : buildCarGeometry(t));
  }
  return geoCache.get(type);
}

let wheelGeo = new Map();
function getWheelGeometry(R, wide) {
  const key = R + ':' + wide;
  if (wheelGeo.has(key)) return wheelGeo.get(key);
  const tire = new THREE.CylinderGeometry(R, R, wide, 28, 1);
  tire.rotateZ(Math.PI / 2);
  // ホイール（5本Y字スポーク＋外周リング）
  const parts = [];
  const rimR = R * 0.68;
  const spDepth = 0.026;
  const sideX = wide / 2 + 0.002;
  const y0 = rimR * 0.45, spread = 0.31;
  const y1 = rimR * 0.98 * Math.cos(spread), z1 = rimR * 0.98 * Math.sin(spread);
  const dy = y1 - y0, dz = z1 - rimR * 0.04;
  const branchLen = Math.hypot(dy, dz);
  const branchAng = Math.atan2(dz, dy);
  for (let i = 0; i < 5; i++) {
    const a = i * (Math.PI * 2 / 5);
    const stem = new THREE.BoxGeometry(spDepth, rimR * 0.42, rimR * 0.22);
    stem.translate(0, rimR * 0.32, 0);
    stem.rotateX(a);
    for (const sx of [-1, 1]) {
      const s = stem.clone();
      s.translate(sx * sideX, 0, 0);
      parts.push(s);
    }
    for (const dir of [-1, 1]) {
      const br = new THREE.BoxGeometry(spDepth, branchLen, rimR * 0.145);
      br.rotateX(dir * branchAng);
      br.translate(0, (y0 + y1) / 2, dir * (rimR * 0.04 + z1) / 2);
      br.rotateX(a);
      for (const sx of [-1, 1]) {
        const b = br.clone();
        b.translate(sx * sideX, 0, 0);
        parts.push(b);
      }
    }
  }
  for (const sx of [-1, 1]) {
    const ring = new THREE.TorusGeometry(rimR, R * 0.048, 10, 28);
    ring.rotateY(Math.PI / 2);
    ring.scale(0.55, 1, 1);
    ring.translate(sx * (wide / 2 + 0.005), 0, 0);
    parts.push(ring);
  }
  const hub = new THREE.CylinderGeometry(rimR * 0.25, rimR * 0.25, wide + 0.034, 16);
  hub.rotateZ(Math.PI / 2);
  parts.push(hub);
  const rim = merge(parts);
  const res = { tire, rim };
  wheelGeo.set(key, res);
  return res;
}

const planeGeo = new THREE.PlaneGeometry(1, 1);

/**
 * 車を作る。
 * @returns {{ group, update(dt, speed, steer), setBrake(on), setHazard(on), interior }}
 */
export function createCar(type, color, finish, opts = {}) {
  const t = CAR_TYPES[type];
  const m = sharedMats();
  const geo = getGeometry(type);
  const group = new THREE.Group();
  const body = new THREE.Group();          // サスペンションで揺れる部分
  group.add(body);

  const paint = opts.police ? paintMaterial('#0a0a0c', 'metallic') : paintMaterial(color, finish);
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x2a0000, roughness: 0.15, metalness: 0.3, emissive: 0xff1a10, emissiveIntensity: 1.1 });
  const amberMat = new THREE.MeshStandardMaterial({ color: 0x5a3000, roughness: 0.2, emissive: 0xff8a00, emissiveIntensity: 0 });
  const headMat = headlightsOn ? m.headOn : m.headOff;

  const add = (g, mat, shadow = true) => {
    if (!g) return null;
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = shadow && opts.shadow !== false;
    mesh.receiveShadow = false;
    body.add(mesh);
    return mesh;
  };
  add(geo.paint, paint);
  add(geo.glass, m.glass, false);
  add(geo.trim, m.trim);
  add(geo.chrome, m.chrome, false);
  const headMesh = add(geo.head, headMat, false);
  add(geo.tail, tailMat, false);
  add(geo.amber, amberMat, false);
  if (geo.cargo) add(geo.cargo, m.cargo);

  // パトカー塗装（ドアを白く、屋根も白、赤色灯）
  let lightbar = null;
  if (opts.police && geo.dims) {
    const d = geo.dims;
    const doorLen = (d.wsBase - d.rbx) * 0.95;
    for (const sx of [-1, 1]) {
      const g = box(0.02, t.hb - t.c - 0.2, doorLen, sx * (t.W / 2 + 0.012), (t.hb + t.c) / 2 + 0.05, -(d.wsBase + d.rbx) / 2 - 0.05);
      add(g, m.white, false);
    }
    const rg = box(d.cw * 0.95, 0.03, (d.roofF - d.roofR) * 0.9, 0, t.H + 0.012, -(d.roofF + d.roofR) / 2);
    add(rg, m.white, false);
    const lbMat = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff0000, emissiveIntensity: 3, roughness: 0.2 });
    lightbar = new THREE.Mesh(new THREE.BoxGeometry(t.W * 0.72, 0.13, 0.3), lbMat);
    lightbar.position.set(0, t.H + 0.08, -(d.roofF + d.roofR) / 2);
    body.add(lightbar);
    const base = new THREE.Mesh(new THREE.BoxGeometry(t.W * 0.75, 0.05, 0.34), m.trim);
    base.position.set(0, t.H + 0.02, lightbar.position.z);
    body.add(base);
  }

  // ナンバープレート
  const plateKey = (opts.seed || 1) % 23 + (type === 'kei' ? 100 : 0);
  if (!m.plates[plateKey]) m.plates[plateKey] = new THREE.MeshStandardMaterial({ map: makePlate(plateKey, type === 'kei'), roughness: 0.4 });
  for (const [p, rotY] of [[geo.plateFront, Math.PI], [geo.plateRear, 0]]) {
    const pm = new THREE.Mesh(planeGeo, m.plates[plateKey]);
    pm.scale.set(0.33, 0.165, 1);
    pm.position.set(0, p.y, p.z);
    pm.rotation.y = rotY;
    body.add(pm);
  }

  // タイヤ
  const wg = getWheelGeometry(t.R, t.truck ? 0.3 : 0.22);
  const wheels = [];
  for (const w of geo.wheels) {
    const steerG = new THREE.Group();
    steerG.position.set(w.x, t.R, w.z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(wg.tire, m.rubber);
    tire.castShadow = opts.shadow !== false;
    const rim = new THREE.Mesh(wg.rim, m.rim);
    spin.add(tire, rim);
    steerG.add(spin);
    group.add(steerG);
    wheels.push({ steerG, spin, front: w.front });
  }

  // 接地影
  const blob = new THREE.Mesh(planeGeo, m.blob);
  blob.rotation.x = -Math.PI / 2;
  blob.scale.set(t.W * 1.35, t.L * 1.18, 1);
  blob.position.y = 0.02;
  blob.renderOrder = -1;
  group.add(blob);

  // 室内（主観視点用）
  let interior = null;
  if (opts.interior) interior = buildInterior(t, geo, body);

  let spinAngle = 0, pitch = 0, roll = 0, hazardT = 0, hazard = false, brake = false, blink = 0;
  const api = {
    type, group, body, wheels, interior, lightbar, def: t, eye: geo.eye, paint,
    headMesh,
    setHeadlights(on) { if (headMesh) headMesh.material = on ? m.headOn : m.headOff; },
    setBrake(on) {
      if (on === brake) return;
      brake = on;
      tailMat.emissiveIntensity = on ? 5 : (headlightsOn ? 1.6 : 1.1);
    },
    setHazard(on) { hazard = on; if (!on) amberMat.emissiveIntensity = 0; },
    setBlink(dir) { blink = dir; },
    refreshLights() {
      api.setHeadlights(headlightsOn);
      tailMat.emissiveIntensity = brake ? 5 : (headlightsOn ? 1.6 : 1.1);
    },
    update(dt, speed, steer, accel, latAccel) {
      spinAngle -= speed * dt / t.R;
      for (const w of wheels) {
        w.spin.rotation.x = spinAngle;
        if (w.front) w.steerG.rotation.y = -steer * 0.5;
      }
      // 車体の傾き（加減速でピッチ、旋回でロール）
      const tp = THREE.MathUtils.clamp(accel * 0.006, -0.04, 0.04);
      const tr = THREE.MathUtils.clamp(-latAccel * 0.006, -0.05, 0.05);
      pitch += (tp - pitch) * Math.min(1, dt * 6);
      roll += (tr - roll) * Math.min(1, dt * 6);
      body.rotation.x = pitch;
      body.rotation.z = roll;
      if (hazard) {
        hazardT += dt;
        amberMat.emissiveIntensity = (hazardT % 0.8) < 0.4 ? 4 : 0;
      }
      if (lightbar) {
        lightbar.material.emissiveIntensity = (performance.now() % 500) < 250 ? 6 : 0.6;
      }
    },
    dispose() {
      tailMat.dispose(); amberMat.dispose();
    },
  };
  api.refreshLights();
  return api;
}

function buildInterior(t, geo, body) {
  const m = sharedMats();
  const g = new THREE.Group();
  const e = geo.eye;
  if (geo.dims) {
    const d = geo.dims;
    // ダッシュボード
    const dashFront = -d.wsBase + 0.02, dashBack = e.z - 0.58;
    const dashD = dashBack - dashFront;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(d.cw * 0.98, 0.26, dashD), m.interior);
    dash.position.set(0, t.hb - 0.1, dashFront + dashD / 2);
    g.add(dash);
    const dashZ = dashBack - 0.3;
    // 床（ボディの上面を隠す）
    const floor = new THREE.Mesh(planeGeo, m.interior);
    floor.rotation.x = -Math.PI / 2;
    floor.scale.set(t.W * 0.98, d.wsBase - d.rbx, 1);
    floor.position.set(0, t.hb + 0.012, -(d.wsBase + d.rbx) / 2);
    g.add(floor);
    for (const sx of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, d.wsBase - d.rbx), m.interior);
      door.position.set(sx * (d.cw / 2 - 0.02), t.hb + 0.02, -(d.wsBase + d.rbx) / 2);
      g.add(door);
    }
    // メーターフード
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.25), m.interior);
    hood.position.set(e.x, t.hb + 0.05, dashBack - 0.1);
    g.add(hood);
    // 天井
    const roof = new THREE.Mesh(planeGeo, m.headliner);
    roof.rotation.x = Math.PI / 2;
    roof.scale.set(d.cw * 0.98, (d.roofF - d.roofR) * 0.98, 1);
    roof.position.set(0, t.H - 0.06, -(d.roofF + d.roofR) / 2);
    g.add(roof);
  } else {
    const dash = new THREE.Mesh(new THREE.BoxGeometry(t.W * 0.9, 0.3, 0.6), m.interior);
    dash.position.set(0, 1.4, -(t.L / 2 - 0.35));
    g.add(dash);
    const roof = new THREE.Mesh(planeGeo, m.headliner);
    roof.rotation.x = Math.PI / 2;
    roof.scale.set(t.W * 0.95, 1.8, 1);
    roof.position.set(0, 2.62, -(t.L / 2 - 1.0));
    g.add(roof);
  }
  // ハンドル
  const wheel = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.018, 10, 32), m.interior);
  wheel.add(rim);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.03, 0.02), m.interior);
  wheel.add(spoke);
  const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.17, 0.02), m.interior);
  spoke2.position.y = -0.09;
  wheel.add(spoke2);
  const steerPivot = new THREE.Group();
  steerPivot.position.set(e.x, e.y - 0.3, e.z - 0.46);
  steerPivot.rotation.x = -0.45;
  steerPivot.add(wheel);
  g.add(steerPivot);

  // ルームミラー（あとで映像を貼る）
  const mirror = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({ color: 0x222222 }));
  mirror.scale.set(0.26, 0.075, 1);
  const mz = geo.dims ? -(geo.dims.roofF + 0.12) : -(t.L / 2 - 0.25);
  const my = geo.dims ? t.H - 0.17 : 2.45;
  mirror.position.set(0.02, my, mz);
  mirror.rotation.y = 0.12;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.02), m.interior);
  frame.position.set(0.02, my, mz - 0.012);
  frame.rotation.y = 0.12;
  g.add(frame, mirror);

  g.visible = false;
  body.add(g);
  return { group: g, wheel, mirror };
}

// 車種プレビュー用の寸法
export function carDims(type) {
  const t = CAR_TYPES[type];
  return { L: t.L, W: t.W, H: t.H };
}
