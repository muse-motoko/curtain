import * as THREE from 'three';
import { ROOM, windowCenterY, skyGradient, ridgePoints, birdState, CLOUD } from './logic.js';

const WALL_Z = -ROOM.depth / 2;

const SKY_VERT = `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// グラデーション空＋ノイズ（fbm）の雲
const SKY_FRAG = `
precision highp float;
uniform float uTime;
uniform vec3 uLow;
uniform vec3 uHigh;
uniform vec4 uCloud; // scaleX, scaleY, speed, opacity
uniform vec2 uThresh; // lo, hi
uniform vec3 uCloudTint;
varying vec3 vWorld;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; }
  return v;
}
void main() {
  float v = clamp((vWorld.y - 1.0) / 22.0, 0.0, 1.0);
  vec3 col = mix(uLow, uHigh, smoothstep(0.0, 1.0, v));
  // logic.js の cloudCover と同じ式（パラメータは CLOUD を共有）
  float c = fbm(vec2(vWorld.x * uCloud.x - uTime * uCloud.z, vWorld.y * uCloud.y));
  float cover = smoothstep(uThresh.x, uThresh.y, c) * uCloud.w;
  vec3 cloud = mix(vec3(0.9, 0.93, 0.97), vec3(1.0), smoothstep(uThresh.x, uThresh.y + 0.1, c)) * uCloudTint;
  col = mix(col, cloud, cover);
  gl_FragColor = vec4(col, 1.0);
}`;

const BIRD_VERT = `
uniform float uFlap;
void main() {
  vec3 p = position;
  p.y += sin(uFlap) * abs(p.x) * 0.9;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const BIRD_FRAG = `
void main() { gl_FragColor = vec4(0.12, 0.13, 0.16, 1.0); }`;

/** 横から見た簡単な V 字（左右の翼＋胴）。羽ばたきは頂点シェーダー。 */
function makeBirdGeometry() {
  const g = new THREE.BufferGeometry();
  const v = new Float32Array([
    0, 0, 0,   -1, 0.25, 0,   -0.9, 0.05, 0,
    0, 0, 0,    1, 0.25, 0,    0.9, 0.05, 0,
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  return g;
}

/** 稜線から塗りつぶしの丘メッシュを作る。 */
function makeHill(layer, color, z, amp, baseY) {
  const pts = ridgePoints(-40, 40, 160, layer, amp);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0].x, -6);
  for (const p of pts) shape.lineTo(p.x, p.y);
  shape.lineTo(pts[pts.length - 1].x, -6);
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color }));
  m.position.set(0, baseY, z);
  return m;
}

/** 窓の外（空・雲・遠景の緑・鳥）を scene に追加し、update(time) を返す。 */
export function buildOutside(scene) {
  const low = skyGradient(0), high = skyGradient(1);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uCloud: { value: new THREE.Vector4(CLOUD.scaleX, CLOUD.scaleY, CLOUD.speed, CLOUD.opacity) },
      uThresh: { value: new THREE.Vector2(CLOUD.lo, CLOUD.hi) },
      uCloudTint: { value: new THREE.Vector3(1, 1, 1) },
      uLow: { value: new THREE.Vector3(...low) },
      uHigh: { value: new THREE.Vector3(...high) },
    },
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(120, 60), skyMat);
  sky.position.set(0, 14, WALL_Z - 40);
  scene.add(sky);

  // 遠景の緑（奥ほど淡く青みがかる）
  const base = windowCenterY() - 1.6;
  const hills = [
    makeHill(2, 0x9cb89a, WALL_Z - 30, 2.4, base),
    makeHill(1, 0x6f9a68, WALL_Z - 20, 1.8, base - 0.4),
    makeHill(0, 0x4d7d4a, WALL_Z - 12, 1.2, base - 0.8),
  ];
  hills.forEach((h) => { scene.add(h); h.userData.base = h.material.color.clone(); });

  const tint = new THREE.Color();

  // 鳥（3 羽、時間差で通る）
  const birdGeo = makeBirdGeometry();
  const birds = [0, 1, 2].map((i) => {
    const mat = new THREE.ShaderMaterial({
      vertexShader: BIRD_VERT,
      fragmentShader: BIRD_FRAG,
      uniforms: { uFlap: { value: 0 } },
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(birdGeo, mat);
    m.scale.setScalar(0.28);
    m.visible = false;
    scene.add(m);
    return m;
  });

  return {
    /** time: 通算秒、day: dayState() の結果（省略可） */
    update(time, day) {
      skyMat.uniforms.uTime.value = time;
      if (day) {
        skyMat.uniforms.uLow.value.set(...day.skyLow);
        skyMat.uniforms.uHigh.value.set(...day.skyHigh);
        skyMat.uniforms.uCloudTint.value.set(...day.cloudTint);
        for (const h of hills) h.material.color.copy(h.userData.base).multiply(tint.set(...day.hillTint));
      }
      birds.forEach((m, i) => {
        const s = birdState(time, i);
        m.visible = s.active;
        if (!s.active) return;
        m.position.set(s.x, windowCenterY() - 1 + s.y, WALL_Z - 9 - i * 1.5);
        m.scale.x = 0.28 * s.dir;
        m.material.uniforms.uFlap.value = s.flap + i;
      });
    },
  };
}
