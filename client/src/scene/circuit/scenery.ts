// 노바 서킷 풍경: 둥근 방호벽과 배너, 관중석 두 곳(관중·곡면 지붕), 곡면 지붕 피트 건물, 아치 출발 게이트,
// 조명탑, 나무 숲, 먼 언덕. 네모 상자 대신 캡슐·원기둥·구·곡면 단면 압출로 만든다.
// 많은 것(관중·나무·기둥)은 InstancedMesh 한 번에 그려서 렉이 없게.

import * as THREE from 'three';
import { TRACK_HALF, headingOf, trackAt, trackNearest } from '../../../../shared/track.ts';
import { CIRCUIT_ZONE, PARKING } from '../../../../shared/cars.ts';
import { neonText } from '../textures.ts';

const rnd = (() => {
  // 사람마다 같은 풍경이 보이게 고정 시드
  let s = 20261206;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
})();

function add<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, x = 0, y = 0, z = 0): T {
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

/** 두 점 사이에 눕힌 캡슐 (둥근 방호벽 한 토막) */
function capsuleBetween(ax: number, az: number, bx: number, bz: number, r: number, y: number, mat: THREE.Material) {
  const len = Math.hypot(bx - ax, bz - az);
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 4, 10), mat);
  m.rotation.z = Math.PI / 2;
  const g = new THREE.Group();
  g.add(m);
  g.position.set((ax + bx) / 2, y, (az + bz) / 2);
  g.rotation.y = -Math.atan2(bz - az, bx - ax);
  return g;
}

/** 관중석: 줄마다 둥근 계단(캡슐) + 앉은 관중 + 곡면 지붕. facing = 트랙 쪽 방향(라디안, 0 이면 -z) */
function grandstand(root: THREE.Object3D, cx: number, cz: number, len: number, facing: number, rows = 6) {
  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  g.rotation.y = facing;
  root.add(g);
  const concrete = new THREE.MeshStandardMaterial({ color: '#4a4a52', roughness: 0.85 });
  const seatCols = ['#c8102e', '#e8b923', '#1d4ed8'];
  for (let i = 0; i < rows; i++) {
    // 앞(-z)이 낮고 뒤로 갈수록 높다
    const z = i * 1.25, y = 0.45 + i * 0.7;
    const step = capsuleBetween(-len / 2, z, len / 2, z, 0.42, y, concrete);
    g.add(step);
    const seat = capsuleBetween(-len / 2 + 0.3, z - 0.18, len / 2 - 0.3, z - 0.18, 0.16, y + 0.42, new THREE.MeshStandardMaterial({ color: seatCols[i % 3], roughness: 0.6 }));
    g.add(seat);
  }
  // 관중: 머리(구) + 몸(캡슐) 을 한 번에
  const per = Math.floor(len / 0.75);
  const count = per * rows;
  const body = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.2, 0.32, 3, 8), new THREE.MeshStandardMaterial({ roughness: 0.8 }), count);
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 10, 8), new THREE.MeshStandardMaterial({ color: '#e0b48c', roughness: 0.7 }), count);
  const m4 = new THREE.Matrix4(), c = new THREE.Color();
  let k = 0;
  for (let i = 0; i < rows; i++) for (let j = 0; j < per; j++) {
    if (rnd() < 0.18) continue; // 빈자리
    const x = -len / 2 + 0.5 + j * 0.75 + (rnd() - 0.5) * 0.2, z = i * 1.25 - 0.05, y = 0.45 + i * 0.7 + 0.82;
    m4.makeTranslation(x, y, z);
    body.setMatrixAt(k, m4);
    body.setColorAt(k, c.setHSL(rnd(), 0.55, 0.35 + rnd() * 0.3));
    m4.makeTranslation(x, y + 0.42, z);
    head.setMatrixAt(k, m4);
    head.setColorAt(k, c.setHSL(0.07, 0.4, 0.3 + rnd() * 0.45));
    k++;
  }
  body.count = head.count = k;
  for (const im of [body, head]) {
    im.userData.noShadow = true;
    g.add(im);
  }
  // 곡면 지붕: 원기둥의 한 조각을 눕혀 덮는다 + 기둥
  const roofMat = new THREE.MeshStandardMaterial({ color: '#7d828c', roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide });
  const depth = rows * 1.25 + 2;
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(depth, depth, len + 2, 32, 1, true, -0.55, 1.1), roofMat);
  roof.rotation.z = Math.PI / 2;
  roof.position.set(0, 0.45 + rows * 0.7 + 3.2 - depth, rows * 1.25 / 2);
  g.add(roof);
  const poleMat = new THREE.MeshStandardMaterial({ color: '#2a2a30', roughness: 0.4, metalness: 0.7 });
  for (let x = -len / 2; x <= len / 2 + 0.1; x += len / 4) {
    add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, rows * 0.7 + 3.4, 10), poleMat), x, (rows * 0.7 + 3.4) / 2, rows * 1.25 + 0.4);
  }
  return { len, depth };
}

/** 곡면 지붕 피트 건물: 단면(아래 직각, 위가 둥근 지붕)을 길이 방향으로 밀어낸다 */
function pitBuilding(root: THREE.Object3D, cx: number, cz: number, len: number) {
  const s = new THREE.Shape();
  const d = 9, h = 6.5;
  s.moveTo(-d / 2, 0);
  s.lineTo(d / 2, 0);
  s.lineTo(d / 2, h * 0.55);
  s.quadraticCurveTo(d / 2, h, 0, h);
  s.quadraticCurveTo(-d / 2, h * 1.05, -d / 2 - 1.6, h * 0.7); // 트랙 쪽으로 처마가 길게
  s.lineTo(-d / 2, h * 0.62);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 3, curveSegments: 16 });
  geo.translate(0, 0, -len / 2);
  geo.rotateY(Math.PI / 2); // 길이는 x 방향, 단면의 -x(처마)가 +z(트랙 쪽)로 간다
  // 흰 벽은 조명에 하얗게 번쩍여서(눈부심) 어두운 메탈 톤으로
  const b = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#5d626c', roughness: 0.45, metalness: 0.55 }));
  add(root, b, cx, 0, cz);
  // 트랙을 보는 유리 띠 + 차고 문 불빛
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.6), new THREE.MeshStandardMaterial({ color: '#0b1a2a', roughness: 0.05, metalness: 0.9, emissive: '#3a6ea8', emissiveIntensity: 0.5 }));
  add(root, glass, cx, 4.7, cz + d / 2 + 0.3);
  const doorMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.85, 0.65), toneMapped: false });
  for (let i = 0; i < 8; i++) {
    const door = new THREE.Mesh(new THREE.PlaneGeometry(len / 8 - 1.2, 2.6), doorMat);
    add(root, door, cx - len / 2 + (i + 0.5) * (len / 8), 1.35, cz + d / 2 + 0.3);
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(16, 2.2), new THREE.MeshBasicMaterial({ map: neonText('NOVA PIT', '#ffcf3a'), transparent: true, toneMapped: false, depthWrite: false }));
  sign.userData.noShadow = true;
  add(root, sign, cx, h + 1.4, cz + d / 2 - 0.5);
}

/** 출발선 위 아치 게이트 */
function startArch(root: THREE.Object3D) {
  const p = trackAt(0);
  const g = new THREE.Group();
  g.position.set(p.x, 0, p.z);
  g.rotation.y = headingOf(p);
  root.add(g);
  const R = TRACK_HALF + 1.8;
  const steel = new THREE.MeshStandardMaterial({ color: '#1c1c22', roughness: 0.35, metalness: 0.75 });
  const arch = new THREE.Mesh(new THREE.TorusGeometry(R, 0.42, 12, 48, Math.PI), steel);
  arch.scale.y = 0.85;
  g.add(arch);
  const glowRing = new THREE.Mesh(new THREE.TorusGeometry(R - 0.45, 0.07, 6, 48, Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.7, 0.22), toneMapped: false }));
  glowRing.scale.y = 0.85;
  g.add(glowRing);
  for (const side of [-1, 1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(TRACK_HALF * 1.6, 1.3), new THREE.MeshBasicMaterial({ map: neonText('NOVA CIRCUIT', '#ffcf3a'), transparent: true, toneMapped: false, depthWrite: false, side: THREE.DoubleSide }));
    sign.userData.noShadow = true;
    add(g, sign, 0, R * 0.85 - 1.3, side * 0.05);
  }
  // 출발 신호등: 빨간 등 다섯 개
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.15, 0.1), toneMapped: false });
  for (let i = -2; i <= 2; i++) add(g, new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), lamp), i * 0.7, R * 0.85 - 2.4, 0);
}

/** 서킷 풍경 전부 */
export function buildScenery(root: THREE.Object3D) {
  const Z = CIRCUIT_ZONE;

  // ── 둥근 방호벽: 구역 가장자리 (물리 벽 위치와 같다), 빨강 줄 ──
  const concrete = new THREE.MeshStandardMaterial({ color: '#9a9aa2', roughness: 0.8 });
  const red = new THREE.MeshStandardMaterial({ color: '#c8102e', roughness: 0.6 });
  const walls: [number, number, number, number][] = [
    [Z.minX, Z.minZ, Z.maxX, Z.minZ],
    [Z.maxX, Z.minZ, Z.maxX, Z.maxZ],
    [Z.minX, Z.minZ, Z.minX, 18.4],
  ];
  for (const [ax, az, bx, bz] of walls) {
    root.add(capsuleBetween(ax, az, bx, bz, 0.5, 0.5, concrete));
    root.add(capsuleBetween(ax, az, bx, bz, 0.22, 0.95, red));
  }
  // 남쪽(광장 앞 길) 쪽: 낮은 둥근 벽
  root.add(capsuleBetween(Z.minX + 16, Z.maxZ - 0.2, Z.maxX, Z.maxZ - 0.2, 0.4, 0.4, concrete));

  // 광고 배너: 벽을 따라 (브랜드 없이 노바 이름만)
  const words = ['ROYAL NOVA', 'NOVA CIRCUIT', 'DRIFT · BOOST', 'GOOD LUCK', 'NOVA GP'];
  const bannerMats = words.map((w, i) => new THREE.MeshBasicMaterial({ map: neonText(w, ['#ffcf3a', '#47d7ff', '#ff4fa3', '#7ee0a1', '#ffffff'][i]), transparent: true, toneMapped: false, depthWrite: false }));
  let bi = 0;
  for (let x = Z.minX + 30; x < Z.maxX - 10; x += 34) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.6), bannerMats[bi++ % words.length]);
    b.userData.noShadow = true;
    add(root, b, x, 2.2, Z.minZ + 0.7);
  }
  for (let z = Z.minZ + 20; z < Z.maxZ - 10; z += 34) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.6), bannerMats[bi++ % words.length]);
    b.rotation.y = -Math.PI / 2;
    b.userData.noShadow = true;
    add(root, b, Z.maxX - 0.7, 2.2, z);
  }

  // ── 관중석: 메인 직선 남쪽(벽 너머), 헤어핀 북쪽 ──
  // 앞줄(로컬 z=0)이 트랙 쪽: 남쪽 관중석은 그대로(뒤가 +z), 북쪽은 돌려서 뒤가 -z
  grandstand(root, 128, Z.maxZ + 2.4, 70, 0);
  grandstand(root, 78, Z.minZ - 2.4, 50, Math.PI);

  // ── 피트 건물: 메인 직선 안쪽 ──
  pitBuilding(root, 118, 7, 46);

  // ── 출발 아치 ──
  startArch(root);

  // ── 조명탑: 트랙 바깥쪽을 따라 ──
  const steel = new THREE.MeshStandardMaterial({ color: '#1c1c22', roughness: 0.4, metalness: 0.6 });
  const lampHead = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 1.1, 1.0), toneMapped: false });
  const towerS = [40, 110, 180, 250, 330, 410, 480, 560, 620];
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.26, 13, 10), steel, towerS.length);
  const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.9, 16, 10), lampHead, towerS.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 0.4, 1), v = new THREE.Vector3();
  towerS.forEach((s, i) => {
    const p = trackAt(s);
    const side = p.k > 0 ? 1 : -1; // 코너 바깥쪽
    const x = p.x - p.tz * side * (TRACK_HALF + 11), z = p.z + p.tx * side * (TRACK_HALF + 11);
    pole.setMatrixAt(i, m4.makeTranslation(x, 6.5, z));
    head.setMatrixAt(i, m4.compose(v.set(x, 13.2, z), q, sc));
  });
  pole.castShadow = true;
  head.userData.noShadow = true;
  root.add(pole, head);
  // 트랙을 비추는 빛 (그림자 없이, 몇 개만: 빛이 많으면 모든 재질이 느려진다)
  for (const s of [20, 200, 380, 560]) {
    const p = trackAt(s);
    // 바로 위가 아니라 옆 조명탑 높이에서, 약하게 (차 지붕이 하얗게 타지 않게)
    const l = new THREE.PointLight('#fff1d6', 45, 110, 1.2);
    l.position.set(p.x - p.tz * (TRACK_HALF + 10), 20, p.z + p.tx * (TRACK_HALF + 10));
    root.add(l);
  }

  // ── 나무: 줄기 + 둥근 잎 (트랙·건물·주차장을 피해서) ──
  const spots: [number, number, number][] = [];
  const blocked = (x: number, z: number) =>
    (x < PARKING.x + 18 && z > 12) || // 주차장·입구
    (Math.abs(x - 118) < 28 && Math.abs(z - 7) < 9) || // 피트
    (z > Z.maxZ - 3 && z < Z.maxZ + 14 && Math.abs(x - 128) < 40) || // 남쪽 관중석
    (z < Z.minZ + 3 && z > Z.minZ - 14 && Math.abs(x - 78) < 30) || // 북쪽 관중석
    (x < Z.minX + 2) ||
    (z > Z.maxZ - 2 && x < Z.maxX + 2); // 광장 앞 길
  for (let t = 0; t < 900 && spots.length < 220; t++) {
    const x = Z.minX - 10 + rnd() * (Z.maxX - Z.minX + 40);
    const z = Z.minZ - 30 + rnd() * (Z.maxZ - Z.minZ + 30);
    if (blocked(x, z)) continue;
    // 구역 안에서는 트랙에서 충분히 떨어진 곳만 (벽 안쪽 2m 는 비운다)
    const inside = x > Z.minX && x < Z.maxX && z > Z.minZ && z < Z.maxZ;
    if (inside) {
      if (trackNearest(x, z).dist < TRACK_HALF + 12) continue;
      if (x > Z.maxX - 3 || z < Z.minZ + 3) continue;
    } else if (Math.abs(x - Z.maxX) < 3 || Math.abs(z - Z.minZ) < 3) continue;
    spots.push([x, z, 0.8 + rnd() * 0.7]);
  }
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.28, 2.6, 8), new THREE.MeshStandardMaterial({ color: '#4a3424', roughness: 0.9 }), spots.length);
  const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.9, 2), new THREE.MeshStandardMaterial({ roughness: 0.85 }), spots.length);
  const col = new THREE.Color();
  spots.forEach(([x, z, s], i) => {
    trunk.setMatrixAt(i, m4.compose(v.set(x, 1.3 * s, z), q, new THREE.Vector3(s, s, s)));
    leaves.setMatrixAt(i, m4.compose(v.set(x, 3.4 * s, z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6), new THREE.Vector3(s * 1.1, s * (0.9 + rnd() * 0.5), s * 1.1)));
    leaves.setColorAt(i, col.setHSL(0.27 + rnd() * 0.08, 0.45, 0.17 + rnd() * 0.1));
  });
  q.identity();
  trunk.castShadow = leaves.castShadow = true;
  root.add(trunk, leaves);

  // ── 먼 언덕: 납작한 구 몇 개 (안개 속 실루엣) ──
  const hillMat = new THREE.MeshStandardMaterial({ color: '#16301f', roughness: 1 });
  const hills: [number, number, number][] = [[Z.maxX + 70, -40, 60], [Z.maxX + 40, Z.minZ - 50, 70], [120, Z.minZ - 80, 90], [20, Z.minZ - 60, 60], [Z.maxX + 90, 40, 50]];
  for (const [x, z, r] of hills) {
    const h = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), hillMat);
    h.scale.y = 0.28;
    h.userData.noShadow = true;
    add(root, h, x, -0.5, z);
  }
}
