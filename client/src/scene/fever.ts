// 🔥 피버 타임 화면: 뜨거운 테이블 위에 불기둥과 "FEVER" 간판, 위쪽 배너(테이블 이름·남은 시간),
// 보너스를 받으면 알림. 불기둥은 하나만 만들어 두고 테이블이 바뀌면 옮긴다 (빛 없이 발광 재질만).

import * as THREE from 'three';
import { FEVER } from '../../../shared/fever.ts';
import type { ServerMsg } from '../../../shared/protocol.ts';
import { TABLES, type GameId } from '../../../shared/world.ts';
import { sfx } from '../ui/sound.ts';

const nameOf = (g: GameId) => TABLES.find((t) => t.game === g)?.name ?? g;

function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const x = c.getContext('2d')!;
  x.font = '900 92px Georgia, serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.shadowColor = '#ff5a00';
  x.shadowBlur = 28;
  const g = x.createLinearGradient(0, 30, 0, 130);
  g.addColorStop(0, '#fff3b0');
  g.addColorStop(1, '#ff7a1a');
  x.fillStyle = g;
  x.fillText(`🔥FEVER +${FEVER.bonus * 100}%`, 256, 84);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class FeverView {
  private game: GameId | null = null;
  private endsAt = 0;
  private lastSec = -1;
  private banner = document.createElement('div');
  private g = new THREE.Group();
  private outer: THREE.Mesh;
  private inner: THREE.Mesh;
  private ring: THREE.Mesh;
  private sign: THREE.Sprite;
  private t = 0;

  constructor(scene: THREE.Scene, private toast: (text: string, kind?: 'big' | 'bad') => void) {
    const fire = (c: string, o: number) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.outer = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 2.2, 9, 24, 1, true), fire('#ff5a14', 0.09));
    this.inner = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.3, 7, 18, 1, true), fire('#ffc04a', 0.11));
    this.outer.position.y = 4.5;
    this.inner.position.y = 3.5;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.5, 48), fire('#ff7a1a', 0.7));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.04;
    this.sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(), transparent: true, depthWrite: false, toneMapped: false }));
    this.sign.scale.set(3.6, 1.12, 1);
    this.sign.position.y = 3.4;
    this.g.add(this.outer, this.inner, this.ring, this.sign);
    this.g.visible = false;
    scene.add(this.g);
    this.banner.className = 'fever-banner hidden';
    document.body.appendChild(this.banner);
  }

  /** 지금 뜨거운 테이블 (없으면 null) */
  get hot(): GameId | null {
    return this.game;
  }

  handle(msg: ServerMsg): boolean {
    if (msg.t === 'fever') {
      const was = this.game;
      this.game = msg.game;
      this.endsAt = performance.now() + msg.left;
      this.lastSec = -1;
      const spot = msg.game && TABLES.find((t) => t.game === msg.game);
      this.g.visible = !!spot;
      if (spot) this.g.position.set(spot.x, 0, spot.z);
      if (msg.game && msg.game !== was) {
        sfx.win(2);
        this.toast(`🔥 피버 타임! ${nameOf(msg.game)}에서 1분 동안 당첨금 +${FEVER.bonus * 100}% · 불기둥을 찾아가세요`, 'big');
      }
      return true;
    }
    if (msg.t === 'fever:bonus') {
      sfx.coin();
      this.toast(`🔥 피버 보너스 +${msg.amount.toLocaleString()}칩`, 'big');
      return true;
    }
    return false;
  }

  update(dt: number) {
    const on = !!this.game;
    this.banner.classList.toggle('hidden', !on);
    if (!on) return;
    this.t += dt;
    // 불꽃이 일렁이듯
    const f = 1 + Math.sin(this.t * 9) * 0.05 + Math.sin(this.t * 23) * 0.03;
    this.outer.scale.set(f, 1 + Math.sin(this.t * 5) * 0.06, f);
    this.inner.scale.set(2 - f, 1, 2 - f);
    this.outer.rotation.y += dt * 1.4;
    this.inner.rotation.y -= dt * 2.2;
    this.ring.rotation.z += dt * 1.5;
    this.sign.position.y = 3.4 + Math.sin(this.t * 2) * 0.12;
    const sec = Math.max(0, Math.ceil((this.endsAt - performance.now()) / 1000));
    if (sec !== this.lastSec) {
      this.lastSec = sec;
      this.banner.innerHTML = `🔥 피버 타임 · <b>${nameOf(this.game!)}</b> 당첨금 +${FEVER.bonus * 100}% <span class="${sec <= 10 ? 'hurry' : ''}">${sec}초</span>`;
    }
  }
}
