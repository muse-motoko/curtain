import * as THREE from 'three';
import { CURTAIN, curtainFor, createCloth, stepCloth, accumulateSteps, hemOpacity, seededRandom } from './logic.js';

/** レースの網目・花柄（アルファマップ。白＝糸、黒＝すき間）。継ぎ目なしのタイル。 */
function makeLaceTexture(maxAnisotropy) {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#2a2a2a'; // 薄い地（完全には透けない）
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

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 5);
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

  const lace = makeLaceTexture(renderer.capabilities.getMaxAnisotropy());
  const mat = new THREE.MeshStandardMaterial({
    color: 0xfaf6ee, roughness: 0.9, metalness: 0,
    transparent: true, side: THREE.DoubleSide, alphaMap: lace, opacity: 0.95,
    depthWrite: false,
  });
  const uniforms = {
    uLightDir: { value: new THREE.Vector3(0, 0, -1) }, // 光の来る方向（ビュー空間・正規化）
    uTrans: { value: 1.2 },
    uTransColor: { value: new THREE.Color(1.0, 0.93, 0.8) },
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
      uniforms.uTrans.value = 1.2 * k;
    },
  };
}
