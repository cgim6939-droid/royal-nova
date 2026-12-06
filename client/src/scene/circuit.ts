// 노바 서킷 (서킷 방): 곡선 트랙(shared/track.ts) 위에 바닥(circuit/track3d.ts)과 풍경(circuit/scenery.ts)을 깔고,
// 여기서는 주차장·기록판·부스트 패드를 붙인다.

import * as THREE from 'three';
import { BOOST_PADS, CIRCUIT_GATE, CIRCUIT_ZONE, PARKING, RENTAL, CARS } from '../../../shared/cars.ts';
import type { LapRow } from '../../../shared/protocol.ts';
import { softBox } from './soft.ts';
import { neonText } from './textures.ts';
import { carModel } from './car3d.ts';
import { buildTrackSurface } from './circuit/track3d.ts';
import { buildScenery } from './circuit/scenery.ts';

function add<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, x = 0, y = 0, z = 0): T {
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

export interface Circuit {
  root: THREE.Group;
  setBoard(top: LapRow[]): void;
  update(dt: number, t: number): void;
}

export function buildCircuit(scene: THREE.Scene): Circuit {
  const root = new THREE.Group();
  root.name = 'circuit';
  buildTrackSurface(root);
  buildScenery(root);
  const steel = new THREE.MeshStandardMaterial({ color: '#1c1c22', roughness: 0.4, metalness: 0.6 });
  const { minX } = CIRCUIT_ZONE;

  // ── 주차장: 칸 선, 렌터카 두 대, 간판 ──
  const paintLine = new THREE.MeshBasicMaterial({ color: '#e9e9ee' });
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 5), paintLine);
    m.rotation.x = -Math.PI / 2;
    m.userData.noShadow = true;
    add(root, m, PARKING.x - 6 + i * 3, 0.014, PARKING.z + 1);
  }
  const parked = [RENTAL, CARS.car_suv];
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
  // 주차장 옆, 트랙과 남쪽 벽 사이에서 주차장(북서쪽)을 본다
  const bx = 58, bz = 33.6;
  board.rotation.y = Math.PI * 0.85;
  add(root, board, bx, 3.6, bz);
  const frame = add(root, new THREE.Mesh(softBox(6.3, 4.8, 0.2), steel), bx, 3.6, bz);
  frame.rotation.y = board.rotation.y;
  frame.translateZ(-0.12);
  for (const s of [-1, 1]) {
    const leg = add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.4, 8), steel), bx, 0.7, bz);
    leg.rotation.y = board.rotation.y;
    leg.translateX(s * 2.4).translateZ(-0.12);
  }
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
  // 패드·테두리·바닥이 겹쳐 깜빡이지 않게 그리는 순서를 정한다 (패드가 맨 위)
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, color: new THREE.Color(1.3, 1.3, 1.3), toneMapped: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 });
  const rimMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.1, 1.6), toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
  for (const p of BOOST_PADS) {
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 6), padMat);
    // 화살표가 진행 방향을 가리키게 (텍스처 위쪽 = 앞)
    pad.rotation.set(0, p.rot, 0);
    pad.rotateX(-Math.PI / 2);
    pad.position.set(p.x, 0.045, p.z);
    scene.add(pad);
    const rim = new THREE.Mesh(new THREE.PlaneGeometry(4.9, 6.5), rimMat);
    rim.rotation.copy(pad.rotation);
    rim.position.set(p.x, 0.041, p.z);
    scene.add(rim);
  }
  return { root, setBoard, update: (dt) => { padTex.offset.y -= dt * 1.4; } };
}
