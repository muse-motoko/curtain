import * as THREE from 'three';
import { clampDpr, computeSize, stepDelta, windowLight, dayPhase, dayState, windStrength,
  fitCamera, cameraDrift, dragToAngles, smoothTo, orbitPosition, CAMERA,
  timeName, shareText, captureFilename, chooseShareMethod,
  QUALITY_LEVELS, createQualityMonitor, CURTAIN_PRESETS, DEFAULT_CURTAIN_ID } from './logic.js';
import { buildRoom } from './room.js';
import { buildCurtain } from './curtain.js';
import { buildOutside } from './outside.js';
import { buildLight } from './light.js';

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setClearColor(0x000000, 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;            // カーテンが床に落とす網目の影
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(...CAMERA.base);
camera.lookAt(...CAMERA.target);

// ---- カメラ：とてもゆっくり漂い、ドラッグで軽く動かせる（離すと戻る） ----
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let reduced = motionQuery.matches;
motionQuery.addEventListener?.('change', (e) => { reduced = e.matches; });
let distanceScale = 1;
const look = { yaw: 0, pitch: 0 };      // ドラッグ由来の現在値
const lookGoal = { yaw: 0, pitch: 0 };  // ドラッグ由来の目標値（離すと 0）
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const g = dragToAngles(e.clientX - drag.x, e.clientY - drag.y, window.innerWidth, window.innerHeight, reduced);
  lookGoal.yaw = g.yaw; lookGoal.pitch = g.pitch;
});
function endDrag(e) {
  if (!drag || e.pointerId !== drag.id) return;
  drag = null; lookGoal.yaw = 0; lookGoal.pitch = 0;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

const room = buildRoom(scene);
const outside = buildOutside(scene);
scene.background = new THREE.Color(0x1a1a1f);
const curtain = buildCurtain(scene, renderer);
const light = buildLight(scene, QUALITY_LEVELS[0].dust);
const windInput = document.getElementById('wind');

// ---- カーテンの種類 ----
const picker = document.getElementById('picker');
function selectCurtain(id) {
  curtain.setPreset(id);
  for (const b of picker.children) b.setAttribute('aria-checked', String(b.dataset.id === id));
}
for (const p of CURTAIN_PRESETS) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.id = p.id; b.textContent = p.name; b.setAttribute('role', 'radio');
  b.addEventListener('click', () => selectCurtain(p.id));
  picker.appendChild(b);
}
selectCurtain(DEFAULT_CURTAIN_ID);

// ---- 品質切替：フレームレートが低いときだけ、段階的に軽くする ----
const monitor = createQualityMonitor();
let quality = 0;
function applyQuality(level) {
  quality = level;
  const q = QUALITY_LEVELS[level];
  curtain.setQuality(level);
  light.setDustCount(q.dust);
  resize();
}

function resize() {
  const { width, height, aspect } = computeSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(clampDpr(window.devicePixelRatio, QUALITY_LEVELS[quality].maxDpr));
  renderer.setSize(width, height, false);
  const fit = fitCamera(aspect); // 縦持ちでは FOV を広げ、必要なら距離も伸ばす
  camera.aspect = aspect;
  camera.fov = fit.fov;
  distanceScale = fit.distanceScale;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

let prev = performance.now();
let time = 0;
let rafId = 0;
function frame(now) {
  const dt = stepDelta(prev, now); // 上限 1/30 秒
  const lower = monitor.frame(dt);
  if (lower !== null) applyQuality(lower);
  time += dt;
  prev = now;
  const day = dayState(dayPhase(time));
  outside.update(time, day);
  const k = windowLight(time);
  room.sun.color.setRGB(...day.sunColor);
  room.sun.position.set(day.sunPos[0], day.sunPos[1], room.sun.position.z);
  room.sun.intensity = day.sunIntensity * k;
  room.glow.color.setRGB(...day.glowColor);
  room.glow.intensity = day.glowIntensity * k;
  room.hemi.color.setRGB(...day.hemiSky);
  room.hemi.groundColor.setRGB(...day.hemiGround);
  room.hemi.intensity = day.hemiIntensity;
  const tau = drag ? CAMERA.followTau : CAMERA.returnTau * (reduced ? 1.5 : 1);
  look.yaw = smoothTo(look.yaw, lookGoal.yaw, dt, tau);
  look.pitch = smoothTo(look.pitch, lookGoal.pitch, dt, tau);
  const drift = cameraDrift(time, reduced);
  camera.position.set(...orbitPosition(look.yaw + drift.yaw, look.pitch + drift.pitch, distanceScale));
  camera.lookAt(...CAMERA.target);
  camera.updateMatrixWorld();
  // 風は時間帯とは独立にゆるやかに変わる。スライダーは全体の倍率
  const wind = Number(windInput.value) * windStrength(time);
  curtain.update(dt, time, wind, room.sun, camera, k * Math.min(1, day.sunIntensity / 1.8 + 0.3));
  // 光の筋・ほこりは、カーテンの揺れに合わせて動く
  light.update(time, room.sun, curtain.cloth, Math.min(1, day.sunIntensity / 1.8) * k);
  renderer.render(scene, camera);
  currentName = timeName(dayPhase(time));
  if (captureJob) { // 描画直後に toBlob（preserveDrawingBuffer は使わない）
    const job = captureJob; captureJob = null;
    canvas.toBlob((b) => job(b), 'image/png');
  }
  rafId = requestAnimationFrame(frame);
}
rafId = requestAnimationFrame(frame);

// タブが非表示の間は更新を止める。戻ったら経過時間を持ち越さず、計測もやり直す
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { cancelAnimationFrame(rafId); rafId = 0; return; }
  if (rafId) return;
  prev = performance.now();
  monitor.reset();
  rafId = requestAnimationFrame(frame);
});

// ---- 撮影モード・保存・シェア（外部への送信はボタンを押したときだけ） ----
let currentName = null;
let captureJob = null;
const toastEl = document.getElementById('toast');
let toastTimer = 0;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}
function capture() {
  return new Promise((resolve) => { captureJob = resolve; });
}

function setShoot(on) {
  document.body.classList.toggle('shoot', on);
  if (on && document.activeElement?.blur) document.activeElement.blur();
}
document.getElementById('btn-shoot').addEventListener('click', () => setShoot(true));
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') setShoot(false); });
let lastTap = 0;
canvas.addEventListener('pointerup', () => {
  const now = performance.now();
  if (document.body.classList.contains('shoot') && now - lastTap < 350) setShoot(false);
  lastTap = now;
});

document.getElementById('btn-save').addEventListener('click', async () => {
  const blob = await capture();
  if (!blob) { toast('保存できませんでした'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = captureFilename(new Date());
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('画像を保存しました');
});

document.getElementById('btn-share').addEventListener('click', async () => {
  const text = shareText(currentName);
  const url = location.href;
  const blob = await capture();
  const file = blob ? new File([blob], captureFilename(new Date()), { type: 'image/png' }) : null;
  const canShare = typeof navigator.share === 'function';
  const canShareFiles = !!(canShare && file && navigator.canShare?.({ files: [file] }));
  const method = chooseShareMethod({ canShare, canShareFiles, canCopy: !!navigator.clipboard?.writeText });
  try {
    if (method === 'share-file') await navigator.share({ text, url, files: [file] });
    else if (method === 'share-text') await navigator.share({ text, url });
    else if (method === 'copy') { await navigator.clipboard.writeText(`${text} ${url}`); toast('文言をコピーしました'); }
    else toast('この環境ではシェアできません');
  } catch (err) {
    if (err?.name !== 'AbortError') toast('シェアできませんでした');
  }
});
