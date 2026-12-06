// 블렌더로 만든 차 모델 (예전 CAR 게임의 glb, client/public/cars). shared/cars.ts 의 model 이름으로 고른다.
// glb 는 앞이 +x 라서 -z(아바타가 보는 방향)로 돌려 세운다. 바퀴 노드 이름은 Wheel_FL/FR/RL/RR, 몸체 도장 재질 이름은 Paint.
// 처음 쓰일 때 받아서 캐시에 두고, 같은 차는 형태(geometry)를 같이 쓴다. 도장·브레이크등 재질만 차마다 따로.
// 폴리곤은 tools/cars/shrink.mjs 로 줄이고 meshopt 로 압축했다 (docs/architecture.md).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const loading = new Map<string, Promise<THREE.Object3D | null>>();
const loaded = new Map<string, THREE.Object3D>();

/** 차 모델 받기 (같은 이름은 한 번만). 실패하면 null → 코드로 만든 모양을 계속 쓴다 */
export function loadCar(model: string): Promise<THREE.Object3D | null> {
  let p = loading.get(model);
  if (!p) {
    p = loader
      .loadAsync(`${import.meta.env.BASE_URL}cars/${model}.glb`)
      .then((g) => {
        g.scene.traverse((o) => {
          const geo = (o as THREE.Mesh).geometry;
          if (geo) toFloat(geo);
        });
        loaded.set(model, g.scene);
        return g.scene;
      })
      .catch((e) => {
        console.warn('차 모델을 못 불러왔어요', model, e);
        return null;
      });
    loading.set(model, p);
  }
  return p;
}
/** 압축(정수로 줄인 좌표)을 float 로 되돌린다: 다른 형태와 합치거나(bakeStatic) 계산할 때 종류가 같아야 한다 */
function toFloat(geo: THREE.BufferGeometry) {
  for (const [name, attr] of Object.entries(geo.attributes)) {
    if (attr.array instanceof Float32Array && !(attr as THREE.BufferAttribute).normalized) continue;
    const a = attr as THREE.BufferAttribute;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
    geo.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
}
export const carReady = (model: string) => loaded.get(model);
/** 여러 대를 미리 받는다 (서킷 방 로딩 화면에서) */
export async function preloadCars(models: string[]) {
  await Promise.all(models.map(loadCar));
}

/** 몸체 표면에 붙은 등(라이트): 몸체와 같은 깊이라 깜빡이니(z-fighting) 살짝 앞으로 당겨 그린다.
 *  그릴·몰딩은 몸체 안쪽에 들어가 있는 부분이 있어 당기면 몸체를 뚫고 비쳐 보이니 빼 둔다 */
const DECALS = new Set(['Lens', 'Headlight', 'Taillight', 'TailBar', 'Indicator']);
function pullForward(m: THREE.Material) {
  m.polygonOffset = true;
  m.polygonOffsetFactor = -1;
  m.polygonOffsetUnits = -4;
}
const headMat = new THREE.MeshBasicMaterial({ color: '#f4f8ff', toneMapped: false });
pullForward(headMat);

export interface GlbCar {
  root: THREE.Group;
  spins: THREE.Object3D[];
  steer: THREE.Object3D[];
  wheelR: number;
  dims: { W: number; L: number };
}

/** 받아 둔 모델로 차 한 대: 도장 색, 차마다 따로인 브레이크등 재질(tailMat), 구르는 바퀴 */
export function buildGlbCar(src: THREE.Object3D, color: string, tailMat: THREE.Material, iridescent = false): GlbCar {
  const inner = src.clone(true);
  // 앞이 +x → -z
  inner.rotation.y = Math.PI / 2;
  const mats = new Map<THREE.Material, THREE.Material>();
  const swap = (m: THREE.Material): THREE.Material => {
    let out = mats.get(m);
    if (out) return out;
    if (m.name === 'Paint') {
      const p = (m as THREE.MeshPhysicalMaterial).clone();
      p.color.set(color);
      // 반짝이는 하이라이트가 빛 번짐(블룸) 기준을 넘어 지붕이 하얗게 타지 않게 살짝 무디게
      p.roughness = Math.max(p.roughness, 0.38);
      p.clearcoatRoughness = Math.max(p.clearcoatRoughness, 0.16);
      if (iridescent) {
        p.iridescence = 0.6;
        p.iridescenceIOR = 1.6;
      }
      out = p;
    } else if (m.name === 'Taillight' || m.name === 'TailBar') {
      pullForward(tailMat);
      out = tailMat;
    }
    else if (m.name === 'Headlight') out = headMat;
    else {
      // 나머지(유리·타이어·휠·크롬)는 모든 차가 같이 쓴다
      if (DECALS.has(m.name)) pullForward(m);
      out = m;
    }
    mats.set(m, out);
    return out;
  };
  // 문틈 이음선은 화면에서 픽셀보다 가늘어져 점선처럼 깨져 보인다 → 뺀다
  const seams: THREE.Object3D[] = [];
  inner.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if ((o as THREE.Mesh).isMesh && m && !Array.isArray(m) && m.name === 'Seam') seams.push(o);
  });
  for (const o of seams) o.removeFromParent();
  inner.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    mesh.castShadow = true;
  });

  // 바퀴: 꺾는 축(steer, 위아래) → 구르는 축(spin, 옆) → 원래 바퀴
  const spins: THREE.Object3D[] = [];
  const steer: THREE.Object3D[] = [];
  let wheelR = 0.34;
  const wheels = inner.children.filter((c) => /^Wheel_/.test(c.name));
  for (const w of wheels) {
    const pivot = new THREE.Group();
    pivot.position.copy(w.position);
    const spin = new THREE.Group();
    pivot.add(spin);
    inner.add(pivot);
    w.position.set(0, 0, 0);
    spin.add(w);
    const box = new THREE.Box3().setFromObject(w);
    wheelR = Math.max(0.2, (box.max.y - box.min.y) / 2);
    // glb 좌표에서 옆 축은 z: 앞(+x)으로 구르려면 z 축으로 음의 방향
    spin.userData.axis = 'z';
    spins.push(spin);
    if (/^Wheel_F/.test(w.name)) steer.push(pivot);
    pivot.userData.dynamic = true;
  }
  const root = new THREE.Group();
  root.add(inner);
  root.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  return { root, spins, steer, wheelR, dims: { W: size.x, L: size.z } };
}
