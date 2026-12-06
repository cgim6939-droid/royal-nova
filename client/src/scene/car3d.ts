// 탈 수 있는 차 모델. 앞이 -z (아바타가 보는 방향과 같다). 모양은 shared/cars.ts 의 body 로 고른다.

import * as THREE from 'three';
import type { CarDef } from '../../../shared/cars.ts';
import { softBox } from './soft.ts';

interface Dim { L: number; W: number; H: number; cabin: [number, number]; rake: [number, number]; wheel: number; spoiler: boolean }
const DIMS: Record<CarDef['body'], Dim> = {
  // cabin: 차 길이 대비 [앞유리 시작, 뒷유리 끝], rake: 유리 기울기(앞, 뒤)
  compact: { L: 3.7, W: 1.7, H: 1.45, cabin: [-0.26, 0.36], rake: [0.8, 0.6], wheel: 0.32, spoiler: false },
  sedan: { L: 4.6, W: 1.82, H: 1.45, cabin: [-0.22, 0.3], rake: [0.75, 0.6], wheel: 0.33, spoiler: false },
  suv: { L: 4.8, W: 1.96, H: 1.78, cabin: [-0.24, 0.4], rake: [0.75, 0.4], wheel: 0.38, spoiler: false },
  sport: { L: 4.4, W: 1.9, H: 1.26, cabin: [-0.16, 0.26], rake: [0.9, 0.85], wheel: 0.34, spoiler: true },
  super: { L: 4.6, W: 2.0, H: 1.14, cabin: [-0.1, 0.22], rake: [1.0, 0.9], wheel: 0.35, spoiler: true },
  hyper: { L: 4.8, W: 2.06, H: 1.1, cabin: [-0.06, 0.2], rake: [1.05, 1.0], wheel: 0.36, spoiler: true },
};

const glass = new THREE.MeshPhysicalMaterial({ color: '#1b2533', roughness: 0.06, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.02 });
const tire = new THREE.MeshStandardMaterial({ color: '#111114', roughness: 0.85 });
const rim = new THREE.MeshStandardMaterial({ color: '#c9ccd2', roughness: 0.25, metalness: 0.9 });
const trim = new THREE.MeshStandardMaterial({ color: '#0d0d10', roughness: 0.45, metalness: 0.3 });
const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.1, 1.8), toneMapped: false });
const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.15, 0.2), toneMapped: false });

/** 옆에서 본 사다리꼴을 폭만큼 밀어 둥글게 다듬은 유리 지붕 */
function cabinGeo(d: Dim, y0: number, hc: number): THREE.BufferGeometry {
  const zf = d.L * d.cabin[0], zr = d.L * d.cabin[1];
  const s = new THREE.Shape();
  // 도형 좌표 (u = 차 길이 방향, 앞이 -), v = 높이
  s.moveTo(zf - d.rake[0] * 0.6, 0);
  s.lineTo(zf + d.rake[0] * 0.4, hc);
  s.lineTo(zr - d.rake[1] * 0.4, hc);
  s.lineTo(zr + d.rake[1] * 0.3, 0);
  s.closePath();
  const bevel = 0.16;
  const g = new THREE.ExtrudeGeometry(s, { depth: d.W * 0.84 - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 6, curveSegments: 4 });
  // 도형의 u → z, v → y, 밀어낸 방향 → x
  g.rotateY(-Math.PI / 2);
  g.translate((d.W * 0.84 - bevel * 2) / 2, y0, 0);
  return g;
}

export function carModel(def: CarDef): THREE.Group {
  const d = DIMS[def.body];
  const g = new THREE.Group();
  g.name = 'car';
  const paint = new THREE.MeshPhysicalMaterial({ color: def.color, roughness: 0.18, metalness: 0.65, clearcoat: 1, clearcoatRoughness: 0.04 });
  const clear = d.wheel * 0.55;
  const bodyH = d.H * (def.body === 'suv' ? 0.5 : 0.44);
  // 아래 몸체: 옆에서 본 매끈한 윤곽(둥근 코, 낮은 보닛, 올라간 트렁크)을 폭만큼 밀어 모서리를 둥글린다
  const low = def.body === 'super' || def.body === 'hyper' || def.body === 'sport';
  const hood = bodyH * (low ? 0.66 : 0.88);
  const prof = new THREE.Shape();
  const L2 = d.L / 2;
  prof.moveTo(-L2 + 0.25, 0);
  prof.lineTo(L2 - 0.25, 0);
  prof.quadraticCurveTo(L2 + 0.02, 0, L2, bodyH * 0.5);
  prof.quadraticCurveTo(L2 - 0.02, bodyH, L2 - 0.4, bodyH);
  prof.lineTo(d.L * d.cabin[0], bodyH);
  prof.quadraticCurveTo(-L2 + 0.9, hood, -L2 + 0.35, hood * 0.92);
  prof.quadraticCurveTo(-L2 - 0.02, hood * 0.8, -L2, hood * 0.35);
  prof.quadraticCurveTo(-L2 + 0.02, 0, -L2 + 0.25, 0);
  const bev = 0.14;
  const bodyGeo = new THREE.ExtrudeGeometry(prof, { depth: d.W - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 5, curveSegments: 10 });
  bodyGeo.rotateY(-Math.PI / 2);
  bodyGeo.translate((d.W - bev * 2) / 2, clear, 0);
  const body = new THREE.Mesh(bodyGeo, paint);
  g.add(body);
  // 유리 지붕 + 지붕 판
  const y0 = clear + bodyH - 0.04;
  const hc = d.H - y0;
  const cab = new THREE.Mesh(cabinGeo(d, y0, hc * 0.92), glass);
  g.add(cab);
  const roofL = d.L * (d.cabin[1] - d.cabin[0]) * 0.55;
  const roof = new THREE.Mesh(softBox(d.W * 0.74, 0.05, roofL), paint);
  roof.position.set(0, y0 + hc * 0.92 + 0.07, d.L * (d.cabin[0] + d.cabin[1]) / 2);
  g.add(roof);
  // 바퀴
  const wheelGeo = new THREE.CylinderGeometry(d.wheel, d.wheel, 0.26, 22);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(d.wheel * 0.62, d.wheel * 0.62, 0.27, 14);
  rimGeo.rotateZ(Math.PI / 2);
  const wx = d.W / 2 - 0.1, wz = d.L * 0.33;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const w = new THREE.Mesh(wheelGeo, tire);
    w.position.set(sx * wx, d.wheel, sz * wz);
    const r = new THREE.Mesh(rimGeo, rim);
    r.position.copy(w.position);
    r.position.x += sx * 0.006;
    g.add(w, r);
  }
  // 앞등·뒷등
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(softBox(d.W * 0.22, 0.09, 0.05), headMat);
    h.position.set(sx * d.W * 0.32, clear + hood * 0.55, -d.L / 2 - 0.11);
    const t = new THREE.Mesh(softBox(d.W * 0.24, 0.07, 0.05), tailMat);
    t.position.set(sx * d.W * 0.3, clear + bodyH * 0.62, d.L / 2 + 0.11);
    g.add(h, t);
  }
  // 그릴
  const grille = new THREE.Mesh(softBox(d.W * 0.42, bodyH * 0.32, 0.05), trim);
  grille.position.set(0, clear + hood * 0.3, -d.L / 2 - 0.12);
  g.add(grille);
  // 스포일러
  if (d.spoiler) {
    const wing = new THREE.Mesh(softBox(d.W * 0.9, 0.05, 0.36), def.body === 'sport' ? paint : trim);
    wing.position.set(0, clear + bodyH + 0.3, d.L / 2 - 0.25);
    g.add(wing);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(softBox(0.05, 0.3, 0.12), trim);
      post.position.set(sx * d.W * 0.3, clear + bodyH + 0.15, d.L / 2 - 0.25);
      g.add(post);
    }
  }
  // 하이퍼카: 바닥 네온
  if (def.body === 'hyper') {
    const neon = new THREE.Mesh(new THREE.PlaneGeometry(d.W * 1.15, d.L * 1.05), new THREE.MeshBasicMaterial({ color: '#a855f7', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    neon.rotation.x = -Math.PI / 2;
    neon.position.y = 0.03;
    neon.userData.noShadow = true;
    g.add(neon);
  }
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.userData.noShadow) o.castShadow = true;
  });
  return g;
}
