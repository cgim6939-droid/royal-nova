// 노바 서킷: 광장 동쪽의 경기장 모양 트랙. 연석, 출발 게이트, 관중석, 조명탑, 주차장, 기록판.

import * as THREE from 'three';
import { BOOST_PADS, CIRCUIT, CIRCUIT_GATE, CIRCUIT_ZONE, PARKING, RENTAL, START_X, CARS } from '../../../shared/cars.ts';
import type { LapRow } from '../../../shared/protocol.ts';
import { softBox } from './soft.ts';
import { neonText } from './textures.ts';
import { carModel } from './car3d.ts';

function add<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, x = 0, y = 0, z = 0): T {
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

/** 가운뎃선에서 off 만큼 떨어진 닫힌 고리 (x, z) */
function loop(off: number, n = 96): THREE.Vector2[] {
  const { x0, x1, r } = CIRCUIT;
  const R = r + off;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + (i / n) * Math.PI;
    pts.push(new THREE.Vector2(x1 + Math.cos(a) * R, Math.sin(a) * R));
  }
  for (let i = 0; i <= n; i++) {
    const a = Math.PI / 2 + (i / n) * Math.PI;
    pts.push(new THREE.Vector2(x0 + Math.cos(a) * R, Math.sin(a) * R));
  }
  return pts;
}

/** 땅에 눕힌 도형 */
function flatShape(shape: THREE.Shape, mat: THREE.Material, y: number) {
  const g = new THREE.ShapeGeometry(shape, 24);
  // 위를 보게 눕힌다 (도형 y → 월드 -z, 트랙은 z 대칭이라 상관없다)
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.y = y;
  m.receiveShadow = true;
  m.userData.noShadow = true;
  return m;
}

function checker(cols: number, rows: number) {
  const c = document.createElement('canvas');
  c.width = cols * 16;
  c.height = rows * 16;
  const g = c.getContext('2d')!;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    g.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4';
    g.fillRect(i * 16, j * 16, 16, 16);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  return t;
}

export interface Circuit {
  root: THREE.Group;
  setBoard(top: LapRow[]): void;
  update(dt: number, t: number): void;
}

export function buildCircuit(scene: THREE.Scene): Circuit {
  const root = new THREE.Group();
  root.name = 'circuit';
  const { x0, x1, r, half } = CIRCUIT;

  // ── 잔디 안쪽 + 아스팔트 트랙 + 바깥 갓길 ──
  const grass = new THREE.MeshStandardMaterial({ color: '#173a22', roughness: 0.95 });
  const asphalt = new THREE.MeshStandardMaterial({ color: '#2b2b33', roughness: 0.55, metalness: 0.15 });
  const runoff = new THREE.MeshStandardMaterial({ color: '#4a3f33', roughness: 1 });
  const outerRun = new THREE.Shape(loop(half + 3.2));
  outerRun.holes.push(new THREE.Path(loop(half)));
  root.add(flatShape(outerRun, runoff, 0.006));
  const track = new THREE.Shape(loop(half));
  track.holes.push(new THREE.Path(loop(-half)));
  root.add(flatShape(track, asphalt, 0.012));
  root.add(flatShape(new THREE.Shape(loop(-half)), grass, 0.01));

  // 가운데 점선
  const dash = new THREE.MeshBasicMaterial({ color: '#d9d9de' });
  const center = loop(0, 60);
  for (let i = 0; i < center.length - 1; i += 2) {
    const a = center[i], b = center[i + 1];
    const len = a.distanceTo(b);
    if (len < 0.5) continue;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.18, len * 0.55), dash);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = -Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
    m.userData.noShadow = true;
    add(root, m, (a.x + b.x) / 2, 0.016, (a.y + b.y) / 2);
  }

  // ── 연석: 빨강·하양 번갈아 (안쪽·바깥쪽) ──
  const curbGeo = softBox(0.5, 0.08, 1.2);
  const curbMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
  const edges = [loop(half + 0.25, 140), loop(-half - 0.25, 140)];
  const count = edges.reduce((t, e) => t + e.length, 0);
  const curbs = new THREE.InstancedMesh(curbGeo, curbMat, count);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const red = new THREE.Color('#c8102e'), white = new THREE.Color('#eeeeee');
  let k = 0;
  for (const e of edges) {
    e.forEach((p, i) => {
      const n = e[Math.min(i + 1, e.length - 1)], pr = e[Math.max(i - 1, 0)];
      q.setFromAxisAngle(up, -Math.atan2(n.y - pr.y, n.x - pr.x) + Math.PI / 2);
      m4.compose(new THREE.Vector3(p.x, 0.04, p.y), q, new THREE.Vector3(1, 1, 1));
      curbs.setMatrixAt(k, m4);
      curbs.setColorAt(k, i % 2 ? red : white);
      k++;
    });
  }
  curbs.userData.noShadow = true;
  root.add(curbs);

  // ── 출발선 + 게이트 ──
  const zs = r; // 남쪽 직선 가운데
  const line = new THREE.Mesh(new THREE.PlaneGeometry(1.4, half * 2), new THREE.MeshBasicMaterial({ map: checker(4, 16) }));
  line.rotation.x = -Math.PI / 2;
  line.userData.noShadow = true;
  add(root, line, START_X, 0.02, zs);
  const steel = new THREE.MeshStandardMaterial({ color: '#1c1c22', roughness: 0.4, metalness: 0.6 });
  for (const s of [-1, 1]) add(root, new THREE.Mesh(softBox(0.5, 6, 0.5), steel), START_X, 3, zs + s * (half + 1));
  add(root, new THREE.Mesh(softBox(0.7, 1.4, half * 2 + 2.5), steel), START_X, 6.4, zs);
  for (const s of [-1, 1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 + 1.5, 1.2), new THREE.MeshBasicMaterial({ map: neonText('NOVA CIRCUIT', '#ffcf3a'), transparent: true, toneMapped: false, depthWrite: false }));
    sign.rotation.y = s * Math.PI / 2;
    sign.userData.noShadow = true;
    add(root, sign, START_X + s * 0.37, 6.4, zs);
  }

  // ── 관중석 (남쪽 직선 바깥) ──
  const standMat = new THREE.MeshStandardMaterial({ color: '#23232b', roughness: 0.7 });
  const seatCols = ['#c8102e', '#e8b923', '#1d4ed8'];
  for (let i = 0; i < 4; i++) {
    const zz = r + half + 4.2 + i * 1.1;
    add(root, new THREE.Mesh(softBox(26, 0.5 + i * 0.6, 1.1), standMat), START_X, (0.5 + i * 0.6) / 2, zz);
    add(root, new THREE.Mesh(softBox(25.4, 0.12, 0.5), new THREE.MeshStandardMaterial({ color: seatCols[i % 3], roughness: 0.6 })), START_X, 0.5 + i * 0.6 + 0.06, zz - 0.2);
  }

  // ── 조명탑 ──
  const lampHead = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.3, 2), toneMapped: false });
  const towers: [number, number][] = [[x0 - r - half - 5, 0], [x1 + r + half + 5, 0], [START_X - 16, -r - half - 5], [START_X + 16, -r - half - 5], [START_X - 16, r + half + 9.5], [START_X + 16, r + half + 9.5]];
  for (const [x, z] of towers) {
    add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 11, 10), steel), x, 5.5, z);
    add(root, new THREE.Mesh(softBox(1.8, 0.7, 0.4), lampHead), x, 11, z);
  }
  // 트랙을 비추는 빛 (그림자 없이)
  for (const x of [x0, START_X, x1]) {
    const l = new THREE.PointLight('#fff1d6', 380, 46, 1.6);
    l.position.set(x, 12, 0);
    root.add(l);
  }

  // ── 구역 벽 (빨강·하양 줄무늬 콘크리트) ──
  const wallMat = new THREE.MeshStandardMaterial({ color: '#8a8a92', roughness: 0.8 });
  const stripe = new THREE.MeshStandardMaterial({ color: '#c8102e', roughness: 0.6 });
  const { minX, maxX, minZ, maxZ } = CIRCUIT_ZONE;
  const wall = (x: number, z: number, w: number, d: number) => {
    add(root, new THREE.Mesh(softBox(w, 0.9, d), wallMat), x, 0.45, z);
    add(root, new THREE.Mesh(softBox(w + 0.02, 0.18, d + 0.02), stripe), x, 0.75, z);
  };
  wall((minX + maxX) / 2, minZ - 0.3, maxX - minX, 0.6);
  wall(maxX + 0.3, (minZ + maxZ) / 2, 0.6, maxZ - minZ);
  wall(minX + 0.3, (minZ + 18.4) / 2, 0.6, 18.4 - minZ);

  // ── 주차장: 칸 선, 렌터카 두 대, 간판 ──
  const paintLine = new THREE.MeshBasicMaterial({ color: '#e9e9ee' });
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 5), paintLine);
    m.rotation.x = -Math.PI / 2;
    m.userData.noShadow = true;
    add(root, m, PARKING.x - 6 + i * 3, 0.014, PARKING.z + 1);
  }
  const parked = [RENTAL, CARS.car_sport];
  parked.forEach((def, i) => {
    const c = carModel(def);
    // 세워 둔 차: 숨긴 불꽃도 합쳐지면(bakeStatic) 보이니 아예 뺀다
    for (const f of (c.userData.flames as THREE.Object3D[] | undefined) ?? []) f.removeFromParent();
    c.rotation.y = Math.PI;
    add(root, c, PARKING.x - 4.5 + i * 6, 0, PARKING.z + 1);
  });
  const ps = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.3), new THREE.MeshBasicMaterial({ map: neonText('PARKING · C 탑승', '#47d7ff', { h: 180 }), transparent: true, toneMapped: false, depthWrite: false }));
  ps.rotation.y = -Math.PI / 2;
  ps.userData.noShadow = true;
  add(root, ps, minX + 0.7, 3.2, (CIRCUIT_GATE.z0 + CIRCUIT_GATE.z1) / 2);
  const arrow = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.3), new THREE.MeshBasicMaterial({ map: neonText('🏁 노바 서킷 · 메뉴에서 입장', '#ffcf3a', { h: 180 }), transparent: true, toneMapped: false, depthWrite: false }));
  arrow.rotation.y = -Math.PI / 2;
  arrow.userData.noShadow = true;
  add(root, arrow, minX - 0.75, 3.2, (CIRCUIT_GATE.z0 + CIRCUIT_GATE.z1) / 2);

  // ── 기록판 (출발선 옆, 주차장 쪽을 본다) ──
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 384;
  const btex = new THREE.CanvasTexture(cv);
  btex.colorSpace = THREE.SRGBColorSpace;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 4.5), new THREE.MeshBasicMaterial({ map: btex, toneMapped: false }));
  board.userData.noShadow = true;
  const bx = START_X - 17, bz = r + half + 2.2;
  add(root, board, bx, 3.6, bz);
  add(root, new THREE.Mesh(softBox(6.3, 4.8, 0.2), steel), bx, 3.6, bz - 0.12);
  for (const s of [-1, 1]) add(root, new THREE.Mesh(softBox(0.2, 1.4, 0.2), steel), bx + s * 2.4, 0.7, bz - 0.12);
  const setBoard = (top: LapRow[]) => {
    const g = cv.getContext('2d')!;
    g.fillStyle = '#0b0a10';
    g.fillRect(0, 0, 512, 384);
    g.fillStyle = '#ffcf3a';
    g.font = '900 34px "Pretendard","Malgun Gothic",sans-serif';
    g.textAlign = 'center';
    g.fillText('🏁 최고 랩 TOP 8', 256, 46);
    g.font = '700 24px "Pretendard","Malgun Gothic",sans-serif';
    if (!top.length) {
      g.fillStyle = '#9aa3b8';
      g.fillText('아직 기록이 없어요', 256, 190);
      g.fillText('C 키로 차를 타고 한 바퀴!', 256, 228);
    }
    top.slice(0, 8).forEach((row, i) => {
      const y = 92 + i * 37;
      g.textAlign = 'left';
      g.fillStyle = i === 0 ? '#ffcf3a' : row.me ? '#7ee0a1' : '#e9e9ee';
      g.fillText(`${i + 1}. ${row.nickname.slice(0, 10)}`, 26, y);
      g.textAlign = 'right';
      g.fillText(`${(row.ms / 1000).toFixed(2)}초`, 486, y);
    });
    btex.needsUpdate = true;
  };
  setBoard([]);

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.userData.noShadow) o.castShadow = true;
  });
  scene.add(root);

  // ── 부스트 패드: 흐르는 화살표 (움직이니까 굽는 root 가 아니라 scene 에 바로) ──
  const pc = document.createElement('canvas');
  pc.width = 128;
  pc.height = 256;
  const pg = pc.getContext('2d')!;
  pg.fillStyle = '#04121c';
  pg.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 2; i++) {
    const y = 40 + i * 128;
    const gr = pg.createLinearGradient(0, y + 70, 0, y);
    gr.addColorStop(0, 'rgba(0,200,255,.15)');
    gr.addColorStop(1, '#7ff6ff');
    pg.fillStyle = gr;
    pg.beginPath();
    pg.moveTo(64, y);
    pg.lineTo(118, y + 54);
    pg.lineTo(98, y + 74);
    pg.lineTo(64, y + 40);
    pg.lineTo(30, y + 74);
    pg.lineTo(10, y + 54);
    pg.closePath();
    pg.fill();
  }
  const padTex = new THREE.CanvasTexture(pc);
  padTex.colorSpace = THREE.SRGBColorSpace;
  padTex.wrapT = THREE.RepeatWrapping;
  padTex.repeat.set(1, 2);
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, color: new THREE.Color(1.6, 1.6, 1.6), toneMapped: false });
  for (const p of BOOST_PADS) {
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 6), padMat);
    pad.rotation.set(0, p.dir < 0 ? Math.PI / 2 : -Math.PI / 2, 0);
    pad.rotateX(-Math.PI / 2);
    pad.position.set(p.x, 0.035, p.z);
    scene.add(pad);
    const rim = new THREE.Mesh(new THREE.PlaneGeometry(4.9, 6.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.4, 2), toneMapped: false }));
    rim.rotation.copy(pad.rotation);
    rim.position.set(p.x, 0.03, p.z);
    scene.add(rim);
  }
  return { root, setBoard, update: (dt) => { padTex.offset.y -= dt * 1.4; } };
}
