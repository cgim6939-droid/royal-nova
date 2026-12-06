// 탈 수 있는 차 모델. 앞이 -z (아바타가 보는 방향과 같다).
// 상점 차는 블렌더로 만든 glb (scene/carGlb.ts, shared/cars.ts 의 model). 렌터카와, glb 를 받는 동안 잠깐은 아래 코드로 만든 모양 (body 로 고른다).
// 매끈한 옆 윤곽 몸체 + 유리 캐빈, 스포크 휠과 캘리퍼, LED 등, 미러, 머플러, 차마다 다른 도장(줄무늬·카본·네온).
// userData.wheels / userData.steer 로 바퀴가 구르고 앞바퀴가 꺾인다 (animateCar).

import * as THREE from 'three';
import type { CarDef } from '../../../shared/cars.ts';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { softBox } from './soft.ts';
import { bakeStatic } from './bake.ts';
import { buildGlbCar, carReady, loadCar } from './carGlb.ts';

/** 밀어낸 도형의 면을 매끈하게 (꼭짓점을 합쳐 법선을 고르게) */
function smooth(g: THREE.BufferGeometry) {
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-4);
  m.computeVertexNormals();
  g.dispose();
  return m;
}

interface Dim { L: number; W: number; H: number; cabin: [number, number]; rake: [number, number]; wheel: number; spoiler: boolean }
const DIMS: Record<CarDef['body'], Dim> = {
  // cabin: 차 길이 대비 [앞유리 시작, 뒷유리 끝], rake: 유리 기울기(앞, 뒤)
  compact: { L: 3.7, W: 1.7, H: 1.45, cabin: [-0.26, 0.36], rake: [0.8, 0.6], wheel: 0.33, spoiler: false },
  sedan: { L: 4.7, W: 1.84, H: 1.42, cabin: [-0.2, 0.28], rake: [0.85, 0.75], wheel: 0.35, spoiler: false },
  suv: { L: 4.8, W: 1.98, H: 1.76, cabin: [-0.22, 0.4], rake: [0.75, 0.4], wheel: 0.4, spoiler: false },
  sport: { L: 4.45, W: 1.92, H: 1.24, cabin: [-0.14, 0.26], rake: [0.95, 1.1], wheel: 0.36, spoiler: true },
  super: { L: 4.6, W: 2.02, H: 1.12, cabin: [-0.1, 0.2], rake: [1.05, 1.0], wheel: 0.37, spoiler: true },
  hyper: { L: 4.85, W: 2.08, H: 1.08, cabin: [-0.04, 0.18], rake: [1.1, 1.05], wheel: 0.38, spoiler: true },
};

/** 차마다 다른 꾸밈 */
interface Style { rim: 'chrome' | 'black' | 'gold'; spokes: number; caliper: string; stripe?: string; neon?: string; carbonRoof?: boolean; twoTone?: string; rails?: boolean }
const STYLE: Record<CarDef['body'], Style> = {
  compact: { rim: 'chrome', spokes: 6, caliper: '#555a63', twoTone: '#f4f4f4' },
  sedan: { rim: 'chrome', spokes: 10, caliper: '#555a63' },
  suv: { rim: 'black', spokes: 6, caliper: '#c8102e', rails: true },
  sport: { rim: 'black', spokes: 5, caliper: '#f2c94c', stripe: '#f4f4f4' },
  super: { rim: 'gold', spokes: 10, caliper: '#c8102e', carbonRoof: true, stripe: '#111114' },
  hyper: { rim: 'chrome', spokes: 5, caliper: '#a855f7', carbonRoof: true, neon: '#b56bff' },
};

const glass = new THREE.MeshPhysicalMaterial({ color: '#141c28', roughness: 0.04, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.02 });
const tire = new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.9 });
const chrome = new THREE.MeshStandardMaterial({ color: '#e6e8ec', roughness: 0.12, metalness: 1 });
const blackRim = new THREE.MeshStandardMaterial({ color: '#1b1c20', roughness: 0.3, metalness: 0.8 });
const goldRim = new THREE.MeshStandardMaterial({ color: '#d4af37', roughness: 0.2, metalness: 1 });
const trim = new THREE.MeshStandardMaterial({ color: '#0d0d10', roughness: 0.45, metalness: 0.3 });
const carbon = new THREE.MeshPhysicalMaterial({ color: '#16161a', roughness: 0.35, metalness: 0.4, clearcoat: 1 });
const disc = new THREE.MeshStandardMaterial({ color: '#7d8088', roughness: 0.4, metalness: 0.9 });
const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.35, 2.1), toneMapped: false });
const TAIL_ON = new THREE.Color(1.1, 0.05, 0.08);
const TAIL_BRAKE = new THREE.Color(3.2, 0.15, 0.2);
const well = new THREE.MeshStandardMaterial({ color: '#060607', roughness: 0.95 });
const wellBack = new THREE.MeshStandardMaterial({ color: '#060607', roughness: 0.95, side: THREE.BackSide });
const vent = new THREE.MeshStandardMaterial({ color: '#08080a', roughness: 0.6, metalness: 0.3 });

/** 번호판: 노란 바탕에 NOVA (모든 차가 같이 쓴다) */
let plate: THREE.Material | null = null;
function plateMat() {
  if (plate) return plate;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const x = c.getContext('2d')!;
  x.fillStyle = '#f2f2ee';
  x.fillRect(0, 0, 256, 64);
  x.strokeStyle = '#1a1a1a';
  x.lineWidth = 4;
  x.strokeRect(3, 3, 250, 58);
  x.fillStyle = '#1b2a6b';
  x.fillRect(6, 6, 30, 52);
  x.fillStyle = '#1a1a1a';
  x.font = 'bold 40px sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('NOVA 777', 146, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  plate = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
  return plate;
}

/** 라이트 빛 번짐: 둥근 그라디언트 스프라이트 (모든 차가 같이 쓴다) */
let glowTex: THREE.Texture | null = null;
function glow(color: string, size: number): THREE.Sprite {
  if (!glowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d')!;
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,.45)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
    glowTex = new THREE.CanvasTexture(c);
  }
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }));
  sp.scale.setScalar(size);
  sp.userData.noShadow = true;
  return sp;
}
const caliperMats = new Map<string, THREE.Material>();
const caliperMat = (c: string) => {
  let m = caliperMats.get(c);
  if (!m) caliperMats.set(c, (m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.3 })));
  return m;
};

/** 옆에서 본 사다리꼴(위가 둥근)을 폭만큼 밀어 다듬은 유리 캐빈 */
function cabinGeo(d: Dim, y0: number, hc: number): THREE.BufferGeometry {
  const zf = d.L * d.cabin[0], zr = d.L * d.cabin[1];
  const s = new THREE.Shape();
  s.moveTo(zf - d.rake[0] * 0.6, 0);
  s.quadraticCurveTo(zf - d.rake[0] * 0.05, hc * 0.75, zf + d.rake[0] * 0.4, hc);
  s.lineTo(zr - d.rake[1] * 0.4, hc);
  s.quadraticCurveTo(zr + d.rake[1] * 0.05, hc * 0.8, zr + d.rake[1] * 0.3, 0);
  s.closePath();
  const bevel = 0.16;
  const depth = d.W * 0.84 - bevel * 2;
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 6, curveSegments: 8 });
  g.rotateY(-Math.PI / 2);
  g.translate(depth / 2, y0, 0);
  return smooth(g);
}

/** 옆 윤곽(둥근 코, 낮은 보닛, 올라간 트렁크)을 폭만큼 밀어낸 몸체. 바닥이 y=0 */
function bodyGeo(d: Dim, bodyH: number, hood: number, width: number, bev = 0.14): THREE.BufferGeometry {
  const L2 = d.L / 2;
  const p = new THREE.Shape();
  p.moveTo(-L2 + 0.25, 0);
  p.lineTo(L2 - 0.25, 0);
  p.quadraticCurveTo(L2 + 0.02, 0, L2, bodyH * 0.5);
  p.quadraticCurveTo(L2 - 0.02, bodyH, L2 - 0.4, bodyH);
  p.lineTo(d.L * d.cabin[0], bodyH);
  p.quadraticCurveTo(-L2 + 0.9, hood, -L2 + 0.35, hood * 0.92);
  p.quadraticCurveTo(-L2 - 0.02, hood * 0.8, -L2, hood * 0.35);
  p.quadraticCurveTo(-L2 + 0.02, 0, -L2 + 0.25, 0);
  const g = new THREE.ExtrudeGeometry(p, { depth: width - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 5, curveSegments: 12 });
  g.rotateY(-Math.PI / 2);
  g.translate((width - bev * 2) / 2, 0, 0);
  return smooth(g);
}

/** 바퀴 하나: 둥근 타이어 + 스포크 휠 + 디스크 + 캘리퍼. 굴러가는 건 spin 그룹 */
function wheel(r: number, side: number, st: Style): { root: THREE.Group; spin: THREE.Group } {
  const root = new THREE.Group();
  const spin = new THREE.Group();
  root.add(spin);
  const w = 0.27;
  const t = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.03, r - 0.03, w, 28), tire);
  t.rotation.z = Math.PI / 2;
  spin.add(t);
  for (const s of [-1, 1]) {
    const edge = new THREE.Mesh(new THREE.TorusGeometry(r - 0.045, 0.045, 8, 28), tire);
    edge.rotation.y = Math.PI / 2;
    edge.position.x = s * (w / 2 - 0.02);
    spin.add(edge);
  }
  const rimMat = st.rim === 'chrome' ? chrome : st.rim === 'gold' ? goldRim : blackRim;
  const face = side * (w / 2 + 0.005);
  // 림 테두리
  const lip = new THREE.Mesh(new THREE.TorusGeometry(r * 0.7, 0.025, 6, 28), chrome);
  lip.rotation.y = Math.PI / 2;
  lip.position.x = face;
  spin.add(lip);
  // 스포크
  for (let k = 0; k < st.spokes; k++) {
    const a = (k / st.spokes) * Math.PI * 2;
    const sp = new THREE.Mesh(softBox(0.04, r * 0.62, st.spokes > 6 ? 0.045 : 0.075), rimMat);
    sp.position.set(face, Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36);
    sp.rotation.x = a;
    spin.add(sp);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.16, r * 0.16, 0.05, 16), rimMat);
  hub.rotation.z = Math.PI / 2;
  hub.position.x = face;
  spin.add(hub);
  // 디스크와 캘리퍼는 구르지 않는다
  const dsk = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.58, r * 0.58, 0.03, 24), disc);
  dsk.rotation.z = Math.PI / 2;
  dsk.position.x = side * (w / 2 - 0.06);
  root.add(dsk);
  const cal = new THREE.Mesh(softBox(0.07, r * 0.42, r * 0.26), caliperMat(st.caliper));
  cal.position.set(side * (w / 2 - 0.03), r * 0.36, -r * 0.2);
  root.add(cal);
  return { root, spin };
}

/** color: 차고에서 칠한 색 (없으면 출고 색) */
/** 차 한 대. glb 가 있으면 그걸, 아직 받는 중이면 코드 모양을 먼저 보여 주고 다 받으면 바꿔 끼운다 */
export function carModel(def: CarDef, color = def.color): THREE.Group {
  const g = new THREE.Group();
  g.name = 'car';
  const put = (inner: THREE.Object3D, data: Record<string, unknown>) => {
    for (const c of [...g.children]) {
      g.remove(c);
      c.traverse((o) => {
        if (!o.userData.shared) (o as THREE.Mesh).geometry?.dispose();
      });
    }
    g.add(inner);
    // carId·color 처럼 밖에서 붙인 값은 두고 차 모양 정보만 바꾼다
    Object.assign(g.userData, { flames: undefined, tailGlows: undefined }, data);
    for (const f of (g.userData.onSwap as (() => void)[] | undefined) ?? []) f();
  };
  const glb = (src: THREE.Object3D) => {
    const tail = new THREE.MeshBasicMaterial({ color: TAIL_ON.clone(), toneMapped: false });
    const c = buildGlbCar(src, color, tail, def.body === 'hyper');
    // glb 형태는 같은 차끼리 같이 쓰니 버리지 않는다
    c.root.traverse((o) => (o.userData.shared = true));
    put(c.root, { tail, wheels: c.spins, steer: c.steer, wheelR: c.wheelR, dims: c.dims, glb: true });
  };
  const src = def.model ? carReady(def.model) : undefined;
  if (src) glb(src);
  else {
    const p = proceduralCar(def, color);
    put(p, { ...p.userData });
    if (def.model) void loadCar(def.model).then((s) => s && glb(s));
  }
  return g;
}

/** 차를 버릴 때: 같은 차끼리 같이 쓰는 glb 형태는 남긴다 */
export function disposeCar(car: THREE.Object3D) {
  car.userData.onSwap = [];
  car.traverse((o) => {
    if (!o.userData.shared) (o as THREE.Mesh).geometry?.dispose();
  });
}

/** glb 로 바뀌었을 때 할 일 (고스트처럼 재질을 바꿔 쓰는 곳). 이미 glb 면 바로 */
export function onCarSwap(car: THREE.Object3D, fn: () => void) {
  ((car.userData.onSwap ??= []) as (() => void)[]).push(fn);
  fn();
}

function proceduralCar(def: CarDef, color = def.color): THREE.Group {
  const d = DIMS[def.body];
  const st = STYLE[def.body];
  const g = new THREE.Group();
  g.name = 'car';
  const paint = new THREE.MeshPhysicalMaterial({
    color, roughness: 0.16, metalness: 0.7, clearcoat: 1, clearcoatRoughness: 0.03,
    ...(def.body === 'hyper' ? { iridescence: 0.6, iridescenceIOR: 1.6 } : {}),
  });
  const clear = d.wheel * 0.55;
  const bodyH = d.H * (def.body === 'suv' ? 0.5 : 0.44);
  const low = def.body === 'super' || def.body === 'hyper' || def.body === 'sport';
  const hood = bodyH * (low ? 0.64 : 0.88);
  const L2 = d.L / 2;
  // 테일라이트는 차마다 따로 (브레이크 밟으면 밝아진다)
  const tailMat = new THREE.MeshBasicMaterial({ color: TAIL_ON.clone(), toneMapped: false });
  g.userData.tail = tailMat;

  // ── 몸체 ──
  const body = new THREE.Mesh(bodyGeo(d, bodyH, hood, d.W), paint);
  body.position.y = clear;
  g.add(body);
  // 레이싱 줄무늬 두 줄: 몸체보다 아주 살짝 높은 좁은 띠
  if (st.stripe) {
    const sm = new THREE.MeshPhysicalMaterial({ color: st.stripe, roughness: 0.2, metalness: 0.3, clearcoat: 1 });
    for (const sx of [-1, 1]) {
      const band = new THREE.Mesh(bodyGeo(d, bodyH + 0.012, hood + 0.012, 0.2, 0.04), sm);
      band.position.set(sx * 0.17, clear - 0.006, 0);
      band.scale.z = 1.004;
      g.add(band);
    }
  }
  // 옆 스커트 + 앞 립 + 뒤 디퓨저
  for (const sx of [-1, 1]) {
    const skirt = new THREE.Mesh(softBox(0.08, 0.1, d.L * 0.5), low ? carbon : trim);
    skirt.position.set(sx * (d.W / 2 + 0.02), clear + 0.04, 0);
    g.add(skirt);
  }
  const lip = new THREE.Mesh(softBox(d.W * 0.92, 0.05, 0.3), low ? carbon : trim);
  lip.position.set(0, clear - 0.01, -L2 + 0.1);
  g.add(lip);
  if (low) {
    for (let k = -2; k <= 2; k++) {
      const fin = new THREE.Mesh(softBox(0.03, 0.14, 0.32), carbon);
      fin.position.set(k * 0.24, clear + 0.03, L2 - 0.02);
      g.add(fin);
    }
  }

  // ── 캐빈 ──
  const y0 = clear + bodyH - 0.04;
  const hc = d.H - y0;
  g.add(new THREE.Mesh(cabinGeo(d, y0, hc * 0.92), glass));
  const roofL = d.L * (d.cabin[1] - d.cabin[0]) * 0.55;
  const roofZ = (d.L * (d.cabin[0] + d.cabin[1])) / 2;
  const roofMat = st.carbonRoof ? carbon : st.twoTone ? new THREE.MeshPhysicalMaterial({ color: st.twoTone, roughness: 0.2, metalness: 0.3, clearcoat: 1 }) : paint;
  const roof = new THREE.Mesh(softBox(d.W * 0.74, 0.05, roofL), roofMat);
  roof.position.set(0, y0 + hc * 0.92 + 0.07, roofZ);
  g.add(roof);
  // 유리 아래 크롬 띠
  for (const sx of [-1, 1]) {
    const line = new THREE.Mesh(softBox(0.025, 0.025, roofL * 1.5), chrome);
    line.position.set(sx * d.W * 0.43, y0 + 0.03, roofZ);
    g.add(line);
  }
  if (st.rails) {
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(softBox(0.05, 0.05, roofL * 0.95), chrome);
      rail.position.set(sx * d.W * 0.32, y0 + hc * 0.92 + 0.14, roofZ);
      g.add(rail);
    }
  }
  // 사이드 미러
  for (const sx of [-1, 1]) {
    const mirror = new THREE.Mesh(softBox(0.18, 0.1, 0.12), st.carbonRoof ? carbon : paint);
    mirror.position.set(sx * (d.W / 2 + 0.06), y0 + 0.12, d.L * d.cabin[0] + 0.2);
    g.add(mirror);
  }

  // ── 등 ──
  for (const sx of [-1, 1]) {
    // LED 헤드램프: 얇고 긴 눈매 + 아래 주간등
    const h = new THREE.Mesh(softBox(d.W * 0.24, low ? 0.045 : 0.08, 0.05), headMat);
    h.position.set(sx * d.W * 0.31, clear + hood * 0.58, -L2 - 0.11);
    h.rotation.z = low ? sx * -0.12 : 0;
    g.add(h);
    const drl = new THREE.Mesh(softBox(d.W * 0.1, 0.03, 0.04), headMat);
    drl.position.set(sx * d.W * 0.36, clear + hood * 0.36, -L2 - 0.12);
    g.add(drl);
  }
  if (low) {
    // 가로로 이어진 테일라이트 바
    const bar = new THREE.Mesh(softBox(d.W * 0.86, 0.045, 0.04), tailMat);
    bar.position.set(0, clear + bodyH * 0.64, L2 + 0.115);
    g.add(bar);
  } else {
    for (const sx of [-1, 1]) {
      const t = new THREE.Mesh(softBox(d.W * 0.24, 0.09, 0.05), tailMat);
      t.position.set(sx * d.W * 0.31, clear + bodyH * 0.64, L2 + 0.11);
      g.add(t);
    }
  }
  // 빛 번짐
  const tailGlows: THREE.Sprite[] = [];
  for (const sx of [-1, 1]) {
    const hg = glow('#fff2d0', low ? 0.55 : 0.7);
    hg.position.set(sx * d.W * 0.31, clear + hood * 0.58, -L2 - 0.18);
    const tg = glow('#ff2a3a', 0.45);
    tg.position.set(sx * d.W * 0.31, clear + bodyH * 0.64, L2 + 0.17);
    tg.material.opacity = 0.25;
    g.add(hg, tg);
    tailGlows.push(tg);
  }
  g.userData.tailGlows = tailGlows;
  // 그릴
  const grille = new THREE.Mesh(softBox(d.W * (low ? 0.6 : 0.42), bodyH * (low ? 0.18 : 0.3), 0.05), trim);
  grille.position.set(0, clear + hood * 0.24, -L2 - 0.12);
  g.add(grille);
  // 머플러
  const pipes = low ? [-0.3, -0.18, 0.18, 0.3] : [0.35];
  for (const x of pipes) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.18, 14, 1, true), chrome);
    p.rotation.x = Math.PI / 2;
    p.position.set(x * d.W, clear + 0.06, L2 + 0.1);
    g.add(p);
  }
  // 가속할 때 머플러 불꽃 (스포츠카 이상)
  if (low) {
    const flames: THREE.Mesh[] = [];
    const fm = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 0.75, 0.15), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    for (const x of pipes) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.4, 10, 1, true), fm);
      f.geometry.translate(0, 0.2, 0); // 굵은 쪽이 머플러, 뾰족한 끝이 뒤로
      f.rotation.x = Math.PI / 2;
      f.position.set(x * d.W, clear + 0.06, L2 + 0.2);
      f.visible = false;
      f.userData.noShadow = true;
      f.userData.noDeform = true;
      g.add(f);
      flames.push(f);
    }
    g.userData.flames = flames;
  }
  // 옆 에어 인테이크 (문 뒤) + 보닛 벤트
  if (low) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.lineTo(0.8, 0.02);
    sh.lineTo(0.66, bodyH * 0.55);
    sh.lineTo(0.12, bodyH * 0.42);
    sh.closePath();
    const ig = new THREE.ShapeGeometry(sh);
    for (const sx of [-1, 1]) {
      const m = new THREE.Mesh(ig, vent);
      m.rotation.y = sx * Math.PI / 2;
      m.position.set(sx * (d.W / 2 + 0.006), clear + bodyH * 0.22, d.L * d.cabin[1] + (sx > 0 ? 0.8 : 0) - 0.25);
      m.userData.noShadow = true;
      g.add(m);
    }
    for (const sx of [-1, 1]) {
      const v = new THREE.Mesh(softBox(0.22, 0.02, 0.5), vent);
      v.position.set(sx * 0.28, clear + hood * 0.95 + 0.01, -L2 + 0.95);
      v.rotation.x = 0.1;
      g.add(v);
    }
  }

  // ── 스포일러 ──
  if (d.spoiler) {
    const wing = new THREE.Mesh(softBox(d.W * 0.92, 0.05, 0.38), def.body === 'sport' ? paint : carbon);
    wing.position.set(0, clear + bodyH + 0.32, L2 - 0.28);
    wing.rotation.x = -0.08;
    g.add(wing);
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(softBox(0.05, 0.32, 0.12), carbon);
      post.position.set(sx * d.W * 0.3, clear + bodyH + 0.16, L2 - 0.28);
      g.add(post);
      const plate = new THREE.Mesh(softBox(0.02, 0.14, 0.42), carbon);
      plate.position.set(sx * d.W * 0.46, clear + bodyH + 0.34, L2 - 0.28);
      g.add(plate);
    }
  }

  // ── 네온 (하이퍼카): 옆 라인 + 바닥 빛 ──
  if (st.neon) {
    const nm = new THREE.MeshBasicMaterial({ color: new THREE.Color(st.neon).multiplyScalar(2.2), toneMapped: false });
    for (const sx of [-1, 1]) {
      const line = new THREE.Mesh(softBox(0.02, 0.025, d.L * 0.7), nm);
      line.position.set(sx * (d.W / 2 + 0.005), clear + bodyH * 0.42, 0);
      g.add(line);
    }
    const under = new THREE.Mesh(new THREE.PlaneGeometry(d.W * 1.3, d.L * 1.1), new THREE.MeshBasicMaterial({ color: st.neon, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
    under.rotation.x = -Math.PI / 2;
    under.position.y = 0.03;
    under.userData.noShadow = true;
    g.add(under);
  }
  // ── 번호판 (앞·뒤) ──
  for (const front of [true, false]) {
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.12), plateMat());
    plate.position.set(0, clear + (front ? hood * 0.16 : bodyH * 0.3), front ? -L2 - 0.15 : L2 + 0.15);
    if (front) plate.rotation.y = Math.PI;
    plate.userData.noShadow = true;
    g.add(plate);
  }
  // ── 슈퍼·하이퍼: 앞 LED 바 (헤드램프를 잇는 얇은 빛) ──
  if (def.body === 'super' || def.body === 'hyper') {
    const bar = new THREE.Mesh(softBox(d.W * 0.5, 0.018, 0.03), headMat);
    bar.position.set(0, clear + hood * 0.66, -L2 - 0.115);
    g.add(bar);
  }

  // ── 몸체 다듬기: 앞은 좁고, 뒷바퀴 위는 불룩하고, 위로 갈수록 안쪽으로 (바퀴 빼고 전부 같은 모양으로) ──
  const wz0 = d.L * 0.33;
  const shapeX = (y: number, z: number) => {
    const yb = Math.min(2, Math.max(0, (y - clear) / bodyH));
    const zf = Math.min(1, Math.max(0, -z / L2));
    const zr = Math.min(1, Math.max(0, z / L2));
    let k = 1 - 0.055 * yb * yb; // 위로 갈수록 좁게 (텀블홈)
    k *= 1 - 0.07 * zf * zf; // 코는 좁게
    k *= 1 - 0.04 * zr * zr * zr;
    const band = Math.exp(-(((yb - 0.45) / 0.38) ** 2));
    k *= 1 + (low ? 0.05 : 0.03) * Math.exp(-(((z - wz0) / 0.6) ** 2)) * band; // 뒷바퀴 위 근육
    k *= 1 + 0.022 * Math.exp(-(((z + wz0) / 0.55) ** 2)) * band;
    return k;
  };
  for (const o of [...g.children]) {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.noDeform) continue;
    mesh.updateMatrix();
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrix);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * shapeX(pos.getY(i), pos.getZ(i)));
    geo.computeVertexNormals();
    mesh.geometry = geo;
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.set(1, 1, 1);
  }

  // ── 바퀴 ──
  const wx = d.W / 2 - 0.08, wz = d.L * 0.33;
  const spins: THREE.Group[] = [];
  const steer: THREE.Group[] = [];
  const wheelRoots: THREE.Group[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const { root, spin } = wheel(d.wheel, sx, st);
    root.position.set(sx * wx, d.wheel, sz * wz);
    g.add(root);
    // 바퀴 뒤 검은 휠하우스: 바퀴가 몸체 안으로 들어가 보이게
    const R = d.wheel + 0.07;
    // 몸체 윗면보다 높은 곳은 잘라 낸다 (위에서 봤을 때 판이 튀어나오지 않게)
    const top = clear + bodyH * (sz < 0 ? hood / bodyH : 1) - d.wheel - 0.03;
    const wh = new THREE.Shape();
    wh.moveTo(-R, clear - d.wheel - 0.01);
    for (let k = 0; k <= 24; k++) {
      const a = Math.PI - (k / 24) * Math.PI;
      wh.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    }
    wh.lineTo(R, clear - d.wheel - 0.01);
    wh.closePath();
    const wm = new THREE.Mesh(new THREE.ShapeGeometry(wh, 16), well);
    wm.rotation.y = sx * Math.PI / 2;
    const side = (d.W / 2) * shapeX(d.wheel, sz * wz);
    wm.position.set(sx * (side + 0.004), d.wheel, sz * wz);
    wm.userData.noShadow = true;
    g.add(wm);
    // 펜더 테두리 (얇은 몸체색 띠)
    const lipR = new THREE.Mesh(new THREE.TorusGeometry(R + 0.01, 0.03, 6, 20, Math.PI), st.carbonRoof ? carbon : paint);
    lipR.rotation.y = Math.PI / 2;
    lipR.position.set(sx * (side + 0.015), d.wheel, sz * wz);
    g.add(lipR);
    // 바퀴가 몸체 위로 솟으면 몸체색 펜더가 위를 덮는다 (근육질 휠 아치)
    if (top < R) {
      const inner = wx - 0.17, outer = side + 0.03;
      const len = outer - inner;
      const shell = new THREE.CylinderGeometry(R + 0.02, R + 0.02, len, 24, 1, true, 0, Math.PI);
      shell.rotateZ(Math.PI / 2);
      const f = new THREE.Mesh(shell, paint);
      f.position.set(sx * (inner + len / 2), d.wheel, sz * wz);
      g.add(f);
      const inside = new THREE.Mesh(shell, wellBack);
      inside.position.copy(f.position);
      inside.scale.setScalar(0.985);
      g.add(inside);
    }
    spins.push(spin);
    wheelRoots.push(root);
    if (sz < 0) steer.push(root);
  }
  g.userData.wheels = spins;
  g.userData.steer = steer;
  g.userData.wheelR = d.wheel;
  g.userData.dims = { W: d.W, L: d.L };

  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !o.userData.noShadow) o.castShadow = true;
  });
  // 성능: 차 한 대가 부품마다 따로 그려져 90번 가까이 그리던 걸 재질별로 합친다.
  // 움직이는 것(바퀴·불꽃)과 색이 바뀌는 테일라이트는 따로 둔다.
  for (const s of spins) {
    s.userData.dynamic = true;
    bakeStatic(s);
  }
  for (const r of wheelRoots) {
    r.userData.dynamic = true;
    bakeStatic(r);
  }
  for (const f of (g.userData.flames as THREE.Mesh[] | undefined) ?? []) f.userData.dynamic = true;
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === tailMat) o.userData.dynamic = true;
  });
  bakeStatic(g);
  return g;
}

/** 굴러가는 바퀴와 꺾이는 앞바퀴 (speed: m/s, 앞으로 갈 때 +) */
export function animateCar(car: THREE.Object3D, dt: number, speed: number, steer: number) {
  const spins = car.userData.wheels as THREE.Group[] | undefined;
  if (!spins) return;
  const r = car.userData.wheelR as number;
  for (const s of spins) s.rotation[(s.userData.axis as 'x' | 'z' | undefined) ?? 'x'] -= (speed * dt) / r;
  const want = THREE.MathUtils.clamp(steer * 0.45, -0.45, 0.45);
  for (const s of car.userData.steer as THREE.Group[]) s.rotation.y += (want - s.rotation.y) * Math.min(1, dt * 10);
  // 속도 변화로 브레이크·가속을 알아낸다 (남의 차도 똑같이)
  const prev = (car.userData.prevSpeed as number | undefined) ?? speed;
  const acc = dt > 0 ? (speed - prev) / dt : 0;
  car.userData.prevSpeed = speed;
  const a = ((car.userData.acc as number | undefined) ?? 0) * 0.85 + acc * 0.15;
  car.userData.acc = a;
  const braking = a < -2.5 && speed > 0.5;
  const tail = car.userData.tail as THREE.MeshBasicMaterial | undefined;
  if (tail) tail.color.copy(braking ? TAIL_BRAKE : TAIL_ON);
  for (const tg of (car.userData.tailGlows as THREE.Sprite[] | undefined) ?? []) tg.material.opacity = braking ? 0.85 : 0.25;
  const flames = car.userData.flames as THREE.Mesh[] | undefined;
  if (flames) {
    const on = a > 3 && speed > 2;
    for (const f of flames) {
      f.visible = on && Math.random() > 0.25;
      f.scale.set(1, 0.6 + Math.random() * 0.8, 1);
    }
  }
}
