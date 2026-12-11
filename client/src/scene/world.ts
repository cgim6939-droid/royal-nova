// 카지노 월드: 밤의 광장(밖) + 럭셔리 홀(안) + 테이블. 블룸(빛 번짐) 후처리.
// public/models/manifest.json에 등록된 GLB(Blender로 만든 모델)가 있으면 그걸 쓰고, 없으면 코드로 만든 모델을 쓴다.

import * as THREE from 'three';
import { attachSlotScreens } from './slotScreens.ts';
import { buildCircuit, type Circuit } from './circuit.ts';
import { tireFx } from './tireFx.ts';
import { softBox } from './soft.ts';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Staff } from './staff.ts';
import type { Emote } from './figure.ts';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { ENTRANCE, FACADE_DEPTH, HALL, TABLES, WORLD, type GameId, type TableSpot } from '../../../shared/world.ts';

/** 그림자를 그리는 반경 (m): 내 캐릭터 둘레 */
const SHADOW_R = 22;
import { buildInterior } from './interior.ts';
import { buildExterior } from './exterior.ts';
import { bakeStatic } from './bake.ts';
import { settingsFor, type QualityLevel } from './quality.ts';
import { BIG_NODES as YUT_BIG, NODE_POS as YUT_POS } from '../../../shared/yut.ts';
import { TRAY, TABLE_TOP_Y } from '../../../shared/dice.ts';
import { PLINKO_3D, PLINKO_PAY, PLINKO_ROWS, REDS, TOWER_FLOORS, WHEEL_ORDER, WHEEL_KIND_BY_ID, WHEEL_N, WHEEL_SEGMENTS } from '../../../shared/games.ts';

export const isMobile = matchMedia('(pointer: coarse)').matches;

const FELT: Partial<Record<GameId, string>> = {
  roulette: '#1f6b4f', craps: '#1f5f7a', baccarat: '#6b1f2e', holdem: '#1f6b4f', blackjack: '#1f6b4f',
  hilo: '#2a4d7a', sicbo: '#7a1f2b', keno: '#4a2a7a', mines: '#2a2a2a', dragon: '#3a1418',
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
  /** 광장 동쪽 노바 서킷 (기록판 갱신) */
  circuit: Circuit;
  /** 블룸 포함 렌더 */
  render(camera: THREE.Camera): void;
  /** 그림자를 이 위치 주변에만 그린다 (보통 내 캐릭터) */
  follow(pos: THREE.Vector3): void;
  /** 크게 딴 사람 근처 딜러가 박수 (big: 더 넓게, 가끔 환호) */
  cheer(x: number, z: number, big: boolean): void;
  /** 딜러 손동작 (카드 놓기·칩 밀어 주기) */
  dealerAct(game: GameId): void;
  /** 셰이더를 미리 만든다 (지금 숨은 물체 포함, 실제 화면과 같은 설정으로) */
  warmup(camera: THREE.Camera): Promise<void>;
  /** 테이블 딜러가 말풍선으로 말하고 몸짓을 한다 */
  dealerSay(game: GameId, text: string, emote?: Emote): void;
  resize(w: number, h: number): void;
  /** 애니메이션 (문, 네온, 차, 딜러) — people: 문을 여는 사람들 위치 */
  update(dt: number, people: THREE.Vector3[]): void;
  /** 화질 단계 바꾸기 */
  setQuality(level: QualityLevel): void;
}

export async function createWorld(container: HTMLElement, level: QualityLevel = 0, kind: 'casino' | 'circuit' = 'casino'): Promise<World> {
  // 후처리(블룸)를 거치므로 화면 자체의 안티에일리어싱은 효과가 없다 (꺼서 메모리·속도 절약)
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  let q = settingsFor(level, isMobile);
  renderer.setPixelRatio(q.pixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.86;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // 그림자는 화질에 따라 몇 프레임마다 한 번씩만 다시 그린다
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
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
  key.shadow.mapSize.setScalar(isMobile ? 1024 : 2048);
  key.castShadow = q.shadows;
  // 그림자는 내 주변(반경 SHADOW_R)만: 맵 전체를 덮던 때보다 훨씬 선명하고, 범위 밖 물체는 그림자 계산에서 빠진다
  const sc = key.shadow.camera;
  sc.left = -SHADOW_R; sc.right = SHADOW_R; sc.top = SHADOW_R; sc.bottom = -SHADOW_R;
  sc.near = 1; sc.far = 80;
  scene.add(key.target);
  const KEY_OFF = new THREE.Vector3(-8, 24, 10);
  const texel = (SHADOW_R * 2) / key.shadow.mapSize.x;
  const focus = new THREE.Vector3(0, 0, 30);
  const lastFocus = new THREE.Vector3(1e9, 0, 0);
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
  const circuit = buildCircuit(scene);
  tireFx.attach(scene);
  bakeStatic(circuit.root);

  const tables = new Map<GameId, THREE.Group>();
  for (const spot of TABLES) {
    const g = new THREE.Group();
    g.position.set(spot.x, 0, spot.z);
    g.rotation.y = spot.rotY;
    g.name = `table:${spot.game}`;
    const custom = models.get(spot.game);
    g.add(custom ? custom.clone() : buildTable(spot));
    if (spot.game === 'sicbo' || spot.game === 'craps') g.add(sicboTray());
    if (spot.game === 'roulette') fixRouletteWheel(g, !!custom);
    if (spot.game === 'slots') attachSlotScreens(g);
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
    // 도는 바퀴(룰렛·머니 휠)도 바퀴 안에서는 하나로 합친다 (이름 붙은 부품이 따로 움직이면 건드리지 않음)
    for (const name of ['wheel', 'mwheel']) {
      const w = g.getObjectByName(name);
      let named = false;
      w?.traverse((o) => { if (o !== w && o.name && (o as THREE.Mesh).isMesh) named = true; });
      // 룰렛 바퀴(Blender 모델)는 부품마다 이름이 있지만 따로 움직이는 건 없다
      if (w && (!named || name === 'wheel')) bakeStatic(w);
    }
    bakeStatic(g);
  }

  // ── 후처리: 블룸 ──
  // 후처리 버퍼의 MSAA는 일부 기기에서 화면이 까맣게 나와서 쓰지 않는다
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, new THREE.PerspectiveCamera());
  composer.addPass(renderPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), isMobile ? 0.26 : 0.32, 0.35, 1.08);
  composer.addPass(bloom);
  bloom.enabled = q.bloom;
  composer.addPass(new OutputPass());
  // 계단 현상 없애기 (FXAA: 화면 한 장 처리라 가볍다). 낮음 화질에서는 끈다
  const fxaa = new ShaderPass(FXAAShader);
  const setFxaaSize = () => {
    const pr = renderer.getPixelRatio();
    fxaa.material.uniforms.resolution.value.set(1 / (innerWidth * pr), 1 / (innerHeight * pr));
  };
  setFxaaSize();
  fxaa.enabled = q.fxaa;
  composer.addPass(fxaa);

  // ── 방 종류별로 안 쓰는 구역은 아예 그리지 않는다 ──
  // 도박장 방: 담 너머 서킷은 갈 수 없으니 숨김. 서킷 방: 건물 안(홀·테이블·딜러)은 숨김.
  if (kind === 'casino') circuit.root.visible = false;
  else {
    interior.root.visible = false;
    for (const [, g] of tables) g.visible = false;
  }

  // ── 정문 너머 가리기: 밖에 있을 때 홀 안 테이블·딜러는 정문으로 보이는 것만 그린다 ──
  const facadeZ = HALL.maxZ + FACADE_DEPTH / 2;
  const doorHalf = ENTRANCE.width / 2 + 0.4;
  const cullables = kind === 'casino'
    ? [
        ...[...tables].map(([id, g]) => {
          const t = TABLES.find((s) => s.game === id)!;
          return { o: g as THREE.Object3D, x: t.x, z: t.z, r: Math.hypot(t.w, t.d) / 2 + 0.8 };
        }),
        ...interior.people.map((o) => ({ o, x: o.position.x, z: o.position.z, r: 0.8 })),
      ]
    : [];
  // 정문 경비원 (걸어 다니는 손님은 두지 않는다)
  const staff = kind === 'casino' ? new Staff(scene) : null;
  const dealerBubbles = new Map<GameId, { o: CSS2DObject; t: ReturnType<typeof setTimeout> }>();
  // 반대로 홀 안에서는, 정문이 화면에 안 잡히면 바깥(광장·건물 외벽)을 그리지 않는다. 조명이 든 묶음은 그대로 둔다
  // (조명 수가 바뀌면 셰이더를 다시 만들어 오히려 끊긴다)
  const extRoot = scene.getObjectByName('exterior');
  const outdoor = kind === 'casino' && extRoot
    ? extRoot.children.filter((c) => { let lit = false; c.traverse((o) => { if ((o as THREE.Light).isLight) lit = true; }); return !lit; })
    : [];
  const doorBox = new THREE.Box3(new THREE.Vector3(ENTRANCE.x - ENTRANCE.width / 2 - 0.5, 0, facadeZ - 0.6), new THREE.Vector3(ENTRANCE.x + ENTRANCE.width / 2 + 0.5, ENTRANCE.height + 0.5, facadeZ + 0.6));
  const frustum = new THREE.Frustum();
  const pv = new THREE.Matrix4();
  const portalCull = (camera: THREE.Camera) => {
    const cx = camera.position.x, cz = camera.position.z;
    const outside = cz > facadeZ + 0.3;
    if (outdoor.length) {
      let show = outside;
      if (!show) {
        camera.updateMatrixWorld();
        pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(pv);
        show = frustum.intersectsBox(doorBox);
      }
      if (outdoor[0].visible !== show) for (const o of outdoor) o.visible = show;
    }
    for (const c of cullables) {
      if (!outside || c.z > facadeZ) {
        c.o.visible = true;
        continue;
      }
      // 물체 좌우 끝을 정문 면에 비춰 본다: 문틀 안에 걸리면 보임
      const k = (cz - facadeZ) / (cz - c.z);
      const a = cx + (c.x - c.r - cx) * k, b = cx + (c.x + c.r - cx) * k;
      c.o.visible = b > ENTRANCE.x - doorHalf && a < ENTRANCE.x + doorHalf;
    }
  };

  const timer = { t: 0 };
  let frame = 0;
  return {
    scene,
    renderer,
    tables,
    models,
    circuit,
    follow(pos) {
      focus.copy(pos);
    },
    dealerAct(game) {
      interior.dealers.get(game)?.playEmote('deal');
    },
    cheer(x, z, big) {
      for (const [, fig] of interior.dealers) {
        const p = fig.root.position;
        if (Math.hypot(p.x - x, p.z - z) > (big ? 14 : 7)) continue;
        setTimeout(() => fig.playEmote(big && Math.random() < 0.4 ? 'celebrate' : 'clap'), 150 + Math.random() * 500);
      }
    },
    async warmup(camera) {
      // 실제로는 후처리 버퍼에 그리므로 셰이더 설정(색 공간·톤 매핑)이 화면 직접 그리기와 다르다.
      // 같은 버퍼를 대상으로 해야 미리 만든 셰이더를 그대로 쓴다.
      const prev = renderer.getRenderTarget();
      renderer.setRenderTarget(composer.readBuffer);
      try {
        await renderer.compileAsync(scene, camera);
        // 드라이버는 셰이더를 '처음 쓸 때' 마무리하는 경우가 있다: 로딩 중에 미리 한 번씩 써서 끝내 둔다
        for (const p of renderer.info.programs ?? []) (p as unknown as { getUniforms(): unknown }).getUniforms();
      } finally {
        renderer.setRenderTarget(prev);
      }
    },
    dealerSay(game, text, emote) {
      const fig = interior.dealers.get(game);
      if (!fig) return;
      const prev = dealerBubbles.get(game);
      if (prev) {
        clearTimeout(prev.t);
        prev.o.removeFromParent();
      }
      const el = document.createElement('div');
      el.className = 'npc-say dealer';
      el.innerHTML = '<div class="bubble"></div>';
      el.firstElementChild!.textContent = text;
      const o = new CSS2DObject(el);
      o.position.set(0, 2.05, 0);
      fig.root.add(o);
      dealerBubbles.set(game, { o, t: setTimeout(() => o.removeFromParent(), 3400) });
      if (emote) fig.playEmote(emote);
    },
    render(camera) {
      renderPass.camera = camera;
      portalCull(camera);
      if (q.shadows) {
        // 그림자 범위를 내 위치로 옮긴다 (그림자 텍셀 단위로 맞춰 떨림 방지)
        const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
        if (fx !== lastFocus.x || fz !== lastFocus.z) {
          lastFocus.set(fx, 0, fz);
          key.target.position.set(fx, 0, fz);
          key.position.set(fx + KEY_OFF.x, KEY_OFF.y, fz + KEY_OFF.z);
          key.target.updateMatrixWorld();
          key.updateMatrixWorld();
        }
        if (frame++ % q.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
      }
      composer.render();
    },
    resize(w, h) {
      renderer.setSize(w, h);
      composer.setSize(w, h);
      setFxaaSize();
      // 모바일은 블룸을 절반 해상도로
      if (isMobile) bloom.resolution.set(w / 2, h / 2);
    },
    setQuality(l) {
      q = settingsFor(l, isMobile);
      renderer.setPixelRatio(q.pixelRatio);
      composer.setPixelRatio(q.pixelRatio);
      composer.setSize(innerWidth, innerHeight);
      bloom.enabled = q.bloom;
      fxaa.enabled = q.fxaa;
      setFxaaSize();
      if (key.castShadow !== q.shadows) {
        key.castShadow = q.shadows;
        renderer.shadowMap.needsUpdate = true;
      }
    },
    update(dt, people) {
      timer.t += dt;
      interior.update(dt, timer.t);
      exterior.update(dt, timer.t, people);
      circuit.update(dt, timer.t);
      staff?.update(dt, focus);
      tireFx.update(dt);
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
  el.dataset.game = spot.game;
  el.innerHTML = `${spot.name}<small>${spot.open ? 'E · 플레이' : '곧 오픈'}</small>`;
  const label = new CSS2DObject(el);
  label.position.set(0, spot.game === 'horse' || spot.game === 'crash' || spot.game === 'wheel' || spot.game === 'tower' ? 3.5 : spot.game === 'vpoker' ? 2.9 : 2.5, 0);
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
  // roundedSlab 은 베벨 때문에 위아래로 0.02씩 두꺼워진다: 펠트 윗면이 정확히 TABLE_TOP_Y(카드·칩·주사위 높이)가 되게
  const top = roundedSlab(spot.w, spot.d, 0.06, Math.min(spot.w, spot.d) * 0.45, mat.wood);
  top.position.y = TABLE_TOP_Y - 0.1;
  g.add(top);
  const cloth = roundedSlab(spot.w - 0.2, spot.d - 0.2, 0.02, Math.min(spot.w, spot.d) * 0.4, mat.felt(felt));
  cloth.position.y = TABLE_TOP_Y - 0.04;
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
        const topLight = new THREE.Mesh(softBox(0.7, 0.12, 0.6), new THREE.MeshStandardMaterial({ color: '#e8b84c', emissive: '#e8b84c', emissiveIntensity: 0.6 }));
        topLight.position.y = 1.7;
        const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.45), mat.gold);
        lever.position.set(0.45, 1.1, 0);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05), new THREE.MeshStandardMaterial({ color: '#d04437' }));
        knob.position.set(0.45, 1.34, 0);
        m.add(body, screen, topLight, lever, knob);
        m.name = `slot_${i}`;
        m.position.x = (i - (n - 1) / 2) * 1.15;
        g.add(m);
      }
      return g;
    }
    case 'crash': {
      const g = new THREE.Group();
      const stand = new THREE.Mesh(softBox(spot.w, 1.0, spot.d), mat.base);
      stand.position.y = 0.5;
      const frame = new THREE.Mesh(softBox(spot.w - 0.1, 2.3, 0.12), mat.gold);
      frame.position.set(0, 2.2, -0.32);
      const screen = new THREE.Mesh(softBox(spot.w - 0.2, 2.2, 0.1), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.15 }));
      screen.position.set(0, 2.2, -0.3);
      // 크래시 그래프가 그려지는 화면 (games/rounds.ts 가 캔버스 텍스처를 씌운다)
      const display = new THREE.Mesh(new THREE.PlaneGeometry(spot.w - 0.3, (spot.w - 0.3) * 0.45), new THREE.MeshBasicMaterial({ color: '#0d0820' }));
      display.position.set(0, 2.2, -0.245);
      display.name = 'crashScreen';
      display.userData.dynamic = true;
      display.userData.noShadow = true;
      g.add(stand, frame, screen, display);
      return g;
    }
    case 'wheel':
      return moneyWheel();
    case 'dragon':
      return dragonTable(spot);
    case 'vpoker':
      return videoPokerBank(spot);
    case 'tower':
      return towerModel(spot);
    case 'yut':
      return yutModel(spot);
    case 'plinko': {
      const g = new THREE.Group();
      const board = new THREE.Mesh(softBox(1.6, 2.2, 0.12), mat.base);
      board.position.set(0, 1.3, 0);
      g.add(board);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.1), new THREE.MeshStandardMaterial({ color: '#160c26', roughness: 0.4, emissive: '#2a0f40', emissiveIntensity: 0.4 }));
      back.position.set(0, 1.3, 0.061);
      g.add(back);
      // 서버와 같은 12줄 핀 (공은 games/solo.ts 가 같은 치수로 떨어뜨린다)
      const { gap, rowGap, top, z } = PLINKO_3D;
      const pegGeo = new THREE.SphereGeometry(0.014, 8, 8);
      for (let r = 0; r < PLINKO_ROWS; r++) {
        for (let c = 0; c < r + 3; c++) {
          const peg = new THREE.Mesh(pegGeo, mat.gold);
          peg.position.set((c - (r + 2) / 2) * gap, top - r * rowGap, z - 0.02);
          g.add(peg);
        }
      }
      // 아래 배수 칸 (보통 위험도 색)
      PLINKO_PAY.mid.forEach((m, k) => {
        const hot = Math.min(1, Math.log10(m + 1) / 1.6);
        const c = new THREE.Color().setHSL((50 - hot * 50) / 360, 0.9, 0.5);
        const slot = new THREE.Mesh(softBox(gap * 0.86, 0.06, 0.05), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.5 }));
        slot.position.set((k - PLINKO_ROWS / 2) * gap, top - PLINKO_ROWS * rowGap - 0.02, z - 0.02);
        g.add(slot);
      });
      const crown = new THREE.Mesh(softBox(1.7, 0.16, 0.16), mat.gold);
      crown.position.set(0, 2.45, 0);
      g.add(crown);
      const foot = new THREE.Mesh(softBox(2, 0.2, 1), mat.dark);
      foot.position.y = 0.1;
      g.add(foot);
      return g;
    }
    case 'horse': {
      const g = new THREE.Group();
      const track = new THREE.Mesh(softBox(spot.w, 0.9, spot.d), mat.base);
      track.position.y = 0.45;
      const turf = roundedSlab(spot.w - 0.3, spot.d - 0.3, 0.02, 1.2, mat.felt('#3f7a33'));
      turf.position.y = 0.92;
      g.add(track, turf);
      // 흙 트랙: 경기장 모양 고리 (말은 games/rounds.ts 의 trackPoint 를 따라 달린다)
      const a = 2.55;
      const stadium = (R: number) => {
        const p = new THREE.Path();
        p.moveTo(a, -R);
        p.lineTo(-a, -R);
        p.absarc(-a, 0, R, -Math.PI / 2, Math.PI / 2, true);
        p.lineTo(a, R);
        p.absarc(a, 0, R, Math.PI / 2, -Math.PI / 2, true);
        return p;
      };
      // 안쪽·바깥쪽 경계를 같은 비율로 샘플링해 띠(고리)를 직접 만든다
      const inner = stadium(0.3).getSpacedPoints(160);
      const outerPts = stadium(0.95).getSpacedPoints(160);
      const pos: number[] = [];
      for (let i = 0; i < 160; i++) {
        const [a0, a1, b0, b1] = [inner[i], inner[i + 1], outerPts[i], outerPts[i + 1]];
        pos.push(a0.x, 0, -a0.y, b0.x, 0, -b0.y, a1.x, 0, -a1.y, a1.x, 0, -a1.y, b0.x, 0, -b0.y, b1.x, 0, -b1.y);
      }
      const dirtGeo = new THREE.BufferGeometry();
      dirtGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      dirtGeo.computeVertexNormals();
      const dirt = new THREE.Mesh(dirtGeo, new THREE.MeshStandardMaterial({ color: '#b08a5c', roughness: 0.95, side: THREE.DoubleSide }));
      dirt.position.y = 0.962;
      g.add(dirt);
      // 흰 울타리
      const railMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.4 });
      for (const R of [0.3, 0.95]) {
        const pts = stadium(R).getPoints(80).map((v) => new THREE.Vector3(v.x, 1.0, -v.y));
        const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 160, 0.008, 6, true), railMat);
        g.add(rail);
      }
      // 결승선 기둥 (앞 직선 왼쪽)
      const finish = new THREE.Mesh(softBox(0.02, 0.003, 0.65), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      finish.position.set(-0.0, 0.962, 0.62);
      g.add(finish);
      // 순위 전광판
      const pole = new THREE.Mesh(softBox(3.3, 1.6, 0.12), mat.gold);
      pole.position.set(0, 2.5, -spot.d / 2 - 0.05);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 1.45), new THREE.MeshBasicMaterial({ color: '#07140c' }));
      board.position.set(0, 2.5, -spot.d / 2 + 0.02);
      board.name = 'horseBoard';
      board.userData.dynamic = true;
      board.userData.noShadow = true;
      g.add(pole, board);
      return g;
    }
    default:
      return cardTable(spot, felt);
  }
}

// ───────── VIP 살롱 테이블들 ─────────

/** 드래곤 타이거: 짙은 와인색 펠트 위에 금박으로 그린 두 자리 */
function dragonTable(spot: TableSpot): THREE.Group {
  const g = cardTable(spot, FELT.dragon!);
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S / 2;
  const c = cv.getContext('2d')!;
  c.strokeStyle = 'rgba(212, 175, 55, .8)';
  c.fillStyle = 'rgba(212, 175, 55, .85)';
  c.lineWidth = 5;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const [x, label, sub] of [[S * 0.27, 'DRAGON', '龍'], [S * 0.73, 'TIGER', '虎']] as const) {
    c.beginPath();
    c.roundRect(x - 120, 120, 240, 300, 22);
    c.stroke();
    c.font = '700 120px Georgia, serif';
    c.globalAlpha = 0.28;
    c.fillText(sub, x, 270);
    c.globalAlpha = 1;
    c.font = '700 44px Georgia, serif';
    c.fillText(label, x, 70);
  }
  c.font = '700 34px Georgia, serif';
  c.fillText('TIE 8:1', S / 2, 270);
  c.beginPath();
  c.arc(S / 2, 270, 70, 0, Math.PI * 2);
  c.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const print = new THREE.Mesh(new THREE.PlaneGeometry(spot.w - 0.5, (spot.w - 0.5) / 2), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.9, depthWrite: false }));
  print.rotation.x = -Math.PI / 2;
  print.position.set(0, TABLE_TOP_Y + 0.002, 0.05);
  print.userData.noShadow = true;
  g.add(print);
  // 카드 슈 (딜러 쪽)
  const shoeBox = new THREE.Mesh(softBox(0.16, 0.09, 0.26), mat.dark);
  shoeBox.position.set(0.75, TABLE_TOP_Y + 0.045, -spot.d / 2 + 0.3);
  shoeBox.rotation.x = -0.12;
  const shoeLip = new THREE.Mesh(softBox(0.17, 0.012, 0.04), mat.gold);
  shoeLip.position.set(0.75, TABLE_TOP_Y + 0.07, -spot.d / 2 + 0.44);
  g.add(shoeBox, shoeLip);
  return g;
}

/** 비디오 포커: 원목과 황동으로 만든 클래식 캐비닛 세 대. 가운데 기계 앞 선반에 카드가 놓인다 */
function videoPokerBank(spot: TableSpot): THREE.Group {
  const g = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: '#b8933a', roughness: 0.3, metalness: 1 });
  const leather = new THREE.MeshStandardMaterial({ color: '#2a1414', roughness: 0.55 });
  for (const [i, x] of [-1.5, 0, 1.5].entries()) {
    const m = new THREE.Group();
    m.position.x = x;
    // 몸통 (원목) + 황동 테두리
    const body = roundedSlab(1.15, 0.62, 1.5, 0.06, mat.wood);
    body.position.z = -0.12;
    const trimTop = new THREE.Mesh(softBox(1.19, 0.03, 0.66), brass);
    trimTop.position.set(0, 1.53, -0.12);
    // 화면 (기울어진 판) + 베젤
    const bezel = new THREE.Mesh(softBox(0.95, 0.62, 0.05), mat.dark);
    bezel.position.set(0, 1.86, -0.3);
    bezel.rotation.x = -0.18;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.52), new THREE.MeshBasicMaterial({ color: '#0a1a2a' }));
    screen.position.set(0, 1.865, -0.27);
    screen.rotation.x = -0.18;
    screen.userData.noShadow = true;
    if (i === 1) {
      screen.name = 'vpokerScreen';
      screen.userData.dynamic = true;
    }
    // 화면 위 페이테이블 간판
    const header = new THREE.Mesh(softBox(1.0, 0.22, 0.12), mat.wood);
    header.position.set(0, 2.3, -0.34);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.15), new THREE.MeshStandardMaterial({ map: vpokerPlate(), emissive: '#ffffff', emissiveMap: vpokerPlate(), emissiveIntensity: 0.25, roughness: 0.5 }));
    plate.position.set(0, 2.3, -0.279);
    plate.userData.noShadow = true;
    // 버튼 데크 (가죽 팔걸이 + 황동 버튼 5개)
    const deck = new THREE.Mesh(softBox(1.1, 0.06, 0.34), leather);
    deck.position.set(0, TABLE_TOP_Y - 0.03, 0.27);
    const lip = new THREE.Mesh(softBox(1.12, 0.03, 0.03), brass);
    lip.position.set(0, TABLE_TOP_Y - 0.0, 0.44);
    m.add(body, trimTop, bezel, screen, header, plate, deck, lip);
    for (let k = 0; k < 5; k++) {
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 16), brass);
      btn.position.set((k - 2) * 0.16, TABLE_TOP_Y + 0.005, 0.39);
      m.add(btn);
    }
    // 의자
    const stool = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 24), leather);
    seat.position.y = 0.68;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.64, 12), brass);
    post.position.y = 0.32;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.03, 24), brass);
    foot.position.y = 0.015;
    stool.add(seat, post, foot);
    stool.position.set(0, 0, 0.95);
    m.add(stool);
    g.add(m);
  }
  void spot;
  return g;
}

let plateTex: THREE.Texture | null = null;
function vpokerPlate(): THREE.Texture {
  if (plateTex) return plateTex;
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 84;
  const c = cv.getContext('2d')!;
  const grad = c.createLinearGradient(0, 0, 0, 84);
  grad.addColorStop(0, '#1a0f08');
  grad.addColorStop(1, '#0b0705');
  c.fillStyle = grad;
  c.fillRect(0, 0, 512, 84);
  c.strokeStyle = '#b8933a';
  c.lineWidth = 3;
  c.strokeRect(4, 4, 504, 76);
  c.fillStyle = '#e9d39a';
  c.font = '700 34px Georgia, serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('JACKS or BETTER', 256, 44);
  plateTex = new THREE.CanvasTexture(cv);
  plateTex.colorSpace = THREE.SRGBColorSpace;
  return plateTex;
}

/** 타워: 대리석 받침 위 유리 기둥, 그 안에 9층 × 최대 4칸의 발판. 발판 이름은 tt-층-칸 */
/** 윷놀이 상: 나무 상 위에 한지 윷판, 옆에 윷가락 네 개 (말과 윷가락은 games/yut.ts 가 움직인다) */
function yutModel(spot: TableSpot): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshPhysicalMaterial({ color: '#7a4a24', roughness: 0.45, clearcoat: 0.6 });
  const top = roundedSlab(spot.w, spot.d, 0.08, 0.12, wood);
  top.position.y = TABLE_TOP_Y - 0.12;
  g.add(top);
  // 상다리 (살짝 휜 개다리 대신 굵은 기둥 넷)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, TABLE_TOP_Y - 0.1, 12), wood);
    leg.position.set(sx * (spot.w / 2 - 0.2), (TABLE_TOP_Y - 0.1) / 2, sz * (spot.d / 2 - 0.2));
    g.add(leg);
  }
  const apron = new THREE.Mesh(softBox(spot.w - 0.3, 0.12, spot.d - 0.3), wood);
  apron.position.y = TABLE_TOP_Y - 0.2;
  g.add(apron);
  // 윷판 (한지 + 먹)
  const size = 1.5;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = '#efe0bd';
  x.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = `rgba(150,110,60,${Math.random() * 0.06})`;
    x.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 6, 1 + Math.random() * 3);
  }
  x.strokeStyle = '#8a1c1c';
  x.lineWidth = 10;
  x.strokeRect(8, 8, 496, 496);
  const P = (i: number) => [48 + YUT_POS[i][0] * 416, 48 + YUT_POS[i][1] * 416] as const;
  x.strokeStyle = '#2b1d12';
  x.lineWidth = 4;
  x.beginPath();
  x.moveTo(...P(0)); x.lineTo(...P(5)); x.lineTo(...P(10)); x.lineTo(...P(15)); x.closePath();
  x.moveTo(...P(5)); x.lineTo(...P(15));
  x.moveTo(...P(10)); x.lineTo(...P(0));
  x.stroke();
  YUT_POS.forEach((_, i) => {
    const big = YUT_BIG.includes(i);
    const [px, py] = P(i);
    x.beginPath();
    x.arc(px, py, big ? 26 : 15, 0, Math.PI * 2);
    x.fillStyle = big ? '#8a1c1c' : '#f7ecd0';
    x.fill();
    x.lineWidth = 4;
    x.strokeStyle = '#2b1d12';
    x.stroke();
  });
  x.fillStyle = '#f7ecd0';
  x.font = 'bold 22px serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('출', ...P(0));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const board = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
  board.rotation.x = -Math.PI / 2;
  board.position.y = TABLE_TOP_Y - 0.015;
  board.name = 'yutBoard';
  board.userData.size = size * (416 / 512);
  board.userData.noShadow = true;
  g.add(board);
  return g;
}

function towerModel(spot: TableSpot): THREE.Group {
  const g = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: '#b8933a', roughness: 0.3, metalness: 1 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.85, 40), mat.base);
  base.position.y = 0.425;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.025, 8, 48), brass);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.85;
  // 앞쪽 베팅 선반
  const ledge = roundedSlab(spot.w * 0.8, 0.36, 0.05, 0.12, mat.wood);
  ledge.position.set(0, 0.82, 0.42);
  g.add(base, ring, ledge);
  // 유리 기둥 + 황동 프레임
  const H = 2.1, y0 = 0.9;
  const glassCol = new THREE.Mesh(softBox(0.86, H, 0.3), new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.07, depthWrite: false }));
  glassCol.position.y = y0 + H / 2;
  glassCol.userData.noShadow = true;
  glassCol.renderOrder = 2;
  g.add(glassCol);
  // 안쪽 뒤판: 검은 유리 (발판 색이 또렷하게 보이게)
  const backPanel = new THREE.Mesh(softBox(0.82, H - 0.04, 0.02), new THREE.MeshStandardMaterial({ color: '#07060a', roughness: 0.15, metalness: 0.4 }));
  backPanel.position.set(0, y0 + H / 2, -0.13);
  g.add(backPanel);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = new THREE.Mesh(softBox(0.03, H, 0.03), brass);
    post.position.set(sx * 0.43, y0 + H / 2, sz * 0.15);
    g.add(post);
  }
  const cap = new THREE.Mesh(softBox(0.96, 0.08, 0.4), brass);
  cap.position.y = y0 + H + 0.04;
  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 4), brass);
  finial.position.y = y0 + H + 0.22;
  finial.rotation.y = Math.PI / 4;
  g.add(cap, finial);
  // 발판: 9층 × 4칸을 인스턴스 하나로 (드로우콜 1번). 칸 i = 층 * 4 + 칸, 색과 위치는 games/solo.ts 가 정한다
  const tiles = new THREE.InstancedMesh(
    softBox(1, 0.1, 0.18),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.45, metalness: 0.1 }),
    TOWER_FLOORS * 4,
  );
  tiles.name = 'towerTiles';
  tiles.userData.dynamic = true;
  tiles.userData.noShadow = true;
  tiles.userData.y0 = y0 + 0.14;
  tiles.userData.step = 0.215;
  const m4 = new THREE.Matrix4();
  for (let f = 0; f < TOWER_FLOORS; f++) {
    const y = y0 + 0.14 + f * 0.215;
    // 층 구분 황동 띠
    const band = new THREE.Mesh(softBox(0.82, 0.008, 0.06), brass);
    band.position.set(0, y - 0.075, 0.1);
    g.add(band);
    for (let c = 0; c < 4; c++) {
      tiles.setMatrixAt(f * 4 + c, m4.makeScale(0.142, 1, 1).setPosition((c - 1.5) * 0.165, y, 0));
      tiles.setColorAt(f * 4 + c, new THREE.Color('#232838'));
    }
  }
  g.add(tiles);
  return g;
}

/**
 * 룰렛 바퀴 손보기: Blender 모델은 그릇 뚜껑이 바퀴보다 3cm 높아서 빨강·검정 칸을 덮고 있었다
 * (칸막이 끝만 보여서 돌아도 멈춘 것처럼 보임). 바퀴를 그릇 위로 올리고, 바깥에 숫자 띠를 붙인다.
 * 칸 i 의 가운데 각도는 2π(i+0.5)/37, 좌표는 (cos, -sin) — games/rounds.ts 의 공 위치와 같은 약속.
 */
function fixRouletteWheel(g: THREE.Group, fromModel: boolean) {
  const wheel = g.getObjectByName('wheel');
  if (!wheel) return;
  if (fromModel) wheel.position.y += 0.035;
  const S = 1024, outer = 0.47, inner = 0.4;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  const px = (r: number) => (r / outer) * (S / 2);
  const step = (Math.PI * 2) / 37;
  WHEEL_ORDER.forEach((num, i) => {
    const a0 = i * step, a1 = (i + 1) * step;
    // 캔버스는 y가 아래로 → 각도를 뒤집어 그린다
    c.beginPath();
    c.arc(S / 2, S / 2, px(outer), -a1, -a0);
    c.arc(S / 2, S / 2, px(inner), -a0, -a1, true);
    c.closePath();
    c.fillStyle = num === 0 ? '#1f7a4a' : REDS.has(num) ? '#a51f2b' : '#18181b';
    c.fill();
    c.strokeStyle = '#c9a24a';
    c.lineWidth = 3;
    c.stroke();
    const mid = (i + 0.5) * step;
    c.save();
    c.translate(S / 2 + Math.cos(mid) * px((inner + outer) / 2), S / 2 - Math.sin(mid) * px((inner + outer) / 2));
    c.rotate(-mid + Math.PI / 2);
    c.fillStyle = '#f4ead2';
    c.font = '700 34px Georgia, serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(num), 0, 0);
    c.restore();
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 111, 1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, transparent: true }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.024;
  ring.userData.noShadow = true;
  wheel.add(ring);
}

/** 머니 휠 바퀴의 반지름과 중심 높이 (games/rounds.ts 가 돌린다) */
export const MONEY_WHEEL = { r: 1.0, y: 1.75 };

/** 서 있는 거대한 바퀴: 이름 'mwheel' 인 그룹을 z축으로 돌리면 된다. 칸 i 는 위에서 시계 방향 i칸째. */
function moneyWheel(): THREE.Group {
  const g = new THREE.Group();
  const { r, y } = MONEY_WHEEL;
  // 받침: 아래 상자 + 양옆 기둥
  const foot = new THREE.Mesh(softBox(2.3, 0.32, 0.8), mat.base);
  foot.position.y = 0.16;
  const trim = new THREE.Mesh(softBox(2.34, 0.04, 0.84), mat.gold);
  trim.position.y = 0.32;
  g.add(foot, trim);
  for (const sx of [-1, 1]) {
    const post = new THREE.Mesh(softBox(0.12, y, 0.14), mat.gold);
    post.position.set(sx * 0.55, y / 2 + 0.15, -0.12);
    post.rotation.z = sx * 0.28;
    g.add(post);
  }
  // 바퀴 그림 (캔버스)
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  const cx = S / 2;
  const R = S / 2 - 4;
  const step = (Math.PI * 2) / WHEEL_N;
  WHEEL_SEGMENTS.forEach((id, i) => {
    const k = WHEEL_KIND_BY_ID[id];
    const a0 = (i - 0.5) * step - Math.PI / 2;
    c.beginPath();
    c.moveTo(cx, cx);
    c.arc(cx, cx, R, a0, a0 + step);
    c.closePath();
    c.fillStyle = k.color;
    c.fill();
    c.strokeStyle = 'rgba(40, 24, 0, .55)';
    c.lineWidth = 3;
    c.stroke();
    c.save();
    c.translate(cx, cx);
    c.rotate(i * step);
    c.fillStyle = id === 'x2' ? '#3a2a10' : '#fff';
    c.font = `900 ${id === 'x60' ? 44 : 40}px Georgia, serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(k.label, 0, -R * 0.84);
    c.restore();
  });
  // 가운데 원판
  const grad = c.createRadialGradient(cx, cx, 0, cx, cx, R * 0.42);
  grad.addColorStop(0, '#3a1458');
  grad.addColorStop(1, '#14061f');
  c.beginPath();
  c.arc(cx, cx, R * 0.42, 0, Math.PI * 2);
  c.fillStyle = grad;
  c.fill();
  c.lineWidth = 10;
  c.strokeStyle = '#d4af37';
  c.stroke();
  c.fillStyle = '#ffd166';
  c.textAlign = 'center';
  c.font = '900 64px Georgia, serif';
  c.fillText('MONEY', cx, cx - 30);
  c.fillText('WHEEL', cx, cx + 50);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const wheel = new THREE.Group();
  wheel.name = 'mwheel';
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(r, 96),
    new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: '#ffffff', emissiveIntensity: 0.22, roughness: 0.45 }),
  );
  face.position.z = 0.051;
  const back = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.1, 96), mat.dark);
  back.rotation.x = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 12, 96), mat.gold);
  rim.position.z = 0.03;
  wheel.add(back, face, rim);
  // 칸 경계 못
  const pegGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.06, 8);
  for (let i = 0; i < WHEEL_N; i++) {
    const a = (i + 0.5) * step;
    const peg = new THREE.Mesh(pegGeo, mat.gold);
    peg.rotation.x = Math.PI / 2;
    peg.position.set(Math.sin(a) * r * 0.97, Math.cos(a) * r * 0.97, 0.08);
    wheel.add(peg);
  }
  const hub = new THREE.Mesh(new THREE.SphereGeometry(0.09, 24, 16), mat.gold);
  hub.position.z = 0.06;
  wheel.add(hub);
  wheel.position.set(0, y, 0);
  g.add(wheel);
  // 위의 화살표 (고정)
  const pointer = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 4), new THREE.MeshStandardMaterial({ color: '#ff4f6a', roughness: 0.3, metalness: 0.4 }));
  pointer.rotation.z = Math.PI;
  pointer.position.set(0, y + r + 0.06, 0.12);
  pointer.name = 'mwheel-pointer';
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), mat.gold);
  cap.position.set(0, y + r + 0.17, 0.12);
  g.add(pointer, cap);
  return g;
}

/** 식보 트레이: 크기가 서버 물리와 똑같아야 해서 Blender 모델이 있어도 항상 코드로 만든다 (shared/dice.ts) */
export function sicboTray(): THREE.Group {
  const g = new THREE.Group();
  const tray = new THREE.Group();
  tray.position.y = TABLE_TOP_Y;
  tray.name = 'tray';

  const { width, depth, wallHeight, rimHeight, wallThickness: t } = TRAY;
  const feltFloor = new THREE.Mesh(softBox(width, 0.01, depth), mat.felt('#0f4d36'));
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
    const r = new THREE.Mesh(softBox(sx, rimHeight, sz), mat.wood);
    r.position.set(x, rimHeight / 2, z);
    tray.add(r);
    // 유리 벽 (물리 벽과 같은 높이)
    const glass = new THREE.Mesh(softBox(sx * 0.4, wallHeight - rimHeight, sz === t ? sz * 0.4 : sz), mat.glass);
    glass.position.set(x, rimHeight + (wallHeight - rimHeight) / 2, z);
    glass.userData.noShadow = true;
    glass.renderOrder = 2;
    tray.add(glass);
  }
  // 유리 뚜껑
  const lid = new THREE.Mesh(softBox(width + 2 * t, 0.01, depth + 2 * t), mat.glass);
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
