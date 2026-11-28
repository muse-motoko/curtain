import * as THREE from 'three';
import { ROOM, WINDOW, frameBars, wallPieces, plankLayout, shadeColor, seededRandom, windowCenterY } from './logic.js';

/** 木の床テクスチャ（Canvas による手続き生成）。 */
function makeFloorTexture() {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const rnd = seededRandom(7);
  const planks = plankLayout(8, 3);
  for (const p of planks) {
    const [r, gr, b] = shadeColor([150, 105, 65], p.tone);
    const x0 = Math.floor(p.start * size), x1 = Math.floor(p.end * size);
    g.fillStyle = `rgb(${r},${gr},${b})`;
    g.fillRect(x0, 0, x1 - x0, size);
    for (let i = 0; i < 40; i++) {
      const x = x0 + rnd() * (x1 - x0);
      g.strokeStyle = `rgba(60,35,15,${0.05 + rnd() * 0.1})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, 0);
      g.bezierCurveTo(x + (rnd() - 0.5) * 6, size * 0.3, x + (rnd() - 0.5) * 6, size * 0.7, x + (rnd() - 0.5) * 4, size);
      g.stroke();
    }
    g.fillStyle = 'rgba(30,15,5,0.55)';
    g.fillRect(x0, 0, 2, size);
    const joint = Math.floor(rnd() * size);
    g.fillRect(x0, joint, x1 - x0, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(ROOM.width / 2, ROOM.depth / 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** 部屋を作って scene に追加する。更新用の light を返す。 */
export function buildRoom(scene) {
  const { width: W, height: H, depth: D } = ROOM;
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd2, roughness: 0.95 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xf1ece2, roughness: 0.6 });

  // 床
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D),
    new THREE.MeshStandardMaterial({ map: makeFloorTexture(), roughness: 0.6 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = 0;
  floor.receiveShadow = true;
  scene.add(floor);

  // 天井
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), wallMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = H;
  scene.add(ceil);

  // 奥の壁（窓の開口つき）。z = -D/2
  for (const p of wallPieces()) {
    const w = p.x1 - p.x0, h = p.y1 - p.y0;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
    m.position.set((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, -D / 2);
    scene.add(m);
  }
  // 側壁・手前の壁
  const left = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  left.rotation.y = Math.PI / 2; left.position.set(-W / 2, H / 2, 0); scene.add(left);
  const right = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  right.rotation.y = -Math.PI / 2; right.position.set(W / 2, H / 2, 0); scene.add(right);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat);
  front.rotation.y = Math.PI; front.position.set(0, H / 2, D / 2); scene.add(front);

  // 幅木
  const base = new THREE.Mesh(new THREE.BoxGeometry(W, 0.12, 0.03), frameMat);
  base.position.set(0, 0.06, -D / 2 + 0.015);
  scene.add(base);

  // 窓枠
  const depth = 0.18;
  for (const b of frameBars()) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, depth), frameMat);
    m.position.set(b.x, b.y, -D / 2 + depth / 2 - 0.02);
    scene.add(m);
  }

  // 窓の外の世界は outside.js で作る

  // 照明：環境光＋窓からの日差し
  const hemi = new THREE.HemisphereLight(0xdfe8f5, 0x5a4632, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(-1.5, windowCenterY() + 2, -D / 2 - 4);
  sun.target.position.set(0.5, 0, 1);
  // カーテンの影だけを落とす（壁は影を落とさない）
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -4; sc.right = 4; sc.top = 4; sc.bottom = -4; sc.near = 1; sc.far = 25;
  sun.shadow.bias = -0.0005;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const glow = new THREE.PointLight(0xfff0d8, 8, 12, 1.6);
  glow.position.set(0, windowCenterY(), -D / 2 + 0.6);
  scene.add(glow);

  return { sun, glow, hemi, baseSun: 2.2, baseGlow: 8 };
}
