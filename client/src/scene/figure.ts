// 캐릭터: 작은 머리·긴 다리의 패션 모델 비율, 매트한 천·가죽 질감, 관절 구조.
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
/** 세밀도: 1 = 보통, 0.5 = 딜러 같은 배경 인물 (폴리곤 1/4) */
let D = 1;
const seg = (n: number, min: number) => Math.max(min, Math.round(n * D));
const capsule = (r: number, len: number) => geo(`cap${r}_${len}_${D}`, () => new THREE.CapsuleGeometry(r, len, seg(6, 3), seg(16, 8)));
const sphere = (r: number, w = 20, h = 14) => geo(`sph${r}_${w}_${h}_${D}`, () => new THREE.SphereGeometry(r, seg(w, 8), seg(h, 6)));
const cyl = (rt: number, rb: number, h: number, s = 20) => geo(`cyl${rt}_${rb}_${h}_${s}_${D}`, () => new THREE.CylinderGeometry(rt, rb, h, seg(s, 8)));
const box = (w: number, h: number, d: number) => geo(`box${w}_${h}_${d}`, () => new THREE.BoxGeometry(w, h, d));
/**
 * 팔·다리 한 마디: 관절(위)에서 아래로 len 만큼, 굵기가 매끈하게 변하는 근육 모양.
 * 위아래 끝이 둥근 돔이라 관절이 꺾여도 이음매(마디)가 보이지 않는다. 아래 마디의 rTop 을 위 마디의 rBot 과 맞춘다.
 */
const limb = (rTop: number, rMid: number, rBot: number, len: number, peak = 0.3) =>
  geo(`limb${rTop}_${rMid}_${rBot}_${len}_${peak}_${D}`, () => {
    const smooth = (x: number) => x * x * (3 - 2 * x);
    const radius = (t: number) => (t < peak ? rTop + (rMid - rTop) * smooth(t / peak) : rMid + (rBot - rMid) * smooth((t - peak) / (1 - peak)));
    const pts: THREE.Vector2[] = [];
    const cap = seg(5, 3), body = seg(14, 7);
    for (let i = 0; i <= cap; i++) {
      const a = -Math.PI / 2 + (i / cap) * (Math.PI / 2);
      pts.push(new THREE.Vector2(Math.max(1e-4, rBot * Math.cos(a)), -len + rBot * Math.sin(a)));
    }
    for (let i = body - 1; i >= 0; i--) {
      const t = i / body;
      pts.push(new THREE.Vector2(radius(t), -len * t));
    }
    for (let i = 1; i <= cap; i++) {
      const a = (i / cap) * (Math.PI / 2);
      pts.push(new THREE.Vector2(Math.max(1e-4, rTop * Math.cos(a)), rTop * Math.sin(a) * 0.75));
    }
    return new THREE.LatheGeometry(pts, seg(18, 9));
  });
const torus = (r: number, t: number, arc = Math.PI * 2) => geo(`tor${r}_${t}_${arc}_${D}`, () => new THREE.TorusGeometry(r, t, seg(8, 4), seg(24, 12), arc));

type JointName =
  | 'hips' | 'spine' | 'neck' | 'head'
  | 'lShoulder' | 'lElbow' | 'lHand' | 'rShoulder' | 'rElbow' | 'rHand'
  | 'lHip' | 'lKnee' | 'lFoot' | 'rHip' | 'rKnee' | 'rFoot';

export type Emote = 'celebrate' | 'clap' | 'sad' | 'shock' | 'cool' | 'wave' | 'deal';

export const EMOJI_EMOTE: Record<string, Emote> = {
  '🎉': 'celebrate', '🤑': 'celebrate', '🔥': 'celebrate', '👏': 'clap',
  '😭': 'sad', '💀': 'sad', '😱': 'shock', '😎': 'cool', '👋': 'wave',
};

/** 골반 높이 (발바닥 y=0) */
const HIP_Y = 1.0;

type OutfitKind = 'casual' | 'hoodie' | 'denim' | 'track' | 'varsity' | 'leather' | 'trench' | 'suit';
interface Outfit {
  kind: OutfitKind;
  top: string;
  bottom: string;
  shoes: 'sneaker' | 'boot' | 'dress';
  shoe: string;
  sole: string;
  longSleeve: boolean;
  /** 정장 계열 세부 */
  suit?: { lapel: string; shirt: string; neck: 'tie' | 'bow' | 'open'; tie: string; metal?: number; sheen?: boolean };
}

function outfitFor(look: Look): Outfit {
  const a = look.appearance;
  const top = CLOTH_COLORS[a.top];
  const bottom = CLOTH_COLORS[a.bottom];
  const sneaker = { shoes: 'sneaker' as const, shoe: '#f2f0ea', sole: '#e9e6de' };
  switch (look.equipped.outfit) {
    case 'hoodie':
      return { kind: 'hoodie', top, bottom: '#2a2a2f', longSleeve: true, ...sneaker };
    case 'denim':
      return { kind: 'denim', top: '#4d6f9c', bottom: '#1c1c21', longSleeve: true, ...sneaker };
    case 'track':
      return { kind: 'track', top: '#1b2442', bottom: '#1b2442', longSleeve: true, shoes: 'sneaker', shoe: '#f2f0ea', sole: '#1b2442' };
    case 'varsity':
      return { kind: 'varsity', top: '#6e1c27', bottom: '#23232a', longSleeve: true, ...sneaker };
    case 'leather':
      return { kind: 'leather', top: '#141416', bottom: '#2b3445', longSleeve: true, shoes: 'boot', shoe: '#1a1410', sole: '#0e0b09' };
    case 'trench':
      return { kind: 'trench', top: '#b8956a', bottom: '#2a2724', longSleeve: true, shoes: 'dress', shoe: '#3a2418', sole: '#1a120c' };
    case 'suit':
      return { kind: 'suit', top: '#1f2a44', bottom: '#1f2a44', longSleeve: true, shoes: 'dress', shoe: '#18110c', sole: '#0f0b08', suit: { lapel: '#1b253c', shirt: '#f4f3ef', neck: 'tie', tie: '#7a1f2b' } };
    case 'tux':
      return { kind: 'suit', top: '#101013', bottom: '#101013', longSleeve: true, shoes: 'dress', shoe: '#0a0a0c', sole: '#0a0a0c', suit: { lapel: '#1c1c22', shirt: '#f7f7f4', neck: 'bow', tie: '#0b0b0d', sheen: true } };
    case 'white_suit':
      return { kind: 'suit', top: '#ece4d3', bottom: '#ece4d3', longSleeve: true, shoes: 'dress', shoe: '#6b4a32', sole: '#3a281b', suit: { lapel: '#e2d8c4', shirt: '#1b1b1f', neck: 'open', tie: '#1b1b1f' } };
    case 'velvet':
      return { kind: 'suit', top: '#5a1626', bottom: '#111114', longSleeve: true, shoes: 'dress', shoe: '#0a0a0c', sole: '#0a0a0c', suit: { lapel: '#101013', shirt: '#f4f3ef', neck: 'bow', tie: '#101013', sheen: true } };
    case 'gold_suit':
      return { kind: 'suit', top: '#b8933a', bottom: '#a8853a', longSleeve: true, shoes: 'dress', shoe: '#0c0c0e', sole: '#0c0c0e', suit: { lapel: '#9c7b2e', shirt: '#111114', neck: 'tie', tie: '#d4b45a', metal: 0.75 } };
    default:
      return { kind: 'casual', top, bottom, longSleeve: false, ...sneaker };
  }
}

const shade = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k).getStyle();

const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);

export class Figure {
  readonly root = new THREE.Group();
  private j = {} as Record<JointName, THREE.Group>;
  private mats: THREE.MeshStandardMaterial[] = [];
  private ownGeos: THREE.BufferGeometry[] = [];
  private phoneObj: THREE.Group | null = null;
  private look: Look;
  private phase = Math.random() * 10;
  private time = Math.random() * 10;
  private walk = 0;
  private phoneOn = false;
  /** 왼손에 든 음료 (바에서 주문) */
  private held: THREE.Object3D | null = null;
  private sipIn = 4;
  private canSip = true;
  private sipT = -1;
  private emote: { kind: Emote; t: number } | null = null;
  private gaze = { yaw: 0, pitch: 0, next: 2 };
  private opacity = 1;
  /** 다음 프레임 목표 자세 */
  private target = new Map<JointName, THREE.Euler>();
  private bodyLift = 0;

  constructor(look: Look, private detail = 1) {
    this.look = look;
    this.build();
    this.compact();
  }

  /** 재질이 같은 부품을 관절에 상관없이 하나로 합쳐(관절 = 뼈) 드로우콜을 줄인다 (캐릭터 하나 ~30 → ~8) */
  private compact() {
    this.ownGeos.push(...skinRigid(this.root, Object.values(this.j), (m) => this.mats.push(m as THREE.MeshStandardMaterial)));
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
    if (this.held) this.j.lHand.add(this.held);
    this.setOpacity(this.opacity);
  }

  // ───────── 재질 ─────────

  /** 기본은 매트한 천. 광택(coat)이나 결(sheen)이 필요할 때만 비싼 Physical 재질을 쓴다 */
  private mat(color: string, opts: { rough?: number; metal?: number; coat?: number; emissive?: string; ei?: number; sheen?: number } = {}) {
    const base = {
      color,
      roughness: opts.rough ?? 0.8,
      metalness: opts.metal ?? 0,
      emissive: opts.emissive ?? '#000000',
      emissiveIntensity: opts.ei ?? 1,
    };
    const m = opts.coat || opts.sheen
      ? new THREE.MeshPhysicalMaterial({
          ...base,
          clearcoat: opts.coat ?? 0,
          clearcoatRoughness: 0.3,
          sheen: opts.sheen ?? 0,
          sheenRoughness: 0.5,
          sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35),
        })
      : new THREE.MeshStandardMaterial(base);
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
  // 8등신에 가까운 패션 모델 비율: 작은 머리, 긴 다리, 넓은 어깨(남) / 잘록한 허리(여)

  private build() {
    D = this.detail;
    try {
      this.buildBody();
    } finally {
      D = 1;
    }
  }

  private buildBody() {
    const a: Appearance = this.look.appearance;
    const f = a.body === 'f';
    const o = outfitFor(this.look);
    const skinHex = SKIN_TONES[a.skin];
    const skin = this.mat(skinHex, { rough: 0.55, sheen: 0.25 });
    const skinShade = this.mat(shade(skinHex, 0.9), { rough: 0.6 });
    const hairHex = HAIR_COLORS[a.hairColor];
    const hair = this.mat(hairHex, { rough: a.hair === 'slick' ? 0.3 : 0.55, sheen: 0.6 });
    const leatherish = o.kind === 'leather';
    const metal = o.suit?.metal ?? 0;
    const top = this.mat(o.top, {
      rough: leatherish ? 0.38 : metal ? 0.3 : o.kind === 'track' ? 0.45 : 0.82,
      metal,
      coat: leatherish ? 0.45 : 0,
      sheen: o.suit?.sheen ? 0.8 : 0,
    });
    const bottom = this.mat(o.bottom, { rough: metal ? 0.32 : 0.85, metal: metal * 0.9 });
    const white = this.mat('#f4f2ec', { rough: 0.75 });
    const black = this.mat('#0c0c0f', { rough: 0.3, coat: 0.6 });

    // 남: 어깨 넓고 허리 좁은 역삼각형, 여: 어깨 좁고 허리 잘록
    const shoulderX = f ? 0.185 : 0.236;
    const chestR = f ? 0.165 : 0.208;
    const waistR = f ? 0.116 : 0.134;
    const hipX = f ? 0.094 : 0.096;
    this.root.scale.setScalar(f ? 0.95 : 1);

    // 골반
    const hips = this.joint('hips', this.root, 0, HIP_Y, 0);
    const pelvis = this.mesh(capsule(f ? 0.128 : 0.122, 0.1), bottom, hips, 0, -0.01, 0);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.scale.set(1, 0.92, 0.7);
    // 벨트 (재킷이 덮지 않는 옷만)
    if (o.kind === 'casual' || o.kind === 'denim' || o.kind === 'leather') {
      const belt = this.mesh(cyl(waistR + 0.008, waistR + 0.012, 0.03, 28), this.mat('#20160f', { rough: 0.4, coat: 0.5 }), hips, 0, 0.065, 0);
      belt.scale.z = 0.74;
      this.mesh(box(0.034, 0.024, 0.008), this.mat('#c9ccd1', { metal: 1, rough: 0.25 }), hips, 0, 0.065, -waistR * 0.74 - 0.008);
    }

    // 몸통
    const spine = this.joint('spine', hips, 0, 0.07, 0);
    const torso = this.mesh(cyl(chestR, waistR, 0.44, 32), top, spine, 0, 0.21, 0);
    torso.scale.z = 0.62;
    const shoulders = this.mesh(capsule(0.072, shoulderX * 2 - 0.13), top, spine, 0, 0.395, 0);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.scale.z = 0.82;
    if (f) {
      const bust = this.mesh(capsule(0.062, 0.11), top, spine, 0, 0.29, -0.055);
      bust.rotation.z = Math.PI / 2;
      bust.scale.set(1, 1, 0.66);
    }
    this.outfit(o, hips, spine, chestR, waistR, white);

    // 목과 머리
    const neck = this.joint('neck', spine, 0, 0.45, 0);
    this.mesh(cyl(f ? 0.045 : 0.052, f ? 0.05 : 0.058, 0.1, 16), skinShade, neck, 0, 0.035, 0);
    const head = this.joint('head', neck, 0, 0.085, 0);
    const skull = this.mesh(sphere(0.115, 32, 24), skin, head, 0, 0.13, 0);
    skull.scale.set(0.93, 1.1, 1);
    const jaw = this.mesh(sphere(0.088, 24, 16), skin, head, 0, 0.068, -0.02);
    jaw.scale.set(f ? 0.98 : 1.08, f ? 0.8 : 0.84, 0.96);
    this.face(head, a, skin, hairHex, f);
    const covered = ['beanie', 'cap', 'bucket', 'fedora', 'panama', 'top_hat', 'beret'].includes(this.look.equipped.hat ?? '');
    this.hairdo(head, a.hair, hair, covered);
    for (const s of [-1, 1]) {
      const ear = this.mesh(sphere(0.024, 12, 10), skin, head, s * 0.106, 0.12, 0.008);
      ear.scale.set(0.42, 1, 0.72);
      if (f) this.mesh(sphere(0.007, 8, 6), this.mat('#e2c46a', { metal: 1, rough: 0.2 }), head, s * 0.11, 0.095, 0.006);
    }

    // 팔
    const sleeve = o.kind === 'varsity' ? this.mat('#ede4cf', { rough: 0.45, coat: 0.35 }) : top;
    for (const side of ['l', 'r'] as const) {
      const s = side === 'l' ? -1 : 1;
      const sh = this.joint(`${side}Shoulder`, spine, s * shoulderX, 0.39, 0);
      sh.rotation.z = s * 0.06;
      this.mesh(sphere(0.06, 16, 12), top, sh, 0, -0.01, 0);
      // 위팔 → 아래팔이 끊김 없이 이어지도록 굵기를 맞춘다
      const heavy = o.kind === 'trench' || o.kind === 'suit';
      if (o.longSleeve) {
        this.mesh(limb(heavy ? 0.062 : 0.058, heavy ? 0.057 : 0.054, 0.046, 0.29), sleeve, sh, 0, 0, 0);
      } else {
        this.mesh(cyl(0.064, 0.058, 0.13, 18), top, sh, 0, -0.07, 0);
        this.mesh(limb(0.046, 0.045, 0.038, 0.29, 0.35), skin, sh, 0, 0, 0);
      }
      const el = this.joint(`${side}Elbow`, sh, 0, -0.29, 0);
      this.mesh(o.longSleeve ? limb(0.046, 0.046, 0.037, 0.235, 0.25) : limb(0.038, 0.04, 0.029, 0.235, 0.25), o.longSleeve ? sleeve : skin, el, 0, 0, 0);
      if (o.longSleeve) this.mesh(limb(0.03, 0.03, 0.029, 0.03), skin, el, 0, -0.22, 0);
      if (o.kind === 'suit') this.mesh(cyl(0.044, 0.044, 0.026, 16), this.mat(o.suit!.shirt, { rough: 0.6 }), el, 0, -0.215, 0);
      if (o.kind === 'hoodie' || o.kind === 'track' || o.kind === 'varsity') {
        this.mesh(cyl(0.052, 0.046, 0.04, 16), this.mat(o.kind === 'varsity' ? '#6e1c27' : shade(o.top, 0.8), { rough: 0.85 }), el, 0, -0.205, 0);
      }
      const hand = this.joint(`${side}Hand`, el, 0, -0.25, 0);
      const palm = this.mesh(sphere(0.042, 16, 12), skin, hand, 0, -0.032, 0);
      palm.scale.set(0.78, 1.15, 0.5);
      const thumb = this.mesh(capsule(0.014, 0.032), skin, hand, s * 0.028, -0.02, -0.016);
      thumb.rotation.z = -s * 0.6;
      for (let k = 0; k < 4; k++) {
        const fx = (k - 1.5) * 0.0135;
        const finger = this.mesh(capsule(0.0078, k === 0 || k === 3 ? 0.025 : 0.032), skin, hand, fx, -0.083 + (k === 0 || k === 3 ? 0.004 : 0), 0.004);
        finger.rotation.x = 0.3;
      }
    }

    // 다리
    for (const side of ['l', 'r'] as const) {
      const s = side === 'l' ? -1 : 1;
      const hip = this.joint(`${side}Hip`, hips, s * hipX, -0.06, 0);
      // 허벅지 → 무릎 → 종아리(살짝 볼록) → 발목: 마디 없이 한 줄로 흐르게
      const slim = o.kind === 'casual' || o.kind === 'denim';
      this.mesh(limb(f ? 0.084 : 0.085, f ? 0.079 : 0.082, 0.059, 0.43, 0.25), bottom, hip, -s * 0.006, 0, 0);
      const knee = this.joint(`${side}Knee`, hip, 0, -0.43, 0);
      this.mesh(limb(0.059, slim ? 0.057 : 0.061, slim ? 0.04 : 0.046, 0.41, 0.3), bottom, knee, 0, 0, 0);
      // 트랙 수트 옆줄 · 턱시도 바지 옆선: 다리 모양을 따라가는 얇은 띠
      if (o.kind === 'track' || o.suit?.sheen) {
        const stripe = o.kind === 'track' ? white : this.mat('#1f1f26', { rough: 0.25, coat: 0.8 });
        // 다리가 아래로 갈수록 가늘어지니 띠도 안쪽으로 기울인다 (+z 회전은 아래 끝을 +x 로 보낸다)
        const up = this.mesh(limb(0.0075, 0.0075, 0.0075, 0.42), stripe, hip, s * 0.078, 0, 0);
        up.rotation.z = -s * 0.058;
        this.mesh(limb(0.0075, 0.0075, 0.0075, 0.4), stripe, knee, s * 0.058, 0, 0).rotation.z = -s * 0.03;
      }
      if (o.kind === 'casual') this.mesh(cyl(0.064, 0.064, 0.035, 18), this.mat(shade(o.bottom, 1.15), { rough: 0.85 }), knee, 0, -0.355, 0);
      const foot = this.joint(`${side}Foot`, knee, 0, -0.41, 0);
      this.shoe(o, foot, white);
    }

    this.accessories(black);
    // 관절마다 같은 재질 메쉬를 하나로 (드로우콜 절약)
    for (const g of Object.values(this.j)) this.ownGeos.push(...mergeChildren(g));
    this.root.traverse((x) => {
      if ((x as THREE.Mesh).isMesh) x.castShadow = true;
    });
  }

  private shoe(o: Outfit, foot: THREE.Group, white: THREE.Material) {
    const shoe = this.mat(o.shoe, { rough: o.shoes === 'dress' ? 0.28 : o.shoes === 'boot' ? 0.45 : 0.6, coat: o.shoes === 'dress' ? 0.9 : 0 });
    const sole = this.mat(o.sole, { rough: 0.7 });
    if (o.shoes === 'sneaker') {
      // 두툼한 밑창 + 둥근 앞코 + 끈 + 뒤꿈치 탭
      const up = this.mesh(capsule(0.052, 0.14), shoe, foot, 0, -0.045, -0.035);
      up.rotation.x = Math.PI / 2;
      up.scale.set(1.02, 1, 0.8);
      const so = this.mesh(capsule(0.03, 0.2), sole, foot, 0, -0.084, -0.035);
      so.rotation.x = Math.PI / 2;
      so.scale.set(1.9, 1, 0.5);
      for (let k = 0; k < 3; k++) this.mesh(box(0.046, 0.005, 0.009), white, foot, 0, -0.004 - k * 0.004, -0.07 - k * 0.022);
      this.mesh(box(0.026, 0.036, 0.01), sole, foot, 0, -0.035, 0.07);
      const swoosh = this.mat(shade(o.sole, 0.55), { rough: 0.5 });
      for (const sx of [-1, 1]) {
        const sw = this.mesh(box(0.003, 0.012, 0.09), swoosh, foot, sx * 0.053, -0.055, -0.03);
        sw.rotation.x = -0.3;
      }
    } else if (o.shoes === 'boot') {
      this.mesh(cyl(0.058, 0.062, 0.12, 16), shoe, foot, 0, 0, 0);
      const toe = this.mesh(capsule(0.05, 0.12), shoe, foot, 0, -0.055, -0.04);
      toe.rotation.x = Math.PI / 2;
      toe.scale.set(1, 1, 0.8);
      this.mesh(box(0.11, 0.028, 0.25), sole, foot, 0, -0.088, -0.035);
      this.mesh(box(0.11, 0.04, 0.05), sole, foot, 0, -0.08, 0.06);
    } else {
      // 구두: 길고 날렵한 앞코, 얇은 굽
      const up = this.mesh(capsule(0.046, 0.16), shoe, foot, 0, -0.058, -0.04);
      up.rotation.x = Math.PI / 2;
      up.scale.set(0.98, 1, 0.68);
      this.mesh(box(0.098, 0.012, 0.25), sole, foot, 0, -0.092, -0.04);
      this.mesh(box(0.09, 0.03, 0.05), sole, foot, 0, -0.084, 0.06);
    }
  }

  /** 옷의 앞판·칼라·주머니·재킷 자락 등 */
  private outfit(o: Outfit, hips: THREE.Group, spine: THREE.Group, chestR: number, waistR: number, white: THREE.Material) {
    const front = -chestR * 0.62;
    const top = o.top;
    switch (o.kind) {
      case 'casual': {
        const collar = this.mesh(torus(0.058, 0.011), this.mat(shade(top, 0.82)), spine, 0, 0.45, 0);
        collar.rotation.x = Math.PI / 2;
        collar.scale.y = 0.8;
        // 작은 로고 자수
        const emblem = this.mesh(geo('emblem', () => new THREE.CylinderGeometry(0.014, 0.014, 0.004, 5)), this.mat('#c8a24a', { metal: 0.8, rough: 0.35 }), spine, 0.07, 0.32, front - 0.004);
        emblem.rotation.x = Math.PI / 2;
        // 티셔츠 밑단
        const hem = this.mesh(cyl(waistR + 0.006, waistR + 0.006, 0.02, 28), this.mat(shade(top, 0.92)), spine, 0, 0, 0);
        hem.scale.z = 0.66;
        return;
      }
      case 'hoodie': {
        const darker = this.mat(shade(top, 0.82));
        const hood = this.mesh(torus(0.1, 0.045), this.mat(top), spine, 0, 0.455, 0.035);
        hood.rotation.x = Math.PI / 2 - 0.25;
        hood.scale.set(1, 0.85, 1);
        const pocket = this.mesh(box(0.19, 0.085, 0.02), darker, spine, 0, 0.07, front + 0.02);
        pocket.rotation.x = 0.12;
        for (const s of [-1, 1]) this.mesh(cyl(0.005, 0.005, 0.12, 6), white, spine, s * 0.032, 0.35, front + 0.004);
        const rib = this.mesh(cyl(waistR + 0.01, waistR + 0.008, 0.045, 28), darker, spine, 0, 0, 0);
        rib.scale.z = 0.66;
        return;
      }
      case 'denim':
      case 'leather':
      case 'varsity':
      case 'track': {
        // 앞이 열린 재킷: 안쪽 티셔츠 + 양쪽 앞판 + 칼라
        const inner = o.kind === 'track' ? this.mat(top, { rough: 0.45 }) : white;
        this.mesh(box(0.1, 0.36, 0.01), inner, spine, 0, 0.24, front + 0.01);
        const panel = this.mat(top, { rough: o.kind === 'leather' ? 0.38 : o.kind === 'track' ? 0.45 : 0.8, coat: o.kind === 'leather' ? 0.45 : 0 });
        for (const s of [-1, 1]) {
          const p = this.mesh(box(0.085, 0.42, 0.016), panel, spine, s * 0.075, 0.22, front + 0.002);
          p.rotation.z = s * 0.04;
        }
        if (o.kind === 'denim') {
          const pocket = this.mat(shade(top, 0.85));
          const collarMat = this.mat(shade(top, 0.9));
          for (const s of [-1, 1]) {
            this.mesh(box(0.06, 0.05, 0.008), pocket, spine, s * 0.08, 0.31, front - 0.008);
            const collar = this.mesh(box(0.07, 0.09, 0.014), collarMat, spine, s * 0.06, 0.42, front * 0.6);
            collar.rotation.set(-0.5, 0, s * 0.5);
          }
          const btn = this.mat('#b9925a', { metal: 0.9, rough: 0.3 });
          for (const y of [0.32, 0.22, 0.12, 0.02]) this.mesh(sphere(0.008), btn, spine, -0.035, y, front - 0.012);
        } else if (o.kind === 'leather') {
          const zip = this.mat('#c9ccd1', { metal: 1, rough: 0.22 });
          const z1 = this.mesh(box(0.006, 0.4, 0.006), zip, spine, -0.04, 0.22, front - 0.009);
          z1.rotation.z = 0.15;
          for (const s of [-1, 1]) {
            const lapel = this.mesh(box(0.075, 0.13, 0.016), panel, spine, s * 0.08, 0.38, front - 0.004);
            lapel.rotation.z = s * 0.55;
            this.mesh(box(0.05, 0.004, 0.006), zip, spine, s * 0.1, 0.12, front - 0.01);
          }
        } else if (o.kind === 'varsity') {
          const rib = this.mat('#1d1d22', { rough: 0.9 });
          const stripe = this.mat('#ede4cf', { rough: 0.9 });
          const collar = this.mesh(torus(0.07, 0.018), rib, spine, 0, 0.45, 0);
          collar.rotation.x = Math.PI / 2;
          const hem = this.mesh(cyl(waistR + 0.012, waistR + 0.01, 0.05, 28), rib, spine, 0, 0, 0);
          hem.scale.z = 0.66;
          const hs = this.mesh(cyl(waistR + 0.013, waistR + 0.013, 0.01, 28), stripe, spine, 0, 0, 0);
          hs.scale.z = 0.66;
          const patch = this.mesh(geo('patchN', () => new THREE.CylinderGeometry(0.035, 0.035, 0.006, 6)), stripe, spine, 0.085, 0.3, front - 0.008);
          patch.rotation.x = Math.PI / 2;
          for (const y of [0.3, 0.2, 0.1]) this.mesh(sphere(0.008), stripe, spine, -0.04, y, front - 0.01);
        } else {
          // 트랙수트: 지퍼 + 높은 칼라 + 앞판 라인
          this.mesh(box(0.005, 0.42, 0.006), this.mat('#d9d9dd', { metal: 0.8, rough: 0.3 }), spine, 0, 0.22, front - 0.01);
          const collar = this.mesh(cyl(0.07, 0.075, 0.05, 20), this.mat(top, { rough: 0.45 }), spine, 0, 0.45, 0);
          collar.scale.z = 0.8;
          for (const s of [-1, 1]) this.mesh(box(0.006, 0.42, 0.006), white, spine, s * 0.12, 0.22, front * 0.92);
        }
        return;
      }
      case 'trench': {
        const coat = this.mat(top, { rough: 0.7 });
        const dark = this.mat(shade(top, 0.78));
        // 더블 단추 + 견장 + 넓은 칼라 + 벨트 + 엉덩이를 덮는 자락
        for (const s of [-1, 1]) {
          const lapel = this.mesh(box(0.08, 0.17, 0.018), coat, spine, s * 0.075, 0.37, front - 0.004);
          lapel.rotation.z = s * 0.45;
          for (const y of [0.25, 0.14]) this.mesh(sphere(0.01), dark, spine, s * 0.05, y, front - 0.008);
          this.mesh(box(0.07, 0.012, 0.03), coat, spine, s * 0.17, 0.42, 0);
        }
        this.mesh(box(0.1, 0.12, 0.01), white, spine, 0, 0.38, front + 0.01);
        const belt = this.mesh(cyl(waistR + 0.012, waistR + 0.012, 0.035, 28), dark, spine, 0, 0.03, 0);
        belt.scale.z = 0.68;
        this.mesh(box(0.035, 0.03, 0.01), this.mat('#2a2014', { rough: 0.4 }), spine, 0, 0.03, -waistR * 0.68 - 0.012);
        const skirtMat = this.mat(top, { rough: 0.7 });
        skirtMat.side = THREE.DoubleSide;
        const skirt = this.mesh(geo('trenchSkirt', () => new THREE.CylinderGeometry(0.17, 0.215, 0.36, 28, 1, true)), skirtMat, hips, 0, -0.2, 0);
        skirt.scale.z = 0.78;
        return;
      }
      case 'suit': {
        const st = o.suit!;
        const shirt = this.mat(st.shirt, { rough: 0.65 });
        this.mesh(box(0.11, 0.2, 0.01), shirt, spine, 0, 0.34, front + 0.008);
        const lapel = this.mat(st.lapel, { rough: st.sheen ? 0.25 : 0.7, coat: st.sheen ? 0.8 : 0, metal: (st.metal ?? 0) * 0.9 });
        const flap = this.mat(shade(top, 0.85), { metal: (st.metal ?? 0) * 0.8, rough: 0.6 });
        for (const s of [-1, 1]) {
          const l1 = this.mesh(box(0.058, 0.26, 0.014), lapel, spine, s * 0.06, 0.31, front + 0.003);
          l1.rotation.z = s * 0.3;
          const notch = this.mesh(box(0.04, 0.06, 0.014), lapel, spine, s * 0.1, 0.405, front * 0.9);
          notch.rotation.z = s * -0.6;
          // 허리 주머니 덮개
          this.mesh(box(0.07, 0.014, 0.01), flap, spine, s * 0.095, 0.06, front * 0.86 - 0.004);
        }
        // 포켓스퀘어
        this.mesh(box(0.042, 0.02, 0.012), this.mat(st.neck === 'open' ? '#c9a24a' : '#f4f2ec', { rough: 0.6 }), spine, -0.105, 0.31, front + 0.018);
        if (st.neck === 'bow') {
          const bow = this.mat(st.tie, { rough: 0.3, coat: 0.6 });
          for (const s of [-1, 1]) {
            const wing = this.mesh(geo('bow', () => new THREE.ConeGeometry(0.026, 0.05, 4)), bow, spine, s * 0.024, 0.43, front - 0.006);
            wing.rotation.z = (s * Math.PI) / 2;
          }
          this.mesh(sphere(0.01), bow, spine, 0, 0.43, front - 0.008);
        } else if (st.neck === 'tie') {
          const tie = this.mat(st.tie, { rough: 0.45, metal: st.metal ? 0.6 : 0, coat: 0.3 });
          this.mesh(box(0.032, 0.2, 0.008), tie, spine, 0, 0.33, front - 0.003);
          this.mesh(box(0.04, 0.032, 0.012), tie, spine, 0, 0.43, front - 0.005);
        } else {
          // 열린 칼라
          for (const s of [-1, 1]) {
            const c = this.mesh(box(0.05, 0.05, 0.01), shirt, spine, s * 0.035, 0.44, front - 0.002);
            c.rotation.z = s * 0.6;
          }
        }
        const btn = this.mat(st.metal ? '#111111' : '#2a2a2e', { rough: 0.3, coat: 0.6 });
        for (const y of [0.13, 0.05]) this.mesh(sphere(0.009), btn, spine, 0, y, front - 0.004);
        // 엉덩이를 살짝 덮는 재킷 자락
        const skirtMat = this.mat(top, { rough: st.metal ? 0.3 : 0.8, metal: st.metal ?? 0, sheen: st.sheen ? 0.8 : 0 });
        skirtMat.side = THREE.DoubleSide;
        const skirt = this.mesh(geo('jacketSkirt' + waistR, () => new THREE.CylinderGeometry(waistR + 0.012, waistR + 0.035, 0.13, 28, 1, true)), skirtMat, hips, 0, 0, 0);
        skirt.scale.z = 0.72;
        return;
      }
    }
  }

  private face(head: THREE.Group, a: Appearance, skin: THREE.Material, hairHex: string, f: boolean) {
    const sclera = this.mat('#f3efe8', { rough: 0.35 });
    const iris = this.mat('#1a120d', { rough: 0.15, coat: 1 });
    const catchlight = this.mat('#ffffff', { rough: 0.2, emissive: '#ffffff', ei: 0.6 });
    const brow = this.mat(shade(hairHex, 0.85), { rough: 0.8 });
    const z = -0.103;
    for (const s of [-1, 1]) {
      const eye = this.mesh(sphere(0.016, 16, 12), sclera, head, s * 0.038, 0.132, z);
      eye.scale.set(1.35, f ? 0.95 : 0.8, 0.45);
      const ir = this.mesh(sphere(0.0105, 12, 10), iris, head, s * 0.038, 0.132, z - 0.006);
      ir.scale.set(1, 1, 0.5);
      // 눈동자 반사광: 눈이 살아 보이게
      this.mesh(sphere(0.0032, 8, 6), catchlight, head, s * 0.038 + 0.004, 0.136, z - 0.0115);
      if (f) {
        const lash = this.mesh(box(0.034, 0.005, 0.006), iris, head, s * 0.04, 0.147, z - 0.004);
        lash.rotation.z = s * -0.2;
      }
      const br = this.mesh(box(0.044, f ? 0.007 : 0.012, 0.012), brow, head, s * 0.041, f ? 0.163 : 0.158, z + 0.003);
      // 남자는 눈썹 안쪽을 살짝 내려 날카로운 인상
      br.rotation.z = s * (f ? -0.16 : 0.1);
    }
    // 코: 콧대 + 코끝
    const bridge = this.mesh(box(0.014, 0.04, 0.016), skin, head, 0, 0.115, -0.11);
    bridge.rotation.x = -0.25;
    this.mesh(sphere(0.012, 12, 8), skin, head, 0, 0.096, -0.118);
    // 입: 얇은 선, 여성은 입술색
    const lips = this.mat(f ? '#a8434f' : shade(SKIN_TONES[a.skin], 0.72), { rough: 0.5 });
    const mouth = this.mesh(capsule(0.0055, 0.026), lips, head, 0, 0.068, -0.103);
    mouth.rotation.z = Math.PI / 2;
    if (!f) {
      // 각진 턱선
      const chin = this.mesh(sphere(0.03, 12, 10), skin, head, 0, 0.035, -0.07);
      chin.scale.set(1.3, 0.7, 0.9);
      for (const s of [-1, 1]) {
        const jawLine = this.mesh(sphere(0.03, 12, 10), skin, head, s * 0.06, 0.05, -0.035);
        jawLine.scale.set(0.8, 0.75, 1.2);
      }
    }
  }

  private hairdo(head: THREE.Group, style: Appearance['hair'], hair: THREE.Material, covered = false) {
    const cap = (r: number, theta: number, tilt: number, sx = 0.96, sy = 1.12, sz = 1.04) => {
      const g = geo(`haircap${r}_${theta}`, () => new THREE.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, theta));
      const m = this.mesh(g, hair, head, 0, 0.14, 0.006);
      m.rotation.x = tilt;
      m.scale.set(sx, sy, sz);
      return m;
    };
    switch (style) {
      case 'buzz':
        cap(0.119, Math.PI * 0.5, 0.35, 0.95, 1.1, 1.02);
        break;
      case 'short': {
        // 옆은 짧고 위는 볼륨 (투블럭)
        cap(0.12, Math.PI * 0.5, 0.36, 0.95, 1.1, 1.03);
        if (covered) break;
        const top = this.mesh(sphere(0.1, 20, 14), hair, head, 0, 0.222, -0.005);
        top.scale.set(1.0, 0.55, 1.15);
        // 위로 세운 결 (앞쪽이 높게 쓸어 올린 투블럭)
        const tuft = geo('hairTuft', () => new THREE.ConeGeometry(0.03, 0.09, 7));
        for (let i = 0; i < 7; i++) {
          const x = (i % 3 - 1) * 0.04, zz = -0.075 + Math.floor(i / 3) * 0.06;
          const t = this.mesh(tuft, hair, head, x, 0.262 - Math.floor(i / 3) * 0.012, zz);
          t.rotation.set(-0.55 + Math.floor(i / 3) * 0.25, 0, -x * 4);
          t.scale.set(1.2, 1, 0.8);
        }
        break;
      }
      case 'slick': {
        cap(0.124, Math.PI * 0.5, 0.42, 0.96, 1.15, 1.08);
        if (covered) break;
        const back = this.mesh(sphere(0.085, 16, 12), hair, head, 0, 0.205, 0.05);
        back.scale.set(1.3, 0.85, 1.1);
        // 앞을 높게 세운 포마드
        const quiff = this.mesh(sphere(0.06, 16, 12), hair, head, 0, 0.25, -0.065);
        quiff.scale.set(1.55, 0.8, 1.05);
        quiff.rotation.x = -0.35;
        break;
      }
      case 'curly': {
        cap(0.122, Math.PI * 0.5, 0.3);
        if (covered) break;
        for (let i = 0; i < 20; i++) {
          const t = (i / 20) * Math.PI * 2;
          const ring = i % 2 ? 0.5 : 0.85;
          const x = Math.cos(t) * 0.1 * ring;
          const zz = Math.sin(t) * 0.1 * ring + 0.01;
          if (zz < -0.07 && Math.abs(x) < 0.06) continue; // 이마는 비워 둔다
          this.mesh(sphere(0.042, 12, 10), hair, head, x, 0.235 + (1 - ring) * 0.045, zz);
        }
        break;
      }
      case 'long': {
        cap(0.125, Math.PI * 0.54, 0.28);
        const back = this.mesh(capsule(0.1, 0.24), hair, head, 0, 0.03, 0.06);
        back.scale.set(1.15, 1, 0.55);
        for (const s of [-1, 1]) {
          const side = this.mesh(capsule(0.034, 0.22), hair, head, s * 0.105, 0.03, -0.01);
          side.scale.set(1, 1, 1.25);
        }
        const bang = this.mesh(sphere(0.068, 16, 12), hair, head, -0.025, 0.215, -0.08);
        bang.scale.set(1.5, 0.5, 0.8);
        bang.rotation.z = 0.3;
        break;
      }
      case 'ponytail': {
        cap(0.123, Math.PI * 0.5, 0.36);
        this.mesh(torus(0.022, 0.008), this.mat('#1b1b1f', { rough: 0.5 }), head, 0, 0.19, 0.12).rotation.x = 0.4;
        const tail = this.mesh(capsule(0.04, 0.22), hair, head, 0, 0.07, 0.165);
        tail.rotation.x = 0.3;
        break;
      }
    }
  }

  private accessories(black: THREE.Material) {
    const e = this.look.equipped;
    const gold = this.mat('#cfae5a', { metal: 1, rough: 0.25 });
    const silver = this.mat('#c9ccd1', { metal: 1, rough: 0.22 });
    const head = this.j.head;
    const spine = this.j.spine;
    const T = 0.255; // 머리 꼭대기
    const F = -0.112; // 얼굴 앞면

    // ── 모자 ──
    switch (e.hat) {
      case 'bandana': {
        const c = this.mat('#7e1d29', { rough: 0.85 });
        const band = this.mesh(torus(0.115, 0.022), c, head, 0, 0.19, 0.006);
        band.rotation.x = Math.PI / 2 - 0.2;
        band.scale.set(0.98, 1.05, 1);
        const knot = this.mesh(sphere(0.022), c, head, 0, 0.17, 0.125);
        knot.scale.set(1.3, 1, 0.8);
        for (const s of [-1, 1]) {
          const tail = this.mesh(box(0.03, 0.07, 0.008), c, head, s * 0.02, 0.13, 0.13);
          tail.rotation.z = s * 0.3;
        }
        break;
      }
      case 'beanie': {
        const c = this.mat('#2e3440', { rough: 0.95 });
        const dome = this.mesh(geo('beanieDome', () => new THREE.SphereGeometry(0.128, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), c, head, 0, 0.17, 0.006);
        dome.scale.set(0.98, 1.1, 1.05);
        const cuff = this.mesh(cyl(0.126, 0.13, 0.05, 28), c, head, 0, 0.18, 0.006);
        cuff.scale.z = 1.05;
        this.mesh(box(0.03, 0.022, 0.004), this.mat('#e8e2d2'), head, 0, 0.18, F - 0.024);
        break;
      }
      case 'cap': {
        const c = this.mat('#1d1d22', { rough: 0.75 });
        const dome = this.mesh(geo('capdome', () => new THREE.SphereGeometry(0.13, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), c, head, 0, 0.175, 0.006);
        dome.scale.set(0.98, 0.82, 1.05);
        const brim = this.mesh(geo('capbrim', () => new THREE.CylinderGeometry(0.1, 0.1, 0.01, 24, 1, false, Math.PI / 2, Math.PI)), c, head, 0, 0.18, -0.095);
        brim.rotation.x = 0.08;
        this.mesh(box(0.04, 0.024, 0.004), gold, head, 0, 0.235, -0.122);
        this.mesh(sphere(0.012), c, head, 0, T + 0.01, 0.006);
        break;
      }
      case 'bucket': {
        const c = this.mat('#d8cdb4', { rough: 0.9 });
        c.side = THREE.DoubleSide;
        this.mesh(cyl(0.11, 0.128, 0.09, 28), c, head, 0, 0.235, 0.006);
        this.mesh(geo('bucketBrim', () => new THREE.CylinderGeometry(0.13, 0.19, 0.05, 32, 1, true)), c, head, 0, 0.175, 0.006);
        break;
      }
      case 'beret': {
        const c = this.mat('#1d1d22', { rough: 0.95 });
        const b = this.mesh(sphere(0.13, 24, 12), c, head, 0.02, 0.24, 0.01);
        b.scale.set(1.1, 0.32, 1.1);
        b.rotation.z = -0.18;
        this.mesh(cyl(0.006, 0.006, 0.02, 6), c, head, 0.02, 0.285, 0.01);
        break;
      }
      case 'fedora':
      case 'panama': {
        const pan = e.hat === 'panama';
        const base = pan ? '#e9dfc4' : '#2b2b30';
        const c = this.mat(base, { rough: 0.85 });
        const crown = this.mesh(cyl(0.1, 0.12, 0.12, 28), c, head, 0, 0.285, 0.006);
        crown.scale.z = 1.08;
        const dent = this.mesh(box(0.02, 0.02, 0.16), this.mat(shade(base, 0.8), { rough: 0.9 }), head, 0, 0.345, 0.006);
        dent.scale.y = 0.4;
        const brim = this.mesh(cyl(pan ? 0.22 : 0.2, pan ? 0.22 : 0.2, 0.01, 36), c, head, 0, 0.23, 0.006);
        brim.rotation.x = 0.05;
        this.mesh(cyl(0.122, 0.122, 0.028, 28), this.mat(pan ? '#141416' : '#6e1c27', { rough: 0.6 }), head, 0, 0.245, 0.006);
        break;
      }
      case 'headphones': {
        const c = this.mat('#1b1b20', { rough: 0.4, coat: 0.5 });
        const band = this.mesh(torus(0.125, 0.012, Math.PI), c, head, 0, 0.14, 0.01);
        band.rotation.y = Math.PI / 2;
        for (const s of [-1, 1]) {
          const cup = this.mesh(cyl(0.042, 0.042, 0.035, 20), c, head, s * 0.118, 0.12, 0.01);
          cup.rotation.z = Math.PI / 2;
          const ring = this.mesh(torus(0.03, 0.006), silver, head, s * 0.137, 0.12, 0.01);
          ring.rotation.y = Math.PI / 2;
        }
        break;
      }
      case 'top_hat': {
        const c = this.mat('#0f0f12', { rough: 0.4, sheen: 0.6 });
        this.mesh(cyl(0.105, 0.1, 0.22, 28), c, head, 0, 0.34, 0.006);
        this.mesh(cyl(0.19, 0.19, 0.01, 36), c, head, 0, 0.235, 0.006).rotation.x = 0.04;
        this.mesh(cyl(0.106, 0.106, 0.035, 28), this.mat('#5a1626', { rough: 0.5 }), head, 0, 0.26, 0.006);
        break;
      }
      case 'crown': {
        const ring = this.mesh(cyl(0.115, 0.108, 0.06, 28), gold, head, 0, 0.27, 0.006);
        ring.scale.z = 1.05;
        const gems = [this.mat('#9e1b30', { rough: 0.1, coat: 1 }), this.mat('#1f4f9e', { rough: 0.1, coat: 1 })];
        for (let i = 0; i < 8; i++) {
          const t = (i / 8) * Math.PI * 2;
          this.mesh(geo('spike', () => new THREE.ConeGeometry(0.02, 0.07, 6)), gold, head, Math.sin(t) * 0.11, 0.33, Math.cos(t) * 0.11 + 0.006);
          this.mesh(sphere(0.01), gems[i % 2], head, Math.sin(t) * 0.114, 0.27, Math.cos(t) * 0.114 + 0.006);
        }
        break;
      }
    }

    // ── 안경 ──
    const lensY = 0.133;
    const lensZ = F - 0.012;
    switch (e.glasses) {
      case 'clear':
      case 'round': {
        const round = e.glasses === 'round';
        const frame = round ? gold : this.mat('#2a1d16', { rough: 0.3, coat: 0.6 });
        for (const s of [-1, 1]) {
          const rim = this.mesh(round ? torus(0.022, 0.003) : torus(0.024, 0.005), frame, head, s * 0.04, lensY, lensZ);
          rim.scale.set(round ? 1 : 1.15, round ? 1 : 0.85, 1);
          const arm = this.mesh(box(0.004, 0.005, 0.11), frame, head, s * 0.105, lensY + 0.005, lensZ + 0.055);
          arm.rotation.y = s * 0.06;
        }
        this.mesh(box(0.03, 0.004, 0.004), frame, head, 0, lensY + 0.004, lensZ);
        break;
      }
      case 'shades':
      case 'aviator': {
        const aviator = e.glasses === 'aviator';
        const lens = this.mat(aviator ? '#4a3418' : '#0b0b0e', { rough: 0.05, coat: 1, metal: aviator ? 0.5 : 0.2 });
        const frame = aviator ? gold : black;
        for (const s of [-1, 1]) {
          const l = this.mesh(sphere(0.03, 16, 12), lens, head, s * 0.04, lensY - 0.004, lensZ);
          l.scale.set(1.18, aviator ? 1 : 0.78, 0.3);
          const arm = this.mesh(box(0.005, 0.006, 0.11), frame, head, s * 0.105, lensY + 0.006, lensZ + 0.055);
          arm.rotation.y = s * 0.06;
        }
        this.mesh(box(0.034, 0.006, 0.005), frame, head, 0, lensY + 0.008, lensZ - 0.002);
        break;
      }
      case 'visor': {
        const vm = this.mat('#0c1a22', { emissive: '#3fb6d8', ei: 0.35, rough: 0.1, coat: 1 });
        vm.side = THREE.DoubleSide;
        const v = this.mesh(geo('visor', () => new THREE.CylinderGeometry(0.118, 0.118, 0.03, 32, 1, true, Math.PI * 0.62, Math.PI * 0.76)), vm, head, 0, lensY, 0.004);
        v.rotation.y = Math.PI;
        break;
      }
      case 'monocle': {
        this.mesh(torus(0.022, 0.0035), gold, head, 0.04, lensY, lensZ);
        const chain = this.mesh(box(0.002, 0.12, 0.002), gold, head, 0.06, lensY - 0.06, lensZ + 0.01);
        chain.rotation.z = 0.25;
        break;
      }
    }

    // ── 목걸이 ──
    const neckY = 0.43;
    switch (e.neck) {
      case 'dogtag': {
        const chain = this.mesh(torus(0.09, 0.0025), silver, spine, 0, neckY, -0.02);
        chain.rotation.x = Math.PI / 2 - 0.55;
        chain.scale.set(1, 1.2, 1);
        for (const dx of [-0.008, 0.008]) {
          const tag = this.mesh(box(0.022, 0.034, 0.003), silver, spine, dx, 0.33, -0.124 - Math.abs(dx) * 0.1);
          tag.rotation.z = dx * 15;
        }
        break;
      }
      case 'scarf': {
        const c = this.mat('#8c7b6b', { rough: 0.95 });
        const wrap = this.mesh(torus(0.07, 0.032), c, spine, 0, 0.45, -0.005);
        wrap.rotation.x = Math.PI / 2;
        wrap.scale.set(1, 1, 0.9);
        const hang = this.mesh(box(0.06, 0.24, 0.02), c, spine, 0.05, 0.31, -0.125);
        hang.rotation.z = 0.06;
        const fringe = this.mat('#6e1c27', { rough: 0.95 });
        for (let k = 0; k < 3; k++) this.mesh(box(0.061, 0.006, 0.022), fringe, spine, 0.05 + 0.002 * k, 0.215 + k * 0.014, -0.126);
        break;
      }
      case 'chain':
      case 'cuban': {
        const cuban = e.neck === 'cuban';
        const chain = this.mesh(torus(0.092, cuban ? 0.014 : 0.008), gold, spine, 0, neckY, -0.02);
        chain.rotation.x = Math.PI / 2 - 0.5;
        chain.scale.set(1, 1.15, cuban ? 0.6 : 1);
        if (!cuban) this.mesh(cyl(0.018, 0.018, 0.006, 6), gold, spine, 0, 0.335, -0.118).rotation.x = Math.PI / 2;
        break;
      }
      case 'pearl': {
        const pearl = this.mat('#f2ece0', { rough: 0.15, coat: 1, sheen: 0.5 });
        // 목 뒤에서 앞가슴까지 U자로 (앞쪽이 아래로 처진다)
        for (let i = 0; i < 26; i++) {
          const t = (i / 26) * Math.PI * 2;
          const fr = Math.max(0, -Math.cos(t));
          const x = Math.sin(t) * (0.075 + fr * 0.02);
          const zz = Math.cos(t) * 0.06 - 0.02 - fr * 0.05;
          this.mesh(sphere(0.0085, 10, 8), pearl, spine, x, neckY + 0.005 - fr * 0.07, zz);
        }
        break;
      }
      case 'diamond': {
        const chain = this.mesh(torus(0.09, 0.005), silver, spine, 0, neckY, -0.02);
        chain.rotation.x = Math.PI / 2 - 0.5;
        chain.scale.set(1, 1.15, 1);
        const gem = this.mesh(geo('gem', () => new THREE.OctahedronGeometry(0.024)), this.mat('#e6f6ff', { rough: 0.02, metal: 0.3, coat: 1, emissive: '#9fc7d8', ei: 0.25 }), spine, 0, 0.33, -0.125);
        gem.scale.y = 1.3;
        break;
      }
    }

    // ── 시계 (왼손목) ──
    const wrist = this.j.lElbow;
    const wy = -0.2;
    const band = (m: THREE.Material, t = 0.01) => {
      const w = this.mesh(torus(0.046, t), m, wrist, 0, wy, 0);
      w.rotation.x = Math.PI / 2;
    };
    const dial = (m: THREE.Material, r = 0.02) => {
      const d = this.mesh(cyl(r, r, 0.012, 24), m, wrist, -0.05, wy, 0);
      d.rotation.z = Math.PI / 2;
    };
    const bezel = (m: THREE.Material, t = 0.004) => {
      const b = this.mesh(torus(0.021, t), m, wrist, -0.057, wy, 0);
      b.rotation.y = Math.PI / 2;
    };
    switch (e.watch) {
      case 'sport_watch':
        band(this.mat('#1d1d22', { rough: 0.7 }));
        dial(this.mat('#2e8f74', { rough: 0.3, emissive: '#2e8f74', ei: 0.25 }));
        break;
      case 'smart_watch':
        band(this.mat('#2a2a30', { rough: 0.6 }));
        this.mesh(box(0.012, 0.04, 0.034), this.mat('#0b0b0e', { rough: 0.1, coat: 1, emissive: '#3a6ea8', ei: 0.18 }), wrist, -0.05, wy, 0);
        break;
      case 'silver_watch':
        band(silver, 0.011);
        dial(this.mat('#16305c', { rough: 0.2, coat: 1 }));
        bezel(silver);
        break;
      case 'gold_watch':
        band(gold, 0.011);
        dial(this.mat('#efe5cc', { rough: 0.4 }));
        break;
      case 'diamond_watch':
        band(gold, 0.012);
        dial(this.mat('#141416', { rough: 0.2, coat: 1 }));
        bezel(this.mat('#eef7ff', { rough: 0.05, metal: 0.3, coat: 1, emissive: '#bcd6e6', ei: 0.2 }), 0.005);
        break;
    }

    // ── 등 ──
    const backZ = 0.13;
    switch (e.back) {
      case 'backpack': {
        const c = this.mat('#5b3a24', { rough: 0.55, coat: 0.3 });
        const body = this.mesh(capsule(0.1, 0.16), c, spine, 0, 0.24, backZ + 0.03);
        body.scale.set(1.3, 1, 0.55);
        this.mesh(box(0.16, 0.08, 0.03), this.mat('#4a2e1c', { rough: 0.6 }), spine, 0, 0.16, backZ + 0.09);
        const strapMat = this.mat('#2a1a10', { rough: 0.6 });
        for (const s of [-1, 1]) {
          const strap = this.mesh(box(0.03, 0.4, 0.012), strapMat, spine, s * 0.09, 0.24, -0.12);
          strap.rotation.x = -0.05;
          this.mesh(box(0.02, 0.014, 0.01), silver, spine, s * 0.09, 0.2, -0.128);
        }
        break;
      }
      case 'guitar': {
        const wood = this.mat('#a4642f', { rough: 0.35, coat: 0.8 });
        const neckMat = this.mat('#3a2414', { rough: 0.5 });
        const g = new THREE.Group();
        g.position.set(0, 0.2, backZ + 0.02);
        g.rotation.z = 0.6;
        spine.add(g);
        const lower = this.mesh(cyl(0.13, 0.13, 0.06, 28), wood, g, 0, -0.12, 0);
        lower.rotation.x = Math.PI / 2;
        const upper = this.mesh(cyl(0.1, 0.1, 0.06, 28), wood, g, 0, 0.06, 0);
        upper.rotation.x = Math.PI / 2;
        const hole = this.mesh(cyl(0.035, 0.035, 0.062, 20), black, g, 0, -0.04, 0);
        hole.rotation.x = Math.PI / 2;
        this.mesh(box(0.035, 0.36, 0.025), neckMat, g, 0, 0.3, 0);
        this.mesh(box(0.05, 0.08, 0.025), neckMat, g, 0, 0.5, 0);
        const strap = this.mesh(box(0.025, 0.55, 0.01), this.mat('#1d1d22', { rough: 0.8 }), spine, 0.02, 0.25, -0.125);
        strap.rotation.z = -0.6;
        break;
      }
      case 'cape': {
        const outer = this.mat('#5a1626', { rough: 0.6, sheen: 0.9 });
        const inner = this.mat('#b8933a', { rough: 0.45, metal: 0.4 });
        inner.side = THREE.BackSide;
        const capeGeo = geo('cape', () => new THREE.CylinderGeometry(0.2, 0.34, 0.95, 28, 1, true, -Math.PI * 0.42, Math.PI * 0.84));
        const out = this.mesh(capeGeo, outer, spine, 0, 0, 0.03);
        out.scale.z = 0.62;
        const inn = this.mesh(capeGeo, inner, spine, 0, 0, 0.025);
        inn.scale.set(0.985, 1, 0.6);
        const clasp = this.mesh(torus(0.085, 0.008), gold, spine, 0, 0.45, -0.01);
        clasp.rotation.x = Math.PI / 2;
        break;
      }
      case 'wings': {
        const feather = this.mat('#f4f1ea', { rough: 0.6, sheen: 1 });
        for (const s of [-1, 1]) {
          const w = new THREE.Group();
          w.position.set(s * 0.05, 0.32, backZ - 0.01);
          // 등 뒤로 비스듬히 젖혀서 정면에서는 어깨 너머로만 보이게
          w.rotation.set(0.12, -s * 0.95, 0);
          spine.add(w);
          // 긴 첫째 깃 → 짧은 깃 순서로 겹치게, 앞뒤로 살짝 엇갈려 두께감
          for (let k = 0; k < 11; k++) {
            const len = 0.52 - k * 0.028;
            const bx = s * (0.04 + k * 0.042);
            const by = 0.2 + k * 0.026;
            const fth = this.mesh(capsule(0.036, len), feather, w, bx, by - len / 2, (k % 2) * 0.012);
            fth.rotation.z = s * (0.1 + k * 0.04);
            fth.scale.set(1, 1, 0.3);
          }
          const ridge = this.mesh(capsule(0.032, 0.42), feather, w, s * 0.24, 0.36, 0);
          ridge.rotation.z = s * -(Math.PI / 2 - 0.4);
          ridge.scale.set(1, 1, 0.4);
        }
        break;
      }
    }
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

  /** 왼손에 음료를 든다 (null 이면 내려놓는다). 잔은 늘 똑바로 서 있고 가끔 한 모금 마신다 */
  setHeld(obj: THREE.Object3D | null, canSip = true) {
    this.held?.removeFromParent();
    this.held = obj;
    this.canSip = canSip;
    if (obj) {
      obj.position.set(0, -0.075, 0.035);
      obj.scale.setScalar(1.25);
      this.j.lHand.add(obj);
      this.sipIn = 2 + Math.random() * 3;
      this.sipT = -1;
    }
  }

  /** 지금 한 모금 */
  sip() {
    if (this.held && this.sipT < 0) this.sipT = 0;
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
    const legA = Math.min(0.72, Math.asin(Math.min(0.9, stride / 1.82))) * a;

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

    // 서 있을 때 자세: 다리를 어깨너비로, 한쪽 무릎을 살짝 풀고(짝다리), 가슴을 펴고 턱을 든다
    const still = 1 - a;
    if (still > 0.01 && !this.phoneOn) {
      const w = Math.sin(this.time * 0.8) * 0.5 + 0.5; // 체중이 천천히 좌우로 옮겨 간다
      const lh = this.target.get('lHip')!, rh = this.target.get('rHip')!;
      lh.z -= 0.055 * still;
      rh.z += 0.055 * still;
      this.target.get('lKnee')!.x -= 0.1 * w * still;
      this.target.get('rKnee')!.x -= 0.1 * (1 - w) * still;
      this.target.get('lShoulder')!.z -= 0.06 * still;
      this.target.get('rShoulder')!.z += 0.06 * still;
      this.target.get('lElbow')!.x += 0.1 * still;
      this.target.get('rElbow')!.x += 0.1 * still;
      this.target.get('spine')!.x += 0.04 * still;
      this.target.get('neck')!.x -= 0.03 * still;
    }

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

    // 음료 들기: 왼팔을 굽혀 가슴 앞에 잔을 들고, 가끔 입으로 가져가 한 모금
    let sip = 0;
    if (this.held) {
      if (this.canSip && this.sipT < 0 && (this.sipIn -= dt) <= 0) this.sipT = 0;
      if (this.sipT >= 0) {
        this.sipT += dt;
        sip = Math.sin(Math.min(1, this.sipT / 1.8) * Math.PI);
        if (this.sipT >= 1.8) (this.sipT = -1), (this.sipIn = 5 + Math.random() * 6);
      }
      const w = 1 - a * 0.6;
      this.set('lShoulder', 0.25 * w + sip * 0.6, 0, 0.04 - sip * 0.2);
      this.set('lElbow', 1.5 * w + sip * 0.75, 0, 0);
      this.set('lHand', 0, 0, 0);
      if (sip > 0) this.set('head', 0.22 * sip, 0, 0);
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
        case 'deal': {
          // 딜러: 테이블 위로 오른팔을 뻗어 카드를 놓거나 칩을 밀어 준다 (좌우로 두 번)
          this.set('rShoulder', 0.95 * k, 0, -0.2 * k + Math.sin(t * 5.5) * 0.32 * k);
          this.set('rElbow', 0.45 * k);
          this.set('rHand', -0.35 * k, 0, 0);
          // 뛸 때처럼 음수가 앞으로 숙이기, 머리도 음수가 내려다보기
          this.set('spine', -0.1 * k);
          this.set('head', -0.28 * k, 0, 0);
          break;
        }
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
    this.j.hips.position.y = HIP_Y + this.bodyLift - 0.012 * a;
    // 잔은 손목이 어떻게 꺾이든 똑바로 세우고, 마실 때만 입 쪽으로 기울인다
    if (this.held) {
      const hand = this.j.lHand.getWorldQuaternion(_q1).invert();
      const body = this.root.getWorldQuaternion(_q2);
      this.held.quaternion.copy(hand.multiply(body)).multiply(_q3.setFromAxisAngle(_xAxis, -sip * 1.1));
    }
    const breath = 1 + Math.sin(this.time * 2.1) * 0.012;
    this.j.spine.scale.set(1 + (breath - 1) * 0.5, breath, 1 + (breath - 1));
  }

  dispose() {
    this.root.removeFromParent();
    for (const m of this.mats) m.dispose();
    for (const g of this.ownGeos) g.dispose();
  }
}
