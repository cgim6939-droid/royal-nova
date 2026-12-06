// 카지노 밖: 밤의 광장, 네온 간판이 달린 건물 정면, 전구 차양, 레드카펫, 야자수, 분수, 지나가는 차, 도시 야경.

import { CIRCUIT_GATE, CIRCUIT_ZONE } from '../../../shared/cars.ts';
import * as THREE from 'three';
import { softBox } from './soft.ts';
import { ENTRANCE, FACADE_DEPTH, FOUNTAINS, HALL, LAMPS, PALMS, ROPE, WORLD } from '../../../shared/world.ts';
import { asphaltTexture, glowTexture, marbleTexture, neonText, pavingTexture, windowsTexture } from './textures.ts';
import { glow, gold } from './interior.ts';
import { bakeStatic } from './bake.ts';
import { buildPlaza } from './plaza.ts';

export const CASINO_NAME = 'ROYAL NOVA';

function add<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, x = 0, y = 0, z = 0): T {
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

export interface Exterior {
  update(dt: number, t: number, people: THREE.Vector3[]): void;
}

const FACADE_H = 14;

export function buildExterior(scene: THREE.Scene): Exterior {
  const root = new THREE.Group();
  root.name = 'exterior';
  scene.add(root);
  const front = HALL.maxZ + FACADE_DEPTH; // 건물 바깥면
  const bx0 = HALL.minX - 2, bx1 = HALL.maxX + 2;

  sky(scene);

  // ── 땅: 광장 보도 + 도로 + 건너편 인도 ──
  const plazaD = WORLD.maxZ - front + 1.5;
  const plaza = new THREE.Mesh(new THREE.PlaneGeometry(WORLD.maxX - WORLD.minX + 12, plazaD), new THREE.MeshStandardMaterial({ map: pavingTexture((WORLD.maxX - WORLD.minX + 12) / 4, plazaD / 4), roughness: 0.5, metalness: 0.1 }));
  plaza.rotation.x = -Math.PI / 2;
  add(root, plaza, 0, 0.001, front + plazaD / 2);
  // 비에 젖은 듯 반짝이는 큰 땅 (도로 포함)
  // 맨 아래 땅: 위에 깔리는 광장·서킷 바닥이 항상 이기게 뒤로 민다 (겹쳐 깜빡임 방지)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ map: asphaltTexture(80, 80), roughness: 0.35, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 }));
  ground.rotation.x = -Math.PI / 2;
  add(root, ground, 0, -0.01, 0);
  // 차선
  for (let x = -120; x < 120; x += 6) add(root, flat(2.6, 0.18, glow('#f2d16b', 0.8)), x, 0.004, 43);
  // 연석과 철제 펜스
  add(root, new THREE.Mesh(softBox(240, 0.18, 0.4), new THREE.MeshStandardMaterial({ color: '#3a3a42', roughness: 0.8 })), 0, 0.09, WORLD.maxZ + 1.4);
  // 길가 펜스는 동쪽 서킷 끝까지
  for (let x = WORLD.minX; x <= CIRCUIT_ZONE.maxX; x += 2) {
    add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 8), blackMetal), x, 0.5, WORLD.maxZ + 0.6);
  }
  add(root, new THREE.Mesh(softBox(CIRCUIT_ZONE.maxX - WORLD.minX, 0.06, 0.06), gold), (CIRCUIT_ZONE.maxX + WORLD.minX) / 2, 1, WORLD.maxZ + 0.6);
  // 광장 양옆 화단 벽 (동쪽은 서킷 입구만큼 뚫림)
  const hedgeMat = new THREE.MeshStandardMaterial({ color: '#17361f', roughness: 0.9 });
  const hedge = (x: number, z0: number, z1: number) => add(root, new THREE.Mesh(softBox(1.2, 1.2, z1 - z0), hedgeMat), x, 0.6, (z0 + z1) / 2);
  hedge(WORLD.minX - 0.6, front - 0.5, WORLD.maxZ + 0.5);
  hedge(WORLD.maxX + 0.6, front - 0.5, WORLD.maxZ + 0.5);

  // ── 건물 몸체 ──
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#121018', roughness: 0.5, metalness: 0.4 });
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(HALL.maxZ - HALL.minZ + 2, FACADE_H), bodyMat);
    side.rotation.y = s * Math.PI / 2;
    side.userData.noShadow = true;
    add(root, side, s * (bx1 + 0.01), FACADE_H / 2, (HALL.minZ + HALL.maxZ) / 2);
  }
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(bx1 - bx0, HALL.maxZ - HALL.minZ + 2), bodyMat);
  roof.rotation.x = -Math.PI / 2;
  roof.userData.noShadow = true;
  add(root, roof, 0, FACADE_H, (HALL.minZ + HALL.maxZ) / 2);

  // ── 정면: 문 구멍이 뚫린 판 ──
  const shape = new THREE.Shape();
  shape.moveTo(bx0, 0); shape.lineTo(bx1, 0); shape.lineTo(bx1, FACADE_H); shape.lineTo(bx0, FACADE_H); shape.closePath();
  const hole = new THREE.Path();
  const dl = ENTRANCE.x - ENTRANCE.width / 2, dr = ENTRANCE.x + ENTRANCE.width / 2;
  hole.moveTo(dl, 0); hole.lineTo(dl, ENTRANCE.height); hole.lineTo(dr, ENTRANCE.height); hole.lineTo(dr, 0); hole.closePath();
  shape.holes.push(hole);
  const facadeGeo = new THREE.ExtrudeGeometry(shape, { depth: FACADE_DEPTH, bevelEnabled: false });
  const facadeMat = new THREE.MeshPhysicalMaterial({ map: marbleTexture(6, 2, '#16131c', 'rgba(210,190,150,', '#6b5428'), roughness: 0.25, metalness: 0.2, clearcoat: 0.6 });
  // UV를 월드 크기 기준으로
  const uv = facadeGeo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 8, uv.getY(i) / 8);
  const facade = new THREE.Mesh(facadeGeo, facadeMat);
  facade.userData.noShadow = true;
  add(root, facade, 0, 0, HALL.maxZ);

  // 세로 금색 핀 + 유리 커튼월 느낌의 빛 띠
  for (let x = bx0 + 2; x < bx1 - 1; x += 3.2) {
    if (Math.abs(x) < 6) continue;
    add(root, new THREE.Mesh(softBox(0.18, FACADE_H - 1, 0.25), gold), x, FACADE_H / 2 + 0.5, front + 0.12);
    add(root, new THREE.Mesh(softBox(0.04, FACADE_H - 2, 0.04), glow('#ffcf6e', 1.5)), x + 0.13, FACADE_H / 2 + 0.5, front + 0.2);
  }
  // 위아래 띠
  add(root, new THREE.Mesh(softBox(bx1 - bx0 + 0.6, 0.5, 0.6), gold), 0, FACADE_H - 0.25, front + 0.2);
  add(root, new THREE.Mesh(softBox(bx1 - bx0, 0.08, 0.08), glow('#d9a441', 1.4)), 0, FACADE_H - 0.6, front + 0.3);
  // 아래 띠는 정문을 비켜서 양쪽으로
  for (const [a, b] of [[bx0, dl - 0.3], [dr + 0.3, bx1]]) {
    add(root, new THREE.Mesh(softBox(b - a, 0.08, 0.08), glow('#e8c27a', 1.1)), (a + b) / 2, 0.3, front + 0.08);
  }

  // ── 큰 네온 간판 ──
  const title = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 4.4),
    new THREE.MeshBasicMaterial({ map: neonText(CASINO_NAME, '#ffc94a', { w: 2048, h: 400, font: '900 250px "Georgia", "Times New Roman", serif' }), transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(1.05, 1.0, 0.9) }),
  );
  add(root, title, 0, 10.6, front + 0.35);
  const sub = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 1.6),
    new THREE.MeshBasicMaterial({ map: neonText('★  C A S I N O  ★', '#f0d39a', { w: 1536, h: 200 }), transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(0.9, 0.85, 0.75) }),
  );
  add(root, sub, 0, 7.9, front + 0.35);

  // 전구가 쫓아가며 깜빡이는 테두리 (간판 주변 + 차양)
  const bulbs: { mesh: THREE.InstancedMesh; count: number }[] = [];
  const bulbRect = (cx: number, cy: number, z: number, w: number, h: number, step: number) => {
    const pts: THREE.Vector3[] = [];
    for (let x = -w / 2; x <= w / 2; x += step) pts.push(new THREE.Vector3(cx + x, cy + h / 2, z), new THREE.Vector3(cx + x, cy - h / 2, z));
    for (let y = -h / 2 + step; y < h / 2; y += step) pts.push(new THREE.Vector3(cx - w / 2, cy + y, z), new THREE.Vector3(cx + w / 2, cy + y, z));
    return pts;
  };
  const bulbLine = (pts: THREE.Vector3[], r = 0.07) => {
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(r, 8, 6), new THREE.MeshBasicMaterial({ toneMapped: false }), pts.length);
    const m = new THREE.Matrix4();
    pts.forEach((p, i) => {
      mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z));
      mesh.setColorAt(i, new THREE.Color(1.5, 1.15, 0.6));
    });
    root.add(mesh);
    bulbs.push({ mesh, count: pts.length });
  };
  bulbLine(bulbRect(0, 9.6, front + 0.4, 24, 6.8, 0.42));

  // ── 차양(마키): 정문 앞으로 튀어나온 지붕 ──
  const canopy = new THREE.Group();
  canopy.position.set(ENTRANCE.x, 4.3, front);
  root.add(canopy);
  const cw = 9, cd = 6;
  add(canopy, new THREE.Mesh(softBox(cw, 0.5, cd), new THREE.MeshPhysicalMaterial({ color: '#0d0b10', roughness: 0.3, metalness: 0.6, clearcoat: 1 })), 0, 0, cd / 2);
  add(canopy, new THREE.Mesh(softBox(cw + 0.1, 0.12, cd + 0.1), gold), 0, 0.3, cd / 2);
  add(canopy, new THREE.Mesh(softBox(cw + 0.1, 0.12, cd + 0.1), gold), 0, -0.3, cd / 2);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(cw - 0.4, cd - 0.4), glow('#ffe2b0', 0.85));
  under.rotation.x = Math.PI / 2;
  add(canopy, under, 0, -0.26, cd / 2);
  const ctext = new THREE.Mesh(
    new THREE.PlaneGeometry(cw - 0.6, 0.5),
    new THREE.MeshBasicMaterial({ map: neonText('WELCOME · 24 HOURS', '#ffffff', { w: 1536, h: 120 }), transparent: true, depthWrite: false, toneMapped: false, color: new THREE.Color(0.8, 0.72, 0.58) }),
  );
  add(canopy, ctext, 0, 0, cd + 0.06);
  // 차양 기둥
  for (const s of [-1, 1]) {
    add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 4.3, 16), gold), ENTRANCE.x + s * (cw / 2 - 0.3), 2.15, front + cd - 0.3);
  }
  // 차양 아래 전구 줄
  const cpts: THREE.Vector3[] = [];
  for (let x = -cw / 2 + 0.3; x <= cw / 2 - 0.3; x += 0.35) cpts.push(new THREE.Vector3(ENTRANCE.x + x, 4.0, front + cd + 0.02));
  for (let z = 0.4; z < cd; z += 0.35) for (const s of [-1, 1]) cpts.push(new THREE.Vector3(ENTRANCE.x + s * (cw / 2 + 0.02), 4.0, front + z));
  bulbLine(cpts, 0.06);

  // 문 앞 따뜻한 조명 (실제 빛)
  const doorLight = new THREE.PointLight('#ffc98a', 12, 12, 1.8);
  doorLight.position.set(ENTRANCE.x, 3.6, front + 3);
  root.add(doorLight);

  // ── 자동문 (사람이 다가오면 열림) ──
  const doorFrame = new THREE.Group();
  doorFrame.position.set(ENTRANCE.x, 0, front - FACADE_DEPTH / 2);
  root.add(doorFrame);
  const fw = ENTRANCE.width, fh = ENTRANCE.height;
  add(doorFrame, new THREE.Mesh(softBox(fw + 0.3, 0.2, FACADE_DEPTH + 0.1), gold), 0, fh + 0.1, 0);
  for (const s of [-1, 1]) add(doorFrame, new THREE.Mesh(softBox(0.15, fh, FACADE_DEPTH + 0.1), gold), s * (fw / 2 + 0.07), fh / 2, 0);
  const glassMat = new THREE.MeshPhysicalMaterial({ color: '#c9d8ff', roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false });
  const doors: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const door = new THREE.Group();
    const pane = new THREE.Mesh(softBox(fw / 2 - 0.04, fh - 0.06, 0.04), glassMat);
    pane.userData.noShadow = true;
    door.add(pane);
    const edge = new THREE.Mesh(softBox(0.04, fh - 0.06, 0.06), gold);
    edge.position.x = -s * (fw / 4 - 0.04);
    door.add(edge);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 8), gold);
    handle.position.set(-s * (fw / 4 - 0.15), 0, 0.08);
    door.add(handle);
    door.position.set(s * fw / 4, fh / 2, 0);
    door.userData.side = s;
    door.userData.dynamic = true;
    doorFrame.add(door);
    doors.push(door);
  }
  let doorOpen = 0;

  // ── 레드카펫 + 벨벳 로프 ──
  const carpetLen = ROPE.z1 - front + 1;
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(ROPE.x * 2 - 0.6, carpetLen), new THREE.MeshStandardMaterial({ color: '#7a0f1e', roughness: 0.95 }));
  carpet.rotation.x = -Math.PI / 2;
  add(root, carpet, 0, 0.012, front + carpetLen / 2);
  for (const s of [-1, 1]) add(root, flat(0.06, carpetLen, gold), s * (ROPE.x - 0.3), 0.014, front + carpetLen / 2);
  const ropeMat = new THREE.MeshPhysicalMaterial({ color: '#8a0f22', roughness: 0.5, sheen: 1, sheenColor: new THREE.Color('#ff5070') });
  for (const s of [-1, 1]) {
    const x = s * ROPE.x;
    const posts: number[] = [];
    for (let z = ROPE.z0; z <= ROPE.z1 + 0.01; z += (ROPE.z1 - ROPE.z0) / 5) posts.push(z);
    for (const z of posts) {
      add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.95, 10), gold), x, 0.475, z);
      add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.05, 20), gold), x, 0.025, z);
      add(root, new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), gold), x, 1.0, z);
    }
    for (let i = 0; i < posts.length - 1; i++) {
      const a = new THREE.Vector3(x, 0.9, posts[i]), b = new THREE.Vector3(x, 0.9, posts[i + 1]);
      const mid = a.clone().lerp(b, 0.5).setY(0.62);
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.025, 6), ropeMat));
    }
  }

  // ── 야자수 ──
  for (const [x, z] of PALMS) add(root, palm(), x, 0, z);
  // ── 분수 ──
  const waters: THREE.Mesh[] = [];
  for (const [x, z] of FOUNTAINS) waters.push(fountain(root, x, z));
  // ── 가로등 ──
  for (const [x, z] of LAMPS) add(root, lamp(), x, 0, z);
  // ── 탐조등 빛기둥 ──
  const beams: THREE.Mesh[] = [];
  const beamMat = new THREE.MeshBasicMaterial({ color: '#8fb8ff', transparent: true, opacity: 0.045, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  for (const s of [-1, 1]) {
    const g = new THREE.CylinderGeometry(1.6, 0.15, 90, 24, 1, true);
    g.translate(0, 45, 0);
    const beam = new THREE.Mesh(g, beamMat);
    beam.userData.noShadow = true;
    beam.userData.dynamic = true;
    add(root, beam, s * 20, FACADE_H, HALL.maxZ - 4);
    beams.push(beam);
  }

  // ── 도시 야경 ──
  skyline(root);
  // ── 옆 건물 (광장 서쪽. 동쪽은 노바 서킷) ──
  for (const s of [-1]) {
    const tex = windowsTexture(6, 16);
    tex.repeat.set(2, 2);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    const b = new THREE.Mesh(softBox(16, 30, 30), new THREE.MeshStandardMaterial({ color: '#0b0b12', emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 1.2, roughness: 0.6 }));
    b.userData.noShadow = true;
    add(root, b, s * (WORLD.maxX + 10), 15, 22);
  }

  // ── 차 ──
  const cars: { g: THREE.Group; speed: number; lane: number }[] = [];
  const carColors = ['#c8102e', '#f4f4f4', '#111111', '#d4af37', '#1d4ed8', '#5a5f6a'];
  for (let i = 0; i < 8; i++) {
    const lane = i % 2;
    const g = car(carColors[i % carColors.length]);
    g.position.set(-110 + i * 30, 0, lane ? 45.2 : 40.8);
    g.rotation.y = lane ? -Math.PI / 2 : Math.PI / 2;
    bakeStatic(g);
    g.userData.dynamic = true;
    root.add(g);
    cars.push({ g, speed: (lane ? -1 : 1) * (9 + Math.random() * 6), lane });
  }

  // ── 광장 소품 (벤치·화단·조형물·슈퍼카·전광판·분수 물방울) ──
  const plazaUpdate = buildPlaza(root);

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) {
      const m = (o as THREE.Mesh).material as THREE.Material;
      o.castShadow = !o.userData.noShadow && !(m as THREE.MeshBasicMaterial).isMeshBasicMaterial;
      o.receiveShadow = true;
    }
  });

  bakeStatic(root);

  const c = new THREE.Color();
  return {
    update(dt, t, people) {
      // 문: 누군가 1.8m 앞뒤 4m 안에 있으면 열림
      const near = people.some((p) => Math.abs(p.x - ENTRANCE.x) < 3.5 && Math.abs(p.z - front) < 4);
      doorOpen += ((near ? 1 : 0) - doorOpen) * (1 - Math.exp(-6 * dt));
      for (const d of doors) d.position.x = d.userData.side * (fw / 4 + doorOpen * (fw / 2 - 0.15));
      // 전구 쫓아가기
      for (const b of bulbs) {
        for (let i = 0; i < b.count; i++) {
          const on = (Math.floor(t * 6) + i) % 4 !== 0;
          c.setRGB(on ? 1.5 : 0.35, on ? 1.15 : 0.25, on ? 0.6 : 0.1);
          b.mesh.setColorAt(i, c);
        }
        b.mesh.instanceColor!.needsUpdate = true;
      }
      // 탐조등
      beams.forEach((beam, i) => {
        beam.rotation.z = Math.sin(t * 0.35 + i * 2) * 0.45;
        beam.rotation.x = -0.25 + Math.cos(t * 0.27 + i) * 0.2;
      });
      for (const w of waters) (w.material as THREE.MeshPhysicalMaterial).emissiveIntensity = 0.9 + Math.sin(t * 2 + w.position.x) * 0.15;
      plazaUpdate(dt, t);
      // 차
      for (const car of cars) {
        car.g.position.x += car.speed * dt;
        if (car.g.position.x > 120) car.g.position.x = -120;
        if (car.g.position.x < -120) car.g.position.x = 120;
      }
    },
  };
}

// ───────── 소품 ─────────

const blackMetal = new THREE.MeshStandardMaterial({ color: '#16161a', roughness: 0.35, metalness: 0.8 });

function flat(w: number, d: number, m: THREE.Material) {
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
  p.rotation.x = -Math.PI / 2;
  return p;
}

function sky(scene: THREE.Scene) {
  const geo = new THREE.SphereGeometry(300, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {},
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 vP;
      void main(){
        float h = clamp(vP.y, -0.1, 1.0);
        vec3 horizon = vec3(0.30, 0.10, 0.28);
        vec3 mid = vec3(0.05, 0.04, 0.14);
        vec3 top = vec3(0.005, 0.008, 0.03);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.18, h));
        c = mix(c, top, smoothstep(0.18, 0.7, h));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const s = new THREE.Mesh(geo, mat);
  s.userData.noShadow = true;
  s.renderOrder = -1;
  scene.add(s);
  // 별
  const n = 900;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.random() * 1.2;
    pos.set([Math.cos(th) * Math.sin(ph) * 280, Math.cos(ph) * 280 + 20, Math.sin(th) * Math.sin(ph) * 280], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: '#ffffff', size: 0.9, sizeAttenuation: true, transparent: true, opacity: 0.8, depthWrite: false })));
  // 달
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(2, 2, 2.2), depthWrite: false }));
  moon.scale.setScalar(30);
  moon.position.set(-90, 120, 220);
  scene.add(moon);
}

function skyline(root: THREE.Group) {
  const texes = [windowsTexture(5, 24), windowsTexture(7, 30), windowsTexture(4, 18)];
  const neon = ['#ff3f8f', '#47d7ff', '#ffc94a', '#9b6bff'];
  for (let i = 0; i < 46; i++) {
    const w = 8 + Math.random() * 14, h = 18 + Math.random() * 70, d = 8 + Math.random() * 12;
    const tex = texes[i % texes.length].clone();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(Math.round(w / 8), Math.round(h / 20));
    tex.needsUpdate = true;
    const b = new THREE.Mesh(softBox(w, h, d), new THREE.MeshStandardMaterial({ color: '#07070c', emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 1.4, roughness: 0.7 }));
    b.userData.noShadow = true;
    // 길 건너편 (앞) 과 양옆 뒤쪽
    const ring = i < 30;
    // 동쪽은 서킷 구역 너머로 밀어 둔다 (트랙·관중석 위로 솟지 않게)
    const x = ring ? -150 + i * 10.5 + Math.random() * 4 : i % 2 ? CIRCUIT_ZONE.maxX + 40 + Math.random() * 50 : -(70 + Math.random() * 60);
    const z = ring ? 62 + Math.random() * 50 : i % 2 ? CIRCUIT_ZONE.minZ + Math.random() * (CIRCUIT_ZONE.maxZ - CIRCUIT_ZONE.minZ) : -40 + Math.random() * 80;
    add(root, b, x, h / 2, z);
    if (Math.random() < 0.4) {
      const strip = new THREE.Mesh(softBox(w + 0.2, 0.3, d + 0.2), glow(neon[i % neon.length], 3));
      strip.userData.noShadow = true;
      add(root, strip, x, h + 0.15, z);
    }
  }
}

function palm(): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#6b4b2e', roughness: 0.9 });
  let y = 0, x = 0;
  for (let i = 0; i < 9; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.17 - i * 0.008, 0.22 - i * 0.008, 0.7, 10), trunkMat);
    x += 0.04;
    seg.position.set(x, y + 0.35, 0);
    seg.rotation.z = -0.06;
    g.add(seg);
    y += 0.66;
  }
  const leafMat = new THREE.MeshStandardMaterial({ color: '#1f6b34', roughness: 0.7, side: THREE.DoubleSide });
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 3.1, 1, 6), leafMat);
    const p = leaf.geometry.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const ly = p.getY(k) + 1.55;
      p.setZ(k, -Math.pow(ly / 3.1, 2) * 1.3);
      p.setX(k, p.getX(k) * (1 - ly / 3.4));
    }
    leaf.geometry.computeVertexNormals();
    leaf.geometry.translate(0, 1.55, 0);
    const holder = new THREE.Group();
    holder.position.set(x, y, 0);
    holder.rotation.y = a;
    leaf.rotation.x = -1.0;
    holder.add(leaf);
    g.add(holder);
  }
  // 나무 밑 업라이트
  const spot = new THREE.Mesh(new THREE.CircleGeometry(0.9, 24), new THREE.MeshBasicMaterial({ map: glowTexture(), color: '#ffcf8a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  spot.rotation.x = -Math.PI / 2;
  spot.position.y = 0.02;
  spot.userData.noShadow = true;
  g.add(spot);
  add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.75, 0.3, 24), new THREE.MeshStandardMaterial({ color: '#202026', roughness: 0.5 })), 0, 0.15, 0);
  return g;
}

function fountain(root: THREE.Group, x: number, z: number): THREE.Mesh {
  const stone = new THREE.MeshPhysicalMaterial({ color: '#d9d2c5', roughness: 0.35, clearcoat: 0.5 });
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.3, 0.6, 48), stone);
  add(root, basin, x, 0.3, z);
  const water = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 0.05, 48), new THREE.MeshPhysicalMaterial({ color: '#1a4a8a', roughness: 0.05, emissive: '#2a7fd0', emissiveIntensity: 0.9 }));
  water.userData.dynamic = true;
  add(root, water, x, 0.56, z);
  add(root, new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.04, 6, 64), gold), x, 0.6, z).rotation.x = Math.PI / 2;
  add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.35, 1.6, 16), stone), x, 1.1, z);
  add(root, new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.5, 0.25, 32), stone), x, 1.9, z);
  // 물줄기 (빛나는 반투명)
  const jet = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#9fd6ff', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  jet.rotation.x = Math.PI;
  jet.userData.noShadow = true;
  add(root, jet, x, 2.6, z);
  add(root, new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), glow('#bfe6ff', 3)), x, 3.3, z);
  return water;
}

function lamp(): THREE.Group {
  const g = new THREE.Group();
  add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 4.6, 12), blackMetal), 0, 2.3, 0);
  add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.3, 12), blackMetal), 0, 0.15, 0);
  add(g, new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.03, 6, 20, Math.PI), blackMetal), 0.3, 4.6, 0);
  for (const s of [-1, 1]) {
    add(g, new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), glow('#ffe1a8', 3.5)), s * 0.55, 4.5, 0);
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffcf86', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(2.4);
  halo.position.y = 4.5;
  g.add(halo);
  const pool = new THREE.Mesh(new THREE.CircleGeometry(3, 24), new THREE.MeshBasicMaterial({ map: glowTexture(), color: '#5a4020', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = 0.02;
  pool.userData.noShadow = true;
  g.add(pool);
  return g;
}

function car(color: string): THREE.Group {
  const g = new THREE.Group();
  const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#0a0d14', roughness: 0.05, metalness: 0.5 });
  const body = new THREE.Mesh(softBox(1.9, 0.55, 4.4), paint);
  body.position.y = 0.55;
  g.add(body);
  const cabin = new THREE.Mesh(softBox(1.7, 0.5, 2.2), glass);
  cabin.position.set(0, 1.05, 0.2);
  g.add(cabin);
  const roof = new THREE.Mesh(softBox(1.6, 0.06, 1.8), paint);
  roof.position.set(0, 1.32, 0.25);
  g.add(roof);
  const wheel = new THREE.CylinderGeometry(0.36, 0.36, 0.28, 16);
  wheel.rotateZ(Math.PI / 2);
  for (const [x, z] of [[-0.9, 1.4], [0.9, 1.4], [-0.9, -1.4], [0.9, -1.4]]) {
    const w = new THREE.Mesh(wheel, blackMetal);
    w.position.set(x, 0.36, z);
    g.add(w);
  }
  // 앞이 -z
  for (const s of [-1, 1]) {
    add(g, new THREE.Mesh(softBox(0.4, 0.12, 0.05), glow('#fff6e0', 4)), s * 0.65, 0.65, -2.21);
    add(g, new THREE.Mesh(softBox(0.45, 0.1, 0.05), glow('#ff2030', 3)), s * 0.65, 0.68, 2.21);
  }
  const beam = new THREE.Mesh(new THREE.ConeGeometry(1.4, 8, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#fff0c8', transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false }));
  beam.rotation.x = Math.PI / 2;
  beam.position.set(0, 0.6, -6.2);
  beam.userData.noShadow = true;
  g.add(beam);
  return g;
}
