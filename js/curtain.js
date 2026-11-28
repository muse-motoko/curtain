import * as THREE from 'three';
import { CURTAIN, curtainFor, createCloth, stepCloth, accumulateSteps, hemOpacity, seededRandom, curtainPreset, DEFAULT_CURTAIN_ID } from './logic.js';

/** 花柄レース：菱形の網目と花柄。 */
function drawFloral(g, S, ground) {
  g.fillStyle = ground; // 薄い地（完全には透けない）
  g.fillRect(0, 0, S, S);
  const wrap = (fn) => { for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { g.save(); g.translate(ox, oy); fn(); g.restore(); } };

  // 菱形の網目
  const step = 16;
  g.strokeStyle = '#8c8c8c'; g.lineWidth = 1.6;
  for (let k = -S; k <= S * 2; k += step) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k + S, S); g.stroke();
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k - S, S); g.stroke();
  }
  g.fillStyle = '#bdbdbd';
  for (let y = 0; y < S; y += step) for (let x = 0; x < S; x += step) {
    if (((x + y) / step) % 2 === 0) { g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
  }

  // 花柄：花の中は密に、まわりを白で縁取る
  const rnd = seededRandom(11);
  const flower = (cx, cy, r) => wrap(() => {
    g.fillStyle = '#000'; // 花の下の網目を抜いて模様を浮かせる
    g.beginPath(); g.arc(cx, cy, r * 1.25, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f2f2f2'; g.strokeStyle = '#ffffff'; g.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + rnd() * 0.1;
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.5, r * 0.22, a, 0, Math.PI * 2);
      g.fill();
    }
    g.beginPath(); g.arc(cx, cy, r * 0.22, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
    g.fillStyle = '#6a6a6a'; g.beginPath(); g.arc(cx, cy, r * 0.1, 0, Math.PI * 2); g.fill();
  });
  const leaf = (cx, cy, len, a) => wrap(() => {
    g.fillStyle = '#e6e6e6';
    g.beginPath(); g.ellipse(cx, cy, len, len * 0.3, a, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#555'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(cx - Math.cos(a) * len, cy - Math.sin(a) * len); g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); g.stroke();
  });
  flower(128, 128, 56); flower(384, 384, 56); flower(384, 128, 34); flower(128, 384, 34);
  leaf(210, 190, 34, 0.7); leaf(46, 60, 28, -0.6); leaf(300, 330, 34, 0.7); leaf(470, 450, 28, -0.6);
  // つる
  g.strokeStyle = '#d8d8d8'; g.lineWidth = 2.5;
  wrap(() => { g.beginPath(); g.moveTo(128, 128); g.bezierCurveTo(200, 230, 300, 250, 384, 384); g.stroke(); });

}

/** ドットレース：細かい網目に小さな水玉を半ドロップで並べる。 */
function drawDot(g, S, ground) {
  g.fillStyle = ground; g.fillRect(0, 0, S, S);
  g.strokeStyle = '#6a6a6a'; g.lineWidth = 1;
  for (let k = 0; k <= S; k += 8) {
    g.beginPath(); g.moveTo(k, 0); g.lineTo(k, S); g.stroke();
    g.beginPath(); g.moveTo(0, k); g.lineTo(S, k); g.stroke();
  }
  const n = 8, cell = S / n;
  g.fillStyle = '#fff';
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + (j % 2 ? 0.75 : 0.25)) * cell, y = (j + 0.5) * cell;
    g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
    if (x + 9 > S) { g.beginPath(); g.arc(x - S, y, 9, 0, Math.PI * 2); g.fill(); }
  }
}

/** ストライプ：太い縦縞（糸が詰まる）と、ほぼ抜けた細縞を交互に。 */
function drawStripe(g, S, ground) {
  g.fillStyle = ground; g.fillRect(0, 0, S, S);
  const n = 8, w = S / n;
  for (let i = 0; i < n; i++) {
    g.fillStyle = '#f4f4f4'; g.fillRect(i * w, 0, w * 0.45, S);   // 太い縞
    g.fillStyle = '#9a9a9a'; g.fillRect(i * w + w * 0.6, 0, w * 0.08, S); // 細い縞
  }
  g.fillStyle = 'rgba(0,0,0,.35)';
  for (let y = 0; y < S; y += 4) g.fillRect(0, y, S, 1); // 横糸の気配
}

/** チェック：縦横の帯が重なる格子。重なりは濃く、すき間は透ける。 */
function drawCheck(g, S, ground) {
  g.fillStyle = ground; g.fillRect(0, 0, S, S);
  const n = 4, cell = S / n, band = cell * 0.3;
  for (let i = 0; i < n; i++) {
    g.fillStyle = 'rgba(235,235,235,.75)'; g.fillRect(i * cell, 0, band, S);
    g.fillStyle = 'rgba(235,235,235,.75)'; g.fillRect(0, i * cell, S, band);
    g.fillStyle = '#9d9d9d'; g.fillRect(i * cell + cell * 0.55, 0, 3, S); g.fillRect(0, i * cell + cell * 0.55, S, 3);
  }
}

/** 無地シアー：柄なし。ごく細かい織り目だけ。 */
function drawPlain(g, S, ground) {
  g.fillStyle = ground; g.fillRect(0, 0, S, S);
  const rnd = seededRandom(5);
  g.fillStyle = 'rgba(255,255,255,.18)';
  for (let i = 0; i < 1500; i++) g.fillRect(rnd() * S, rnd() * S, 2, 1);
}

/** リネン風：太さの不揃いな糸の平織り。 */
function drawLinen(g, S, ground) {
  g.fillStyle = ground; g.fillRect(0, 0, S, S);
  const rnd = seededRandom(23);
  for (let y = 0; y < S; y += 3) { g.fillStyle = `rgba(255,255,255,${0.1 + rnd() * 0.25})`; g.fillRect(0, y, S, 1 + rnd() * 1.5); }
  for (let x = 0; x < S; x += 3) { g.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.2})`; g.fillRect(x, 0, 1 + rnd() * 1.5, S); }
}

const DRAWERS = { floral: drawFloral, dot: drawDot, stripe: drawStripe, check: drawCheck, plain: drawPlain, linen: drawLinen };

/** 種類ごとのアルファマップ（白＝糸、黒＝すき間）。継ぎ目なしのタイル。 */
function makePatternTexture(preset, maxAnisotropy) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const v = Math.round(preset.ground * 255);
  DRAWERS[preset.pattern](g, S, `rgb(${v},${v},${v})`);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(...preset.repeat);
  tex.generateMipmaps = true;                    // モアレ対策
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;                // 斜めから見ても網目がにじまない
  return tex;
}

/** カーテンレール。 */
function buildRail(scene) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x8a7a62, roughness: 0.4, metalness: 0.5 });
  const len = CURTAIN.railWidth + 0.7;
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, len, 16), mat);
  rod.rotation.z = Math.PI / 2;
  rod.position.set(0, CURTAIN.railY + 0.03, CURTAIN.z);
  scene.add(rod);
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), mat);
    cap.position.set(s * len / 2, CURTAIN.railY + 0.03, CURTAIN.z);
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.3), mat);
    bracket.position.set(s * (len / 2 - 0.1), CURTAIN.railY + 0.03, -3.85);
    scene.add(cap, bracket);
  }
}

/** レースのカーテンを作る。update(dt, time, strength, light) で毎フレーム更新する。 */
export function buildCurtain(scene, renderer, level = 0) {
  buildRail(scene);
  let cloth, geo, posAttr, mesh;
  let acc = 0;

  // 布（頂点・シミュレーション）を品質段階に合わせて作る。作り直しても材質は共有する
  function buildCloth(lv) {
    cloth = createCloth(curtainFor(lv));
    const { w, h } = cloth;

    geo = new THREE.BufferGeometry();
    posAttr = new THREE.BufferAttribute(cloth.pos, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    const uv = new Float32Array(w * h * 2), hem = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const n = j * w + i;
      uv[n * 2] = i / (w - 1); uv[n * 2 + 1] = 1 - j / (h - 1);
      hem[n] = hemOpacity(j / (h - 1));
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('aHem', new THREE.BufferAttribute(hem, 1));
    const idx = [];
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }

  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const textures = new Map(); // 種類ごとに初回だけ作って使い回す
  const textureFor = (preset) => {
    if (!textures.has(preset.pattern)) textures.set(preset.pattern, makePatternTexture(preset, maxAniso));
    return textures.get(preset.pattern);
  };
  let preset = curtainPreset(DEFAULT_CURTAIN_ID);
  const lace = textureFor(preset);
  const mat = new THREE.MeshStandardMaterial({
    color: preset.color, roughness: 0.9, metalness: 0,
    transparent: true, side: THREE.DoubleSide, alphaMap: lace, opacity: preset.opacity,
    depthWrite: false,
  });
  const uniforms = {
    uLightDir: { value: new THREE.Vector3(0, 0, -1) }, // 光の来る方向（ビュー空間・正規化）
    uTrans: { value: 1.2 },
    uTransColor: { value: new THREE.Color(...preset.transColor) },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aHem;\nvarying float vHem;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHem = aHem;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vHem;\nuniform vec3 uLightDir;\nuniform float uTrans;\nuniform vec3 uTransColor;')
      // 裾に向けて少し不透明に
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vHem;')
      // 透過光：光が布を抜けて目に届く分を、法線と光の向きの内積から足す
      .replace('#include <opaque_fragment>', `
        {
          vec3 tV = normalize(vViewPosition);
          float facing = abs(dot(normal, uLightDir));
          float against = clamp(0.5 - 0.5 * dot(tV, uLightDir), 0.0, 1.0);
          float trans = facing * against * against;
          outgoingLight += diffuseColor.rgb * uTransColor * trans * uTrans;
        }
        #include <opaque_fragment>`);
  };

  // 影：レースの網目で抜く（alphaTest）。透明な隙間は光が通り、糸と花柄だけが影になる
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking, alphaMap: lace, alphaTest: 0.4, side: THREE.DoubleSide,
  });
  mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
  mesh.castShadow = true;
  mesh.customDepthMaterial = depthMat;
  mesh.renderOrder = 10;          // 描画順を固定（不透明物のあとに描く）
  mesh.frustumCulled = false;
  scene.add(mesh);
  buildCloth(level);
  mesh.geometry = geo;

  const dir = new THREE.Vector3();
  return {
    get cloth() { return cloth; },
    mesh,
    get preset() { return preset; },
    /** カーテンの種類を切り替える（リロード不要）。柄・色・透け感・影が変わる。 */
    setPreset(id) {
      preset = curtainPreset(id);
      const tex = textureFor(preset);
      mat.alphaMap = tex;
      depthMat.alphaMap = tex;
      depthMat.alphaTest = preset.shadowCut;
      mat.color.setHex(preset.color);
      mat.opacity = preset.opacity;
      uniforms.uTransColor.value.setRGB(...preset.transColor);
      mat.needsUpdate = true;
      depthMat.needsUpdate = true;
    },
    /** 品質段階を変える。布を新しい分割数で作り直す（形は静止状態から再開）。 */
    setQuality(lv) {
      const old = mesh.geometry;
      buildCloth(lv);
      mesh.geometry = geo;
      old.dispose();
      acc = 0;
    },
    /** dt: 経過秒、time: 通算秒、strength: 風の強さ、sunPos/sunTarget: 光源、camera、k: 光の強さ */
    update(dt, time, strength, sun, camera, k = 1) {
      const r = accumulateSteps(acc, dt);
      acc = r.acc;
      const base = time - dt;
      for (let n = 0; n < r.steps; n++) stepCloth(cloth, 1 / 60, base + (n + 1) / 60, strength);
      if (r.steps > 0) {
        posAttr.needsUpdate = true;
        geo.computeVertexNormals();
      }
      dir.copy(sun.position).sub(sun.target.position).normalize()
        .transformDirection(camera.matrixWorldInverse);
      uniforms.uLightDir.value.copy(dir);
      uniforms.uTrans.value = 1.2 * preset.trans * k;
    },
  };
}
