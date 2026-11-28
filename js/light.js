import * as THREE from 'three';
import { SHAFT, lightDirection, shaftQuad, shaftAlpha, dustSeeds, dustPosition, inBeam, dustGlow, clothSway } from './logic.js';

/** 縦に伸びる帯のぼかし（u: 窓→遠く、v: 帯の幅方向）。 */
function makeShaftTexture() {
  const W = 64, H = 32;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / (W - 1), v = y / (H - 1);
    const along = Math.min(1, u / 0.08) * Math.pow(1 - u, 1.3);
    const across = Math.sin(Math.PI * v);
    const a = Math.round(255 * along * across);
    const k = (y * W + x) * 4;
    img.data[k] = img.data[k + 1] = img.data[k + 2] = a; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeDotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/**
 * 光の筋とほこり。カーテンの揺れ（clothSway）に連動して揺れる。
 * update(time, sun, cloth, strength) を毎フレーム呼ぶ。strength は昼の明るさ 0〜1。
 */
export function buildLight(scene, maxDust = 140) {
  let dustCount = maxDust; // 品質段階で減らす（描画・計算とも先頭から dustCount 個）
  const tex = makeShaftTexture();
  const shafts = [];
  for (let i = 0; i < SHAFT.count; i++) {
    const geo = new THREE.BufferGeometry();
    const pa = new THREE.BufferAttribute(new Float32Array(12), 3);
    pa.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pa);
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 1, 1, 0]), 2));
    geo.setIndex([0, 1, 2, 2, 1, 3]);
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      side: THREE.DoubleSide, opacity: 0, fog: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 5;
    scene.add(mesh);
    shafts.push({ mesh, pa, mat });
  }

  const seeds = dustSeeds(maxDust);
  const dpos = new Float32Array(maxDust * 3), dcol = new Float32Array(maxDust * 3);
  const dgeo = new THREE.BufferGeometry();
  const dpa = new THREE.BufferAttribute(dpos, 3), dca = new THREE.BufferAttribute(dcol, 3);
  dpa.setUsage(THREE.DynamicDrawUsage); dca.setUsage(THREE.DynamicDrawUsage);
  dgeo.setAttribute('position', dpa); dgeo.setAttribute('color', dca);
  const dust = new THREE.Points(dgeo, new THREE.PointsMaterial({
    size: 0.05, map: makeDotTexture(), vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
  }));
  dust.frustumCulled = false; dust.renderOrder = 6;
  scene.add(dust);

  const target = [0, 0, 0], spos = [0, 0, 0];
  return {
    setDustCount(n) {
      dustCount = Math.max(0, Math.min(maxDust, Math.floor(n)));
      dgeo.setDrawRange(0, dustCount);
    },
    update(time, sun, cloth, strength) {
      const sway = clothSway(cloth);
      spos[0] = sun.position.x; spos[1] = sun.position.y; spos[2] = sun.position.z;
      target[0] = sun.target.position.x; target[1] = sun.target.position.y; target[2] = sun.target.position.z;
      const dir = lightDirection(spos, target);
      const shift = sway.x * 1.5 + sway.z * 0.8;
      shafts.forEach((s, i) => {
        s.pa.array.set(shaftQuad(i, dir, shift));
        s.pa.needsUpdate = true;
        s.mat.color.copy(sun.color);
        s.mat.opacity = shaftAlpha(i, time, sway, strength);
        s.mesh.visible = s.mat.opacity > 0.001;
      });
      for (let n = 0; n < dustCount; n++) {
        const p = dustPosition(seeds[n], time, sway);
        const glow = dustGlow(seeds[n], time, inBeam(p, dir), strength);
        dpos[n * 3] = p[0]; dpos[n * 3 + 1] = p[1]; dpos[n * 3 + 2] = p[2];
        dcol[n * 3] = sun.color.r * glow; dcol[n * 3 + 1] = sun.color.g * glow; dcol[n * 3 + 2] = sun.color.b * glow;
      }
      dpa.needsUpdate = true; dca.needsUpdate = true;
      return sway;
    },
  };
}
