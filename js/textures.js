// 画像ファイルを使わず、キャンバスでテクスチャを作る。
import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

// 再現性のある乱数
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// タイルできるバリューノイズ（高さマップ）
function noiseField(size, octaves, seed) {
  const r = rng(seed);
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = 4 << o;
    const grid = new Float32Array(cells * cells).map(() => r());
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cells, gy = (y / size) * cells;
        const x0 = Math.floor(gx), y0 = Math.floor(gy);
        const fx = gx - x0, fy = gy - y0;
        const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
        const g = (i, j) => grid[((j % cells) * cells) + (i % cells)];
        const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), d = g(x0 + 1, y0 + 1);
        out[y * size + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function toTexture(c, srgb = true, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function normalFromHeight(h, size, strength) {
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
      const u = h[((y - 1 + size) % size) * size + x], d = h[((y + 1) % size) * size + x];
      let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      img.data[i] = (nx / len * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz / len * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, false);
}

export function makeAsphalt(size = 512) {
  const big = noiseField(size, 6, 7);
  const r = rng(99);
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  const h = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    // 骨材の粒
    const grain = r();
    const stone = grain > 0.93 ? 0.35 : grain < 0.05 ? -0.25 : 0;
    const v = 0.22 + big[i] * 0.16 + (grain - 0.5) * 0.08 + stone * 0.25;
    h[i] = grain * 0.6 + big[i] * 0.4 + stone;
    const g = Math.max(0, Math.min(1, v)) * 255;
    img.data[i * 4] = g * 0.98;
    img.data[i * 4 + 1] = g * 0.98;
    img.data[i * 4 + 2] = g * 1.02;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // タイヤの跡（車線の中央付近が少し黒い）を縦方向にうっすら
  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.28, 'rgba(0,0,0,0.13)');
  grad.addColorStop(0.36, 'rgba(0,0,0,0)');
  grad.addColorStop(0.64, 'rgba(0,0,0,0)');
  grad.addColorStop(0.72, 'rgba(0,0,0,0.13)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  // ひび割れ・補修跡
  ctx.strokeStyle = 'rgba(10,10,10,0.35)';
  ctx.lineWidth = 1;
  for (let k = 0; k < 6; k++) {
    let x = r() * size, y = r() * size;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let j = 0; j < 12; j++) { x += (r() - 0.5) * 30; y += r() * 20; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  const map = toTexture(c);
  const normal = normalFromHeight(h, size, 2.2);
  // ラフネス
  const [rc, rctx] = canvas(size, size);
  const rimg = rctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 200 + (big[i] - 0.5) * 80 + (r() - 0.5) * 40;
    rimg.data[i * 4] = rimg.data[i * 4 + 1] = rimg.data[i * 4 + 2] = v;
    rimg.data[i * 4 + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);
  const rough = toTexture(rc, false);
  return { map, normal, rough };
}

export function makeGrass(size = 256) {
  const n = noiseField(size, 5, 21);
  const r = rng(5);
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = n[i], k = r();
    const dry = Math.max(0, v - 0.55) * 2;
    img.data[i * 4] = 52 + v * 40 + dry * 60 + k * 14;
    img.data[i * 4 + 1] = 74 + v * 46 + dry * 30 + k * 18;
    img.data[i * 4 + 2] = 30 + v * 18 + k * 8;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c);
}

export function makeConcrete(size = 256) {
  const n = noiseField(size, 5, 33);
  const r = rng(8);
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 150 + (n[i] - 0.5) * 50 + (r() - 0.5) * 20;
    img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v * 0.97;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // 防音壁のパネル目地
  ctx.fillStyle = 'rgba(40,40,40,0.5)';
  for (let x = 0; x < size; x += size / 4) ctx.fillRect(x, 0, 2, size);
  ctx.fillRect(0, size * 0.3, size, 2);
  return toTexture(c);
}

export function makeRadial(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128) {
  const [c, ctx] = canvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  return t;
}

// 車の下の接地影
export function makeBlob() {
  const [c, ctx] = canvas(128, 256);
  const g = ctx.createRadialGradient(64, 128, 10, 64, 128, 128);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.save(); ctx.scale(1, 1); ctx.fillRect(0, 0, 128, 256); ctx.restore();
  return new THREE.CanvasTexture(c);
}

const KANA = 'あいうえかきくけこさすせそたちつてとなにぬねのはひふほまみむめもやゆよらりるれろわ';
export function makePlate(seed, kei = false) {
  const r = rng(seed * 7919 + 13);
  const [c, ctx] = canvas(256, 128);
  ctx.fillStyle = kei ? '#f3d23a' : '#f4f4ee';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = kei ? '#1a1a1a' : '#1d5c2c';
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 120);
  ctx.fillStyle = kei ? '#1a1a1a' : '#1d5c2c';
  ctx.textAlign = 'center';
  ctx.font = 'bold 30px sans-serif';
  const num3 = 100 + Math.floor(r() * 899);
  ctx.fillText(`あおり ${num3}`, 128, 40);
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(KANA[Math.floor(r() * KANA.length)], 34, 100);
  ctx.font = 'bold 62px sans-serif';
  const a = Math.floor(r() * 99), b = Math.floor(r() * 100);
  ctx.fillText(`${String(a).padStart(2, '·')}-${String(b).padStart(2, '0')}`, 146, 110);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeSign(lines) {
  const [c, ctx] = canvas(1024, 384);
  ctx.fillStyle = '#0b6b3a';
  ctx.fillRect(0, 0, 1024, 384);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 10;
  ctx.strokeRect(14, 14, 996, 356);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  lines.forEach((ln, i) => {
    const y = 384 / (lines.length + 1) * (i + 1);
    ctx.font = 'bold 96px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(ln[0], 60, y);
    ctx.textAlign = 'right';
    ctx.font = 'bold 88px sans-serif';
    ctx.fillText(ln[1], 964, y);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function makeCargo() {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#d6d8da';
  ctx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(x, 0, 3, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x + 3, 0, 2, 256);
  }
  const t = toTexture(c);
  return t;
}

export function makeStarsGeometry(count = 1500) {
  const r = rng(77);
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const th = r() * Math.PI * 2, ph = Math.acos(r() * 0.95);
    const rad = 2000;
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * rad;
    pos[i * 3 + 1] = Math.cos(ph) * rad;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * rad;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}
