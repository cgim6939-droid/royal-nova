// 아바타: 피규어 몸 + 이름표·말풍선·리액션(HTML 라벨). 바라보는 방향은 -z.

import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Look } from '../../../shared/look.ts';
import { ITEM_BY_ID } from '../../../shared/items.ts';
import { EMOJI_EMOTE, Figure } from './figure.ts';
import { carOf, paintOf } from '../../../shared/cars.ts';
import { animateCar, carModel, disposeCar } from './car3d.ts';
import { tireFx } from './tireFx.ts';
import { drinkProp } from './drinkProp.ts';

export class Avatar {
  readonly root = new THREE.Group();
  readonly figure: Figure;
  private label: HTMLDivElement;
  private overlay: HTMLDivElement;
  private phoneTag: HTMLDivElement;
  private bubbleTimer = 0;
  /** 손에 든 음료가 남은 시간(초) */
  private drinkLeft = 0;
  private firstSip = 0;
  private lastPos: THREE.Vector3 | null = null;
  private speed = 0;
  private lastYaw = 0;
  /** 원격 플레이어 보간용 목표 (가장 최근 받은 위치) */
  target = { x: 0, z: 0, rotY: 0 };
  moving = false;
  /** 받은 위치 기록: 조금 늦게(INTERP_MS) 재생하면서 두 기록 사이를 이어 그린다 → 끊김 없이 일정한 속도 */
  private snaps: { t: number; x: number; z: number; rotY: number }[] = [];

  private lvTag: HTMLElement;
  private nameText: HTMLElement;
  private trophy: HTMLElement;

  constructor(name: string, look: Look, isMe: boolean, level = 1) {
    this.figure = new Figure(look);
    this.root.add(this.figure.root);
    this.carId = look.equipped.car ?? 'rental';
    this.paint = look.paint ?? {};

    const tag = document.createElement('div');
    tag.className = 'nametag' + (isMe ? ' me' : '');
    this.lvTag = document.createElement('i');
    this.lvTag.className = 'lv';
    this.nameText = document.createElement('span');
    this.nameText.textContent = name;
    this.trophy = document.createElement('b');
    this.trophy.className = 'trophy';
    tag.append(this.lvTag, this.nameText, this.trophy);
    this.setLevel(level);
    this.setTrophy(look);
    this.label = tag;
    const wrap = document.createElement('div');
    wrap.className = 'tagwrap';
    wrap.appendChild(tag);
    this.phoneTag = document.createElement('div');
    this.phoneTag.className = 'phonetag hidden';
    this.phoneTag.textContent = '📱 사업 중';
    wrap.appendChild(this.phoneTag);
    this.overlay = document.createElement('div');
    wrap.appendChild(this.overlay);
    const obj = new CSS2DObject(wrap);
    obj.position.set(0, 2.15, 0);
    this.root.add(obj);
  }

  setName(name: string) {
    this.nameText.textContent = name;
  }

  setLevel(level: number) {
    this.lvTag.textContent = `Lv.${level}`;
    this.lvTag.dataset.tier = String(level >= 50 ? 4 : level >= 20 ? 3 : level >= 10 ? 2 : level >= 5 ? 1 : 0);
  }

  setLook(look: Look) {
    this.figure.setLook(look);
    this.setTrophy(look);
    this.carId = look.equipped.car ?? 'rental';
    this.paint = look.paint ?? {};
    // 타고 있는 동안 차를 바꾸거나 칠하면 바로 바꿔 탄다
    const def = carOf(this.carId);
    if (this.car && (this.car.userData.carId !== def.id || this.car.userData.color !== paintOf(def, this.paint))) this.setDrive(false), this.setDrive(true);
  }

  private carId = 'rental';
  private paint: Record<string, number> = {};
  private car: THREE.Group | null = null;
  /** 내린 차는 버리지 않고 숨겨 둔다: 다시 탈 때 새로 만들면 그 순간 화면이 뚝 끊긴다 */
  private parked: THREE.Group | null = null;
  get driving() {
    return !!this.car;
  }
  /** 장착한 차를 미리 만들어 둔다 (숨긴 채). 돌려준 차를 잠깐 보이게 해서 셰이더를 미리 만들 수 있다 */
  prepareCar(): THREE.Group {
    const def = carOf(this.carId);
    const color = paintOf(def, this.paint);
    if (this.parked && (this.parked.userData.carId !== def.id || this.parked.userData.color !== color)) {
      this.root.remove(this.parked);
      disposeCar(this.parked);
      this.parked = null;
    }
    if (!this.parked) {
      this.parked = carModel(def, color);
      this.parked.userData.carId = def.id;
      this.parked.userData.color = color;
      this.parked.visible = false;
      this.root.add(this.parked);
    }
    return this.parked;
  }
  /** 차에 타기/내리기: 타면 몸을 숨기고 그 자리에 장착한 차(없으면 렌터카)를 둔다 */
  setDrive(on: boolean) {
    if (on === !!this.car) return;
    if (on) {
      this.car = this.prepareCar();
      this.car.visible = true;
      this.figure.root.visible = false;
    } else if (this.car) {
      this.car.visible = false;
      this.car = null;
      this.figure.root.visible = true;
    }
  }

  /** 자랑템: 이름표 오른쪽에 아이콘 */
  private setTrophy(look: Look) {
    const it = look.equipped.trophy ? ITEM_BY_ID[look.equipped.trophy] : undefined;
    this.trophy.textContent = it?.emoji ?? '';
    this.trophy.title = it?.name ?? '';
    this.trophy.dataset.rarity = it?.rarity ?? '';
  }

  setPhone(open: boolean) {
    this.figure.setPhone(open);
    this.phoneTag.classList.toggle('hidden', !open);
  }

  /** 바에서 받은 음료를 ms 동안 든다 (null 이면 내려놓기) */
  setDrink(id: string | null, ms = 0) {
    this.figure.setHeld(id ? drinkProp(id) : null);
    this.drinkLeft = id ? ms / 1000 : 0;
    this.firstSip = id ? 0.9 : 0;
  }

  say(text: string) {
    this.overlay.querySelector('.bubble')?.remove();
    const b = document.createElement('div');
    b.className = 'bubble';
    b.textContent = text;
    this.overlay.appendChild(b);
    this.bubbleTimer = 4 + text.length * 0.05;
  }

  emote(emoji: string) {
    const e = document.createElement('div');
    e.className = 'emote';
    e.textContent = emoji;
    this.overlay.appendChild(e);
    setTimeout(() => e.remove(), 2000);
    const kind = EMOJI_EMOTE[emoji];
    if (kind) this.figure.playEmote(kind);
  }

  setOpacity(o: number) {
    this.figure.setOpacity(o);
  }

  /** 실제 이동량으로 속도를 재서 걷기/달리기 동작을 고른다 (knownSpeed를 주면 그걸 쓴다) */
  animate(dt: number, knownSpeed?: number) {
    if (this.drinkLeft > 0 && (this.drinkLeft -= dt) <= 0) this.figure.setHeld(null);
    if (this.firstSip > 0 && (this.firstSip -= dt) <= 0) this.figure.sip();
    const p = this.root.position;
    const last = (this.lastPos ??= p.clone());
    const mdx = p.x - last.x, mdz = p.z - last.z;
    const inst = knownSpeed ?? (dt > 0 ? Math.hypot(mdx, mdz) / dt : 0);
    last.copy(p);
    // 드리프트: 차가 보는 방향과 실제로 가는 방향이 많이 다르면 뒷바퀴에서 연기와 스키드 마크
    if (this.car && inst > 6 && Math.hypot(mdx, mdz) > 0.01) {
      let slip = this.root.rotation.y - Math.atan2(-mdx, -mdz);
      slip = Math.atan2(Math.sin(slip), Math.cos(slip));
      if (Math.abs(slip) > 0.22) {
        const dims = this.car.userData.dims as { W: number; L: number } | undefined;
        tireFx.emit(p.x, p.z, this.root.rotation.y, (dims?.W ?? 1.8) * 0.42, (dims?.L ?? 4.2) * 0.33, Math.min(1, Math.abs(slip) * 2));
      }
    }
    if (this.car && dt > 0) {
      // 바퀴 굴리기 + 앞바퀴 꺾기 (도는 방향은 몸 방향이 바뀐 양으로)
      let dy = this.root.rotation.y - this.lastYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      animateCar(this.car, dt, inst, inst > 0.3 ? dy / dt / 2 : 0);
    }
    this.lastYaw = this.root.rotation.y;
    // 프레임마다 흔들리는 측정값은 부드럽게, 멈출 땐 빨리
    const rate = inst < this.speed ? 14 : 8;
    this.speed += (Math.min(inst, 8) - this.speed) * (1 - Math.exp(-rate * dt));
    this.figure.update(dt, this.speed);
    if (this.bubbleTimer > 0) {
      this.bubbleTimer -= dt;
      if (this.bubbleTimer <= 0) this.overlay.querySelector('.bubble')?.remove();
    }
  }

  /** 서버에서 새 위치를 받았을 때 */
  pushSnapshot(x: number, z: number, rotY: number, now = performance.now()) {
    this.target = { x, z, rotY };
    const last = this.snaps[this.snaps.length - 1];
    if (!last) {
      this.snaps.push({ t: now - INTERP_MS, x: this.root.position.x, z: this.root.position.z, rotY: this.root.rotation.y });
    } else if (now - last.t > 250) {
      // 한동안 멈춰 있다가 다시 움직이면, 바로 직전까지 그 자리에 있었던 것으로 친다
      this.snaps.push({ ...last, t: now - SEND_INTERVAL });
    }
    // 순간이동(멀리 떨어짐)은 보간하지 않는다
    const ref = this.snaps[this.snaps.length - 1];
    if (Math.hypot(x - ref.x, z - ref.z) > 5) this.snaps.length = 0;
    this.snaps.push({ t: now, x, z, rotY });
    while (this.snaps.length > 30) this.snaps.shift();
  }

  /** 원격 아바타: INTERP_MS 전 시점의 위치를 두 기록 사이에서 이어 그린다 */
  follow(dt: number, now = performance.now()) {
    const s = this.snaps;
    if (s.length === 0) {
      const k = 1 - Math.exp(-10 * dt);
      this.root.position.x += (this.target.x - this.root.position.x) * k;
      this.root.position.z += (this.target.z - this.root.position.z) * k;
      this.root.rotation.y = lerpAngle(this.root.rotation.y, this.target.rotY, k);
    } else {
      const rt = now - INTERP_MS;
      while (s.length > 2 && s[1].t <= rt) s.shift();
      const a = s[0];
      const b = s[1];
      let x: number, z: number, r: number;
      if (!b || rt <= a.t) {
        ({ x, z } = a);
        r = a.rotY;
      } else if (rt >= b.t) {
        // 다음 기록이 아직 안 왔으면 마지막 속도로 아주 잠깐만 이어간다
        const over = Math.min(rt - b.t, 120) / Math.max(1, b.t - a.t);
        x = b.x + (b.x - a.x) * over;
        z = b.z + (b.z - a.z) * over;
        r = b.rotY;
      } else {
        const k = (rt - a.t) / (b.t - a.t);
        x = a.x + (b.x - a.x) * k;
        z = a.z + (b.z - a.z) * k;
        r = lerpAngle(a.rotY, b.rotY, k);
      }
      this.root.position.x = x;
      this.root.position.z = z;
      // 방향은 살짝 부드럽게 (급회전 튐 방지)
      this.root.rotation.y = lerpAngle(this.root.rotation.y, r, 1 - Math.exp(-18 * dt));
    }
    this.animate(dt);
  }

  dispose() {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      if (o instanceof CSS2DObject) o.element.remove();
    });
    this.figure.dispose();
  }
}

const SEND_INTERVAL = 1000 / 12;
/** 원격 플레이어를 이만큼 늦게 그린다 (전송 간격 + 여유) */
const INTERP_MS = 130;

export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
