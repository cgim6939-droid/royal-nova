// 아바타: 피규어 몸 + 이름표·말풍선·리액션(HTML 라벨). 바라보는 방향은 -z.

import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Look } from '../../../shared/look.ts';
import { EMOJI_EMOTE, Figure } from './figure.ts';

export class Avatar {
  readonly root = new THREE.Group();
  readonly figure: Figure;
  private label: HTMLDivElement;
  private overlay: HTMLDivElement;
  private phoneTag: HTMLDivElement;
  private bubbleTimer = 0;
  private lastPos: THREE.Vector3 | null = null;
  private speed = 0;
  /** 원격 플레이어 보간용 목표 */
  target = { x: 0, z: 0, rotY: 0 };
  moving = false;

  constructor(name: string, look: Look, isMe: boolean) {
    this.figure = new Figure(look);
    this.root.add(this.figure.root);

    const tag = document.createElement('div');
    tag.className = 'nametag' + (isMe ? ' me' : '');
    tag.textContent = name;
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
    obj.position.set(0, 2.05, 0);
    this.root.add(obj);
  }

  setName(name: string) {
    this.label.textContent = name;
  }

  setLook(look: Look) {
    this.figure.setLook(look);
  }

  setPhone(open: boolean) {
    this.figure.setPhone(open);
    this.phoneTag.classList.toggle('hidden', !open);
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

  /** 실제 이동량으로 속도를 재서 걷기/달리기 동작을 고른다 */
  animate(dt: number) {
    const p = this.root.position;
    const last = (this.lastPos ??= p.clone());
    const inst = dt > 0 ? Math.hypot(p.x - last.x, p.z - last.z) / dt : 0;
    last.copy(p);
    this.speed += (Math.min(inst, 8) - this.speed) * (1 - Math.exp(-10 * dt));
    this.figure.update(dt, this.speed);
    if (this.bubbleTimer > 0) {
      this.bubbleTimer -= dt;
      if (this.bubbleTimer <= 0) this.overlay.querySelector('.bubble')?.remove();
    }
  }

  /** 원격 아바타: 서버가 보낸 위치로 부드럽게 따라가기 */
  follow(dt: number) {
    const k = 1 - Math.exp(-10 * dt);
    this.root.position.x += (this.target.x - this.root.position.x) * k;
    this.root.position.z += (this.target.z - this.root.position.z) * k;
    this.root.rotation.y = lerpAngle(this.root.rotation.y, this.target.rotY, k);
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

export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
