// 칵테일 서버 NPC: 바에서 쟁반에 음료 세 잔을 받아, 빈손인 손님에게 하나씩 가져다준다.
// 다 나눠 주면 바로 돌아가 다시 채운다. 가끔 가만히 서 있는 나에게도 다가와 권한다.
// 화면 꾸밈용이라 서버와 맞추지 않는다.

import * as THREE from 'three';
import { BAR } from '../../../shared/world.ts';
import { DRINKS } from '../../../shared/drinks.ts';
import { randomAppearance } from '../../../shared/look.ts';
import { Figure } from './figure.ts';
import { drinkProp } from './drinkProp.ts';

/** 음료를 받을 수 있는 손님 */
export interface Thirsty {
  root: THREE.Object3D;
  serve(drink: string): void;
}

export interface WaiterHost {
  free(x: number, z: number): boolean;
  clear(ax: number, az: number, bx: number, bz: number): boolean;
  thirsty(): Thirsty[];
  say(root: THREE.Object3D, text: string): void;
}

const SERVE = ['주문하신 음료 나왔습니다 😊', '맛있게 드세요!', '오늘 행운을 빌어요 🍀', '한 잔 서비스예요 🍸'];
const OFFER = ['음료 한 잔 어떠세요? 🍸 바에서 주문하시면 돼요', '테이블에서 300칩 넘게 거시면 한 잔은 콤프예요 🎫', '샴페인 한 병 터뜨릴까요? 🥂'];
const PICK = ['beer', 'highball', 'mojito', 'martini', 'champagne'];
const SPEED = 1.15;

type State = 'toBar' | 'loading' | 'toGuest' | 'serving' | 'toMe' | 'offering' | 'idle';

export class Waiter {
  private fig: Figure;
  private tray = new THREE.Group();
  private slots: THREE.Object3D[] = [];
  private state: State = 'toBar';
  private target = new THREE.Vector2();
  private face: number | null = null;
  private wait = 0;
  private guest: Thirsty | null = null;
  private offerIn = 40;
  private speed = 0;

  constructor(scene: THREE.Scene, private host: WaiterHost) {
    // 흰 셔츠에 조끼 느낌: 턱시도 + 나비넥타이 대신 깔끔한 정장
    this.fig = new Figure({ appearance: randomAppearance(), equipped: { outfit: 'tux' } }, 0.5);
    this.fig.root.traverse((o) => ((o as THREE.Mesh).castShadow = false));
    this.fig.root.position.set(BAR.x + 1.8, 0, BAR.z + 2);
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.012, 28),
      new THREE.MeshStandardMaterial({ color: '#c9ccd2', metalness: 0.9, roughness: 0.25 }),
    );
    disc.position.y = -0.03;
    this.tray.add(disc);
    this.fig.setHeld(this.tray, false);
    this.tray.scale.setScalar(1);
    scene.add(this.fig.root);
    this.goBar();
  }

  get root() {
    return this.fig.root;
  }

  private fill() {
    for (const s of this.slots) s.removeFromParent();
    this.slots = [0, 1, 2].map((i) => {
      const d = drinkProp(PICK[Math.floor(Math.random() * PICK.length)]);
      const a = (i / 3) * Math.PI * 2;
      d.position.set(Math.cos(a) * 0.085, -0.01, Math.sin(a) * 0.085);
      d.scale.setScalar(0.8);
      this.tray.add(d);
      return d;
    });
  }

  /** 바 앞 아무 자리로 */
  private goBar() {
    const p = this.fig.root.position;
    for (let k = 0; k < 12; k++) {
      const x = BAR.x + BAR.w / 2 + 0.9, z = BAR.z + (Math.random() - 0.5) * (BAR.d - 1);
      if (this.host.free(x, z) && this.host.clear(p.x, p.z, x, z)) return this.walk(x, z, 'toBar', Math.PI / 2);
    }
    // 바로 못 가면 홀 가운데 쪽으로 한 번 비켜 갔다가 다시
    this.walk(BAR.x + 5, BAR.z + (Math.random() - 0.5) * 6, 'idle', null);
  }

  private walk(x: number, z: number, state: State, face: number | null) {
    this.target.set(x, z);
    this.state = state;
    this.face = face;
  }

  /** 상대 앞 0.9m 자리 (내 쪽에서) */
  private spotNear(o: THREE.Vector3): THREE.Vector2 | null {
    const p = this.fig.root.position;
    const dx = p.x - o.x, dz = p.z - o.z;
    const d = Math.hypot(dx, dz) || 1;
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2]) {
      const a = Math.atan2(dz, dx) + turn;
      const x = o.x + Math.cos(a) * 0.95 * (d > 0.95 ? 1 : 1), z = o.z + Math.sin(a) * 0.95;
      if (this.host.free(x, z) && this.host.clear(p.x, p.z, x, z)) return new THREE.Vector2(x, z);
    }
    return null;
  }

  private nextGuest(): boolean {
    const p = this.fig.root.position;
    const list = this.host.thirsty().sort((a, b) => a.root.position.distanceTo(p) - b.root.position.distanceTo(p));
    for (const g of list.slice(0, 4)) {
      const s = this.spotNear(g.root.position);
      if (!s) continue;
      this.guest = g;
      this.walk(s.x, s.y, 'toGuest', null);
      return true;
    }
    return false;
  }

  private faceTo(o: THREE.Vector3) {
    const p = this.fig.root.position;
    this.face = Math.atan2(-(o.x - p.x), -(o.z - p.z));
  }

  /** me: 내 위치, meStill: 내가 멈춰 서 있나 */
  update(dt: number, me: THREE.Vector3, meStill: boolean) {
    const root = this.fig.root;
    this.offerIn -= dt;
    this.speed = 0;
    const moving = this.state === 'toBar' || this.state === 'toGuest' || this.state === 'toMe' || this.state === 'idle';
    if (moving) {
      const dx = this.target.x - root.position.x, dz = this.target.y - root.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.12) {
        const step = Math.min(d, SPEED * dt);
        root.position.x += (dx / d) * step;
        root.position.z += (dz / d) * step;
        this.speed = SPEED;
        root.rotation.y += angleDiff(Math.atan2(-dx, -dz), root.rotation.y) * Math.min(1, dt * 6);
      } else this.arrive(me);
    } else {
      if (this.face !== null) root.rotation.y += angleDiff(this.face, root.rotation.y) * Math.min(1, dt * 5);
      if ((this.wait -= dt) <= 0) this.done(me);
    }
    // 가던 중이라도, 멈춰 서 있는 내가 가까우면 한 번 권하러 온다
    if (this.offerIn <= 0 && this.slots.length && meStill && me.distanceTo(root.position) < 7 && this.state !== 'serving' && this.state !== 'loading') {
      const s = this.spotNear(me);
      this.offerIn = 120 + Math.random() * 60;
      if (s) this.walk(s.x, s.y, 'toMe', null);
    }
    if (me.distanceTo(root.position) < 40) this.fig.update(dt, this.speed);
  }

  private arrive(me: THREE.Vector3) {
    switch (this.state) {
      case 'toBar':
        this.state = 'loading';
        this.face = Math.PI / 2;
        this.wait = 2.5 + Math.random() * 2;
        break;
      case 'toGuest':
        this.state = 'serving';
        if (this.guest) this.faceTo(this.guest.root.position);
        this.wait = 1.3;
        break;
      case 'toMe':
        this.state = 'offering';
        this.faceTo(me);
        this.host.say(this.fig.root, OFFER[Math.floor(Math.random() * OFFER.length)]);
        this.wait = 3;
        break;
      default:
        this.state = 'loading';
        this.wait = 0.5;
        this.face = null;
        // 비켜 갔다가 다시 바로
        this.goBar();
    }
  }

  private done(me: THREE.Vector3) {
    void me;
    if (this.state === 'loading') {
      if (!this.slots.length) this.fill();
      if (!this.nextGuest()) {
        // 줄 손님이 없으면 바 앞에서 조금 더 기다린다
        this.wait = 4;
      }
      return;
    }
    if (this.state === 'serving' && this.guest) {
      const glass = this.slots.pop();
      if (glass) {
        glass.removeFromParent();
        const id = DRINKS[Math.floor(Math.random() * 4)].id;
        this.guest.serve(id);
        if (Math.random() < 0.6) this.host.say(this.fig.root, SERVE[Math.floor(Math.random() * SERVE.length)]);
      }
      this.guest = null;
    }
    if (this.slots.length && this.nextGuest()) return;
    this.goBar();
  }
}

function angleDiff(a: number, b: number) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
