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
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; order: number; geos: THREE.BufferGeometry[] }>();
  const remove: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return;
    if (Array.isArray(mesh.material) || isDynamic(mesh, root)) return;
    const mat = shareMaterial(mesh.material);
    const key = `${mat.uuid}|${mesh.castShadow}|${mesh.receiveShadow}|${mesh.renderOrder}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat, cast: mesh.castShadow, recv: mesh.receiveShadow, order: mesh.renderOrder, geos: [] }));
    const g = prepare(mesh.geometry, inv.clone().multiply(mesh.matrixWorld));
    if (g) b.geos.push(g);
    remove.push(mesh);
  });
  for (const m of remove) m.removeFromParent();
  let n = 0;
  for (const b of buckets.values()) {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, b.mat);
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
