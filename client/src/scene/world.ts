// 카지노 월드: 밤의 광장(밖) + 럭셔리 홀(안) + 테이블. 블룸(빛 번짐) 후처리.
// public/models/manifest.json에 등록된 GLB(Blender로 만든 모델)가 있으면 그걸 쓰고, 없으면 코드로 만든 모델을 쓴다.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { HALL, TABLES, WORLD, type GameId, type TableSpot } from '../../../shared/world.ts';
import { buildInterior } from './interior.ts';
import { buildExterior } from './exterior.ts';
import { bakeStatic } from './bake.ts';
import { TRAY, TABLE_TOP_Y } from '../../../shared/dice.ts';

export const isMobile = matchMedia('(pointer: coarse)').matches;

const FELT: Partial<Record<GameId, string>> = {
  roulette: '#1f6b4f', craps: '#1f5f7a', baccarat: '#6b1f2e', holdem: '#1f6b4f', blackjack: '#1f6b4f',
  hilo: '#2a4d7a', sicbo: '#7a1f2b', keno: '#4a2a7a', mines: '#2a2a2a',
};

export const mat = {
  base: new THREE.MeshPhysicalMaterial({ color: '#1a1620', roughness: 0.3, metalness: 0.3, clearcoat: 1 }),
  dark: new THREE.MeshStandardMaterial({ color: '#141216', roughness: 0.3, metalness: 0.5 }),
  wood: new THREE.MeshPhysicalMaterial({ color: '#4a2414', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 }),
  gold: new THREE.MeshStandardMaterial({ color: '#d4af37', roughness: 0.22, metalness: 1 }),
  glass: new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.18,
    depthWrite: false,
  }),
  felt: (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }),
};

export interface World {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  /** 게임별 테이블 루트 (테이블 로컬 좌표의 기준) */
  tables: Map<GameId, THREE.Group>;
  models: Map<string, THREE.Group>;
  /** 블룸 포함 렌더 */
  render(camera: THREE.Camera): void;
  resize(w: number, h: number): void;
  /** 애니메이션 (문, 네온, 차, 딜러) — people: 문을 여는 사람들 위치 */
  update(dt: number, people: THREE.Vector3[]): void;
}

export async function createWorld(container: HTMLElement): Promise<World> {
  const renderer = new THREE.WebGLRenderer({ antialias: !isMobile || devicePixelRatio < 2, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05040a');
  scene.fog = new THREE.Fog('#0b0714', 45, 260);

  // 반사용 환경맵 (금속·유리·대리석 광택)
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;

  scene.add(new THREE.HemisphereLight('#ffe3c0', '#1a1020', 0.55));
  // 실내 위에서 내리쬐는 따뜻한 빛 (그림자 담당). 천장은 그림자를 만들지 않아 빛이 통과한다.
  const key = new THREE.DirectionalLight('#ffe0b0', 1.5);
  key.position.set(-8, 24, 10);
  key.castShadow = true;
  key.shadow.mapSize.setScalar(isMobile ? 1024 : 4096);
  const sc = key.shadow.camera;
  sc.left = WORLD.minX - 2; sc.right = WORLD.maxX + 2; sc.top = WORLD.maxZ + 4; sc.bottom = HALL.minZ - 4;
  sc.near = 1; sc.far = 70;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  scene.add(key);
  // 밖을 비추는 푸른 달빛
  const moon = new THREE.DirectionalLight('#7f9cff', 0.5);
  moon.position.set(-20, 30, 60);
  scene.add(moon);

  const models = await loadModels();
  const interior = buildInterior(scene);
  const exterior = buildExterior(scene);

  const tables = new Map<GameId, THREE.Group>();
  for (const spot of TABLES) {
    const g = new THREE.Group();
    g.position.set(spot.x, 0, spot.z);
    g.rotation.y = spot.rotY;
    g.name = `table:${spot.game}`;
    const custom = models.get(spot.game);
    g.add(custom ? custom.clone() : buildTable(spot));
    if (spot.game === 'sicbo') g.add(sicboTray());
    addSign(g, spot);
    scene.add(g);
    tables.set(spot.game, g);
  }

  for (const [, g] of tables) {
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = !o.userData.noShadow;
        o.receiveShadow = true;
      }
      if (o.name === 'wheel') o.userData.dynamic = true; // 룰렛 바퀴는 돌아야 함
    });
    bakeStatic(g);
  }

  // ── 후처리: 블룸 ──
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, new THREE.PerspectiveCamera());
  composer.addPass(renderPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), isMobile ? 0.4 : 0.5, 0.45, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const timer = { t: 0 };
  return {
    scene,
    renderer,
    tables,
    models,
    render(camera) {
      renderPass.camera = camera;
      composer.render();
    },
    resize(w, h) {
      renderer.setSize(w, h);
      composer.setSize(w, h);
      // 모바일은 블룸을 절반 해상도로
      if (isMobile) bloom.resolution.set(w / 2, h / 2);
    },
    update(dt, people) {
      timer.t += dt;
      interior.update(dt, timer.t);
      exterior.update(dt, timer.t, people);
    },
  };
}

/** Blender에서 내보낸 GLB 목록 읽기 */
async function loadModels(): Promise<Map<string, THREE.Group>> {
  const out = new Map<string, THREE.Group>();
  let names: string[] = [];
  try {
    const res = await fetch('/models/manifest.json');
    if (res.ok && res.headers.get('content-type')?.includes('json')) names = (await res.json()).models ?? [];
  } catch {
    return out;
  }
  const loader = new GLTFLoader();
  await Promise.all(
    names.map(async (n) => {
      try {
        const gltf = await loader.loadAsync(`/models/${n}.glb`);
        out.set(n, gltf.scene);
      } catch (e) {
        console.warn('모델을 불러오지 못했어요:', n, e);
      }
    }),
  );
  return out;
}

function addSign(g: THREE.Group, spot: TableSpot) {
  const el = document.createElement('div');
  el.className = 'sign' + (spot.open ? ' open' : '');
  el.innerHTML = `${spot.name}<small>${spot.open ? '플레이 가능' : '곧 오픈'}</small>`;
  const label = new CSS2DObject(el);
  label.position.set(0, spot.game === 'horse' || spot.game === 'crash' ? 3.6 : 2.5, 0);
  g.add(label);
}

// ───────── 코드로 만드는 기본 테이블 ─────────

function roundedSlab(w: number, d: number, h: number, r: number, material: THREE.Material): THREE.Mesh {
  const s = new THREE.Shape();
  const x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3, curveSegments: 12 });
  geo.rotateX(-Math.PI / 2);
  return new THREE.Mesh(geo, material);
}

function cardTable(spot: TableSpot, felt: string): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, 0.82, 24), mat.dark);
  base.position.y = 0.41;
  g.add(base);
  const top = roundedSlab(spot.w, spot.d, 0.06, Math.min(spot.w, spot.d) * 0.45, mat.wood);
  top.position.y = 0.82;
  g.add(top);
  const cloth = roundedSlab(spot.w - 0.2, spot.d - 0.2, 0.02, Math.min(spot.w, spot.d) * 0.4, mat.felt(felt));
  cloth.position.y = 0.88;
  g.add(cloth);
  return g;
}

function buildTable(spot: TableSpot): THREE.Object3D {
  const felt = FELT[spot.game] ?? '#1f6b4f';
  switch (spot.game) {
    case 'sicbo':
      return cardTable(spot, felt);
    case 'roulette': {
      const g = cardTable(spot, felt);
      const wheel = new THREE.Group();
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.5, 0.14, 48), mat.wood);
      const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.02, 37), mat.dark);
      inner.position.y = 0.07;
      const hub = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.14, 16), mat.gold);
      hub.position.y = 0.14;
      wheel.add(bowl, inner, hub);
      wheel.position.set(-spot.w / 2 + 0.75, 0.97, 0);
      wheel.name = 'wheel';
      g.add(wheel);
      return g;
    }
    case 'slots': {
      const g = new THREE.Group();
      const n = 5;
      for (let i = 0; i < n; i++) {
        const m = new THREE.Group();
        const body = roundedSlab(0.8, 0.7, 1.6, 0.1, mat.base);
        const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.45), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#334', roughness: 0.2 }));
        screen.position.set(0, 1.25, 0.37);
        const topLight = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.6), new THREE.MeshStandardMaterial({ color: '#e8b84c', emissive: '#e8b84c', emissiveIntensity: 0.6 }));
        topLight.position.y = 1.7;
        const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.45), mat.gold);
        lever.position.set(0.45, 1.1, 0);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05), new THREE.MeshStandardMaterial({ color: '#d04437' }));
        knob.position.set(0.45, 1.34, 0);
        m.add(body, screen, topLight, lever, knob);
        m.position.x = (i - (n - 1) / 2) * 1.15;
        g.add(m);
      }
      return g;
    }
    case 'crash': {
      const g = new THREE.Group();
      const stand = new THREE.Mesh(new THREE.BoxGeometry(spot.w, 1.0, spot.d), mat.base);
      stand.position.y = 0.5;
      const screen = new THREE.Mesh(new THREE.BoxGeometry(spot.w - 0.2, 2.2, 0.1), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.15 }));
      screen.position.set(0, 2.2, -0.3);
      // 그래프 선
      const pts = Array.from({ length: 30 }, (_, i) => new THREE.Vector3(-2.1 + i * 0.14, 1.3 + Math.pow(i / 29, 2.2) * 1.6, -0.24));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#5cc98a' }));
      g.add(stand, screen, line);
      return g;
    }
    case 'plinko': {
      const g = new THREE.Group();
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.12), mat.base);
      board.position.set(0, 1.3, 0);
      g.add(board);
      const pegGeo = new THREE.SphereGeometry(0.025, 8, 8);
      for (let r = 0; r < 10; r++) {
        for (let c = 0; c <= r + 2; c++) {
          const peg = new THREE.Mesh(pegGeo, mat.gold);
          peg.position.set((c - (r + 2) / 2) * 0.12, 2.2 - r * 0.17, 0.08);
          g.add(peg);
        }
      }
      const foot = new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 1), mat.dark);
      foot.position.y = 0.1;
      g.add(foot);
      return g;
    }
    case 'horse': {
      const g = new THREE.Group();
      const track = new THREE.Mesh(new THREE.BoxGeometry(spot.w, 0.9, spot.d), mat.base);
      track.position.y = 0.45;
      const turf = roundedSlab(spot.w - 0.3, spot.d - 0.3, 0.02, 1.2, mat.felt('#4f8a3b'));
      turf.position.y = 0.92;
      const lane = roundedSlab(spot.w - 1.4, spot.d - 1.4, 0.03, 0.7, mat.felt('#c9a87a'));
      lane.position.y = 0.93;
      g.add(track, turf, lane);
      const colors = ['#e8604c', '#4c9be8', '#5cc98a', '#e8b84c', '#a66be0', '#e86bb4'];
      colors.forEach((c, i) => {
        const h = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.16, 4, 8), new THREE.MeshStandardMaterial({ color: c }));
        h.rotation.z = Math.PI / 2;
        h.position.set(-2.8 + i * 0.12, 1.02, 0.9 - i * 0.08);
        g.add(h);
      });
      const board = new THREE.Mesh(new THREE.BoxGeometry(3, 1.4, 0.1), new THREE.MeshStandardMaterial({ color: '#111' }));
      board.position.set(0, 2.4, -spot.d / 2);
      g.add(board);
      return g;
    }
    default:
      return cardTable(spot, felt);
  }
}

/** 식보 트레이: 크기가 서버 물리와 똑같아야 해서 Blender 모델이 있어도 항상 코드로 만든다 (shared/dice.ts) */
export function sicboTray(): THREE.Group {
  const g = new THREE.Group();
  const tray = new THREE.Group();
  tray.position.y = TABLE_TOP_Y;
  tray.name = 'tray';

  const { width, depth, wallHeight, rimHeight, wallThickness: t } = TRAY;
  const feltFloor = new THREE.Mesh(new THREE.BoxGeometry(width, 0.01, depth), mat.felt('#0f4d36'));
  feltFloor.position.y = -0.005 + 0.002;
  tray.add(feltFloor);

  // 나무 테두리
  const rims: [number, number, number, number][] = [
    [t, depth + 2 * t, width / 2 + t / 2, 0],
    [t, depth + 2 * t, -width / 2 - t / 2, 0],
    [width, t, 0, depth / 2 + t / 2],
    [width, t, 0, -depth / 2 - t / 2],
  ];
  for (const [sx, sz, x, z] of rims) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(sx, rimHeight, sz), mat.wood);
    r.position.set(x, rimHeight / 2, z);
    tray.add(r);
    // 유리 벽 (물리 벽과 같은 높이)
    const glass = new THREE.Mesh(new THREE.BoxGeometry(sx * 0.4, wallHeight - rimHeight, sz === t ? sz * 0.4 : sz), mat.glass);
    glass.position.set(x, rimHeight + (wallHeight - rimHeight) / 2, z);
    glass.userData.noShadow = true;
    glass.renderOrder = 2;
    tray.add(glass);
  }
  // 유리 뚜껑
  const lid = new THREE.Mesh(new THREE.BoxGeometry(width + 2 * t, 0.01, depth + 2 * t), mat.glass);
  lid.position.y = wallHeight;
  lid.userData.noShadow = true;
  lid.renderOrder = 2;
  tray.add(lid);
  // 뚜껑 금속 테두리
  const frame = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(width + 2 * t, wallHeight, depth + 2 * t)),
    new THREE.LineBasicMaterial({ color: '#c9a24a' }),
  );
  frame.position.y = wallHeight / 2;
  tray.add(frame);

  g.add(tray);
  return g;
}
