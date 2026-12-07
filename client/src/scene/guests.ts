// 손님 NPC: 홀과 광장을 천천히 걸어 다니다가 테이블 앞에서 구경하고, 누가 크게 따면 박수를 친다.
// 손님 몇은 음료를 들고 마시고, 칵테일 서버가 빈손인 손님에게 음료를 가져다준다. 정문엔 경비원 둘.
// 화면 꾸밈용이라 서버와 맞추지 않는다 (사람마다 손님 위치가 다를 수 있음). 가끔 혼잣말 말풍선.

import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { goldSpotFree } from '../../../shared/goldrush.ts';
import { GUARDS, HALL, SALON, TABLES, WORLD } from '../../../shared/world.ts';
import { randomAppearance } from '../../../shared/look.ts';
import { Figure, type Emote } from './figure.ts';
import { drinkProp } from './drinkProp.ts';
import { Waiter } from './waiter.ts';

const GUEST_DRINKS = ['beer', 'highball', 'mojito', 'martini', 'champagne'];
const THANKS = ['고마워요 😊', '오 센스 있네 🍸', '딱 목말랐는데!', '건배 🥂'];

const OUTFITS = ['suit', 'tux', 'white_suit', 'velvet', 'gold_suit', undefined, undefined, 'leather', 'trench', 'denim'];
const HALL_LINES = ['오늘 느낌 좋은데? 🍀', '저 테이블 잘 터진대 👀', '한 판만 더…', '잭팟 언제 터지지 💎', '와 방금 봤어? 😮', '칩 다 잃었다 😭', '딜러 손이 빨라 🃏', '룰렛은 빨강이지 🔴'];
const PLAZA_LINES = ['오늘 밤 근사하다 ✨', '안에 사람 많네', '차 멋있다 🚗', '황금 칩 또 떨어지려나 🪙', '한 판 하러 가볼까?'];
const CHEERS = ['와!! 🎉', '대박! 💰', '축하해요! 👏', '나도 저렇게 따고 싶다 😍', '미쳤다 🔥'];

interface Zone { minX: number; maxX: number; minZ: number; maxZ: number }
const HALL_ZONE: Zone = { minX: HALL.minX + 1.5, maxX: HALL.maxX - 1.5, minZ: SALON.wallZ + 1.5, maxZ: HALL.maxZ - 1.5 };
const PLAZA_ZONE: Zone = { minX: WORLD.minX + 2, maxX: WORLD.maxX - 2, minZ: HALL.maxZ + 2.5, maxZ: WORLD.maxZ - 2 };

interface Guest {
  fig: Figure;
  zone: Zone;
  target: THREE.Vector2 | null;
  face: number | null;
  wait: number;
  speed: number;
  bubble: CSS2DObject | null;
  bubbleT: number;
  /** 들고 있는 음료가 남은 시간(초), 0 이면 빈손 */
  drink: number;
}

const free = (x: number, z: number) => goldSpotFree(x, z);
/** 두 점 사이가 막히지 않았는지 (0.6m 간격으로 확인) */
function clear(ax: number, az: number, bx: number, bz: number) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.6);
  for (let i = 1; i <= n; i++) if (!free(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n)) return false;
  return true;
}

export class Guests {
  private list: Guest[] = [];
  private chatIn = 8;
  private waiter: Waiter;
  private guards: Figure[] = [];
  private lastMe = new THREE.Vector3();
  private stillT = 0;

  constructor(private scene: THREE.Scene, mobile: boolean) {
    const hall = mobile ? 4 : 6, plaza = mobile ? 2 : 4;
    for (let i = 0; i < hall + plaza; i++) this.spawn(i < hall ? HALL_ZONE : PLAZA_ZONE);
    this.waiter = new Waiter(scene, {
      free,
      clear,
      thirsty: () =>
        this.list
          .filter((g) => g.zone === HALL_ZONE && !g.drink && !g.target)
          .map((g) => ({ root: g.fig.root, serve: (id: string) => this.serve(g, id) })),
      say: (root, text) => this.bubble(root, text, null),
    });
    // 정문 경비원: 검은 정장에 선글라스, 바깥(광장)을 본다
    for (const [x, z] of GUARDS) {
      const f = new Figure({ appearance: { ...randomAppearance(), }, equipped: { outfit: 'suit', glasses: 'shades' } }, 0.5);
      f.root.traverse((o) => ((o as THREE.Mesh).castShadow = false));
      f.root.position.set(x, 0, z);
      f.root.rotation.y = Math.PI;
      scene.add(f.root);
      this.guards.push(f);
    }
  }

  /** 홀 안 사람들 (정문 밖에서 가리기용) */
  get hallRoots(): THREE.Object3D[] {
    return [...this.list.filter((g) => g.zone === HALL_ZONE).map((g) => g.fig.root), this.waiter.root];
  }

  /** 칵테일 서버가 음료를 건넸을 때 */
  private serve(g: Guest, id: string) {
    g.fig.setHeld(drinkProp(id));
    g.drink = 100 + Math.random() * 120;
    g.wait = Math.max(g.wait, 3);
    if (Math.random() < 0.5) setTimeout(() => this.say(g, THANKS[Math.floor(Math.random() * THANKS.length)]), 900);
    setTimeout(() => g.fig.sip(), 1600);
  }

  private spawn(zone: Zone) {
    const outfit = OUTFITS[Math.floor(Math.random() * OUTFITS.length)];
    const fig = new Figure({ appearance: randomAppearance(), equipped: outfit ? { outfit } : {} }, 0.5);
    fig.root.traverse((o) => ((o as THREE.Mesh).castShadow = false));
    const p = this.randomSpot(zone) ?? new THREE.Vector2((zone.minX + zone.maxX) / 2, (zone.minZ + zone.maxZ) / 2);
    fig.root.position.set(p.x, 0, p.y);
    fig.root.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(fig.root);
    // 홀 손님 반쯤, 광장 손님 몇은 처음부터 음료를 들고 있다
    const drink = Math.random() < (zone === HALL_ZONE ? 0.45 : 0.2) ? 60 + Math.random() * 180 : 0;
    if (drink) fig.setHeld(drinkProp(GUEST_DRINKS[Math.floor(Math.random() * GUEST_DRINKS.length)]));
    this.list.push({ fig, zone, target: null, face: null, wait: Math.random() * 4, speed: 0.9 + Math.random() * 0.5, bubble: null, bubbleT: 0, drink });
  }

  private randomSpot(zone: Zone): THREE.Vector2 | null {
    for (let k = 0; k < 40; k++) {
      const x = zone.minX + Math.random() * (zone.maxX - zone.minX);
      const z = zone.minZ + Math.random() * (zone.maxZ - zone.minZ);
      if (free(x, z)) return new THREE.Vector2(x, z);
    }
    return null;
  }

  /** 다음 목적지: 반은 테이블 앞 구경 자리, 반은 아무 데나 (가는 길이 뚫린 곳만) */
  private pick(g: Guest) {
    const p = g.fig.root.position;
    for (let k = 0; k < 24; k++) {
      let x: number, z: number, face: number | null = null;
      const tables = TABLES.filter((t) => t.z > g.zone.minZ && t.z < g.zone.maxZ && t.x > g.zone.minX && t.x < g.zone.maxX);
      if (tables.length && Math.random() < 0.55) {
        const t = tables[Math.floor(Math.random() * tables.length)];
        // 테이블 앞쪽(+z, 손님 쪽)이나 옆에 선다
        const side = Math.random() < 0.7 ? 0 : Math.random() < 0.5 ? -1 : 1;
        x = t.x + (side ? side * (t.w / 2 + 1.3) : (Math.random() - 0.5) * t.w);
        z = t.z + (side ? (Math.random() - 0.5) * t.d : t.d / 2 + 1.3);
        face = Math.atan2(-(t.x - x), -(t.z - z));
      } else {
        const s = this.randomSpot(g.zone);
        if (!s) continue;
        x = s.x;
        z = s.y;
      }
      if (x < g.zone.minX || x > g.zone.maxX || z < g.zone.minZ || z > g.zone.maxZ) continue;
      if (!free(x, z) || !clear(p.x, p.z, x, z)) continue;
      g.target = new THREE.Vector2(x, z);
      g.face = face;
      return;
    }
    g.wait = 1 + Math.random() * 2;
  }

  say(g: Guest, text: string) {
    g.bubble = this.bubble(g.fig.root, text, g.bubble);
    g.bubbleT = 3.2;
  }

  /** 머리 위 말풍선 (3.2초 뒤 사라짐) */
  private bubble(root: THREE.Object3D, text: string, old: CSS2DObject | null): CSS2DObject {
    old?.removeFromParent();
    root.children.filter((c) => c.userData.npcSay).forEach((c) => c.removeFromParent());
    const el = document.createElement('div');
    el.className = 'npc-say';
    el.innerHTML = '<div class="bubble"></div>';
    el.firstElementChild!.textContent = text;
    const o = new CSS2DObject(el);
    o.position.set(0, 2.05, 0);
    o.userData.npcSay = true;
    root.add(o);
    setTimeout(() => o.removeFromParent(), 3200);
    return o;
  }

  /** 누가 크게 땄을 때: 근처 손님이 돌아보고 박수 */
  react(x: number, z: number, big: boolean) {
    for (const g of this.list) {
      const p = g.fig.root.position;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > (big ? 16 : 9)) continue;
      g.target = null;
      g.wait = 2.5 + Math.random() * 2;
      g.face = Math.atan2(-(x - p.x), -(z - p.z));
      const kind: Emote = big && Math.random() < 0.5 ? 'celebrate' : 'clap';
      setTimeout(() => g.fig.playEmote(kind), 200 + Math.random() * 600);
      if (Math.random() < (big ? 0.6 : 0.3)) setTimeout(() => this.say(g, CHEERS[Math.floor(Math.random() * CHEERS.length)]), 300 + Math.random() * 900);
    }
  }

  update(dt: number, me: THREE.Vector3) {
    // 내가 2초 넘게 가만히 서 있으면 칵테일 서버가 권하러 올 수 있다
    this.stillT = me.distanceTo(this.lastMe) < 0.02 ? this.stillT + dt : 0;
    this.lastMe.copy(me);
    this.waiter.update(dt, me, this.stillT > 2);
    for (const f of this.guards) if (f.root.position.distanceTo(me) < 30) f.update(dt, 0);
    // 가끔 내 근처 손님이 혼잣말
    this.chatIn -= dt;
    if (this.chatIn <= 0) {
      this.chatIn = 9 + Math.random() * 12;
      const near = this.list.filter((g) => g.fig.root.position.distanceTo(me) < 9 && g.fig.root.visible);
      if (near.length) {
        const g = near[Math.floor(Math.random() * near.length)];
        const lines = g.zone === HALL_ZONE ? HALL_LINES : PLAZA_LINES;
        this.say(g, lines[Math.floor(Math.random() * lines.length)]);
      }
    }
    for (const g of this.list) {
      if (g.drink > 0 && (g.drink -= dt) <= 0) {
        g.drink = 0;
        g.fig.setHeld(null);
      }
      if (g.bubble && (g.bubbleT -= dt) <= 0) {
        g.bubble.removeFromParent();
        g.bubble = null;
      }
      const root = g.fig.root;
      const far = root.position.distanceTo(me) > 40;
      let speed = 0;
      if (g.target) {
        const dx = g.target.x - root.position.x, dz = g.target.y - root.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.15) {
          g.target = null;
          g.wait = g.face !== null ? 6 + Math.random() * 10 : 1 + Math.random() * 3;
        } else {
          const step = Math.min(d, g.speed * dt);
          root.position.x += (dx / d) * step;
          root.position.z += (dz / d) * step;
          speed = g.speed;
          // 정면이 -z 라서 진행 방향의 반대각
          const want = Math.atan2(-dx, -dz);
          root.rotation.y += angleDiff(want, root.rotation.y) * Math.min(1, dt * 6);
        }
      } else {
        if (g.face !== null) root.rotation.y += angleDiff(g.face, root.rotation.y) * Math.min(1, dt * 4);
        g.wait -= dt;
        if (g.wait <= 0) {
          g.face = null;
          this.pick(g);
        }
      }
      // 멀거나 안 보이면 몸 동작은 쉰다 (위치는 계속 움직인다)
      if (!far && root.visible) g.fig.update(dt, speed);
    }
  }
}

function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
