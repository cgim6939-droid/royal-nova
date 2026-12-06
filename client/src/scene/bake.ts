// 성능: 움직이지 않는 장식 메쉬를 재질별로 하나로 합쳐 드로우콜을 크게 줄인다.
// userData.dynamic 이 켜진 오브젝트(문, 차, 딜러 등)와 그 아래는 건드리지 않는다.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 색·질감이 같은 재질은 하나만 쓰도록 */
const shared = new Map<string, THREE.Material>();
function materialKey(m: THREE.Material): string {
  const a = m as THREE.MeshPhysicalMaterial & THREE.MeshBasicMaterial;
  const c = (x?: THREE.Color) => (x ? x.getHexString() + (x.r > 1 || x.g > 1 || x.b > 1 ? `${x.r.toFixed(2)},${x.g.toFixed(2)},${x.b.toFixed(2)}` : '') : '');
  return [
    m.type, c(a.color), c(a.emissive), a.emissiveIntensity, a.roughness, a.metalness, a.clearcoat, a.sheen,
    a.map?.uuid, a.emissiveMap?.uuid, m.transparent, m.opacity, m.side, m.blending, m.depthWrite, m.toneMapped,
  ].join('|');
}
export function shareMaterial(m: THREE.Material): THREE.Material {
  const k = materialKey(m);
  const hit = shared.get(k);
  if (hit) return hit;
  shared.set(k, m);
  return m;
}

const KEEP = ['position', 'normal', 'uv'];

function prepare(g: THREE.BufferGeometry, matrix: THREE.Matrix4): THREE.BufferGeometry | null {
  let out = g.index ? g.toNonIndexed() : g.clone();
  for (const name of Object.keys(out.attributes)) if (!KEEP.includes(name)) out.deleteAttribute(name);
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) {
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  }
  out.morphAttributes = {};
  out.clearGroups();
  out = out.applyMatrix4(matrix);
  return out;
}

function isDynamic(o: THREE.Object3D, stop: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== stop; p = p.parent) if (p.userData.dynamic) return true;
  return false;
}

/** root 아래 정적인 메쉬를 합친다. 합친 수를 돌려준다. */
export function bakeStatic(root: THREE.Object3D): number {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; order: number; tint: boolean; geos: THREE.BufferGeometry[] }>();
  const remove: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (Array.isArray(mesh.material) || isDynamic(mesh, root)) return;
    const mat = shareMaterial(mesh.material);
    // 색만 다른 재질은 정점 색으로 묶어 한 번에 그린다
    const tint = tintable(mat);
    const key = `${tint ? tintKey(mat) : mat.uuid}|${mesh.castShadow}|${mesh.receiveShadow}|${mesh.renderOrder}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat, cast: mesh.castShadow, recv: mesh.receiveShadow, order: mesh.renderOrder, tint, geos: [] }));
    const g = prepare(mesh.geometry, inv.clone().multiply(mesh.matrixWorld));
    if (g && tint) addTint(g, mat);
    if (g) b.geos.push(g);
    remove.push(mesh);
  });
  for (const m of remove) m.removeFromParent();
  let n = 0;
  for (const b of buckets.values()) {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, b.tint ? tintMaterial(b.mat) : b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.renderOrder = b.order;
    mesh.matrixAutoUpdate = false;
    root.add(mesh);
    n++;
  }
  return n;
}

/** 한 그룹의 바로 아래 메쉬들만 재질별로 합친다 (피규어 관절용). 새로 만든 지오메트리를 돌려준다. */
export function mergeChildren(group: THREE.Object3D): THREE.BufferGeometry[] {
  const byMat = new Map<THREE.Material, THREE.Mesh[]>();
  for (const c of group.children) {
    const m = c as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || c.children.length) continue;
    const list = byMat.get(m.material) ?? [];
    list.push(m);
    byMat.set(m.material, list);
  }
  const made: THREE.BufferGeometry[] = [];
  for (const [mat, list] of byMat) {
    if (list.length < 2) continue;
    const geos = list.map((m) => {
      m.updateMatrix();
      return prepare(m.geometry, m.matrix)!;
    });
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    for (const m of list) m.removeFromParent();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = list.some((m) => m.castShadow);
    mesh.receiveShadow = true;
    group.add(mesh);
    made.push(merged);
  }
  return made;
}

/** 색 말고는 무늬(텍스처)·투명·발광이 없는 표준 재질 */
function tintable(m: THREE.Material): boolean {
  const a = m as THREE.MeshPhysicalMaterial & THREE.MeshBasicMaterial;
  if (m.vertexColors || a.map || a.alphaMap) return false;
  if (a.isMeshBasicMaterial) return true;
  if (!a.isMeshStandardMaterial || a.normalMap || a.roughnessMap || a.emissiveMap) return false;
  // 결(sheen)은 원래 색에서 나온 결 색을 쓰므로 묶으면 피부·머리가 허옇게 뜬다
  if ((a.sheen ?? 0) > 0) return false;
  // 발광은 '자기 색으로 빛나는' 것(네온)만: 발광도 정점 색을 곱해 준다
  return a.emissive.getHex() === 0 || a.emissive.getHex() === a.color.getHex();
}
function addTint(g: THREE.BufferGeometry, m: THREE.Material) {
  const c = (m as THREE.MeshStandardMaterial).color;
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) col.set([c.r, c.g, c.b], v * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
/** 묶음마다 하나: 색은 흰색, 정점 색을 곱한다 (같은 질감 묶음은 같은 재질을 같이 쓴다) */
const tintShared = new Map<string, THREE.Material>();
function tintMaterial(m: THREE.Material, share = true): THREE.Material {
  const k = tintKey(m);
  if (share && tintShared.has(k)) return tintShared.get(k)!;
  const tm = m.clone() as THREE.MeshPhysicalMaterial;
  tm.color.set('#ffffff');
  tm.vertexColors = true;
  if (tm.isMeshPhysicalMaterial) tm.sheenColor.set('#d8d2cc');
  if (tm.emissive && tm.emissive.getHex() !== 0) {
    tm.emissive.set('#ffffff');
    tm.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;');
    };
    tm.customProgramCacheKey = () => 'tintglow';
  }
  if (share) tintShared.set(k, tm);
  return tm;
}
/** 캐릭터는 질감을 더 크게 묶는다 (작아서 차이가 안 보임) */
let coarseTint = false;
function tintKey(m: THREE.Material): string {
  const a = m as THREE.MeshPhysicalMaterial;
  // 거칠기는 0.15 단위, 금속성은 0.5 단위로 묶는다 (눈으로 거의 구분 안 됨)
  const glow = a.emissive && a.emissive.getHex() !== 0 ? `glow${a.emissiveIntensity.toFixed(1)}` : '';
  const r = coarseTint ? 0.25 : 0.15;
  return ['tint', m.type, a.roughness === undefined ? '' : Math.round(a.roughness / r), Math.round((a.metalness ?? 0) * 2), Math.round((a.clearcoat ?? 0) * (coarseTint ? 1 : 2)), Math.round((a.sheen ?? 0) * (coarseTint ? 1 : 2)), m.side, glow,
    m.transparent ? `t${m.opacity.toFixed(2)}${m.depthWrite}${m.blending}` : '', m.toneMapped, (a as unknown as THREE.MeshBasicMaterial).fog, m.depthTest].join('|');
}

/**
 * 움직이는 캐릭터용: 관절(Group)들을 뼈로 써서, 재질이 같은 부품을 관절에 상관없이 SkinnedMesh 하나로 합친다.
 * 각 정점은 자기가 붙어 있던 관절 하나만 100% 따라가므로 관절을 돌리는 애니메이션이 그대로 된다.
 * 캐릭터 하나가 수십 번 그리던 걸 재질 수(~8번)로 줄인다. 새로 만든 지오메트리를 돌려준다(정리용).
 */
export function skinRigid(root: THREE.Object3D, joints: THREE.Object3D[], onMaterial?: (m: THREE.Material) => void): THREE.BufferGeometry[] {
  coarseTint = true;
  try {
    return skinRigidInner(root, joints, onMaterial);
  } finally {
    coarseTint = false;
  }
}
function skinRigidInner(root: THREE.Object3D, joints: THREE.Object3D[], onMaterial?: (m: THREE.Material) => void): THREE.BufferGeometry[] {
  root.updateMatrixWorld(true);
  const bones = [root, ...joints];
  const boneIndex = new Map(bones.map((b, i) => [b, i]));
  const rootInv = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; tint: boolean; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name || !m.visible || Array.isArray(m.material) || (m as THREE.SkinnedMesh).isSkinnedMesh || (m as THREE.InstancedMesh).isInstancedMesh) return;
    // 가장 가까운 관절
    let b: THREE.Object3D | null = m.parent;
    while (b && !boneIndex.has(b)) b = b.parent;
    if (!b) return;
    // 이름 붙은 오브젝트 아래(폰 등)는 건드리지 않는다
    for (let q: THREE.Object3D | null = m.parent; q && q !== b; q = q.parent) if (q.name) return;
    // 색만 다른 재질은 정점 색으로 돌려 한 번에 그린다 (질감은 비슷한 것끼리 묶음)
    const tint = tintable(m.material);
    const key = `${tint ? tintKey(m.material) : materialKey(m.material)}|${m.castShadow}`;
    let k = buckets.get(key);
    if (!k) buckets.set(key, (k = { mat: m.material, cast: m.castShadow, tint, geos: [], meshes: [] }));
    const g = prepare(m.geometry, rootInv.clone().multiply(m.matrixWorld));
    if (!g) return;
    const n = g.attributes.position.count;
    if (tint) addTint(g, m.material);
    const idx = new Uint16Array(n * 4);
    const w = new Float32Array(n * 4);
    const bi = boneIndex.get(b)!;
    for (let v = 0; v < n; v++) {
      idx[v * 4] = bi;
      w[v * 4] = 1;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
    k.geos.push(g);
    k.meshes.push(m);
  });
  const skeleton = new THREE.Skeleton(bones as THREE.Bone[]);
  const made: THREE.BufferGeometry[] = [];
  for (const k of buckets.values()) {
    const merged = mergeGeometries(k.geos, false);
    for (const g of k.geos) g.dispose();
    if (!merged) continue;
    for (const m of k.meshes) m.removeFromParent();
    let mat = k.mat;
    if (k.tint) {
      mat = tintMaterial(k.mat, false);
      onMaterial?.(mat);
    }
    const sm = new THREE.SkinnedMesh(merged, mat);
    sm.castShadow = k.cast;
    sm.receiveShadow = true;
    root.add(sm);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton, sm.matrixWorld);
    // 화면 밖 판정용 구: 자세가 바뀌어도 넉넉하게
    merged.computeBoundingSphere();
    sm.boundingSphere = merged.boundingSphere!.clone();
    sm.boundingSphere.radius += 0.6;
    made.push(merged);
  }
  return made;
}
