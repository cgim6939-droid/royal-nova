// 피규어 캐릭터: 머리가 살짝 큰 6등신, 유광 플라스틱, 관절 구조.
// 정면은 -z. 발바닥이 y=0. 걷기·달리기·숨쉬기·주변 둘러보기·폰 보기·리액션 동작을 절차적으로 만든다.

import * as THREE from 'three';
import { mergeChildren, skinRigid } from './bake.ts';
import { CLOTH_COLORS, HAIR_COLORS, SKIN_TONES, type Appearance, type Look } from '../../../shared/look.ts';

// ───────── 공유 지오메트리 캐시 (피규어 여러 개가 같이 씀) ─────────
const geoCache = new Map<string, THREE.BufferGeometry>();
function geo<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  let g = geoCache.get(key);
  if (!g) {
    g = make();
    geoCache.set(key, g);
  }
  return g as T;
}
const capsule = (r: number, len: number) => geo(`cap${r}_${len}`, () => new THREE.CapsuleGeometry(r, len, 6, 16));
const sphere = (r: number, w = 20, h = 14) => geo(`sph${r}_${w}`, () => new THREE.SphereGeometry(r, w, h));
const cyl = (rt: number, rb: number, h: number, s = 20) => geo(`cyl${rt}_${rb}_${h}_${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
const box = (w: number, h: number, d: number) => geo(`box${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d));
const torus = (r: number, t: number, arc = Math.PI * 2) => geo(`tor${r}_${t}_${arc}`, () => new THREE.TorusGeometry(r, t, 8, 24, arc));

type JointName =
  | 'hips' | 'spine' | 'neck' | 'head'
  | 'lShoulder' | 'lElbow' | 'lHand' | 'rShoulder' | 'rElbow' | 'rHand'
  | 'lHip' | 'lKnee' | 'lFoot' | 'rHip' | 'rKnee' | 'rFoot';

export type Emote = 'celebrate' | 'clap' | 'sad' | 'shock' | 'cool' | 'wave';

export const EMOJI_EMOTE: Record<string, Emote> = {
  '🎉': 'celebrate', '🤑': 'celebrate', '🔥': 'celebrate', '👏': 'clap',
  '😭': 'sad', '💀': 'sad', '😱': 'shock', '😎': 'cool', '👋': 'wave',
};

interface Outfit {
  top: string;
  bottom: string;
  shoes: string;
  sole: string;
  longSleeve: boolean;
  kind: 'casual' | 'hoodie' | 'suit' | 'tux' | 'gold';
  topMetal?: number;
}

function outfitFor(look: Look): Outfit {
  const a = look.appearance;
  const top = CLOTH_COLORS[a.top];
  const bottom = CLOTH_COLORS[a.bottom];
  switch (look.equipped.outfit) {
    case 'hoodie':
      return { kind: 'hoodie', top, bottom, shoes: '#f4f4f4', sole: '#d84b3c', longSleeve: true };
    case 'suit':
      return { kind: 'suit', top: '#1f2a44', bottom: '#1f2a44', shoes: '#141416', sole: '#2a1a12', longSleeve: true };
    case 'tux':
      return { kind: 'tux', top: '#111114', bottom: '#111114', shoes: '#0c0c0e', sole: '#0c0c0e', longSleeve: true };
    case 'gold_suit':
      return { kind: 'gold', top: '#d4af37', bottom: '#c9a032', shoes: '#f4f4f4', sole: '#d4af37', longSleeve: true, topMetal: 0.85 };
    default:
      return { kind: 'casual', top, bottom, shoes: '#f4f4f4', sole: '#2b2b2e', longSleeve: false };
  }
}

export class Figure {
  readonly root = new THREE.Group();
  private j = {} as Record<JointName, THREE.Group>;
  private mats: THREE.MeshPhysicalMaterial[] = [];
  private ownGeos: THREE.BufferGeometry[] = [];
  private phoneObj: THREE.Group | null = null;
  private look: Look;
  private phase = Math.random() * 10;
  private time = Math.random() * 10;
  private walk = 0;
  private phoneOn = false;
  private emote: { kind: Emote; t: number } | null = null;
  private gaze = { yaw: 0, pitch: 0, next: 2 };
  private opacity = 1;
  /** 다음 프레임 목표 자세 */
  private target = new Map<JointName, THREE.Euler>();
  private bodyLift = 0;

  constructor(look: Look) {
    this.look = look;
    this.build();
    this.compact();
  }

  /** 재질이 같은 부품을 관절에 상관없이 하나로 합쳐(관절 = 뼈) 드로우콜을 줄인다 (캐릭터 하나 ~30 → ~8) */
  private compact() {
    this.ownGeos.push(...skinRigid(this.root, Object.values(this.j)));
  }

  setLook(look: Look) {
    this.look = look;
    // 관절 회전은 유지하고 몸만 다시 만든다
    const saved = new Map<JointName, THREE.Euler>();
    for (const [k, g] of Object.entries(this.j) as [JointName, THREE.Group][]) saved.set(k, g.rotation.clone());
    this.root.clear();
    this.phoneObj = null;
    for (const m of this.mats) m.dispose();
    for (const g of this.ownGeos) g.dispose();
    this.mats = [];
    this.ownGeos = [];
    this.build();
    this.compact();
    for (const [k, e] of saved) this.j[k]?.rotation.copy(e);
    this.setPhone(this.phoneOn);
    this.setOpacity(this.opacity);
  }

  // ───────── 재질 ─────────

  private mat(color: string, opts: { rough?: number; metal?: number; coat?: number; emissive?: string; ei?: number } = {}) {
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: opts.rough ?? 0.38,
      metalness: opts.metal ?? 0,
      clearcoat: opts.coat ?? 0.55,
      clearcoatRoughness: 0.25,
      emissive: opts.emissive ?? '#000000',
      emissiveIntensity: opts.ei ?? 1,
    });
    this.mats.push(m);
    return m;
  }

  private mesh(g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  }

  private joint(name: JointName, parent: THREE.Object3D, x: number, y: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    this.j[name] = g;
    return g;
  }

  // ───────── 몸 만들기 ─────────

  private build() {
    const a: Appearance = this.look.appearance;
    const f = a.body === 'f';
    const o = outfitFor(this.look);
    const skinHex = SKIN_TONES[a.skin];
    const skin = this.mat(skinHex, { rough: 0.45, coat: 0.35 });
    const skinShade = this.mat(new THREE.Color(skinHex).multiplyScalar(0.86).getStyle(), { rough: 0.5, coat: 0.2 });
    const hair = this.mat(HAIR_COLORS[a.hairColor], { rough: a.hair === 'slick' ? 0.22 : 0.48, coat: a.hair === 'slick' ? 1 : 0.4 });
    const top = this.mat(o.top, { rough: o.kind === 'gold' ? 0.28 : 0.55, metal: o.topMetal ?? 0, coat: o.kind === 'casual' || o.kind === 'hoodie' ? 0.2 : 0.6 });
    const bottom = this.mat(o.bottom, { rough: o.kind === 'gold' ? 0.3 : 0.6, metal: o.kind === 'gold' ? 0.8 : 0, coat: 0.2 });
    const shoe = this.mat(o.shoes, { rough: 0.3, coat: 0.9 });
    const sole = this.mat(o.sole, { rough: 0.6 });
    const white = this.mat('#f7f7f5', { rough: 0.5, coat: 0.3 });
    const black = this.mat('#0d0d10', { rough: 0.08, coat: 1 });

    const shoulderX = f ? 0.19 : 0.215;
    const chestR = f ? 0.17 : 0.195;
    const waistR = f ? 0.125 : 0.145;
    const hipX = f ? 0.105 : 0.095;
    const scale = f ? 0.96 : 1;
    this.root.scale.setScalar(scale);

    // 골반
    const hips = this.joint('hips', this.root, 0, 0.93, 0);
    const pelvis = this.mesh(capsule(0.14, 0.12), bottom, hips, 0, -0.02, 0);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.scale.set(f ? 1.05 : 1, 1, 0.78);
    // 뒷주머니
    const pocketMat = this.mat(new THREE.Color(o.bottom).multiplyScalar(0.8).getStyle(), { rough: 0.7, metal: o.kind === 'gold' ? 0.6 : 0 });
    for (const sx of [-1, 1]) {
      const pk = this.mesh(box(0.07, 0.075, 0.012), pocketMat, hips, sx * 0.065, -0.05, 0.106);
      pk.rotation.y = sx * 0.25;
    }
    // 벨트
    if (o.kind !== 'hoodie') {
      const belt = this.mesh(cyl(waistR + 0.012, waistR + 0.016, 0.035, 24), this.mat(o.kind === 'gold' ? '#111' : '#2a1d14', { rough: 0.3, coat: 0.9 }), hips, 0, 0.07, 0);
      belt.scale.z = 0.75;
      this.mesh(box(0.045, 0.03, 0.01), this.mat('#d4af37', { metal: 1, rough: 0.2 }), hips, 0, 0.07, -waistR * 0.76 - 0.006);
    }

    // 몸통 (가슴 쪽이 넓은 타원 기둥)
    const spine = this.joint('spine', hips, 0, 0.08, 0);
    const torso = this.mesh(cyl(chestR, waistR, 0.42, 28), top, spine, 0, 0.2, 0);
    torso.scale.z = 0.66;
    const shoulders = this.mesh(capsule(0.08, shoulderX * 2 - 0.12), top, spine, 0, 0.38, 0);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.scale.z = 0.85;
    if (f) {
      const bust = this.mesh(capsule(0.07, 0.12), top, spine, 0, 0.27, -0.06);
      bust.rotation.z = Math.PI / 2;
      bust.scale.set(1, 1, 0.7);
    }
    this.outfitDetails(o, spine, chestR, white, black);

    // 목과 머리
    const neck = this.joint('neck', spine, 0, 0.45, 0);
    this.mesh(cyl(0.05, 0.056, 0.1, 16), skinShade, neck, 0, 0.03, 0);
    const head = this.joint('head', neck, 0, 0.08, 0);
    const skull = this.mesh(sphere(0.135, 32, 24), skin, head, 0, 0.14, 0);
    skull.scale.set(1, 1.1, 1.04);
    // 턱선
    const jaw = this.mesh(sphere(0.1, 24, 16), skin, head, 0, 0.07, -0.025);
    jaw.scale.set(f ? 1.05 : 1.15, 0.8, 1);
    this.face(head, a, skin, hair, black);
    this.hairdo(head, a.hair, hair);
    // 귀
    for (const s of [-1, 1]) {
      const ear = this.mesh(sphere(0.03, 12, 10), skin, head, s * 0.135, 0.13, 0.005);
      ear.scale.set(0.45, 1, 0.75);
      if (f) this.mesh(sphere(0.01, 10, 8), this.mat('#d4af37', { metal: 1, rough: 0.15 }), head, s * 0.14, 0.1, 0.005);
    }

    // 팔
    for (const side of ['l', 'r'] as const) {
      const s = side === 'l' ? -1 : 1;
      const sh = this.joint(`${side}Shoulder`, spine, s * shoulderX, 0.38, 0);
      sh.rotation.z = s * 0.08;
      // 관절 링 (피규어 느낌)
      this.mesh(sphere(0.062, 16, 12), top, sh, 0, -0.01, 0);
      if (o.longSleeve) {
        this.mesh(capsule(0.056, 0.17), top, sh, 0, -0.13, 0);
      } else {
        this.mesh(cyl(0.064, 0.06, 0.11, 18), top, sh, 0, -0.06, 0);
        this.mesh(cyl(0.062, 0.062, 0.018, 18), this.mat(new THREE.Color(o.top).multiplyScalar(0.78).getStyle(), { rough: 0.7 }), sh, 0, -0.112, 0);
        this.mesh(capsule(0.048, 0.16), skin, sh, 0, -0.15, 0);
      }
      const el = this.joint(`${side}Elbow`, sh, 0, -0.27, 0);
      this.mesh(capsule(o.longSleeve ? 0.05 : 0.044, 0.15), o.longSleeve ? top : skin, el, 0, -0.1, 0);
      if (o.kind === 'suit' || o.kind === 'tux' || o.kind === 'gold') {
        this.mesh(cyl(0.047, 0.047, 0.03, 16), o.kind === 'gold' ? black : white, el, 0, -0.2, 0); // 셔츠 소매
      }
      const hand = this.joint(`${side}Hand`, el, 0, -0.24, 0);
      const palm = this.mesh(sphere(0.045, 16, 12), skin, hand, 0, -0.035, 0);
      palm.scale.set(0.78, 1.15, 0.52);
      const thumb = this.mesh(capsule(0.016, 0.035), skin, hand, -s * -0.03, -0.02, -0.018);
      thumb.rotation.z = s * 0.6;
      // 손가락 4개 (살짝 말린)
      for (let k = 0; k < 4; k++) {
        const fx = (k - 1.5) * 0.0145;
        const finger = this.mesh(capsule(0.0085, k === 0 || k === 3 ? 0.026 : 0.034), skin, hand, fx, -0.088 + (k === 0 || k === 3 ? 0.004 : 0), 0.004);
        finger.rotation.x = 0.35;
      }
      // 소매 끝단
      if (o.kind === 'hoodie') this.mesh(cyl(0.054, 0.05, 0.035, 16), this.mat(new THREE.Color(o.top).multiplyScalar(0.8).getStyle(), { rough: 0.8 }), el, 0, -0.2, 0);
      if (o.kind === 'suit' || o.kind === 'tux' || o.kind === 'gold') this.mesh(sphere(0.008), this.mat('#d4af37', { metal: 1, rough: 0.2 }), el, s * 0.045, -0.2, 0); // 커프스 단추
    }

    // 다리
    for (const side of ['l', 'r'] as const) {
      const s = side === 'l' ? -1 : 1;
      const hip = this.joint(`${side}Hip`, hips, s * hipX, -0.06, 0);
      this.mesh(capsule(0.078, 0.26), bottom, hip, 0, -0.19, 0);
      const knee = this.joint(`${side}Knee`, hip, 0, -0.39, 0);
      this.mesh(capsule(0.064, 0.27), bottom, knee, 0, -0.19, 0);
      if (o.kind === 'tux') this.mesh(box(0.012, 0.6, 0.02), this.mat('#2a2a30', { rough: 0.15, coat: 1 }), hip, s * 0.078, -0.3, 0); // 턱시도 바지 줄
      if (o.kind === 'casual') this.mesh(cyl(0.07, 0.07, 0.04, 18), this.mat(new THREE.Color(o.bottom).multiplyScalar(1.15).getStyle(), { rough: 0.7 }), knee, 0, -0.33, 0); // 롤업
      const foot = this.joint(`${side}Foot`, knee, 0, -0.38, 0);
      const sh = this.mesh(capsule(0.056, 0.13), shoe, foot, 0, -0.045, -0.04);
      sh.rotation.x = Math.PI / 2;
      sh.scale.set(1, 1, 0.82);
      const so = this.mesh(box(0.11, 0.022, 0.26), sole, foot, 0, -0.085, -0.04);
      so.scale.x = 1;
      if (o.kind === 'casual' || o.kind === 'hoodie' || o.kind === 'gold') {
        // 운동화: 옆 줄무늬, 끈, 뒤꿈치 탭
        for (const sx of [-1, 1]) {
          const stripe = this.mesh(box(0.004, 0.022, 0.11), sole, foot, sx * 0.057, -0.05, -0.04);
          stripe.rotation.x = -0.25;
        }
        for (let k = 0; k < 3; k++) this.mesh(box(0.05, 0.006, 0.01), white, foot, 0, -0.002 - k * 0.004, -0.075 - k * 0.025);
        this.mesh(box(0.03, 0.04, 0.012), sole, foot, 0, -0.03, 0.085);
      } else {
        // 구두: 앞코 광택 띠
        this.mesh(box(0.1, 0.008, 0.01), this.mat('#3a2a20', { rough: 0.2, coat: 1 }), foot, 0, -0.06, -0.1);
      }
    }

    this.accessories(white, black);
    // 관절마다 같은 재질 메쉬를 하나로 (드로우콜 절약)
    for (const g of Object.values(this.j)) this.ownGeos.push(...mergeChildren(g));
    this.root.traverse((x) => {
      if ((x as THREE.Mesh).isMesh) x.castShadow = true;
    });
  }

  private outfitDetails(o: Outfit, spine: THREE.Group, chestR: number, white: THREE.Material, black: THREE.Material) {
    const front = -chestR * 0.66;
    if (o.kind === 'casual') {
      // 둥근 목 칼라
      const collar = this.mesh(torus(0.065, 0.014), this.mat(new THREE.Color(o.top).multiplyScalar(0.8).getStyle(), { rough: 0.6 }), spine, 0, 0.44, 0);
      collar.rotation.x = Math.PI / 2;
      collar.scale.y = 0.8;
      // 가슴 왕관 자수 + 주머니
      const emblem = this.mesh(geo('emblem', () => new THREE.CylinderGeometry(0.018, 0.018, 0.006, 5)), this.mat('#d4af37', { metal: 0.9, rough: 0.25 }), spine, 0.075, 0.31, front - 0.004);
      emblem.rotation.x = Math.PI / 2;
      this.mesh(box(0.07, 0.006, 0.012), this.mat(new THREE.Color(o.top).multiplyScalar(0.8).getStyle(), { rough: 0.6 }), spine, -0.07, 0.29, front - 0.003);
      return;
    }
    if (o.kind === 'hoodie') {
      const darker = this.mat(new THREE.Color(o.top).multiplyScalar(0.82).getStyle(), { rough: 0.7 });
      const hood = this.mesh(torus(0.11, 0.05), this.mat(o.top, { rough: 0.6, coat: 0.2 }), spine, 0, 0.45, 0.04);
      hood.rotation.x = Math.PI / 2 - 0.25;
      hood.scale.set(1, 0.85, 1);
      const pocket = this.mesh(box(0.2, 0.09, 0.02), darker, spine, 0, 0.07, front + 0.02);
      pocket.rotation.x = 0.12;
      for (const s of [-1, 1]) this.mesh(cyl(0.006, 0.006, 0.12, 6), white, spine, s * 0.035, 0.34, front + 0.005);
      return;
    }
    // 정장 계열: 셔츠 V, 라펠, 넥타이/나비넥타이, 단추, 행커치프
    const shirt = o.kind === 'gold' ? black : white;
    const v = this.mesh(box(0.12, 0.2, 0.01), shirt, spine, 0, 0.33, front + 0.008);
    v.scale.set(1, 1, 1);
    const lapelMat = o.kind === 'tux' ? this.mat('#1a1a20', { rough: 0.12, coat: 1 }) : this.mat(new THREE.Color(o.top).multiplyScalar(0.85).getStyle(), { rough: 0.45, metal: o.topMetal ?? 0 });
    for (const s of [-1, 1]) {
      const lapel = this.mesh(box(0.06, 0.24, 0.015), lapelMat, spine, s * 0.06, 0.3, front + 0.004);
      lapel.rotation.z = s * 0.32;
    }
    if (o.kind === 'tux') {
      for (const s of [-1, 1]) {
        const wing = this.mesh(geo('bow', () => new THREE.ConeGeometry(0.03, 0.06, 4)), black, spine, s * 0.028, 0.42, front - 0.006);
        wing.rotation.z = s * Math.PI / 2;
      }
      this.mesh(sphere(0.012), black, spine, 0, 0.42, front - 0.008);
    } else {
      const tie = this.mesh(box(0.035, 0.2, 0.01), this.mat(o.kind === 'gold' ? '#d4af37' : '#8a1f2b', { rough: 0.35, coat: 0.8, metal: o.kind === 'gold' ? 0.8 : 0 }), spine, 0, 0.32, front - 0.004);
      tie.scale.set(1, 1, 1);
      this.mesh(box(0.045, 0.035, 0.014), tie.material as THREE.Material, spine, 0, 0.42, front - 0.006);
    }
    for (const y of [0.12, 0.05]) this.mesh(sphere(0.011), this.mat('#d4af37', { metal: 1, rough: 0.2 }), spine, 0, y, front - 0.004);
    for (const sx of [-1, 1]) this.mesh(box(0.075, 0.018, 0.012), lapelMat, spine, sx * 0.095, 0.06, front * 0.83 - 0.004);
    this.mesh(box(0.05, 0.025, 0.012), o.kind === 'gold' ? black : white, spine, -0.11, 0.3, front + 0.02);
  }

  private face(head: THREE.Group, a: Appearance, skin: THREE.Material, hair: THREE.Material, black: THREE.Material) {
    const f = a.body === 'f';
    const hl = this.mat('#ffffff', { emissive: '#ffffff', ei: 0.6 });
    for (const s of [-1, 1]) {
      const eye = this.mesh(sphere(0.022, 16, 12), black, head, s * 0.047, 0.145, -0.133);
      eye.scale.set(1, f ? 1.35 : 1.2, 0.55);
      this.mesh(sphere(0.0065, 8, 6), hl, head, s * 0.047 + 0.007, 0.156, -0.145);
      this.mesh(sphere(0.0032, 6, 5), hl, head, s * 0.047 - 0.006, 0.136, -0.144);
      if (f) {
        const lash = this.mesh(box(0.034, 0.006, 0.006), black, head, s * 0.05, 0.177, -0.135);
        lash.rotation.z = s * -0.25;
      }
      const brow = this.mesh(box(0.046, 0.009, 0.012), hair, head, s * 0.05, 0.198, -0.13);
      brow.rotation.z = s * (f ? -0.12 : -0.05);
      // 볼터치
      const blush = this.mesh(geo('blush', () => new THREE.CircleGeometry(0.02, 16)), this.mat('#ff8a8a', { coat: 0 }), head, s * 0.078, 0.1, -0.124);
      blush.rotation.y = Math.PI + s * 0.55;
      (blush.material as THREE.MeshPhysicalMaterial).transparent = true;
      (blush.material as THREE.MeshPhysicalMaterial).opacity = 0.35;
      blush.castShadow = false;
    }
    this.mesh(sphere(0.014, 12, 8), skin, head, 0, 0.115, -0.146);
    const mouth = this.mesh(torus(0.02, 0.005, Math.PI), this.mat(f ? '#c2455a' : '#7a3a3a', { rough: 0.4 }), head, 0, 0.08, -0.137);
    mouth.rotation.z = Math.PI;
  }

  private hairdo(head: THREE.Group, style: Appearance['hair'], hair: THREE.Material) {
    const cap = (r: number, theta: number, tilt: number, sx = 1.03, sy = 1.13, sz = 1.08) => {
      const g = geo(`haircap${r}_${theta}`, () => new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, theta));
      const m = this.mesh(g, hair, head, 0, 0.15, 0.004);
      m.rotation.x = tilt;
      m.scale.set(sx, sy, sz);
      return m;
    };
    switch (style) {
      case 'buzz':
        cap(0.139, Math.PI * 0.5, 0.35, 1.01, 1.11, 1.06);
        break;
      case 'short': {
        cap(0.147, Math.PI * 0.52, 0.32);
        const fringe = this.mesh(sphere(0.07, 16, 12), hair, head, 0.03, 0.235, -0.1);
        fringe.scale.set(1.5, 0.6, 0.8);
        fringe.rotation.z = -0.25;
        break;
      }
      case 'slick': {
        cap(0.146, Math.PI * 0.5, 0.42, 1.03, 1.16, 1.12);
        const back = this.mesh(sphere(0.1, 16, 12), hair, head, 0, 0.21, 0.07);
        back.scale.set(1.35, 0.9, 1);
        break;
      }
      case 'curly': {
        cap(0.145, Math.PI * 0.5, 0.3);
        for (let i = 0; i < 18; i++) {
          const t = (i / 18) * Math.PI * 2;
          const ring = i % 2 ? 0.55 : 0.9;
          const x = Math.cos(t) * 0.12 * ring;
          const z = Math.sin(t) * 0.12 * ring + 0.01;
          if (z < -0.08 && Math.abs(x) < 0.07) continue; // 이마는 비워 둔다
          this.mesh(sphere(0.048, 12, 10), hair, head, x, 0.25 + (1 - ring) * 0.05, z);
        }
        break;
      }
      case 'long': {
        cap(0.148, Math.PI * 0.53, 0.28);
        const back = this.mesh(capsule(0.12, 0.22), hair, head, 0, 0.04, 0.07);
        back.scale.set(1.18, 1, 0.55);
        for (const s of [-1, 1]) {
          const side = this.mesh(capsule(0.04, 0.2), hair, head, s * 0.125, 0.04, -0.01);
          side.scale.set(1, 1, 1.2);
        }
        const bang = this.mesh(sphere(0.08, 16, 12), hair, head, -0.03, 0.235, -0.09);
        bang.scale.set(1.5, 0.55, 0.8);
        bang.rotation.z = 0.25;
        break;
      }
      case 'ponytail': {
        cap(0.146, Math.PI * 0.5, 0.36);
        this.mesh(sphere(0.03, 12, 10), this.mat('#c2455a'), head, 0, 0.2, 0.14);
        const tail = this.mesh(capsule(0.045, 0.2), hair, head, 0, 0.08, 0.19);
        tail.rotation.x = 0.35;
        break;
      }
    }
  }

  private accessories(white: THREE.Material, black: THREE.Material) {
    const e = this.look.equipped;
    const gold = this.mat('#d4af37', { metal: 1, rough: 0.18, coat: 1 });
    const head = this.j.head;

    if (e.hat === 'cap') {
      const c = this.mat('#1d1d22', { rough: 0.6, coat: 0.2 });
      const dome = this.mesh(geo('capdome', () => new THREE.SphereGeometry(0.152, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), c, head, 0, 0.19, 0.005);
      dome.scale.set(1.02, 0.8, 1.06);
      const brim = this.mesh(geo('capbrim', () => new THREE.CylinderGeometry(0.11, 0.11, 0.012, 24, 1, false, Math.PI / 2, Math.PI)), c, head, 0, 0.195, -0.11);
      brim.scale.set(1, 1, 0.9);
      this.mesh(box(0.05, 0.03, 0.005), gold, head, 0, 0.26, -0.14);
    } else if (e.hat === 'fedora') {
      const c = this.mat('#2b2b30', { rough: 0.55, coat: 0.3 });
      this.mesh(cyl(0.12, 0.14, 0.13, 24), c, head, 0, 0.31, 0.005);
      this.mesh(cyl(0.24, 0.24, 0.012, 32), c, head, 0, 0.255, 0.005).rotation.x = 0.06;
      this.mesh(cyl(0.141, 0.141, 0.03, 24), this.mat('#8a1f2b'), head, 0, 0.275, 0.005);
    } else if (e.hat === 'crown') {
      const ring = this.mesh(cyl(0.13, 0.12, 0.07, 24, ), gold, head, 0, 0.3, 0.005);
      ring.scale.z = 1.05;
      for (let i = 0; i < 8; i++) {
        const t = (i / 8) * Math.PI * 2;
        const spike = this.mesh(geo('spike', () => new THREE.ConeGeometry(0.025, 0.08, 6)), gold, head, Math.sin(t) * 0.125, 0.37, Math.cos(t) * 0.125);
        spike.rotation.set(0, 0, 0);
        this.mesh(sphere(0.012), this.mat(i % 2 ? '#d0213b' : '#2f6bd8', { emissive: i % 2 ? '#d0213b' : '#2f6bd8', ei: 1.5, rough: 0.05 }), head, Math.sin(t) * 0.128, 0.3, Math.cos(t) * 0.128);
      }
    }

    if (e.glasses === 'shades' || e.glasses === 'aviator') {
      const aviator = e.glasses === 'aviator';
      const lens = this.mat(aviator ? '#5a3a10' : '#0b0b0e', { rough: 0.02, coat: 1, metal: aviator ? 0.6 : 0.2 });
      const frame = aviator ? gold : black;
      for (const s of [-1, 1]) {
        const l = this.mesh(sphere(0.036, 16, 12), lens, head, s * 0.048, 0.14, -0.14);
        l.scale.set(1.15, aviator ? 1 : 0.8, 0.3);
        const arm = this.mesh(box(0.006, 0.008, 0.13), frame, head, s * 0.13, 0.15, -0.075);
        arm.rotation.y = s * 0.08;
      }
      this.mesh(box(0.04, 0.007, 0.006), frame, head, 0, 0.155, -0.15);
    }

    if (e.neck === 'chain' || e.neck === 'diamond') {
      const chain = this.mesh(torus(0.1, e.neck === 'chain' ? 0.011 : 0.007), gold, this.j.spine, 0, 0.42, -0.02);
      chain.rotation.x = Math.PI / 2 - 0.5;
      chain.scale.set(1, 1.15, 1);
      if (e.neck === 'diamond') {
        const gem = this.mesh(geo('gem', () => new THREE.OctahedronGeometry(0.03)), this.mat('#d9f3ff', { emissive: '#bfe9ff', ei: 2.5, rough: 0.02, metal: 0.2 }), this.j.spine, 0, 0.32, -0.125);
        gem.scale.y = 1.3;
      } else {
        this.mesh(cyl(0.022, 0.022, 0.008, 6), gold, this.j.spine, 0, 0.33, -0.12).rotation.x = Math.PI / 2;
      }
    }

    if (e.watch === 'sport_watch' || e.watch === 'gold_watch') {
      const band = e.watch === 'gold_watch' ? gold : this.mat('#1d1d22', { rough: 0.6 });
      const w = this.mesh(torus(0.047, 0.012), band, this.j.lElbow, 0, -0.2, 0);
      w.rotation.x = Math.PI / 2;
      const face = this.mesh(cyl(0.022, 0.022, 0.012, 20), e.watch === 'gold_watch' ? this.mat('#f4ead2', { emissive: '#3a2f10', ei: 0.4 }) : this.mat('#30d0a0', { emissive: '#30d0a0', ei: 1.2 }), this.j.lElbow, -0.05, -0.2, 0);
      face.rotation.z = Math.PI / 2;
    }
    void white;
  }

  // ───────── 폰 ─────────

  setPhone(open: boolean) {
    this.phoneOn = open;
    if (open && !this.phoneObj) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(box(0.075, 0.15, 0.01), new THREE.MeshPhysicalMaterial({ color: '#0d0d12', roughness: 0.1, clearcoat: 1, metalness: 0.4 }));
      const screen = new THREE.Mesh(box(0.066, 0.138, 0.002), new THREE.MeshBasicMaterial({ color: '#7fd7ff' }));
      screen.position.z = 0.006;
      screen.name = 'screen';
      g.add(body, screen);
      g.position.set(0, -0.08, -0.02);
      g.rotation.set(-0.2, 0, 0);
      this.j.rHand.add(g);
      this.phoneObj = g;
    }
    if (this.phoneObj) this.phoneObj.visible = open;
  }

  playEmote(kind: Emote) {
    this.emote = { kind, t: 0 };
  }

  setOpacity(o: number) {
    this.opacity = o;
    for (const m of this.mats) {
      m.transparent = o < 0.99 || m.opacity < 1;
      m.opacity = m.userData.baseOpacity ?? (m.userData.baseOpacity = m.opacity);
      if (o < 0.99) m.opacity = m.userData.baseOpacity * o;
      m.depthWrite = o >= 0.99;
    }
  }

  // ───────── 애니메이션 ─────────

  private set(name: JointName, x = 0, y = 0, z = 0) {
    let e = this.target.get(name);
    if (!e) this.target.set(name, (e = new THREE.Euler()));
    e.set(x, y, z);
  }

  /** speed: 수평 이동 속도(m/s) */
  update(dt: number, speed: number) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    if (!Number.isFinite(speed)) speed = 0;
    this.time += dt;
    const moving = speed > 0.12;
    // a: 걷기 정도(0~1), run: 달리기 정도(0~1)
    const aGoal = moving ? Math.min(1, speed / 2.2) : 0;
    this.walk += (aGoal - this.walk) * (1 - Math.exp(-(moving ? 9 : 6) * dt));
    const a = this.walk;
    const run = Math.min(1, Math.max(0, (speed - 3.4) / 2));
    // 한 걸음 길이(m)에 맞춰 걸음 수를 정해서 발이 미끄러지지 않게: 한 주기(2π) = 두 걸음
    const stride = 0.92 + run * 0.45;
    if (moving) this.phase += dt * (speed * Math.PI) / stride;
    else this.phase += dt * 2; // 멈출 때 다리가 중립으로 돌아오는 동안만
    const p = this.phase;
    const sin = Math.sin(p);
    const cos = Math.cos(p);
    // 다리를 앞뒤로 벌리는 각: 보폭 ≈ 2·다리길이·sin(각)
    const legA = Math.min(0.72, Math.asin(Math.min(0.9, stride / 1.7))) * a;

    // 다리: 엉덩이 → 무릎(공중에 뜬 다리를 접음) → 발목(뒤꿈치 착지 때 발끝 들고, 뗄 때 발끝 내림)
    const kneeSwing = (0.75 + run * 0.85) * a;
    const legs: ['l' | 'r', number][] = [['l', 0], ['r', Math.PI]];
    for (const [side, off] of legs) {
      const ls = Math.sin(p + off);
      const lc = Math.cos(p + off);
      this.set(`${side}Hip`, ls * legA + run * 0.12 * a, 0, side === 'l' ? -0.02 : 0.02);
      this.set(`${side}Knee`, -(Math.max(0, lc) * kneeSwing + 0.08 * a + run * 0.15 * Math.max(0, -ls) * a));
      this.set(`${side}Foot`, (0.22 * Math.max(0, ls) - 0.3 * Math.max(0, -Math.sin(p + off - 0.5))) * a + Math.max(0, lc) * 0.15 * a);
    }

    // 팔: 다리와 반대로, 뒤로 갈 때 팔꿈치를 조금 더 굽힌다
    const breathe = Math.sin(this.time * 2.1) * 0.02;
    const armA = (0.32 + run * 0.55) * a;
    this.set('lShoulder', -sin * armA + breathe, 0, -0.09 - (1 - a) * 0.02);
    this.set('rShoulder', sin * armA + breathe, 0, 0.09 + (1 - a) * 0.02);
    const elbowBase = 0.18 + 0.2 * a + run * 0.9;
    this.set('lElbow', elbowBase + Math.max(0, sin) * 0.25 * a);
    this.set('rElbow', elbowBase + Math.max(0, -sin) * 0.25 * a);
    this.set('lHand');
    this.set('rHand');

    // 몸통: 골반은 다리 따라 돌고 좌우로 기울며, 가슴은 반대로 돌아 균형을 잡는다. 달리면 앞으로 숙인다
    const idleSway = Math.sin(this.time * 0.8) * 0.025 * (1 - a); // 서 있을 때 체중 이동
    this.set('hips', 0, sin * 0.14 * a, cos * 0.045 * a + idleSway);
    this.set('spine', -0.03 * a - run * 0.16 + breathe * 0.5, -sin * 0.22 * a, -cos * 0.03 * a - idleSway * 0.6);
    this.set('neck', 0.02 * a + run * 0.1);

    // 가만히 있을 때 가끔 주변을 둘러본다
    this.gaze.next -= dt;
    if (this.gaze.next <= 0) {
      this.gaze = { yaw: (Math.random() - 0.5) * 0.9, pitch: (Math.random() - 0.4) * 0.25, next: 2 + Math.random() * 4 };
    }
    const look = 1 - a;
    this.set('head', this.gaze.pitch * look + Math.cos(p * 2) * 0.025 * a, this.gaze.yaw * look + sin * 0.08 * a, 0);
    // 한 걸음마다 두 번: 다리가 모일 때 가장 높고, 벌어질 때 낮다
    this.bodyLift = (Math.abs(cos) - 0.5) * (0.045 + run * 0.05) * a + run * 0.02 * a;

    // 폰 보기: 오른손을 들어 화면을 본다
    if (this.phoneOn) {
      this.set('rShoulder', 1.0, 0, -0.32);
      this.set('rElbow', 1.55, 0, 0);
      this.set('rHand', 0, 0.3, 0);
      this.set('head', -0.42, -0.12, 0);
      this.set('neck', -0.1);
      const screen = this.phoneObj?.getObjectByName('screen') as THREE.Mesh | undefined;
      if (screen) (screen.material as THREE.MeshBasicMaterial).color.setHSL(0.55, 0.8, 0.62 + Math.sin(this.time * 3) * 0.05);
    }

    // 리액션
    if (this.emote) {
      const e = this.emote;
      e.t += dt;
      const t = e.t;
      const k = Math.min(1, t * 6) * Math.min(1, (2.2 - t) * 4);
      switch (e.kind) {
        case 'celebrate':
          this.set('lShoulder', 0.2, 0, -2.6 * k);
          this.set('rShoulder', 0.2, 0, 2.6 * k);
          this.set('lElbow', 0.25);
          this.set('rElbow', 0.25);
          this.set('head', 0.25 * k, 0, 0);
          this.bodyLift += Math.abs(Math.sin(t * 9)) * 0.14 * k;
          break;
        case 'clap': {
          const c = Math.sin(t * 20) * 0.22;
          this.set('lShoulder', 1.15 * k, 0, 0.42 * k + c);
          this.set('rShoulder', 1.15 * k, 0, -0.42 * k - c);
          this.set('lElbow', 0.7 * k);
          this.set('rElbow', 0.7 * k);
          break;
        }
        case 'sad':
          this.set('head', -0.65 * k, 0, 0);
          this.set('spine', -0.28 * k, 0, 0);
          this.set('lShoulder', 0.15 * k, 0, -0.02);
          this.set('rShoulder', 0.15 * k, 0, 0.02);
          this.set('lKnee', -0.25 * k);
          this.set('rKnee', -0.25 * k);
          this.bodyLift -= 0.05 * k;
          break;
        case 'shock':
          this.set('lShoulder', 1.35 * k, 0, 0.3 * k);
          this.set('rShoulder', 1.35 * k, 0, -0.3 * k);
          this.set('lElbow', 2.1 * k);
          this.set('rElbow', 2.1 * k);
          this.set('head', 0.22 * k, 0, 0);
          this.set('spine', 0.1 * k);
          break;
        case 'cool':
          this.set('rShoulder', 0.3 * k, 0, 2.2 * k);
          this.set('rElbow', 0.6 * k);
          this.set('lShoulder', 0, 0, -0.55 * k);
          this.set('lElbow', 1.6 * k);
          this.set('head', 0.1, 0.25 * k, 0.12 * k);
          break;
        case 'wave':
          this.set('rShoulder', 0.1, 0, 2.5 * k);
          this.set('rElbow', 0.4 + Math.sin(t * 12) * 0.5 * k);
          break;
      }
      if (t > 2.2) this.emote = null;
    }

    // 목표 자세로 부드럽게
    const damp = 1 - Math.exp(-16 * dt);
    for (const [name, e] of this.target) {
      const g = this.j[name];
      if (!g) continue;
      g.rotation.x += (e.x - g.rotation.x) * damp;
      g.rotation.y += (e.y - g.rotation.y) * damp;
      g.rotation.z += (e.z - g.rotation.z) * damp;
    }
    this.j.hips.position.y = 0.93 + this.bodyLift - 0.012 * a;
    const breath = 1 + Math.sin(this.time * 2.1) * 0.012;
    this.j.spine.scale.set(1 + (breath - 1) * 0.5, breath, 1 + (breath - 1));
  }

  dispose() {
    this.root.removeFromParent();
    for (const m of this.mats) m.dispose();
    for (const g of this.ownGeos) g.dispose();
  }
}
