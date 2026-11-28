// 実行: node curtain/test.js
import assert from 'node:assert/strict';
import { clampDpr, computeSize, stepDelta, MAX_DPR,
  seededRandom, frameBars, wallPieces, plankLayout, shadeColor, windowLight, windowCenterY, WINDOW, ROOM,
  CURTAIN, restPosition, windGust, createCloth, stepCloth, computeNormals, accumulateSteps, hemOpacity, maxStretch,
  skyGradient, ridgeHeight, ridgePoints, birdState, BIRD, cloudCover, CLOUD,
  DAY_CYCLE, DAY_KEYS, dayPhase, dayState, windStrength,
  clothSway, lightDirection, SHAFT, shaftQuad, shaftAlpha, dustSeeds, dustPosition, inBeam, dustGlow,
  CAMERA, fitCamera, cameraDrift, dragToAngles, smoothTo, orbitPosition,
  MAX_DT, QUALITY_LEVELS, clampQuality, curtainFor, createQualityMonitor,
  CURTAIN_PRESETS, DEFAULT_CURTAIN_ID, curtainPreset,
  TIME_NAMES, SHARE_DEFAULT, timeName, shareText, captureFilename, chooseShareMethod } from './js/logic.js';

let pass = 0;
function t(name, fn) { fn(); pass++; console.log('PASS', name); }

t('MAX_DPR は 2', () => assert.equal(MAX_DPR, 2));
t('clampDpr: 1 はそのまま', () => assert.equal(clampDpr(1), 1));
t('clampDpr: 1.5 はそのまま', () => assert.equal(clampDpr(1.5), 1.5));
t('clampDpr: 3 は 2 に収まる', () => assert.equal(clampDpr(3), 2));
t('clampDpr: 0.5 は 1', () => assert.equal(clampDpr(0.5), 1));
t('clampDpr: NaN は 1', () => assert.equal(clampDpr(NaN), 1));
t('clampDpr: undefined は 1', () => assert.equal(clampDpr(undefined), 1));
t('computeSize: 通常', () => assert.deepEqual(computeSize(800, 400), { width: 800, height: 400, aspect: 2 }));
t('computeSize: 0 は 1 に補正', () => assert.deepEqual(computeSize(0, 0), { width: 1, height: 1, aspect: 1 }));
t('computeSize: 小数は切り捨て', () => assert.equal(computeSize(100.9, 50.2).width, 100));
t('computeSize: NaN は 1', () => assert.equal(computeSize(NaN, 10).width, 1));
t('stepDelta: 16ms', () => assert.ok(Math.abs(stepDelta(0, 16) - 0.016) < 1e-9));
t('stepDelta: 長い空白は上限', () => assert.equal(stepDelta(0, 5000), 1 / 30));
t('stepDelta: 逆行は 0', () => assert.equal(stepDelta(100, 50), 0));
t('stepDelta: 不正値は 0', () => assert.equal(stepDelta(NaN, 50), 0));

t('seededRandom: 同じ seed は同じ列', () => { const a = seededRandom(5), b = seededRandom(5); assert.equal(a(), b()); assert.equal(a(), b()); });
t('seededRandom: 0〜1 未満', () => { const r = seededRandom(9); for (let i = 0; i < 100; i++) { const v = r(); assert.ok(v >= 0 && v < 1); } });
t('windowCenterY', () => assert.ok(Math.abs(windowCenterY() - 2) < 1e-9));
t('frameBars: 6 本', () => assert.equal(frameBars().length, 6));
t('frameBars: 左右対称', () => { const b = Object.fromEntries(frameBars().map(x => [x.name, x])); assert.equal(b.left.x, -b.right.x); });
t('frameBars: 窓が部屋内に収まる', () => { for (const b of frameBars()) assert.ok(b.y - b.h / 2 >= 0 && b.y + b.h / 2 <= ROOM.height); });
t('wallPieces: 4 片', () => assert.equal(wallPieces().length, 4));
t('wallPieces: 面積 = 壁 − 開口', () => { const a = wallPieces().reduce((s, p) => s + (p.x1 - p.x0) * (p.y1 - p.y0), 0); assert.ok(Math.abs(a - (ROOM.width * ROOM.height - WINDOW.width * WINDOW.height)) < 1e-9); });
t('plankLayout: 枚数', () => assert.equal(plankLayout(8).length, 8));
t('plankLayout: 0 以下は 1 枚', () => assert.equal(plankLayout(0).length, 1));
t('plankLayout: 隙間なく 0〜1', () => { const p = plankLayout(5); assert.equal(p[0].start, 0); assert.equal(p[4].end, 1); assert.equal(p[1].start, p[0].end); });
t('plankLayout: tone は 0.85〜1.15', () => { for (const p of plankLayout(20, 4)) assert.ok(p.tone >= 0.85 && p.tone <= 1.15); });
t('plankLayout: 再現性', () => assert.deepEqual(plankLayout(6, 2), plankLayout(6, 2)));
t('shadeColor: 上限 255', () => assert.deepEqual(shadeColor([200, 100, 0], 2), [255, 200, 0]));
t('shadeColor: 通常', () => assert.deepEqual(shadeColor([100, 100, 100], 0.5), [50, 50, 50]));
t('windowLight: 0.9〜1.1 倍', () => { for (let i = 0; i < 500; i++) { const v = windowLight(i * 0.37); assert.ok(v >= 0.9 && v <= 1.1); } });

// ---- S3 ----
const run = (strength, steps = 600) => {
  const cl = createCloth();
  for (let i = 0; i < steps; i++) stepCloth(cl, 1 / 60, i / 60, strength);
  return cl;
};
const meanZ = (cl) => { let s = 0; for (let k = 2; k < cl.pos.length; k += 3) s += cl.pos[k]; return s / (cl.pos.length / 3); };
const sway = (cl) => { // 最終 2 秒間の平均 z のふれ幅
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < 120; i++) { stepCloth(cl, 1 / 60, 10 + i / 60, cl.s); const m = meanZ(cl); lo = Math.min(lo, m); hi = Math.max(hi, m); }
  return hi - lo;
};
t('CURTAIN: 約 40×60 分割', () => { assert.equal(CURTAIN.nx, 40); assert.equal(CURTAIN.ny, 60); });
t('restPosition: 上端は高く裾は低い', () => assert.ok(restPosition(0, 0)[1] > restPosition(0, 60)[1]));
t('restPosition: 上端の幅は裾より狭い（ギャザー）', () => assert.ok(restPosition(40, 0)[0] - restPosition(0, 0)[0] < restPosition(40, 60)[0] - restPosition(0, 60)[0]));
t('restPosition: ひだは上が深く下がゆるい', () => {
  const amp = (j) => { let m = 0; for (let i = 0; i <= 40; i++) m = Math.max(m, Math.abs(restPosition(i, j)[2] - CURTAIN.z)); return m; };
  assert.ok(amp(0) > amp(60) * 2);
});
t('restPosition: 静止形状は壁より手前', () => { for (let j = 0; j <= 60; j += 5) for (let i = 0; i <= 40; i++) assert.ok(restPosition(i, j)[2] > CURTAIN.minZ); });
t('windGust: 範囲 -0.3〜1', () => { for (let i = 0; i < 2000; i++) { const v = windGust(i * 0.13 % 3 - 1.5, i * 0.07 % 3, i * 0.21); assert.ok(v >= -0.3 - 1e-9 && v <= 1 + 1e-9); } });
t('windGust: 位置で変わる', () => assert.notEqual(windGust(-1, 1, 3), windGust(1, 2, 3)));
t('windGust: 時間で変わる', () => assert.notEqual(windGust(0, 1, 1), windGust(0, 1, 4)));
t('createCloth: 頂点数 41×61', () => assert.equal(createCloth().pos.length, 41 * 61 * 3));
t('createCloth: 拘束の静止長はすべて正', () => { for (const r of createCloth().rests) assert.ok(r > 0); });
t('computeNormals: 単位長で静止時は概ね ±z', () => { const cl = createCloth(); computeNormals(cl); for (let k = 0; k < cl.normal.length; k += 3) { assert.ok(Math.abs(Math.hypot(cl.normal[k], cl.normal[k + 1], cl.normal[k + 2]) - 1) < 1e-4); } });
t('stepCloth: 上端は動かない', () => { const cl = run(1, 200); const a = createCloth(); for (let k = 0; k < 41 * 3; k++) assert.equal(cl.pos[k], a.pos[k]); });
t('stepCloth: 強風でも NaN にならない', () => { const cl = run(2, 900); for (const v of cl.pos) assert.ok(Number.isFinite(v)); });
t('stepCloth: 壁・床・部屋の内側に収まる（突き抜けない）', () => {
  const cl = run(2, 900);
  for (let k = 0; k < cl.pos.length; k += 3) {
    assert.ok(cl.pos[k + 2] >= CURTAIN.minZ - 1e-6 && cl.pos[k + 2] <= CURTAIN.maxZ + 1e-6);
    assert.ok(cl.pos[k + 1] >= CURTAIN.floorY - 1e-6);
    assert.ok(Math.abs(cl.pos[k]) <= CURTAIN.halfRoom + 1e-6);
  }
});
t('stepCloth: 布が伸びすぎない（最大 1.35 倍）', () => assert.ok(maxStretch(run(2, 900)) < 1.35));
t('stepCloth: 無風だと静止形状付近で落ち着く', () => { const cl = run(0, 600); const a = createCloth(); assert.ok(Math.abs(meanZ(cl) - meanZ(a)) < 0.05); });
t('stepCloth: 風が強いほど手前へ膨らむ', () => assert.ok(meanZ(run(0.5)) < meanZ(run(1)) && meanZ(run(1)) < meanZ(run(2))));
t('stepCloth: 風が強いほど揺れ幅が大きい', () => {
  const lo = run(0.3, 600); lo.s = 0.3; const hi = run(2, 600); hi.s = 2;
  assert.ok(sway(hi) > sway(lo));
});
t('stepCloth: dt が 0 や不正なら何もしない', () => { const cl = createCloth(); const b = Float32Array.from(cl.pos); stepCloth(cl, 0, 0, 1); stepCloth(cl, NaN, 0, 1); assert.deepEqual(cl.pos, b); });
t('stepCloth: 強さが不正でも壊れない', () => { const cl = createCloth(); stepCloth(cl, 1 / 60, 0, NaN); stepCloth(cl, 1 / 60, 0, -3); for (const v of cl.pos) assert.ok(Number.isFinite(v)); });
t('accumulateSteps: 16.7ms で 1 ステップ', () => assert.equal(accumulateSteps(0, 1 / 60 + 1e-6).steps, 1));
t('accumulateSteps: 上限 3', () => assert.equal(accumulateSteps(0, 1).steps, 3));
t('accumulateSteps: 不正値は 0', () => assert.equal(accumulateSteps(NaN, NaN).steps, 0));
t('hemOpacity: 裾ほど不透明', () => assert.ok(hemOpacity(1) > hemOpacity(0)));
t('hemOpacity: 範囲外は丸める', () => { assert.equal(hemOpacity(-1), hemOpacity(0)); assert.equal(hemOpacity(5), hemOpacity(1)); });

t('skyGradient: 0〜1 の範囲', () => { for (let v = -1; v <= 2; v += 0.1) for (const c of skyGradient(v)) assert.ok(c >= 0 && c <= 1); });
t('skyGradient: 天頂のほうが青い（赤が小さい）', () => assert.ok(skyGradient(1)[0] < skyGradient(0)[0]));
t('skyGradient: NaN は地平線', () => assert.deepEqual(skyGradient(NaN), skyGradient(0)));
t('ridgeHeight: 0〜1', () => { for (let x = -50; x < 50; x += 0.7) for (const l of [0, 1, 2]) { const h = ridgeHeight(x, l); assert.ok(h >= 0 && h <= 1); } });
t('ridgeHeight: 層で形が違う', () => assert.notEqual(ridgeHeight(1.3, 0), ridgeHeight(1.3, 1)));
t('ridgePoints: 点数と端', () => { const p = ridgePoints(-5, 5, 11, 0, 2); assert.equal(p.length, 11); assert.equal(p[0].x, -5); assert.equal(p[10].x, 5); });
t('ridgePoints: n が小さくても 2 点', () => assert.equal(ridgePoints(0, 1, 0).length, 2));
t('birdState: 開始前は非表示', () => assert.equal(birdState(0).active, false));
t('birdState: 通過中は表示', () => assert.equal(birdState(4 + 4).active, true));
t('birdState: 通過後は非表示', () => assert.equal(birdState(4 + BIRD.duration + 1).active, false));
t('birdState: 周期で再び現れる', () => assert.equal(birdState(4 + BIRD.period + 2).active, true));
t('birdState: x は範囲内', () => { for (let i = 0; i < 2000; i++) { const b = birdState(i * 0.1, i % 3); if (b.active) assert.ok(b.x >= BIRD.xFrom && b.x <= BIRD.xTo); } });
t('birdState: 再現性', () => assert.deepEqual(birdState(40.5, 1), birdState(40.5, 1)));
t('birdState: NaN でも落ちない', () => assert.equal(birdState(NaN).active, false));

// 窓越しに見える空（窓の外 x -14〜1、y 3〜12）で、雲が白くはっきり見えること
const visibleCover = (time) => {
  let sum = 0, n = 0, dense = 0;
  for (let x = -14; x <= 1; x += 0.5) for (let y = 3; y <= 12; y += 0.5) { const c = cloudCover(x, y, time); sum += c; n++; if (c > 0.5) dense++; }
  return { mean: sum / n, dense: dense / n };
};
for (const sec of [3, 8, 25, 45]) {
  t(`cloudCover: ${sec} 秒で窓越しに雲が見える（平均 8〜60%・濃い所 5% 以上）`, () => { const v = visibleCover(sec); assert.ok(v.mean > 0.08 && v.mean < 0.6, JSON.stringify(v)); assert.ok(v.dense > 0.05, JSON.stringify(v)); });
}
t('cloudCover: 30 秒のあいだに雲の形が動く', () => assert.notEqual(cloudCover(-5, 8, 0), cloudCover(-5, 8, 30)));
t('cloudCover: 0〜1', () => { for (let i = 0; i < 500; i++) { const c = cloudCover(i * 0.37 - 30, i * 0.11, i); assert.ok(c >= 0 && c <= 1); } });

// ---- S5：時間帯と風 ----
const flat = (st) => Object.values(st).flat();
t('DAY_CYCLE は 3〜4 分', () => assert.ok(DAY_CYCLE >= 180 && DAY_CYCLE <= 240));
t('dayPhase: 0〜1 未満', () => { for (let i = -50; i < 1000; i += 7.3) { const p = dayPhase(i); assert.ok(p >= 0 && p < 1); } });
t('dayPhase: 1 サイクルで元に戻る', () => assert.ok(Math.abs(dayPhase(12) - dayPhase(12 + DAY_CYCLE)) < 1e-9));
t('dayPhase: NaN でも落ちない', () => assert.ok(Number.isFinite(dayPhase(NaN))));
t('dayState: キー位置でキーフレームと一致', () => { for (let i = 0; i < DAY_KEYS.length; i++) assert.deepEqual(dayState(i / DAY_KEYS.length), DAY_KEYS[i]); });
t('dayState: 循環（0 と 1 が同じ）', () => assert.deepEqual(dayState(0), dayState(1)));
t('dayState: 色は 0〜1、強さは 0 以上', () => { for (let p = 0; p < 1; p += 0.01) { const s = dayState(p); for (const k of ['skyLow', 'skyHigh', 'sunColor', 'hemiSky', 'hemiGround', 'glowColor', 'cloudTint', 'hillTint']) for (const v of s[k]) assert.ok(v >= 0 && v <= 1, k); assert.ok(s.sunIntensity >= 0 && s.hemiIntensity >= 0 && s.glowIntensity >= 0); } });
t('dayState: 昼は夜より空が明るい', () => assert.ok(dayState(0.25).skyLow[1] > dayState(0.75).skyLow[1] * 3));
t('dayState: 夕は昼より赤みが強い', () => { const e = dayState(0.5).skyLow, d = dayState(0.25).skyLow; assert.ok(e[0] - e[2] > d[0] - d[2]); });
t('dayState: 急な色の飛びがない（0.1 秒ごとの変化が小さい）', () => {
  let prev = flat(dayState(dayPhase(0))), maxStep = 0;
  for (let time = 0.1; time <= DAY_CYCLE * 2; time += 0.1) {
    const cur = flat(dayState(dayPhase(time)));
    cur.forEach((v, i) => { maxStep = Math.max(maxStep, Math.abs(v - prev[i])); });
    prev = cur;
  }
  assert.ok(maxStep < 0.06, String(maxStep));
});
t('dayState: 色の変化は 1 秒あたり 0.1 未満', () => {
  const cols = ['skyLow', 'skyHigh', 'sunColor', 'hemiSky', 'cloudTint', 'hillTint'];
  let m = 0;
  for (let time = 0; time < DAY_CYCLE; time += 0.05) {
    const a = dayState(dayPhase(time)), b = dayState(dayPhase(time + 0.05));
    for (const k of cols) a[k].forEach((v, i) => { m = Math.max(m, Math.abs(b[k][i] - v) / 0.05); });
  }
  assert.ok(m < 0.1, String(m));
});
t('dayState: 不正値でも落ちない', () => assert.ok(Number.isFinite(dayState(NaN).sunIntensity)));
t('windStrength: 範囲 0.1〜1.4', () => { for (let i = 0; i < 5000; i++) { const w = windStrength(i * 0.37); assert.ok(w >= 0.1 && w <= 1.4, String(w)); } });
t('windStrength: なめらか（0.1 秒で 0.05 以上は動かない）', () => { for (let i = 0; i < 10000; i++) assert.ok(Math.abs(windStrength((i + 1) * 0.1) - windStrength(i * 0.1)) < 0.05); });
t('windStrength: ゆるやかに強弱が変わる（幅 0.5 以上）', () => { let lo = 9, hi = 0; for (let i = 0; i < 2000; i++) { const w = windStrength(i * 0.5); lo = Math.min(lo, w); hi = Math.max(hi, w); } assert.ok(hi - lo > 0.5, `${lo}-${hi}`); });
t('windStrength: 時間帯の周期とは独立（1 サイクル後は同じ値にならない）', () => { let diff = 0; for (let i = 0; i < 20; i++) diff += Math.abs(windStrength(i * 9) - windStrength(i * 9 + DAY_CYCLE)); assert.ok(diff > 0.5, String(diff)); });
t('windStrength: 同じ時刻なら同じ値', () => assert.equal(windStrength(33.3), windStrength(33.3)));
t('windStrength: NaN でも落ちない', () => assert.ok(Number.isFinite(windStrength(NaN))));

// ---- S6 ----
const DIR = lightDirection([-1.5, 4, -8], [0.5, 0, 1]);
t('lightDirection: 単位ベクトルで z>0, y<0', () => { assert.ok(Math.abs(Math.hypot(...DIR) - 1) < 1e-9); assert.ok(DIR[2] > 0 && DIR[1] < 0); });
t('lightDirection: 真横・上向きでも床へ向かう', () => { const d = lightDirection([0, 0, -8], [0, 5, -8]); assert.ok(d[2] > 0 && d[1] < 0 && Number.isFinite(d[0])); });
t('clothSway: 静止状態は 0', () => { const s = clothSway(createCloth()); assert.ok(Math.abs(s.x) < 1e-6 && Math.abs(s.z) < 1e-6 && s.amp < 1e-6); });
t('clothSway: 風で動くと amp が増える', () => { const c = createCloth(); for (let i = 0; i < 300; i++) stepCloth(c, 1 / 60, i / 60, 1.2); assert.ok(clothSway(c).amp > 0.01); });
t('clothSway: 風が強いほど揺れが大きい', () => { const f = (s) => { const c = createCloth(); for (let i = 0; i < 400; i++) stepCloth(c, 1 / 60, i / 60, s); return clothSway(c).amp; }; assert.ok(f(1.4) > f(0.2)); });
t('shaftQuad: 12 要素で窓の位置から始まる', () => { const q = shaftQuad(0, DIR); assert.equal(q.length, 12); assert.equal(q[2], -ROOM.depth / 2); });
t('shaftQuad: 床より下に出ない', () => { for (let i = 0; i < SHAFT.count; i++) { const q = shaftQuad(i, DIR); assert.ok(q[7] >= 0.0 && q[10] >= 0.0); } });
t('shaftQuad: 窓の幅内に並ぶ', () => { for (let i = 0; i < SHAFT.count; i++) assert.ok(Math.abs(shaftQuad(i, DIR)[0]) < WINDOW.width / 2); });
t('shaftQuad: shift で遠端だけ横にずれる', () => { const a = shaftQuad(2, DIR, 0), b = shaftQuad(2, DIR, 0.5); assert.equal(a[0], b[0]); assert.ok(b[6] - a[6] > 0.1); });
t('shaftAlpha: 強さ 0 なら 0', () => assert.equal(shaftAlpha(0, 3, { z: 0 }, 0), 0));
t('shaftAlpha: カーテンが膨らむと明るい', () => assert.ok(shaftAlpha(1, 2, { z: 0.3 }) > shaftAlpha(1, 2, { z: -0.3 })));
t('shaftAlpha: 常に 0 以上で有限', () => { for (let i = 0; i < 500; i++) { const a = shaftAlpha(i % 6, i * 0.3, { z: Math.sin(i) }, 1); assert.ok(a >= 0 && Number.isFinite(a)); } });
t('shaftAlpha: 時間でゆらぐ', () => assert.notEqual(shaftAlpha(0, 0, { z: 0 }), shaftAlpha(0, 2, { z: 0 })));
t('dustSeeds: 個数と再現性', () => { assert.equal(dustSeeds(50).length, 50); assert.deepEqual(dustSeeds(5, 3), dustSeeds(5, 3)); });
t('dustPosition: 揺れに押される', () => { const p = dustSeeds(1)[0]; assert.ok(dustPosition(p, 1, { x: 0.2, z: 0 })[0] > dustPosition(p, 1, { x: 0, z: 0 })[0]); });
t('dustPosition: ふわふわ動く（時間で変わり、遠くへは行かない）', () => { const p = dustSeeds(1)[0]; const a = dustPosition(p, 0), b = dustPosition(p, 3); assert.notDeepEqual(a, b); assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1); });
t('inBeam: 窓の真ん中を通る点は 1', () => { const z = -3, tz = (z + ROOM.depth / 2) / DIR[2]; const pt = [DIR[0] * tz, 2 + DIR[1] * tz, z]; assert.equal(inBeam(pt, DIR), 1); });
t('inBeam: 窓の外へ投影される点は 0', () => assert.equal(inBeam([3.5, 2, -3], DIR), 0));
t('inBeam: 窓より奥（外側）は 0', () => assert.equal(inBeam([0, 2, -5], DIR), 0));
t('inBeam: 0〜1 に収まる', () => { for (let x = -3; x <= 3; x += 0.1) for (let y = 0; y < 4; y += 0.2) { const v = inBeam([x, y, -2], DIR); assert.ok(v >= 0 && v <= 1); } });
t('dustGlow: 筋の外は 0、中は瞬く', () => { const p = dustSeeds(1)[0]; assert.equal(dustGlow(p, 1, 0), 0); const v = []; for (let i = 0; i < 40; i++) v.push(dustGlow(p, i * 0.3, 1)); assert.ok(Math.max(...v) - Math.min(...v) > 0.2); assert.ok(v.every(x => x >= 0 && x <= 1)); });

// ---- S7 ----
t('fitCamera: 横持ちは FOV 45・倍率 1', () => { const r = fitCamera(16 / 9); assert.equal(r.fov, 45); assert.equal(r.distanceScale, 1); });
t('fitCamera: 縦持ち（9:19.5）は FOV が広がる', () => assert.ok(fitCamera(9 / 19.5).fov > 60));
t('fitCamera: 縦持ちでもカーテン幅が収まる', () => {
  const base = Math.hypot(...CAMERA.base.map((v, i) => v - CAMERA.target[i]));
  for (const a of [0.4, 0.46, 0.56, 0.75, 1, 1.5, 2]) {
    const { fov, distanceScale } = fitCamera(a);
    const d = base * distanceScale, th = Math.tan(fov * Math.PI / 360);
    assert.ok(d * th * a >= CAMERA.halfWidth - 1e-9, `幅 aspect=${a}`);
    assert.ok(d * th >= CAMERA.halfHeight - 1e-9, `高さ aspect=${a}`);
  }
});
t('fitCamera: FOV は上限を超えない', () => { for (const a of [0.1, 0.3, 0.5]) assert.ok(fitCamera(a).fov <= CAMERA.fovMax); });
t('fitCamera: 極端に細い画面は距離を伸ばす', () => assert.ok(fitCamera(0.1).distanceScale > 1));
t('fitCamera: 不正値でも落ちない', () => { assert.ok(Number.isFinite(fitCamera(NaN).fov)); assert.ok(Number.isFinite(fitCamera(0).fov)); });
t('cameraDrift: 範囲内', () => { for (let i = 0; i < 5000; i++) { const d = cameraDrift(i * 0.7); assert.ok(Math.abs(d.yaw) <= CAMERA.driftYaw && Math.abs(d.pitch) <= CAMERA.driftPitch); } });
t('cameraDrift: とてもゆっくり（1 秒で 0.003rad 未満）', () => { for (let i = 0; i < 5000; i++) { const a = cameraDrift(i * 0.5), b = cameraDrift(i * 0.5 + 1); assert.ok(Math.abs(b.yaw - a.yaw) < 0.003 && Math.abs(b.pitch - a.pitch) < 0.003); } });
t('cameraDrift: 実際に動く', () => { let lo = 9, hi = -9; for (let i = 0; i < 3000; i++) { const y = cameraDrift(i).yaw; lo = Math.min(lo, y); hi = Math.max(hi, y); } assert.ok(hi - lo > CAMERA.driftYaw); });
t('cameraDrift: reduced は弱い', () => { for (let i = 0; i < 500; i++) { const a = cameraDrift(i), b = cameraDrift(i, true); assert.ok(Math.abs(b.yaw) <= Math.abs(a.yaw) * 0.26 + 1e-12); } });
t('cameraDrift: NaN でも落ちない', () => assert.ok(Number.isFinite(cameraDrift(NaN).yaw)));
t('dragToAngles: 0 なら 0', () => { const r = dragToAngles(0, 0, 400, 800); assert.equal(r.yaw + r.pitch, 0); });
t('dragToAngles: 大きく動かしても範囲内', () => { const r = dragToAngles(99999, -99999, 400, 800); assert.equal(r.yaw, -CAMERA.dragYaw); assert.equal(r.pitch, -CAMERA.dragPitch); });
t('dragToAngles: 右へドラッグで yaw は負', () => assert.ok(dragToAngles(50, 0, 400, 800).yaw < 0));
t('dragToAngles: reduced は範囲が半分', () => assert.equal(dragToAngles(99999, 0, 400, 800, true).yaw, -CAMERA.dragYaw * 0.5));
t('dragToAngles: 不正値でも落ちない', () => { const r = dragToAngles(NaN, NaN, 0, NaN); assert.equal(r.yaw, 0); assert.equal(r.pitch, 0); });
t('smoothTo: 近づく', () => { const v = smoothTo(0, 1, 0.1, 1); assert.ok(v > 0 && v < 1); });
t('smoothTo: 刻み方に依存しない', () => { let a = 0; for (let i = 0; i < 10; i++) a = smoothTo(a, 1, 0.1, 1); assert.ok(Math.abs(a - smoothTo(0, 1, 1, 1)) < 1e-9); });
t('smoothTo: 十分な時間で収束（戻る）', () => { let a = 0.16; for (let i = 0; i < 60 * 15; i++) a = smoothTo(a, 0, 1 / 60, CAMERA.returnTau); assert.ok(Math.abs(a) < 0.002); });
t('smoothTo: dt=0・不正値で落ちない', () => { assert.equal(smoothTo(0.5, 1, 0, 1), 0.5); assert.equal(smoothTo(NaN, 1, 0.1, 1), 1); assert.equal(smoothTo(0.5, NaN, 0.1, 1), 0.5); });
t('orbitPosition: 角度 0・倍率 1 は基準位置', () => { const p = orbitPosition(0, 0); p.forEach((v, i) => assert.ok(Math.abs(v - CAMERA.base[i]) < 1e-9)); });
t('orbitPosition: target からの距離は回しても変わらない', () => {
  const d0 = Math.hypot(...CAMERA.base.map((v, i) => v - CAMERA.target[i]));
  for (const [y, p] of [[0.16, 0.07], [-0.16, -0.07], [0.03, 0.01]]) { const q = orbitPosition(y, p); assert.ok(Math.abs(Math.hypot(...q.map((v, i) => v - CAMERA.target[i])) - d0) < 1e-9); }
});
t('orbitPosition: 限界まで回しても部屋の中（|x|<3.9, z<3.9, y>0.3）', () => {
  for (const y of [-CAMERA.dragYaw - CAMERA.driftYaw, CAMERA.dragYaw + CAMERA.driftYaw]) for (const p of [-0.1, 0.1]) { const q = orbitPosition(y, p); assert.ok(Math.abs(q[0]) < 3.9 && q[2] < 3.9 && q[1] > 0.3, q.join()); }
});
t('orbitPosition: 倍率で距離が伸びる', () => { const a = orbitPosition(0, 0, 1), b = orbitPosition(0, 0, 1.2); assert.ok(b[2] > a[2]); });
t('timeName: 4 つのキー位相', () => assert.deepEqual([0, 0.25, 0.5, 0.75].map(timeName), ['朝', '昼', '夕', '夜']));
t('timeName: 1 に近い位相は朝', () => assert.equal(timeName(0.97), '朝'));
t('timeName: 開始位置は朝', () => assert.equal(timeName(dayPhase(0)), '朝'));
t('timeName: 循環・負値', () => { assert.equal(timeName(1.25), '昼'); assert.equal(timeName(-0.25), '夜'); });
t('timeName: 不正値は null', () => { assert.equal(timeName(NaN), null); assert.equal(timeName(undefined), null); });
t('timeName: 全位相で名前が返る', () => { for (let i = 0; i < 1000; i++) assert.ok(TIME_NAMES.includes(timeName(i / 1000))); });
t('shareText: 朝の文言', () => assert.ok(shareText('朝').startsWith('朝のカーテンを眺めています。風が来るたび、光が揺れる。')));
t('shareText: 時間帯ごとに違う', () => assert.equal(new Set(TIME_NAMES.map(shareText)).size, 4));
t('shareText: ハッシュタグ入り', () => { for (const n of TIME_NAMES) assert.ok(shareText(n).endsWith('#カーテンと風と光')); });
t('shareText: 不明な名前は標準文言', () => { assert.equal(shareText(null), SHARE_DEFAULT); assert.equal(shareText('昼夜'), SHARE_DEFAULT); });
t('標準文言', () => assert.equal(SHARE_DEFAULT, '風が来るたび、光が揺れる。窓辺のカーテンを、ただ眺める。 #カーテンと風と光'));
t('captureFilename: 形式', () => assert.equal(captureFilename(new Date(2026, 10, 8, 9, 5, 3)), 'curtain-20261108-090503.png'));
t('captureFilename: 不正な日付でも落ちない', () => assert.ok(captureFilename(new Date(NaN)).endsWith('.png') && captureFilename(null).endsWith('.png')));
t('chooseShareMethod: ファイル共有可', () => assert.equal(chooseShareMethod({ canShare: true, canShareFiles: true, canCopy: true }), 'share-file'));
t('chooseShareMethod: 文言のみ共有', () => assert.equal(chooseShareMethod({ canShare: true, canCopy: true }), 'share-text'));
t('chooseShareMethod: 非対応ならコピー', () => assert.equal(chooseShareMethod({ canCopy: true }), 'copy'));
t('chooseShareMethod: 何もなければ none', () => { assert.equal(chooseShareMethod({}), 'none'); assert.equal(chooseShareMethod(), 'none'); });
console.log(`\n${pass} 件 PASS`);

// ---- S9 ----
t('MAX_DT は 1/30', () => assert.equal(MAX_DT, 1 / 30));
t('stepDelta: 60fps は上限に掛からない', () => assert.ok(Math.abs(stepDelta(0, 16.7) - 0.0167) < 1e-9));
t('stepDelta: 50ms は 1/30 に切る', () => assert.equal(stepDelta(0, 50), 1 / 30));
t('QUALITY_LEVELS: 3 段階', () => assert.equal(QUALITY_LEVELS.length, 3));
t('QUALITY_LEVELS: 分割数が単調に減る', () => { for (let i = 1; i < 3; i++) { assert.ok(QUALITY_LEVELS[i].nx < QUALITY_LEVELS[i - 1].nx); assert.ok(QUALITY_LEVELS[i].ny < QUALITY_LEVELS[i - 1].ny); } });
t('QUALITY_LEVELS: ほこりが単調に減る', () => { for (let i = 1; i < 3; i++) assert.ok(QUALITY_LEVELS[i].dust < QUALITY_LEVELS[i - 1].dust); });
t('QUALITY_LEVELS: 最高段階は従来値', () => { assert.equal(QUALITY_LEVELS[0].nx, CURTAIN.nx); assert.equal(QUALITY_LEVELS[0].ny, CURTAIN.ny); assert.equal(QUALITY_LEVELS[0].dust, 140); });
t('clampQuality: 範囲外・不正値', () => { assert.equal(clampQuality(-1), 0); assert.equal(clampQuality(9), 2); assert.equal(clampQuality(NaN), 0); assert.equal(clampQuality(1.7), 1); });
t('curtainFor: 分割数だけ変わる', () => { const c = curtainFor(2); assert.equal(c.nx, QUALITY_LEVELS[2].nx); assert.equal(c.railY, CURTAIN.railY); });
t('curtainFor: 低品質でも布が破綻しない', () => { const cl = createCloth(curtainFor(2)); for (let n = 0; n < 300; n++) stepCloth(cl, 1 / 60, n / 60, 1.5); assert.ok(maxStretch(cl) < 1.5); for (const v of cl.pos) assert.ok(Number.isFinite(v)); });
t('monitor: 60fps なら下げない', () => { const m = createQualityMonitor(); let r = null; for (let i = 0; i < 1200; i++) r = m.frame(1 / 60) ?? r; assert.equal(r, null); assert.equal(m.level, 0); });
t('monitor: 20fps なら 1 段下げる', () => { const m = createQualityMonitor(); let r = null; for (let i = 0; i < 200 && r === null; i++) r = m.frame(1 / 20); assert.equal(r, 1); assert.equal(m.level, 1); });
t('monitor: 遅いままなら最低段階まで下がり、それ以上は下げない', () => { const m = createQualityMonitor(); for (let i = 0; i < 3000; i++) m.frame(1 / 15); assert.equal(m.level, 2); });
t('monitor: 起動直後は様子見', () => { const m = createQualityMonitor(); let r = null; for (let i = 0; i < 15; i++) r = m.frame(1 / 10) ?? r; assert.equal(r, null); });
t('monitor: 不正な dt は無視', () => { const m = createQualityMonitor(); assert.equal(m.frame(NaN), null); assert.equal(m.frame(-1), null); });
t('monitor: reset 後は様子見に戻る', () => { const m = createQualityMonitor({ warmupSec: 0 }); m.reset(); let r = null; for (let i = 0; i < 20; i++) r = m.frame(1 / 10) ?? r; assert.equal(r, null); });

// ---- カーテンの種類 ----
t('CURTAIN_PRESETS: 6 種', () => assert.equal(CURTAIN_PRESETS.length, 6));
t('CURTAIN_PRESETS: id・名前が重複しない', () => { assert.equal(new Set(CURTAIN_PRESETS.map((p) => p.id)).size, 6); assert.equal(new Set(CURTAIN_PRESETS.map((p) => p.name)).size, 6); });
t('CURTAIN_PRESETS: 指定の 6 種が揃う', () => assert.deepEqual(CURTAIN_PRESETS.map((p) => p.name), ['花柄レース', 'ドットレース', 'ストライプ', 'チェック', '無地シアー', 'リネン風']));
t('CURTAIN_PRESETS: 既定は花柄レースで先頭', () => { assert.equal(DEFAULT_CURTAIN_ID, 'floral'); assert.equal(CURTAIN_PRESETS[0].id, 'floral'); });
t('CURTAIN_PRESETS: 柄が互いに異なる', () => assert.equal(new Set(CURTAIN_PRESETS.map((p) => p.pattern)).size, 6));
t('CURTAIN_PRESETS: 値が妥当な範囲', () => { for (const p of CURTAIN_PRESETS) {
  assert.ok(p.ground >= 0 && p.ground <= 1); assert.ok(p.opacity > 0 && p.opacity <= 1); assert.ok(p.trans >= 0 && p.trans <= 2);
  assert.ok(p.shadowCut > 0 && p.shadowCut < 1); assert.equal(p.repeat.length, 2); assert.ok(p.repeat.every((r) => r >= 1));
  assert.equal(p.transColor.length, 3); assert.ok(Number.isInteger(p.color)); } });
const byId = (id) => curtainPreset(id);
t('無地シアーは最も薄い（不透明度が最小）', () => { for (const p of CURTAIN_PRESETS) if (p.id !== 'sheer') assert.ok(byId('sheer').opacity < p.opacity); });
t('無地シアーは真っ白', () => assert.equal(byId('sheer').color, 0xffffff));
t('リネン風は生成り色で、透けが最も弱く、最も厚手', () => {
  for (const p of CURTAIN_PRESETS) if (p.id !== 'linen') { assert.ok(byId('linen').trans < p.trans); assert.ok(byId('linen').ground > p.ground); }
  const c = byId('linen').color; const r = c >> 16, g = (c >> 8) & 255, b = c & 255; assert.ok(r > g && g > b); });
t('色味が 6 種とも異なる', () => assert.equal(new Set(CURTAIN_PRESETS.map((p) => p.color)).size, 6));
t('curtainPreset: id で引ける', () => { for (const p of CURTAIN_PRESETS) assert.equal(curtainPreset(p.id), p); });
t('curtainPreset: 不明な id・未指定は花柄レース', () => { assert.equal(curtainPreset('zzz').id, 'floral'); assert.equal(curtainPreset().id, 'floral'); assert.equal(curtainPreset(null).id, 'floral'); });

console.log(`\n${pass} tests passed`);
