// ゲーム全体の設定値。数値をいじるとバランスが変わる。

export const LANE_W = 3.5;
export const LANES = [-LANE_W, 0, LANE_W];       // 左から 走行車線 / 中央 / 追越車線（日本なので左側通行）
export const ROAD_EDGE = 5.25;                   // 車線の外側の白線
export const SHOULDER = 7.9;                     // 路肩の端
export const RAIL = 8.4;                         // ガードレール位置

export const KMH = 1 / 3.6;

// 車種。topSpeed は km/h、accel は m/s^2。intimidation が大きいほど圧が強い。
export const CAR_TYPES = {
  kei: {
    name: '軽ワゴン', desc: '小回りは効くけど圧は弱め',
    topSpeed: 140, accel: 5.8, brake: 10, steer: 1.15, intimidation: 0.75, armor: 0.8,
    L: 3.39, W: 1.47, H: 1.72, c: 0.15, wb: 2.45, R: 0.29, xOff: 0.0,
    hf: 0.80, hb: 0.93, hr: 0.93, ws: 0.62, rf: 1.18, rr: 0.12, rb: 0.04, cabW: 0.92, hatch: true,
    engine: { base: 0.9, cyl: 3, gears: 5 },
  },
  sedan: {
    name: 'セダン', desc: 'バランス型。迷ったらこれ',
    topSpeed: 190, accel: 7.8, brake: 10.5, steer: 1.0, intimidation: 1.0, armor: 1.0,
    L: 4.75, W: 1.80, H: 1.45, c: 0.15, wb: 2.80, R: 0.33, xOff: 0.05,
    hf: 0.76, hb: 0.95, hr: 0.99, ws: 1.40, rf: 2.20, rr: 1.38, rb: 0.88, cabW: 0.84, hatch: false,
    engine: { base: 1.0, cyl: 6, gears: 6 },
  },
  sports: {
    name: 'スポーツ', desc: '速さで逃げ切る。パトカーも振り切れる',
    topSpeed: 255, accel: 11.5, brake: 12, steer: 1.1, intimidation: 1.15, armor: 0.85,
    L: 4.40, W: 1.86, H: 1.24, c: 0.12, wb: 2.55, R: 0.34, xOff: 0.05,
    hf: 0.62, hb: 0.84, hr: 0.88, ws: 1.50, rf: 2.30, rr: 1.30, rb: 0.42, cabW: 0.80, hatch: false,
    engine: { base: 1.15, cyl: 8, gears: 6 },
  },
  suv: {
    name: 'SUV', desc: 'デカくて威圧感がある',
    topSpeed: 180, accel: 7.2, brake: 9.5, steer: 0.92, intimidation: 1.3, armor: 1.3,
    L: 4.70, W: 1.90, H: 1.74, c: 0.22, wb: 2.75, R: 0.39, xOff: 0.05,
    hf: 1.02, hb: 1.13, hr: 1.13, ws: 1.22, rf: 1.90, rr: 0.26, rb: 0.08, cabW: 0.88, hatch: true,
    engine: { base: 0.85, cyl: 6, gears: 6 },
  },
  minivan: {
    name: 'ミニバン', desc: '背が高くて後ろから迫ると怖い',
    topSpeed: 170, accel: 6.6, brake: 9.5, steer: 0.9, intimidation: 1.2, armor: 1.15,
    L: 4.80, W: 1.82, H: 1.90, c: 0.16, wb: 2.90, R: 0.33, xOff: 0.1,
    hf: 0.92, hb: 1.02, hr: 1.02, ws: 0.95, rf: 1.75, rr: 0.12, rb: 0.04, cabW: 0.9, hatch: true,
    engine: { base: 0.9, cyl: 4, gears: 6 },
  },
  truck: {
    name: 'トラック', desc: '遅いけど圧は最強。ぶつかっても平気',
    topSpeed: 130, accel: 4.4, brake: 7.5, steer: 0.72, intimidation: 1.8, armor: 2.2,
    L: 8.40, W: 2.30, H: 3.25, c: 0.25, wb: 4.80, R: 0.50, xOff: 0.9,
    truck: true,
    engine: { base: 0.55, cyl: 6, gears: 7 },
  },
};

export const PAINTS = [
  { name: 'パールホワイト', color: '#eeeeea', finish: 'pearl' },
  { name: 'ブラック', color: '#0b0c0e', finish: 'metallic' },
  { name: 'シルバー', color: '#a9adb3', finish: 'metallic' },
  { name: 'ガンメタ', color: '#44484e', finish: 'metallic' },
  { name: 'レッド', color: '#b0101a', finish: 'solid' },
  { name: 'ブルー', color: '#123f9a', finish: 'metallic' },
  { name: 'イエロー', color: '#f2b705', finish: 'solid' },
  { name: 'オレンジ', color: '#e8540c', finish: 'pearl' },
  { name: 'グリーン', color: '#1f5a36', finish: 'metallic' },
  { name: 'パープル', color: '#4b1f6e', finish: 'pearl' },
  { name: 'ピンク', color: '#e889b5', finish: 'solid' },
  { name: 'マットブラック', color: '#16171a', finish: 'matte' },
];

export const FINISHES = {
  solid: 'ソリッド',
  metallic: 'メタリック',
  pearl: 'パール',
  matte: 'マット',
};

// 一般車の色（日本の道路っぽく白黒銀が多め）
export const NPC_COLORS = [
  ['#f2f2ef', 'pearl', 22], ['#0d0e10', 'metallic', 14], ['#a8acb2', 'metallic', 14],
  ['#55595f', 'metallic', 8], ['#7a2a2a', 'metallic', 3], ['#1c3a6b', 'metallic', 4],
  ['#b3121b', 'solid', 3], ['#d9d3c3', 'metallic', 4], ['#2e4a3a', 'metallic', 2],
  ['#e9e4d0', 'solid', 3], ['#3a2e28', 'metallic', 2], ['#f0c000', 'solid', 1],
];

export const NPC_TYPES = [['sedan', 24], ['kei', 22], ['minivan', 18], ['suv', 14], ['truck', 10], ['sports', 5]];

// 性格: resist が大きいほど屈服しにくい
export const PERSONALITIES = {
  meek: { name: 'ビビり', face: '😰', resist: 0.7, brakeCheck: 0.0, honkBack: 0.0, weight: 50 },
  normal: { name: 'ふつう', face: '😐', resist: 1.0, brakeCheck: 0.08, honkBack: 0.15, weight: 30 },
  stubborn: { name: '意地っ張り', face: '😤', resist: 1.6, brakeCheck: 0.35, honkBack: 0.4, weight: 14 },
  angry: { name: 'キレやすい', face: '😡', resist: 1.3, brakeCheck: 0.7, honkBack: 0.9, weight: 6 },
};

export const AORI = {
  range: 16,          // この車間(m)より近いと圧がかかる
  rate: 34,           // 基本の圧の上がり方(%/秒)
  decay: 9,           // 離れたときの減り方(%/秒)
  minSpeed: 50,       // これより遅いと圧がかからない(km/h)
  hornBoost: 1.8,
  flashBoost: 1.5,
};

export const POLICE = {
  firstDelay: 35,     // 最初のパトカーまでの秒数
  interval: [45, 75], // 次のパトカーまでの間隔(秒)
  chaseTime: 45,      // この秒数逃げ切れば諦める
  escapeDist: 380,    // この距離離せば振り切り
  arrestTime: 2.6,    // 真後ろに張り付かれ続けたら逮捕までの秒数
  arrestRange: 11,
};
