// 카지노 실내: 흑대리석 바닥, 금장, 원목 패널, 샹들리에, 바, 라운지, 딜러.

import * as THREE from 'three';
import { softBox } from './soft.ts';
import {
  BAR, DEALER_GAMES, ENTRANCE, HALL, LOUNGE, SALON, TABLES, ZONES, dealerSpot, type GameId, type TableSpot,
} from '../../../shared/world.ts';
import { TABLE_TOP_Y } from '../../../shared/dice.ts';
import { randomAppearance } from '../../../shared/look.ts';
import { carpetTexture, glowTexture, marbleTexture, neonText, panelTexture } from './textures.ts';
import { Figure } from './figure.ts';
import { bakeStatic } from './bake.ts';

const bottleMats = new Map<string, THREE.Material>();
const bottleMat = (c: string) => {
  let m = bottleMats.get(c);
  if (!m) bottleMats.set(c, (m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.05, clearcoat: 1, emissive: c, emissiveIntensity: 0.35, transparent: true, opacity: 0.85 })));
  return m;
};

export const gold = new THREE.MeshStandardMaterial({ color: '#d4af37', roughness: 0.22, metalness: 1 });
const blackGloss = new THREE.MeshStandardMaterial({ color: '#0b0b0e', roughness: 0.12, metalness: 0.3 });

/** 빛나는 재질 (블룸 효과로 번짐) */
export function glow(color: string, intensity = 3) {
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity) });
  m.toneMapped = false;
  return m;
}

function add<T extends THREE.Object3D>(parent: THREE.Object3D, o: T, x = 0, y = 0, z = 0): T {
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

export interface Interior {
  root: THREE.Group;
  /** 딜러·바텐더 (안 보일 때는 애니메이션도 쉰다) */
  people: THREE.Object3D[];
  /** 테이블별 딜러 (말풍선·몸짓) */
  dealers: Map<GameId, Figure>;
  update(dt: number, t: number): void;
}

export function buildInterior(scene: THREE.Scene): Interior {
  const root = new THREE.Group();
  root.name = 'interior';
  scene.add(root);
  const { minX, maxX, minZ, maxZ, height } = HALL;
  const w = maxX - minX, d = maxZ - minZ;
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;

  // ── 바닥: 반짝이는 흑대리석 ──
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    // 위에서 비추는 방향광이 바닥에 비쳐 하얀 얼룩(블룸)처럼 보이지 않게, 반사는 은은하고 넓게
    new THREE.MeshPhysicalMaterial({ map: marbleTexture(w / 4, d / 4), roughness: 0.24, metalness: 0.05, specularIntensity: 0.45, clearcoat: 0.45, clearcoatRoughness: 0.26 }),
  );
  floor.rotation.x = -Math.PI / 2;
  add(root, floor, cx, 0, cz);

  // ── 카펫 통로 ──
  const carpet = (cw: number, cd: number, x: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(cw, cd), new THREE.MeshStandardMaterial({ map: carpetTexture(cw / 1.6, cd / 1.6), roughness: 1 }));
    m.rotation.x = -Math.PI / 2;
    add(root, m, x, 0.006, z);
    // 금색 테두리
    for (const s of [-1, 1]) {
      const edge = new THREE.Mesh(softBox(cw > cd ? cw : 0.06, 0.012, cw > cd ? 0.06 : cd), gold);
      add(root, edge, x + (cw > cd ? 0 : s * cw / 2), 0.006, z + (cw > cd ? s * cd / 2 : 0));
    }
  };
  carpet(4, maxZ - SALON.wallZ - 1, 0, (maxZ + SALON.wallZ) / 2 + 0.5);
  carpet(w - 4, 2.4, cx, -5);
  carpet(w - 4, 2.4, cx, 5);
  // 살롱: 가운데 넓은 러그
  carpet(30, 6.4, 0, SALON.z);

  // ── 벽: 원목 패널 + 금 몰딩 + 간접조명 ──
  const wallMat = new THREE.MeshStandardMaterial({ map: panelTexture(1, 1), roughness: 0.55, metalness: 0.05 });
  const upperMat = new THREE.MeshStandardMaterial({ color: '#141018', roughness: 0.8 });
  const wallSides: [number, number, number, number][] = [
    [w, cx, minZ, 0],
    [d, minX, cz, Math.PI / 2],
    [d, maxX, cz, -Math.PI / 2],
  ];
  const panelH = 3.6;
  const wainscot = (len: number, x: number, z: number, ry: number) => {
    const tex = wallMat.clone();
    tex.map = panelTexture(len / 2.4, 1);
    const lower = new THREE.Mesh(new THREE.PlaneGeometry(len, panelH), tex);
    lower.position.set(x, panelH / 2, z);
    lower.rotation.y = ry;
    lower.userData.noShadow = true;
    root.add(lower);
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(len, height - panelH), upperMat);
    upper.position.set(x, panelH + (height - panelH) / 2, z);
    upper.rotation.y = ry;
    upper.userData.noShadow = true;
    root.add(upper);
    for (const [y, h] of [[panelH, 0.08], [0.12, 0.24], [height - 0.3, 0.06]] as const) {
      const trim = new THREE.Mesh(softBox(len, h, 0.05), gold);
      trim.position.set(x, y, z);
      trim.rotation.y = ry;
      trim.translateZ(0.025);
      trim.userData.noShadow = true;
      root.add(trim);
    }
    // 천장 바로 아래 간접조명 띠
    const cove = new THREE.Mesh(softBox(len, 0.05, 0.05), glow('#ffb75e', 1.7));
    cove.position.set(x, height - 0.45, z);
    cove.rotation.y = ry;
    cove.translateZ(0.06);
    root.add(cove);
  };
  for (const [len, x, z, ry] of wallSides) wainscot(len, x, z, ry);
  // 앞벽 (정문 구멍)
  const doorL = ENTRANCE.x - ENTRANCE.width / 2, doorR = ENTRANCE.x + ENTRANCE.width / 2;
  wainscot(doorL - minX, (minX + doorL) / 2, maxZ, Math.PI);
  wainscot(maxX - doorR, (maxX + doorR) / 2, maxZ, Math.PI);
  const over = new THREE.Mesh(new THREE.PlaneGeometry(ENTRANCE.width, height - ENTRANCE.height), upperMat);
  over.rotation.y = Math.PI;
  over.userData.noShadow = true;
  add(root, over, ENTRANCE.x, ENTRANCE.height + (height - ENTRANCE.height) / 2, maxZ);

  // ── VIP 살롱 칸막이: 양쪽 면 모두 원목 패널, 가운데는 황동 아치 ──
  const archH = 3.8;
  const dl = -SALON.doorW / 2, dr = SALON.doorW / 2;
  for (const [ry, off] of [[0, 0.26], [Math.PI, -0.26]] as const) {
    wainscot(dl - minX, (minX + dl) / 2, SALON.wallZ + off, ry);
    wainscot(maxX - dr, (maxX + dr) / 2, SALON.wallZ + off, ry);
    const lintel = new THREE.Mesh(new THREE.PlaneGeometry(SALON.doorW, height - archH), upperMat);
    lintel.rotation.y = ry;
    lintel.userData.noShadow = true;
    add(root, lintel, 0, archH + (height - archH) / 2, SALON.wallZ + off);
  }
  // 아치 틀: 기둥 두 개 + 반원 + 이맛돌
  const brass = new THREE.MeshStandardMaterial({ color: '#b8933a', roughness: 0.28, metalness: 1 });
  for (const sx of [dl, dr]) {
    add(root, new THREE.Mesh(softBox(0.34, archH, 0.6), new THREE.MeshPhysicalMaterial({ map: marbleTexture(0.5, 2), roughness: 0.15, clearcoat: 1 })), sx, archH / 2, SALON.wallZ);
    add(root, new THREE.Mesh(softBox(0.42, 0.12, 0.66), brass), sx, archH, SALON.wallZ);
    add(root, new THREE.Mesh(softBox(0.42, 0.2, 0.66), brass), sx, 0.1, SALON.wallZ);
  }
  const arch = new THREE.Mesh(new THREE.TorusGeometry(SALON.doorW / 2, 0.07, 10, 48, Math.PI), brass);
  arch.scale.y = 0.28;
  add(root, arch, 0, archH, SALON.wallZ);
  // 아치 위 각인 명판 (빛나지 않는 황동)
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.5), new THREE.MeshStandardMaterial({ map: engraved('VIP SALON'), roughness: 0.35, metalness: 0.9 }));
  plaque.userData.noShadow = true;
  add(root, plaque, 0, archH + 0.85, SALON.wallZ + 0.27);
  // 아치 양옆 벨벳 커튼 (살롱 쪽으로 묶어 둔)
  const drape = new THREE.MeshPhysicalMaterial({ color: '#4a0f1c', roughness: 0.75, sheen: 1, sheenColor: new THREE.Color('#c25a6e'), sheenRoughness: 0.5 });
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, archH - 0.1, 16, 1, false), drape);
    c.scale.z = 0.45;
    add(root, c, s * (SALON.doorW / 2 - 0.45), (archH - 0.1) / 2, SALON.wallZ - 0.45);
    add(root, new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, 20), brass), s * (SALON.doorW / 2 - 0.45), 1.2, SALON.wallZ - 0.45).rotation.x = Math.PI / 2;
  }

  // 벽 장식: 금빛 액자 같은 네온 패널
  const wallSigns: [string, string, number, number, number][] = [
    ['♠ ♥ ♣ ♦', '#ffcf6e', cx, minZ + 0.06, 0],
    ['JACKPOT', '#ff3f6c', minX + 0.06, -5, Math.PI / 2],
    ['HIGH ROLLER', '#47d7ff', maxX - 0.06, -5, -Math.PI / 2],
  ];
  // 레벨 구역 간판: 줄마다 위에 걸려 입구 쪽을 본다
  for (const zone of ZONES) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.1), new THREE.MeshBasicMaterial({ map: neonText(`${zone.name} · ${zone.levels}`, zone.color, { h: 188 }), transparent: true, toneMapped: false, depthWrite: false }));
    m.userData.noShadow = true;
    // 줄 가운데 위. VIP 는 살롱 안쪽, 아치 너머로 보이게
    add(root, m, 0, 5.6, zone.name === 'VIP' ? zone.z + 3 : zone.z + 1.6);
  }
  for (const [text, color, x, z, ry] of wallSigns) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.75), new THREE.MeshBasicMaterial({ map: neonText(text, color), transparent: true, toneMapped: false, depthWrite: false, color: new THREE.Color(1.15, 1.15, 1.15) }));
    m.rotation.y = ry;
    m.userData.noShadow = true;
    add(root, m, x, 5.2, z);
  }

  // ── 천장: 어두운 격자 + 조명 ──
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color: '#0d0b10', roughness: 0.9 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.userData.noShadow = true;
  add(root, ceil, cx, height, cz);
  const beamMat = new THREE.MeshStandardMaterial({ color: '#1a1520', roughness: 0.6 });
  for (let x = minX + 4; x < maxX; x += 4) {
    const b = new THREE.Mesh(softBox(0.25, 0.3, d), beamMat);
    b.userData.noShadow = true;
    add(root, b, x, height - 0.15, cz);
  }
  for (let z = minZ + 4; z < maxZ; z += 4) {
    const b = new THREE.Mesh(softBox(w, 0.3, 0.25), beamMat);
    b.userData.noShadow = true;
    add(root, b, cx, height - 0.15, z);
  }
  // 테이블 위 원형 조명 (금테 + 빛)
  const discGeo = new THREE.CylinderGeometry(1.1, 1.1, 0.06, 40);
  const discMat = glow('#fff2d8', 1.05);
  const ringGeo = new THREE.TorusGeometry(1.15, 0.05, 8, 48);
  for (const spot of TABLES) {
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.userData.noShadow = true;
    add(root, disc, spot.x, height - 0.32, spot.z);
    const ring = new THREE.Mesh(ringGeo, gold);
    ring.rotation.x = Math.PI / 2;
    ring.userData.noShadow = true;
    add(root, ring, spot.x, height - 0.32, spot.z);
  }

  // ── 기둥: 검은 대리석 + 금 링 + 바닥 업라이트 ──
  const pillarMat = new THREE.MeshPhysicalMaterial({ map: marbleTexture(1, 3), roughness: 0.15, clearcoat: 1 });
  const pillarGeo = new THREE.CylinderGeometry(0.4, 0.4, height, 32);
  const ringG = new THREE.TorusGeometry(0.42, 0.04, 8, 32);
  const baseG = new THREE.CylinderGeometry(0.55, 0.6, 0.35, 32);
  const upGlow = glow('#ffc76b', 2);
  for (const x of [-20, -12, -4, 4, 12, 20]) {
    for (const z of [-5, 5]) {
      add(root, new THREE.Mesh(pillarGeo, pillarMat), x, height / 2, z);
      add(root, new THREE.Mesh(baseG, gold), x, 0.175, z);
      add(root, new THREE.Mesh(baseG, gold), x, height - 0.175, z).rotation.x = Math.PI;
      for (const y of [1.2, 3.4]) add(root, new THREE.Mesh(ringG, gold), x, y, z).rotation.x = Math.PI / 2;
      const up = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.02, 6, 32), upGlow);
      up.rotation.x = Math.PI / 2;
      add(root, up, x, 0.36, z);
    }
  }

  // ── 샹들리에 ──
  const chandeliers: THREE.Group[] = [];
  for (const [x, z, s] of [[0, 12, 1.15], [-8, -5, 1], [8, -5, 1], [0, -5, 1.15], [-8, 5, 1], [8, 5, 1], [-16, 5, 0.9], [16, 5, 0.9], [-16, -5, 0.9], [16, -5, 0.9], [-6, SALON.z, 0.85], [6, SALON.z, 0.85]] as const) {
    const c = chandelier(s);
    add(root, c, x, height, z);
    chandeliers.push(c);
  }

  // ── 입구 홀: 금색 로고 바닥 ──
  const logo = new THREE.Mesh(new THREE.CircleGeometry(1.8, 64), new THREE.MeshPhysicalMaterial({ color: '#d4af37', metalness: 1, roughness: 0.25, clearcoat: 1 }));
  logo.rotation.x = -Math.PI / 2;
  add(root, logo, 0, 0.012, 14.5);
  const star = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.55, 8), blackGloss);
  star.rotation.x = -Math.PI / 2;
  add(root, star, 0, 0.014, 14.5);

  buildBar(root);
  buildLounge(root, LOUNGE.x, LOUNGE.z, '#3a1450', '#b07ad8', 0);
  // 살롱 양쪽 벽의 소파 자리 (와인색 · 짙은 초록)
  buildLounge(root, 22.2, SALON.z, '#4a0f1c', '#c25a6e', 0);
  buildLounge(root, -22.2, SALON.z, '#123326', '#5fae8a', Math.PI);
  for (const [x, z] of [[-22.8, -14.6], [22.8, -14.6], [-22.8, 16.6], [22.8, 16.6], [-4.5, 16.8], [4.5, 16.8], [-22.8, minZ + 1.2], [22.8, minZ + 1.2], [-4, SALON.wallZ - 1], [4, SALON.wallZ - 1]]) add(root, plant(), x, 0, z);
  buildSalonWall(root);

  // ── 딜러 + 칩 더미 ──
  const people: Figure[] = [];
  const dealers = new Map<GameId, Figure>();
  for (const spot of TABLES) {
    if (!DEALER_GAMES.includes(spot.game)) continue;
    const p = dealerSpot(spot);
    const fig = new Figure({ appearance: randomAppearance(), equipped: { outfit: spot.game === 'sicbo' || spot.game === 'holdem' ? 'tux' : 'suit' } }, 0.5);
    fig.root.position.set(p.x, 0, p.z);
    fig.root.rotation.y = p.rotY;
    fig.root.userData.dynamic = true;
    fig.root.traverse((o) => (o.userData.noShadow = true)); // 딜러는 테이블 뒤라 그림자가 거의 안 보임 → 그림자 계산 생략
    root.add(fig.root);
    people.push(fig);
    dealers.set(spot.game, fig);
    if (spot.game !== 'sicbo') chipStacks(root, spot);
  }
  flushChips(root);
  // 바텐더
  const bartender = new Figure({ appearance: randomAppearance(), equipped: { outfit: 'suit', neck: 'chain' } }, 0.5);
  bartender.root.position.set(-23.2, 0, 0);
  bartender.root.rotation.y = -Math.PI / 2;
  bartender.root.userData.dynamic = true;
  bartender.root.traverse((o) => (o.userData.noShadow = true));
  root.add(bartender.root);
  people.push(bartender);

  const ambience = buildAmbience(root);

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = (o as THREE.Mesh).material as THREE.Material;
      o.castShadow = !o.userData.noShadow && !(m as THREE.MeshBasicMaterial).isMeshBasicMaterial;
      o.receiveShadow = true;
    }
  });

  bakeStatic(root);

  let emoteTimer = 3;
  return {
    root,
    people: people.map((f) => f.root),
    dealers,
    update(dt, t) {
      ambience(dt, t);
      for (const f of people) if (f.root.visible && root.visible) f.update(dt, 0);
      // 가끔 딜러가 박수/손 흔들기
      emoteTimer -= dt;
      if (emoteTimer <= 0) {
        emoteTimer = 4 + Math.random() * 6;
        people[Math.floor(Math.random() * people.length)].playEmote(Math.random() < 0.5 ? 'wave' : 'clap');
      }
      void t;
    },
  };
}

// ───────── 분위기: 테이블 위 빛줄기 + 떠다니는 금빛 먼지 ─────────

function buildAmbience(root: THREE.Group): (dt: number, t: number) => void {
  const top = HALL.height - 0.2;
  // 빛줄기: 위는 밝고 아래로 갈수록 사라지는 원뿔 (정점 색 + 더하기 합성)
  const cones: THREE.Mesh[] = [];
  for (const spot of TABLES) {
    const bottomR = Math.min(2.2, Math.max(spot.w, spot.d) * 0.55);
    const h = top - 0.9;
    const geo = new THREE.CylinderGeometry(0.22, bottomR, h, 28, 6, true);
    geo.translate(0, -h / 2, 0);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const c = new THREE.Color(spot.game === 'crash' || spot.game === 'horse' ? '#9fd8ff' : '#ffd9a0');
    for (let i = 0; i < pos.count; i++) {
      // 위(0)일수록 밝게. 맨 아래에서 반올림 오차로 음수가 되면 pow가 NaN → 블룸이 화면 전체를 까맣게 만든다
      const k = Math.pow(Math.max(0, 1 + pos.getY(i) / h), 1.6) * 0.08 + 0.008;
      cols.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const cone = new THREE.Mesh(geo, mat);
    cone.position.set(spot.x, top, spot.z);
    cone.userData.noShadow = true;
    cone.userData.dynamic = true; // 합치지 않기 (투명)
    cone.renderOrder = 2;
    root.add(cone);
    cones.push(cone);
  }

  // 금빛 먼지: 천천히 떠오르며 살랑살랑
  const N = 420;
  const base = new Float32Array(N * 3);
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    base[i * 3] = HALL.minX + 1 + Math.random() * (HALL.maxX - HALL.minX - 2);
    base[i * 3 + 1] = Math.random() * top;
    base[i * 3 + 2] = HALL.minZ + 1 + Math.random() * (HALL.maxZ - HALL.minZ - 2);
    seed[i] = Math.random() * 100;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(
    g,
    new THREE.PointsMaterial({ color: new THREE.Color('#ffd98a').multiplyScalar(1.0), size: 0.045, map: glowTexture(), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  );
  dust.frustumCulled = false;
  dust.userData.dynamic = true;
  root.add(dust);

  let acc = 0;
  return (dt, t) => {
    // 30fps로만 갱신해도 충분 (느린 움직임)
    acc += dt;
    if (acc < 1 / 30) return;
    acc = 0;
    for (let i = 0; i < N; i++) {
      const s = seed[i];
      let y = (base[i * 3 + 1] + t * (0.08 + (s % 1) * 0.1)) % top;
      if (y < 0) y += top;
      pos[i * 3] = base[i * 3] + Math.sin(t * 0.3 + s) * 0.5;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = base[i * 3 + 2] + Math.cos(t * 0.25 + s * 1.3) * 0.5;
    }
    g.attributes.position.needsUpdate = true;
    // 빛줄기가 아주 살짝 숨 쉬듯
    for (let i = 0; i < cones.length; i++) cones[i].scale.setScalar(1 + Math.sin(t * 0.7 + i) * 0.03);
  };
}

// ───────── 소품 ─────────

function chandelier(s: number): THREE.Group {
  const g = new THREE.Group();
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.2, 6), gold);
  chain.position.y = -0.6;
  g.add(chain);
  const crystalGeo = new THREE.OctahedronGeometry(0.035);
  const crystalMat = new THREE.MeshPhysicalMaterial({ color: '#e8dcc0', roughness: 0.1, metalness: 0.6, emissive: '#ffcf86', emissiveIntensity: 0.12, transparent: true, opacity: 0.8 });
  const tiers = [[0.9, -1.35, 22], [0.62, -1.7, 16], [0.36, -2.0, 10]] as const;
  let total = 0;
  for (const [, , n] of tiers) total += n * 3;
  const crystals = new THREE.InstancedMesh(crystalGeo, crystalMat, total);
  const m = new THREE.Matrix4();
  let k = 0;
  for (const [r, y, n] of tiers) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * s, 0.025 * s, 8, 48), gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y * s;
    g.add(ring);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (let j = 0; j < 3; j++) {
        m.makeScale(1, 1.8 - j * 0.3, 1).setPosition(Math.cos(a) * r * s, (y - 0.1 - j * 0.11) * s, Math.sin(a) * r * s);
        crystals.setMatrixAt(k++, m);
      }
    }
    // 촛불 모양 전구
    for (let i = 0; i < n / 2; i++) {
      const a = (i / (n / 2)) * Math.PI * 2;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.035 * s, 8, 6), glow('#ffd28a', 2.4));
      bulb.position.set(Math.cos(a) * r * s, (y + 0.07) * s, Math.sin(a) * r * s);
      g.add(bulb);
    }
  }
  crystals.scale.setScalar(s > 1 ? 1.1 : 1);
  g.add(crystals);
  const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffcf86', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  core.scale.setScalar(2.4 * s);
  core.material.opacity = 0.55;
  core.position.y = -1.6 * s;
  g.add(core);
  g.traverse((o) => (o.userData.noShadow = true));
  return g;
}

function buildBar(root: THREE.Group) {
  const g = new THREE.Group();
  g.position.set(BAR.x, 0, BAR.z);
  root.add(g);
  const wood = new THREE.MeshPhysicalMaterial({ color: '#3a1f12', roughness: 0.35, clearcoat: 1 });
  const top = new THREE.MeshPhysicalMaterial({ map: marbleTexture(1, 4, '#e9e4dc', 'rgba(90,80,70,', '#d9d2c5'), roughness: 0.1, clearcoat: 1 });
  add(g, new THREE.Mesh(softBox(BAR.w, 1.05, BAR.d), wood), 0, 0.525, 0);
  add(g, new THREE.Mesh(softBox(BAR.w + 0.2, 0.06, BAR.d + 0.1), top), 0.05, 1.08, 0);
  add(g, new THREE.Mesh(softBox(0.03, 0.05, BAR.d), glow('#ffb75e', 3)), BAR.w / 2 + 0.03, 0.15, 0);
  add(g, new THREE.Mesh(softBox(0.04, 0.04, BAR.d), gold), BAR.w / 2 + 0.1, 0.35, 0); // 발 받침
  // 뒷장: 거울 + 선반 + 병
  const back = new THREE.Group();
  back.position.x = HALL.minX - BAR.x + 0.25;
  g.add(back);
  add(back, new THREE.Mesh(softBox(0.1, 3, 8), new THREE.MeshStandardMaterial({ color: '#2a2a35', roughness: 0.02, metalness: 1 })), -0.15, 2.2, 0);
  const bottleGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.3, 10);
  const neckGeo = new THREE.CylinderGeometry(0.015, 0.03, 0.12, 8);
  const colors = ['#2f8a4e', '#8a2f2f', '#c98b2e', '#e6e6e6', '#3a5fb8', '#6b3a1a'];
  for (const y of [1.2, 1.85, 2.5]) {
    add(back, new THREE.Mesh(softBox(0.35, 0.04, 7.6), new THREE.MeshPhysicalMaterial({ color: '#dfe8ef', roughness: 0.05, transparent: true, opacity: 0.35, depthWrite: false })), 0.05, y, 0);
    add(back, new THREE.Mesh(softBox(0.02, 0.02, 7.6), glow('#ffcf8a', 2.5)), 0.2, y - 0.03, 0);
    for (let i = 0; i < 18; i++) {
      const c = colors[(i * 7 + Math.floor(y * 3)) % colors.length];
      const mt = bottleMat(c);
      const z = -3.5 + i * 0.41;
      add(back, new THREE.Mesh(bottleGeo, mt), 0.05, y + 0.17, z);
      add(back, new THREE.Mesh(neckGeo, mt), 0.05, y + 0.38, z);
    }
  }
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.9), new THREE.MeshBasicMaterial({ map: neonText('BAR', '#ff4fa3', { w: 512, h: 160 }), transparent: true, toneMapped: false, depthWrite: false, color: new THREE.Color(2, 2, 2) }));
  sign.rotation.y = Math.PI / 2;
  add(back, sign, 0, 3.6, 0);
  // 바 의자
  for (let i = 0; i < 6; i++) {
    const stool = new THREE.Group();
    add(stool, new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, 0.08, 20), new THREE.MeshPhysicalMaterial({ color: '#5a0f1c', roughness: 0.4, clearcoat: 0.8 })), 0, 0.78, 0);
    add(stool, new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.74, 8), gold), 0, 0.38, 0);
    add(stool, new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 20), gold), 0, 0.015, 0);
    add(stool, new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 6, 20), gold), 0, 0.3, 0).rotation.x = Math.PI / 2;
    add(g, stool, BAR.w / 2 + 0.55, 0, -2.9 + i * 1.16);
  }
}

/** 벽에 붙은 소파 + 유리 테이블 + 램프. ry=0 이면 오른쪽 벽(안쪽 -x를 봄), PI 면 왼쪽 벽 */
function buildLounge(root: THREE.Group, x: number, z: number, color: string, sheen: string, ry: number) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  root.add(g);
  const velvet = new THREE.MeshPhysicalMaterial({ color, roughness: 0.7, sheen: 1, sheenColor: new THREE.Color(sheen), sheenRoughness: 0.4 });
  // 소파 (벽에 붙음, 안쪽 -x 를 봄)
  const sofa = new THREE.Group();
  add(sofa, new THREE.Mesh(softBox(0.95, 0.42, 4.2), velvet), 0, 0.3, 0);
  add(sofa, new THREE.Mesh(softBox(0.3, 0.85, 4.2), velvet), 0.35, 0.65, 0);
  for (const s of [-1, 1]) add(sofa, new THREE.Mesh(softBox(0.95, 0.62, 0.25), velvet), 0, 0.4, s * 2.0);
  for (let i = 0; i < 3; i++) add(sofa, new THREE.Mesh(softBox(0.6, 0.12, 1.25), velvet), -0.05, 0.57, -1.3 + i * 1.3);
  for (const s of [-1, 1]) add(sofa, new THREE.Mesh(softBox(0.96, 0.05, 0.04), gold), 0, 0.1, s * 2.12);
  add(g, sofa, 1.2, 0, 0);
  // 테이블
  add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.05, 40), new THREE.MeshPhysicalMaterial({ color: '#cfe0ea', roughness: 0.03, transparent: true, opacity: 0.35, clearcoat: 1 })), -0.6, 0.45, 0);
  add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.25, 0.42, 16), gold), -0.6, 0.21, 0);
  // 샴페인 버킷
  add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.22, 16), gold), -0.6, 0.58, 0.2);
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.32, 10), new THREE.MeshPhysicalMaterial({ color: '#0f3a1f', roughness: 0.1, clearcoat: 1 }));
  bottle.rotation.z = 0.3;
  add(g, bottle, -0.62, 0.72, 0.2);
  for (const z of [-0.25, -0.4]) add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.01, 0.16, 10), new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0, transparent: true, opacity: 0.4 })), -0.5, 0.56, z);
  // 플로어 램프
  for (const s of [-1, 1]) {
    add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.7, 8), gold), 1.2, 0.85, s * 2.7);
    add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.3, 20, 1, true), glow('#ffd9a0', 1.6)), 1.2, 1.75, s * 2.7);
  }
}

function plant(): THREE.Group {
  const g = new THREE.Group();
  add(g, new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.26, 0.7, 24), new THREE.MeshPhysicalMaterial({ color: '#0b0b0e', roughness: 0.2, clearcoat: 1 })), 0, 0.35, 0);
  add(g, new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.02, 6, 24), gold), 0, 0.7, 0).rotation.x = Math.PI / 2;
  const leaf = new THREE.MeshStandardMaterial({ color: '#1f5a2e', roughness: 0.6, side: THREE.DoubleSide });
  const leafGeo = new THREE.SphereGeometry(0.22, 8, 6);
  leafGeo.scale(0.35, 1.6, 0.08);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const l = add(g, new THREE.Mesh(leafGeo, leaf), Math.cos(a) * 0.12, 1.0 + (i % 3) * 0.12, Math.sin(a) * 0.12);
    l.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7);
  }
  return g;
}

const chipColors = ['#c8102e', '#1d4ed8', '#0f7a3a', '#111111', '#7c3aed', '#f4f4f4'];
const chipGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.008, 18);
const chipMat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.35, clearcoat: 0.8 });
/** 모든 테이블의 칩 더미를 InstancedMesh 하나로 (색은 칩마다) — 테이블마다 6번 그리던 걸 한 번에 */
const chipPile: { m: THREE.Matrix4; c: THREE.Color }[] = [];

/** 딜러 앞에 칩 더미 (칩 트레이) */
function chipStacks(root: THREE.Group, spot: TableSpot) {
  const p = dealerSpot(spot);
  const dirX = Math.sin(spot.rotY), dirZ = Math.cos(spot.rotY);
  const sideX = Math.cos(spot.rotY), sideZ = -Math.sin(spot.rotY);
  for (let i = 0; i < 6; i++) {
    const n = 4 + Math.floor(Math.random() * 10);
    const off = (i - 2.5) * 0.06;
    const bx = p.x + dirX * 0.7 + sideX * off, bz = p.z + dirZ * 0.7 + sideZ * off;
    const c = new THREE.Color(chipColors[i % chipColors.length]);
    for (let k = 0; k < n; k++) {
      chipPile.push({ m: new THREE.Matrix4().makeTranslation(bx + (Math.random() - 0.5) * 0.002, TABLE_TOP_Y + 0.006 + k * 0.0085, bz + (Math.random() - 0.5) * 0.002), c });
    }
  }
  void root;
}
function flushChips(root: THREE.Group) {
  if (!chipPile.length) return;
  const mesh = new THREE.InstancedMesh(chipGeo, chipMat, chipPile.length);
  chipPile.forEach((p, i) => {
    mesh.setMatrixAt(i, p.m);
    mesh.setColorAt(i, p.c);
  });
  mesh.computeBoundingSphere();
  root.add(mesh);
  chipPile.length = 0;
}

/** 살롱 뒷벽: 금박 액자 속 그림 세 점 + 액자 위 작은 그림등 (은은하게) */
function buildSalonWall(root: THREE.Group) {
  const z = HALL.minZ + 0.04;
  const frame = new THREE.MeshStandardMaterial({ color: '#b8933a', roughness: 0.3, metalness: 1 });
  const arts = [paintingTexture(0), paintingTexture(1), paintingTexture(2)];
  for (const [i, x] of [-14, 14, -21].entries()) {
    const w = i === 2 ? 1.6 : 2.4, hgt = i === 2 ? 2 : 1.6;
    add(root, new THREE.Mesh(softBox(w + 0.2, hgt + 0.2, 0.06), frame), x, 3.2, z);
    const pic = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), new THREE.MeshStandardMaterial({ map: arts[i], roughness: 0.8 }));
    pic.userData.noShadow = true;
    add(root, pic, x, 3.2, z + 0.035);
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, w * 0.6, 12), frame);
    lamp.rotation.z = Math.PI / 2;
    add(root, lamp, x, 3.2 + hgt / 2 + 0.22, z + 0.18);
    const lit = new THREE.Mesh(softBox(w * 0.56, 0.012, 0.03), glow('#ffd9a0', 1.2));
    add(root, lit, x, 3.2 + hgt / 2 + 0.19, z + 0.2);
  }
}

/** 추상화 (캔버스): 짙은 바탕에 금빛 붓질 */
function paintingTexture(seed: number): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = 384;
  cv.height = 256;
  const c = cv.getContext('2d')!;
  const bgs = [['#1b2a3a', '#0d141c'], ['#3a1a1a', '#160909'], ['#1d2a1f', '#0b130d']][seed];
  const g = c.createLinearGradient(0, 0, 384, 256);
  g.addColorStop(0, bgs[0]);
  g.addColorStop(1, bgs[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, 384, 256);
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 18; i++) {
    c.strokeStyle = `rgba(${200 + rnd() * 40}, ${160 + rnd() * 40}, ${80 + rnd() * 40}, ${0.15 + rnd() * 0.35})`;
    c.lineWidth = 2 + rnd() * 14;
    c.lineCap = 'round';
    c.beginPath();
    const x = rnd() * 384, y = rnd() * 256;
    c.moveTo(x, y);
    c.bezierCurveTo(x + rnd() * 160 - 80, y + rnd() * 120 - 60, x + rnd() * 200 - 100, y + rnd() * 120 - 60, x + rnd() * 240 - 120, y + rnd() * 100 - 50);
    c.stroke();
  }
  c.fillStyle = 'rgba(232, 200, 120, .55)';
  c.beginPath();
  c.arc(120 + seed * 70, 110, 28 + seed * 6, 0, Math.PI * 2);
  c.fill();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** 황동판에 새긴 글씨 (빛나지 않게) */
function engraved(text: string): THREE.Texture {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 160;
  const c = cv.getContext('2d')!;
  const g = c.createLinearGradient(0, 0, 0, 160);
  g.addColorStop(0, '#c9a75a');
  g.addColorStop(0.5, '#a8853a');
  g.addColorStop(1, '#7d6024');
  c.fillStyle = g;
  c.fillRect(0, 0, 1024, 160);
  c.strokeStyle = '#5a4418';
  c.lineWidth = 6;
  c.strokeRect(10, 10, 1004, 140);
  c.font = '700 84px Georgia, serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.letterSpacing = '24px';
  c.fillStyle = 'rgba(255, 240, 200, .35)';
  c.fillText(text, 514, 84);
  c.fillStyle = '#3a2a0c';
  c.fillText(text, 512, 82);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
