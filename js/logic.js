// 純粋ロジック（DOM・Three.js に依存しない）。Node でもブラウザでも動く。

export const MAX_DPR = 2;

/** デバイスピクセル比を 1〜MAX_DPR に収める。不正値は 1。 */
export function clampDpr(dpr, max = MAX_DPR) {
  if (!Number.isFinite(dpr) || dpr < 1) return 1;
  return Math.min(dpr, max);
}

/** 表示サイズを正の整数に正規化し、アスペクト比を返す。 */
export function computeSize(width, height) {
  const w = Math.max(1, Math.floor(Number.isFinite(width) ? width : 1));
  const h = Math.max(1, Math.floor(Number.isFinite(height) ? height : 1));
  return { width: w, height: h, aspect: w / h };
}

/** フレーム間の経過秒。タブ復帰などの長い空白は上限 maxDt で切る。 */
export const MAX_DT = 1 / 30; // dt の上限（秒）。遅い端末でも布が飛ばないように
export function stepDelta(prevMs, nowMs, maxDt = MAX_DT) {
  if (!Number.isFinite(prevMs) || !Number.isFinite(nowMs)) return 0;
  const dt = (nowMs - prevMs) / 1000;
  if (dt < 0) return 0;
  return Math.min(dt, maxDt);
}

// ---- S2：部屋 ----

export const ROOM = { width: 8, height: 4, depth: 8 };
export const WINDOW = { width: 2.4, height: 2.2, sill: 0.9, frame: 0.12 };

/** 決定的な乱数（mulberry32）。同じ seed なら同じ列。 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 窓の中心 y（床 y=0 基準）。 */
export function windowCenterY(win = WINDOW) {
  return win.sill + win.height / 2;
}

/**
 * 窓枠を構成する棒（中心座標とサイズ）。開口部の外側に枠が付く。
 * 上下左右の4本＋縦桟1本＋横桟1本。
 */
export function frameBars(win = WINDOW) {
  const { width: w, height: h, frame: f } = win;
  const cy = windowCenterY(win);
  const outerW = w + f * 2;
  return [
    { name: 'top', x: 0, y: cy + h / 2 + f / 2, w: outerW, h: f },
    { name: 'bottom', x: 0, y: cy - h / 2 - f / 2, w: outerW + f, h: f * 1.6 },
    { name: 'left', x: -(w / 2 + f / 2), y: cy, w: f, h },
    { name: 'right', x: w / 2 + f / 2, y: cy, w: f, h },
    { name: 'mullion-v', x: 0, y: cy, w: f * 0.6, h },
    { name: 'mullion-h', x: 0, y: cy + h * 0.1, w, h: f * 0.6 },
  ];
}

/** 壁を窓の開口部で分割した長方形（背面壁用）。 */
export function wallPieces(room = ROOM, win = WINDOW) {
  const { width: W, height: H } = room;
  const left = -win.width / 2, right = win.width / 2;
  const bottom = win.sill, top = win.sill + win.height;
  return [
    { name: 'left', x0: -W / 2, x1: left, y0: 0, y1: H },
    { name: 'right', x0: right, x1: W / 2, y0: 0, y1: H },
    { name: 'below', x0: left, x1: right, y0: 0, y1: bottom },
    { name: 'above', x0: left, x1: right, y0: top, y1: H },
  ];
}

/** 床板の配置。各板の境界(0..1)と明るさのばらつき。 */
export function plankLayout(count, seed = 1) {
  const rnd = seededRandom(seed);
  const n = Math.max(1, Math.floor(count));
  return Array.from({ length: n }, (_, i) => ({
    start: i / n,
    end: (i + 1) / n,
    tone: 0.85 + rnd() * 0.3,
    grainShift: rnd(),
  }));
}

/** 板の基準色(0-255)に tone を掛けて 0-255 に収める。 */
export function shadeColor([r, g, b], tone) {
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * tone)));
  return [c(r), c(g), c(b)];
}

/** 窓からの光の強さ。ゆっくりとほのかに揺れる（0.9〜1.1 倍）。 */
export function windowLight(time, base = 1) {
  return base * (1 + 0.06 * Math.sin(time * 0.5) + 0.04 * Math.sin(time * 1.3 + 1));
}

// ---- S3：カーテン（布シミュレーション） ----

export const CURTAIN = {
  nx: 40, ny: 60,            // 分割数（頂点は (nx+1)×(ny+1)）
  railY: 3.4, hemY: 0.06,    // レースの高さ（上端・裾）
  z: -3.72,                  // 静止時の奥行き（窓の手前）
  railWidth: 3.0, hemWidth: 3.5, // 上端（ギャザー）と裾の幅
  folds: 6, pleatTop: 0.1, pleatBottom: 0.03, // 正弦波ひだの数と振幅（上は深く下はゆるく）
  minZ: -3.86, floorY: 0.02, maxZ: -1.6, halfRoom: 3.9, // 壁・床・部屋の内側の限界
  gravity: 9.8, damping: 0.985, windScale: 9, iterations: 16,
};

const lerp = (a, b, t) => a + (b - a) * t;

/** 頂点 (i, j) の静止位置。j=0 が上端（レール）。 */
export function restPosition(i, j, c = CURTAIN) {
  const u = i / c.nx, v = j / c.ny;
  const width = lerp(c.railWidth, c.hemWidth, v);
  const amp = lerp(c.pleatTop, c.pleatBottom, v);
  return [(u - 0.5) * width, lerp(c.railY, c.hemY, v), c.z + amp * Math.sin(2 * Math.PI * c.folds * u)];
}

/** 風の強さ（時間・位置のノイズ）。おおよそ -0.3〜1。負は軽い引き戻し。 */
export function windGust(x, y, t) {
  const n = 0.55 * Math.sin(t * 0.7 + x * 1.3 + y * 0.5)
    + 0.3 * Math.sin(t * 1.9 - x * 2.1 + y * 1.1 + 1.7)
    + 0.15 * Math.sin(t * 3.7 + x * 3.3 - y * 2.0 + 0.4); // -1〜1
  const env = 0.5 + 0.5 * Math.sin(t * 0.35 + 0.8);         // ゆっくりした強弱 0〜1
  return -0.3 + 1.3 * (0.5 + 0.5 * n) * (0.35 + 0.65 * env);
}

/** 布の状態を作る。 */
export function createCloth(c = CURTAIN) {
  const w = c.nx + 1, h = c.ny + 1, count = w * h;
  const pos = new Float32Array(count * 3);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const p = restPosition(i, j, c); const k = (j * w + i) * 3;
    pos[k] = p[0]; pos[k + 1] = p[1]; pos[k + 2] = p[2];
  }
  const pairs = [], rests = [], stiff = [];
  const add = (a, b, s) => {
    const d = Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]);
    pairs.push(a, b); rests.push(d); stiff.push(s);
  };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const a = j * w + i;
    if (i + 1 < w) add(a, a + 1, 1);
    if (j + 1 < h) add(a, a + w, 1);
    if (i + 2 < w) add(a, a + 2, 0.25); // 曲げ
    if (j + 2 < h) add(a, a + 2 * w, 0.25);
  }
  return {
    c, w, h, pos, prev: Float32Array.from(pos), anchor: Float32Array.from(pos.subarray(0, w * 3)),
    pairs: Int32Array.from(pairs), rests: Float32Array.from(rests), stiff: Float32Array.from(stiff),
    normal: new Float32Array(count * 3),
  };
}

/** 各頂点の法線（隣の頂点との外積）。cloth.normal に書く。 */
export function computeNormals(cloth) {
  const { w, h, pos, normal } = cloth;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const l = (j * w + Math.max(i - 1, 0)) * 3, r = (j * w + Math.min(i + 1, w - 1)) * 3;
    const u = (Math.max(j - 1, 0) * w + i) * 3, d = (Math.min(j + 1, h - 1) * w + i) * 3;
    const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2];
    const bx = pos[d] - pos[u], by = pos[d + 1] - pos[u + 1], bz = pos[d + 2] - pos[u + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const k = (j * w + i) * 3;
    normal[k] = nx / len; normal[k + 1] = ny / len; normal[k + 2] = nz / len;
  }
}

function collide(cloth) {
  const { c, pos, w, h } = cloth;
  for (let j = 1; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j * w + i) * 3;
    pos[k] = Math.max(-c.halfRoom, Math.min(c.halfRoom, pos[k]));
    pos[k + 1] = Math.max(c.floorY, pos[k + 1]);
    pos[k + 2] = Math.max(c.minZ, Math.min(c.maxZ, pos[k + 2]));
  }
}

/** 1 ステップ進める（Verlet＋距離拘束）。strength は風の強さ（0 で無風）。 */
export function stepCloth(cloth, dt, time, strength) {
  const { c, w, h, pos, prev, normal, pairs, rests, stiff } = cloth;
  if (!(dt > 0)) return;
  const s = Math.max(0, Number.isFinite(strength) ? strength : 0);
  computeNormals(cloth);
  const dt2 = dt * dt;
  for (let j = 1; j < h; j++) for (let i = 0; i < w; i++) {
    const k = (j * w + i) * 3;
    const g = windGust(pos[k], pos[k + 1], time) * s * c.windScale;
    const sway = 0.3 * Math.sin(time * 1.1 + pos[k + 1] * 2) * s * c.windScale * 0.3;
    const wn = sway * normal[k] + g * normal[k + 2]; // 風ベクトル (sway,0,g) の法線成分
    const ax = normal[k] * wn, ay = normal[k + 1] * wn - c.gravity, az = normal[k + 2] * wn;
    for (let a = 0; a < 3; a++) {
      const acc = a === 0 ? ax : a === 1 ? ay : az;
      const cur = pos[k + a];
      pos[k + a] = cur + (cur - prev[k + a]) * c.damping + acc * dt2;
      prev[k + a] = cur;
    }
  }
  for (let it = 0; it < c.iterations; it++) {
    for (let e = 0; e < rests.length; e++) {
      const a = pairs[2 * e], b = pairs[2 * e + 1];
      const ka = a * 3, kb = b * 3;
      const dx = pos[kb] - pos[ka], dy = pos[kb + 1] - pos[ka + 1], dz = pos[kb + 2] - pos[ka + 2];
      const d = Math.hypot(dx, dy, dz) || 1e-9;
      const f = (d - rests[e]) / d * stiff[e];
      const pa = a < w, pb = b < w; // 上端は固定
      if (pa && pb) continue;
      const wa = pa ? 0 : pb ? 1 : 0.5, wb = pb ? 0 : pa ? 1 : 0.5;
      pos[ka] += dx * f * wa; pos[ka + 1] += dy * f * wa; pos[ka + 2] += dz * f * wa;
      pos[kb] -= dx * f * wb; pos[kb + 1] -= dy * f * wb; pos[kb + 2] -= dz * f * wb;
    }
    for (let i = 0; i < w; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = cloth.anchor[i * 3 + a];
    collide(cloth);
  }
}

/** 固定タイムステップ用：経過時間を溜めて、実行するステップ数と余りを返す。 */
export function accumulateSteps(acc, dt, step = 1 / 60, maxSteps = 3) {
  let a = (Number.isFinite(acc) ? acc : 0) + (Number.isFinite(dt) && dt > 0 ? dt : 0);
  let n = 0;
  while (a >= step && n < maxSteps) { a -= step; n++; }
  if (n === maxSteps) a = 0; // 遅れは捨てる
  return { steps: n, acc: a };
}

/** 裾に向けて少し上がる不透明度係数（v=0 上端 → 1 裾）。 */
export function hemOpacity(v, top = 0.78, bottom = 1) {
  const t = Math.max(0, Math.min(1, v));
  return lerp(top, bottom, t * t);
}

/** 布の最大伸び率（現在長 / 静止長）。破綻検出用。 */
export function maxStretch(cloth) {
  const { pos, pairs, rests } = cloth;
  let m = 0;
  for (let e = 0; e < rests.length; e++) {
    const a = pairs[2 * e] * 3, b = pairs[2 * e + 1] * 3;
    m = Math.max(m, Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]) / rests[e]);
  }
  return m;
}

// ---- S4：窓の外 ----

/** 空のグラデーション色。v は 0（地平線）〜1（天頂）。[r,g,b] は 0〜1。 */
export function skyGradient(v) {
  const t = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  const lo = [0.82, 0.9, 0.97], hi = [0.38, 0.62, 0.88];
  const s = t * t * (3 - 2 * t);
  return lo.map((c, i) => c + (hi[i] - c) * s);
}

/** 遠景の稜線の高さ（0〜1）。layer ごとに形が変わる。x の範囲に制限はない。 */
export function ridgeHeight(x, layer = 0) {
  const f = 0.6 + layer * 0.35;
  const p = layer * 1.7;
  const h = 0.5 + 0.28 * Math.sin(x * f + p) + 0.14 * Math.sin(x * f * 2.3 + p * 2.1) + 0.06 * Math.sin(x * f * 5.1 + p * 3.3);
  return Math.min(1, Math.max(0, h));
}

/** 稜線の頂点列（x 等間隔、y = ridgeHeight * amp）。 */
export function ridgePoints(x0, x1, n, layer = 0, amp = 1) {
  const cnt = Math.max(2, Math.floor(n));
  const pts = [];
  for (let i = 0; i < cnt; i++) {
    const x = x0 + (x1 - x0) * (i / (cnt - 1));
    pts.push({ x, y: ridgeHeight(x, layer) * amp });
  }
  return pts;
}

export const BIRD = { period: 28, duration: 9, xFrom: -9, xTo: 9 };

/**
 * 鳥の状態。period 秒ごとに duration 秒だけ通る。
 * active=false のときは見えない。progress は 0〜1、x/y は窓外の位置、flap は羽ばたき位相。
 */
export function birdState(time, index = 0) {
  const t = Number.isFinite(time) ? time : 0;
  const local = t - index * 3.1 - 4;
  if (local < 0) return { active: false, progress: 0, x: BIRD.xFrom, y: 0, flap: 0 };
  const cycle = Math.floor(local / BIRD.period);
  const within = local - cycle * BIRD.period;
  if (within >= BIRD.duration) return { active: false, progress: 0, x: BIRD.xFrom, y: 0, flap: 0 };
  const progress = within / BIRD.duration;
  const rnd = seededRandom(cycle * 13 + index * 101 + 1);
  const dir = rnd() < 0.5 ? 1 : -1;
  const baseY = 0.5 + rnd() * 2.5;
  const x = dir > 0 ? BIRD.xFrom + (BIRD.xTo - BIRD.xFrom) * progress : BIRD.xTo - (BIRD.xTo - BIRD.xFrom) * progress;
  const y = baseY + Math.sin(progress * Math.PI * 2) * 0.25;
  return { active: true, progress, dir, x, y, flap: within * 9 };
}

// 雲（シェーダーと同じ式の JS 版。パラメータは CLOUD を uniform として共有する）
export const CLOUD = { scaleX: 0.16, scaleY: 0.27, speed: 0.07, lo: 0.55, hi: 0.68, opacity: 0.92 };

const fract = (x) => x - Math.floor(x);
const hash2 = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const m = (a, b, t) => a + (b - a) * t;
  return m(m(hash2(ix, iy), hash2(ix + 1, iy), fx), m(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), fx), fy);
}
function fbm(x, y) {
  let v = 0, a = 0.5;
  for (let i = 0; i < 5; i++) { v += a * vnoise(x, y); x = x * 2.03 + 17; y = y * 2.03 + 17; a *= 0.5; }
  return v;
}
/** 空の面上の点 (x, y) の雲の濃さ（0〜1）。time 秒で右へ流れる。 */
export function cloudCover(x, y, time, c = CLOUD) {
  const n = fbm(x * c.scaleX - time * c.speed, y * c.scaleY);
  return smooth(c.lo, c.hi, n) * c.opacity;
}

// ---- S5：時間帯の移り変わりと風の変化 ----

export const DAY_CYCLE = 210;  // 1 サイクル（朝→昼→夕→夜→朝）の秒数（3.5 分）
export const DAY_START = 0.1;  // 開始位置（朝の少し後）

// キーフレーム（phase 0=朝, 0.25=昼, 0.5=夕, 0.75=夜、その次は朝に戻る）。色は 0〜1。
export const DAY_KEYS = [
  { skyLow: [0.98, 0.82, 0.7], skyHigh: [0.5, 0.65, 0.85], sunColor: [1, 0.82, 0.62], sunIntensity: 1.6, sunPos: [-4, 2.2],
    hemiSky: [0.88, 0.85, 0.9], hemiGround: [0.35, 0.28, 0.22], hemiIntensity: 0.45,
    glowColor: [1, 0.85, 0.68], glowIntensity: 6, cloudTint: [1, 0.88, 0.82], hillTint: [0.92, 0.9, 0.9] },
  { skyLow: [0.82, 0.9, 0.97], skyHigh: [0.38, 0.62, 0.88], sunColor: [1, 0.945, 0.84], sunIntensity: 2.2, sunPos: [-1.5, 4],
    hemiSky: [0.875, 0.91, 0.96], hemiGround: [0.353, 0.275, 0.196], hemiIntensity: 0.55,
    glowColor: [1, 0.94, 0.85], glowIntensity: 8, cloudTint: [1, 1, 1], hillTint: [1, 1, 1] },
  { skyLow: [1, 0.62, 0.38], skyHigh: [0.42, 0.38, 0.62], sunColor: [1, 0.55, 0.3], sunIntensity: 1.8, sunPos: [3, 1.5],
    hemiSky: [0.9, 0.7, 0.65], hemiGround: [0.3, 0.2, 0.18], hemiIntensity: 0.4,
    glowColor: [1, 0.6, 0.35], glowIntensity: 6, cloudTint: [1, 0.7, 0.55], hillTint: [0.85, 0.65, 0.6] },
  { skyLow: [0.07, 0.09, 0.2], skyHigh: [0.02, 0.03, 0.09], sunColor: [0.55, 0.65, 1], sunIntensity: 0.35, sunPos: [1, 5],
    hemiSky: [0.25, 0.3, 0.5], hemiGround: [0.08, 0.07, 0.1], hemiIntensity: 0.22,
    glowColor: [0.5, 0.6, 1], glowIntensity: 1.5, cloudTint: [0.25, 0.3, 0.45], hillTint: [0.2, 0.25, 0.35] },
];

/** 時刻（秒）→ 1 サイクル内の位置 0〜1（0 を含み 1 を含まない）。 */
export function dayPhase(time) {
  const t = Number.isFinite(time) ? time : 0;
  const p = (t / DAY_CYCLE + DAY_START) % 1;
  return p < 0 ? p + 1 : p;
}

const mixValue = (a, b, s) => (Array.isArray(a) ? a.map((v, i) => lerp(v, b[i], s)) : lerp(a, b, s));

/**
 * 位相 phase（0〜1、循環）の空・光の状態。キー間は smoothstep で補間するので、
 * 値は連続で、キーの上でも変化がなめらか（急な色の飛びがない）。
 */
export function dayState(phase, keys = DAY_KEYS) {
  const n = keys.length;
  const p0 = Number.isFinite(phase) ? phase : 0;
  const p = (((p0 % 1) + 1) % 1) * n;
  const i = Math.min(n - 1, Math.floor(p));
  const f = p - i;
  const s = f * f * (3 - 2 * f);
  const a = keys[i], b = keys[(i + 1) % n];
  const out = {};
  for (const k of Object.keys(a)) out[k] = mixValue(a[k], b[k], s);
  return out;
}

// 1 次元のなめらかな値ノイズ（0〜1）
function noise1(x) {
  const i = Math.floor(x), f = x - i;
  const s = f * f * (3 - 2 * f);
  return lerp(hash2(i, 3.7), hash2(i + 1, 3.7), s);
}

/**
 * 風の強さ（倍率、おおよそ 0.15〜1.35）。時間帯とは無関係に、ゆるやかなノイズで変わる。
 * 周期は DAY_CYCLE と無関係（ノイズなので繰り返さない）。
 */
export function windStrength(time) {
  const t = Number.isFinite(time) ? time : 0;
  const n = 0.65 * noise1(t / 17) + 0.35 * noise1(t / 6 + 11); // 0〜1
  return 0.15 + 1.2 * n;
}

// ---- S6：光の筋・ほこり・床の影 ----

const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));

/**
 * カーテンの揺れ。下半分の頂点の、静止位置からのずれの平均。
 * x: 横, z: 奥行き（＋は部屋の内側へ膨らむ）, amp: ずれの大きさの平均。光と影の連動に使う。
 */
export function clothSway(cloth) {
  const { c, w, h, pos } = cloth;
  let sx = 0, sz = 0, sa = 0, n = 0;
  for (let j = Math.floor(h / 2); j < h; j++) for (let i = 0; i < w; i++) {
    const r = restPosition(i, j, c), k = (j * w + i) * 3;
    const dx = pos[k] - r[0], dz = pos[k + 2] - r[2];
    sx += dx; sz += dz; sa += Math.hypot(dx, dz); n++;
  }
  return n ? { x: sx / n, z: sz / n, amp: sa / n } : { x: 0, z: 0, amp: 0 };
}

/** 光の向き（窓から部屋へ向かう単位ベクトル）。z は必ず正、y は床に向かうよう下向きに補正。 */
export function lightDirection(sunPos, target) {
  let x = target[0] - sunPos[0], y = target[1] - sunPos[1], z = target[2] - sunPos[2];
  if (!(z > 0.1)) z = 0.1;
  if (!(y < -0.05)) y = -0.05;
  const len = Math.hypot(x, y, z) || 1;
  return [x / len, y / len, z / len];
}

export const SHAFT = { count: 6, length: 4.2, baseAlpha: 0.1 };

/**
 * 光の筋 i 本目の帯の頂点（上近・下近・上遠・下遠の 4 点、12 要素）。
 * 窓の位置から dir 方向へ伸び、床に当たったらそこで止まる。shift は揺れによる横ずれ。
 */
export function shaftQuad(i, dir, shift = 0, count = SHAFT.count, length = SHAFT.length, win = WINDOW, room = ROOM) {
  const x = ((i + 0.5) / count - 0.5) * (win.width - 2 * win.frame) * 0.95;
  const zw = -room.depth / 2;
  const yTop = win.sill + win.height - win.frame, yBot = win.sill + win.frame;
  const out = [];
  const far = (y) => {
    let t = length / dir[2];
    if (dir[1] < 0) t = Math.min(t, Math.max(0, y - 0.02) / -dir[1]);
    return [x + dir[0] * t + shift * Math.min(1, t / 2), y + dir[1] * t, zw + dir[2] * t];
  };
  out.push(x, yTop, zw, x, yBot, zw);
  out.push(...far(yTop), ...far(yBot));
  return out;
}

/** 光の筋 i 本目の濃さ。時間でゆらぎ、カーテンが部屋側に膨らむと光が散って明るく、窓側へ戻ると弱まる。 */
export function shaftAlpha(i, time, sway, strength = 1, base = SHAFT.baseAlpha) {
  const flick = 0.75 + 0.25 * Math.sin(time * 0.8 + i * 1.7);
  const bil = 1 + Math.max(-0.4, Math.min(0.6, (sway ? sway.z : 0) * 1.5));
  return Math.max(0, base * clamp01(strength) * flick * bil);
}

/** ほこりの初期配置（再現性あり）。 */
export function dustSeeds(n, seed = 5) {
  const r = seededRandom(seed), out = [];
  for (let i = 0; i < n; i++) out.push({ x: (r() - 0.5) * 3, y: 0.3 + r() * 3, z: -3.6 + r() * 3.6, ph: r() * 6.28, sp: 0.3 + r() * 0.7, depth: r() });
  return out;
}

/** ほこりの現在位置。ふわふわ漂い、カーテンの揺れ（sway）にも押される。 */
export function dustPosition(p, time, sway = { x: 0, z: 0 }) {
  const t = time * p.sp + p.ph;
  const push = 0.4 + 0.6 * p.depth;
  return [
    p.x + 0.18 * Math.sin(t * 0.9) + sway.x * 2 * push,
    p.y + 0.12 * Math.sin(t * 0.7 + 1.3) + 0.04 * Math.sin(time * 0.3 + p.ph),
    p.z + 0.18 * Math.cos(t * 0.8) + sway.z * 2 * push,
  ];
}

/** 点が光の筋の中にあるか（0〜1、縁はなめらか）。窓の枠を光の向きに沿って投影して判定する。 */
export function inBeam(pt, dir, win = WINDOW, room = ROOM) {
  const tz = (pt[2] + room.depth / 2) / dir[2];
  if (tz < 0) return 0;
  const x0 = pt[0] - dir[0] * tz, y0 = pt[1] - dir[1] * tz;
  const edge = (d) => clamp01(d / 0.25);
  const ex = edge(win.width / 2 - win.frame - Math.abs(x0));
  const ey = Math.min(edge(y0 - win.sill - win.frame), edge(win.sill + win.height - win.frame - y0));
  return Math.min(ex, ey);
}

/** ほこりの輝き（きらきら瞬く）。光の筋の外では見えない。 */
export function dustGlow(p, time, beam, strength = 1) {
  const tw = 0.5 + 0.5 * Math.sin(time * (1 + p.sp * 2) + p.ph * 3);
  return clamp01(beam) * clamp01(strength) * (0.35 + 0.65 * tw);
}

// ---- S7：カメラ（漂い＋軽い操作）とスマホ対応 ----

export const CAMERA = {
  target: [-0.2, 1.7, -4],        // 見つめる点（窓とカーテンの中心あたり）
  base: [1.2, 1.5, 3.2],          // 横持ち時の位置
  fovLandscape: 45, fovMax: 70,   // 縦持ちでは FOV を広げる（上限 fovMax）
  halfWidth: 2.3, halfHeight: 2.1, // 必ず収めたい範囲（カーテン裾幅 3.5 の半分＋余白、高さ 3.4 の半分＋余白）
  driftYaw: 0.03, driftPitch: 0.012, // 漂いの振れ幅（ラジアン）。とても小さい
  dragYaw: 0.16, dragPitch: 0.07,    // ドラッグで動かせる限界（ラジアン）
  dragGain: 0.25,                    // 画面 1 幅ぶんのドラッグで動く量（ラジアン）
  followTau: 0.9, returnTau: 3.0,    // 追従・戻りの時定数（秒）。ゆっくり
  reducedScale: 0.25,                // prefers-reduced-motion 時の倍率
};

const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * アスペクト比に合わせた FOV（度）とカメラ距離の倍率を返す。
 * 横持ちは FOV 45・倍率 1。縦持ちは、必要な横幅が収まるまで FOV を広げ、
 * 上限でも足りなければ距離を伸ばす。
 */
export function fitCamera(aspect, c = CAMERA) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const base = Math.hypot(c.base[0] - c.target[0], c.base[1] - c.target[1], c.base[2] - c.target[2]);
  const rad = Math.PI / 180;
  const needH = 2 * Math.atan(c.halfHeight / base) / rad;            // 縦に必要な FOV
  const needW = 2 * Math.atan(c.halfWidth / (base * a)) / rad;       // 横幅から決まる縦 FOV
  const fov = clampNum(Math.max(c.fovLandscape, needH, needW), c.fovLandscape, c.fovMax);
  let scale = 1;
  const reach = Math.max(c.halfHeight, c.halfWidth / a); // 限界 FOV でも足りない分は距離で補う
  const t = Math.tan(fov * rad / 2);
  if (base * t < reach) scale = reach / (base * t);
  return { fov, distanceScale: scale };
}

/** 漂い（yaw, pitch ラジアン）。周期の異なるゆるい波の合成。reduced なら弱める。 */
export function cameraDrift(time, reduced = false, c = CAMERA) {
  const t = Number.isFinite(time) ? time : 0;
  const k = reduced ? c.reducedScale : 1;
  return {
    yaw: k * c.driftYaw * (0.7 * Math.sin(t * 0.09) + 0.3 * Math.sin(t * 0.043 + 1.3)),
    pitch: k * c.driftPitch * (0.7 * Math.sin(t * 0.07 + 0.6) + 0.3 * Math.sin(t * 0.031 + 2.1)),
  };
}

/** ドラッグ量（px）→ 視点オフセットの目標（範囲制限つき）。右へドラッグすると視点は左へ回る。 */
export function dragToAngles(dx, dy, width, height, reduced = false, c = CAMERA) {
  const w = Math.max(1, Number.isFinite(width) ? width : 1), h = Math.max(1, Number.isFinite(height) ? height : 1);
  const k = reduced ? 0.5 : 1;
  const x = Number.isFinite(dx) ? dx : 0, y = Number.isFinite(dy) ? dy : 0;
  return {
    yaw: clampNum(-(x / w) * c.dragGain, -c.dragYaw * k, c.dragYaw * k) + 0, // +0 で -0 を避ける
    pitch: clampNum((y / h) * c.dragGain, -c.dragPitch * k, c.dragPitch * k),
  };
}

/** 指数的になめらかに target へ近づける（フレームレートに依存しない）。tau は時定数（秒）。 */
export function smoothTo(current, target, dt, tau) {
  if (!Number.isFinite(current)) return Number.isFinite(target) ? target : 0;
  if (!Number.isFinite(target) || !(dt > 0) || !(tau > 0)) return current;
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}

/** target を中心に、基準位置を yaw（Y 軸）・pitch（X 軸）で回し、距離を倍率で伸ばした位置。 */
export function orbitPosition(yaw, pitch, scale = 1, c = CAMERA) {
  const ox = (c.base[0] - c.target[0]) * scale, oy = (c.base[1] - c.target[1]) * scale, oz = (c.base[2] - c.target[2]) * scale;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = ox * cy + oz * sy, z1 = -ox * sy + oz * cy; // Y 軸まわり
  const y2 = oy * cp - z1 * sp, z2 = oy * sp + z1 * cp;  // X 軸まわり
  return [c.target[0] + x1, c.target[1] + y2, c.target[2] + z2];
}

// ---- S8：撮影モード・保存・シェア ----

export const TIME_NAMES = ['朝', '昼', '夕', '夜'];
export const SHARE_TAG = '#カーテンと風と光';
export const SHARE_DEFAULT = `風が来るたび、光が揺れる。窓辺のカーテンを、ただ眺める。 ${SHARE_TAG}`;

/** 位相 phase（0〜1、循環）→ 時刻の名前（いちばん近いキーフレーム）。不正値は null。 */
export function timeName(phase) {
  if (!Number.isFinite(phase)) return null;
  const n = TIME_NAMES.length;
  const p = ((phase % 1) + 1) % 1;
  return TIME_NAMES[Math.round(p * n) % n];
}

/** シェア文言。時刻の名前が分かれば差し込み、分からなければ標準文言。 */
export function shareText(name) {
  if (!TIME_NAMES.includes(name)) return SHARE_DEFAULT;
  return `${name}のカーテンを眺めています。風が来るたび、光が揺れる。 ${SHARE_TAG}`;
}

/** 保存する PNG のファイル名。例: curtain-20261128-084412.png */
export function captureFilename(date) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date(0);
  const p = (v, w = 2) => String(v).padStart(w, '0');
  return `curtain-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

/** シェア手段の選択。files 付き共有 → 文言のみ共有 → コピー の順。 */
export function chooseShareMethod({ canShare = false, canShareFiles = false, canCopy = false } = {}) {
  if (canShare && canShareFiles) return 'share-file';
  if (canShare) return 'share-text';
  if (canCopy) return 'copy';
  return 'none';
}

// ---- S9：品質切替（低スペック向け） ----

/** 品質段階。0 が最高。シミュレーション分割数・ほこり数・解像度上限を段階的に下げる。 */
export const QUALITY_LEVELS = [
  { name: 'high', nx: 40, ny: 60, dust: 140, maxDpr: 2 },
  { name: 'medium', nx: 30, ny: 44, dust: 90, maxDpr: 1.5 },
  { name: 'low', nx: 22, ny: 32, dust: 50, maxDpr: 1 },
];
export const QUALITY_TUNING = { targetFps: 50, lowFps: 40, windowSec: 3, warmupSec: 2, cooldownSec: 3 };

/** 段階番号を有効範囲に収める。不正値は 0。 */
export function clampQuality(level, levels = QUALITY_LEVELS) {
  if (!Number.isFinite(level)) return 0;
  return Math.max(0, Math.min(levels.length - 1, Math.floor(level)));
}

/** 段階に応じた CURTAIN 設定（分割数のみ差し替える）。 */
export function curtainFor(level, base = CURTAIN, levels = QUALITY_LEVELS) {
  const q = levels[clampQuality(level, levels)];
  return { ...base, nx: q.nx, ny: q.ny };
}

/**
 * フレームレート監視。frame(dt) を毎フレーム呼ぶと、窓の間の平均 fps が低いとき
 * 次の段階番号（1 つ下げる）を返す。それ以外は null。下げられないときも null。
 */
export function createQualityMonitor(opts = {}, levels = QUALITY_LEVELS) {
  const t = { ...QUALITY_TUNING, ...opts };
  let level = 0, elapsed = 0, frames = 0, wait = t.warmupSec;
  return {
    get level() { return level; },
    frame(dt) {
      if (!(dt > 0) || !Number.isFinite(dt)) return null;
      if (wait > 0) { wait -= dt; return null; }
      elapsed += dt; frames++;
      if (elapsed < t.windowSec) return null;
      const fps = frames / elapsed;
      elapsed = 0; frames = 0;
      if (fps < t.lowFps && level < levels.length - 1) {
        level++; wait = t.cooldownSec; // 切替直後は様子を見る
        return level;
      }
      return null;
    },
    /** 計測をやり直す（タブ復帰時など）。 */
    reset() { elapsed = 0; frames = 0; wait = t.cooldownSec; },
  };
}

// ---- カーテンの種類（プリセット） ----
// ground: 柄のすき間の濃さ（0=すっかり透ける〜1=ほぼ布）。opacity: 全体の不透明度。
// trans: 光の透け（透過光）の強さの倍率。shadowCut: 影の抜けやすさ（大きいほど糸だけが影になる）。
// color: 布の色。transColor: 透けた光の色味。repeat: テクスチャの繰り返し [横, 縦]。
export const CURTAIN_PRESETS = [
  { id: 'floral', name: '花柄レース', pattern: 'floral', color: 0xfaf6ee, transColor: [1.0, 0.93, 0.8], ground: 0.16, opacity: 0.95, trans: 1.0, shadowCut: 0.4, repeat: [4, 5] },
  { id: 'dot', name: 'ドットレース', pattern: 'dot', color: 0xf4f7fb, transColor: [0.95, 0.97, 1.0], ground: 0.12, opacity: 0.9, trans: 1.1, shadowCut: 0.45, repeat: [5, 6] },
  { id: 'stripe', name: 'ストライプ', pattern: 'stripe', color: 0xe9efe6, transColor: [0.88, 1.0, 0.88], ground: 0.1, opacity: 0.92, trans: 0.9, shadowCut: 0.5, repeat: [4, 2] },
  { id: 'check', name: 'チェック', pattern: 'check', color: 0xf3e6e1, transColor: [1.0, 0.86, 0.82], ground: 0.2, opacity: 0.95, trans: 0.85, shadowCut: 0.4, repeat: [3, 4] },
  { id: 'sheer', name: '無地シアー', pattern: 'plain', color: 0xffffff, transColor: [1.0, 1.0, 1.0], ground: 0.38, opacity: 0.38, trans: 1.5, shadowCut: 0.2, repeat: [6, 7] },
  { id: 'linen', name: 'リネン風', pattern: 'linen', color: 0xd9c7a3, transColor: [0.95, 0.8, 0.55], ground: 0.8, opacity: 1.0, trans: 0.35, shadowCut: 0.25, repeat: [5, 6] },
];
export const DEFAULT_CURTAIN_ID = 'floral';

/** id からプリセットを返す。不明な id は既定（花柄レース）。 */
export function curtainPreset(id) {
  return CURTAIN_PRESETS.find((p) => p.id === id) ?? CURTAIN_PRESETS[0];
}
