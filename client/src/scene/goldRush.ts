// 황금 칩 러시 화면: 바닥에서 빙글 도는 황금 칩, 멀리서도 보이는 빛기둥,
// 위쪽 배너(남은 칩·시간)와 가장 가까운 칩을 가리키는 화살표.

import * as THREE from 'three';
import type { GoldCoin } from '../../../shared/goldrush.ts';
import type { ServerMsg } from '../../../shared/protocol.ts';
import { sfx } from '../ui/sound.ts';

interface Piece { coin: GoldCoin; group: THREE.Group; disc: THREE.Mesh; beam: THREE.Mesh; t: number }

export class GoldRushView {
  private pieces = new Map<number, Piece>();
  private phase: 'warn' | 'live' | 'end' = 'end';
  private endsAt = 0;
  private lastCount = -1;
  private banner = document.createElement('div');
  private arrow = document.createElement('div');
  private countdown = document.createElement('div');
  private mats: Record<'small' | 'big', { disc: THREE.Material; beam: THREE.Material }>;
  private discGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.07, 32);
  private bigGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.1, 40);
  private beamGeo = new THREE.CylinderGeometry(0.25, 0.6, 14, 20, 1, true);
  private mine = 0;

  constructor(
    private scene: THREE.Scene,
    private me: string,
    private toast: (text: string, kind?: 'big' | 'bad') => void,
    private burst: (pos: THREE.Vector3, level: 0 | 1 | 2) => void,
    /** 서킷 방: 칩이 트랙 위에 깔리고 차로 줍는다 (칩을 크게, 안내 문구도 다르게) */
    private circuit = false,
  ) {
    const beam = (c: string) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.mats = {
      small: { disc: new THREE.MeshStandardMaterial({ color: '#ffcf4a', emissive: '#a86b00', emissiveIntensity: 0.8, metalness: 0.9, roughness: 0.25 }), beam: beam('#ffd257') },
      big: { disc: new THREE.MeshStandardMaterial({ color: '#ffe680', emissive: '#ff7a1a', emissiveIntensity: 1.1, metalness: 0.9, roughness: 0.2 }), beam: beam('#ff9a3c') },
    };
    this.banner.className = 'gold-banner hidden';
    this.arrow.className = 'gold-arrow hidden';
    this.arrow.innerHTML = '<i>➤</i><small></small>';
    this.countdown.className = 'gold-countdown hidden';
    document.body.append(this.banner, this.arrow, this.countdown);
  }

  handle(msg: ServerMsg): boolean {
    if (msg.t === 'gold') {
      const was = this.phase;
      this.phase = msg.phase;
      this.endsAt = performance.now() + msg.left;
      if (msg.phase === 'warn') {
        this.mine = 0;
        sfx.tick();
      }
      if (msg.phase === 'live') {
        this.setCoins(msg.coins);
        if (was !== 'live') {
          sfx.win(2);
          this.toast('🪙 황금 칩이 쏟아졌어요! 화살표를 따라 달려가세요 (Shift 달리기)', 'big');
        }
      }
      if (msg.phase === 'end') {
        this.setCoins([]);
        if (was === 'live' && msg.board) {
          const top = msg.board.slice(0, 3).map((r, i) => `${['🥇', '🥈', '🥉'][i]} ${r.name} ${r.amount.toLocaleString()}`).join('  ');
          this.toast(top ? `🪙 러시 끝! ${top}` : '🪙 러시 끝! 아무도 못 주웠어요', 'big');
        }
      }
      this.lastCount = -1;
      return true;
    }
    if (msg.t === 'gold:take') {
      const p = this.pieces.get(msg.coin);
      if (p) {
        this.burst(p.group.position.clone().setY(0.05), msg.big ? 2 : 0);
        this.remove(msg.coin);
      }
      if (msg.id === this.me) {
        this.mine += msg.amount;
        sfx.coin();
        if (msg.big) sfx.win(3);
        this.toast(`${msg.big ? '👑 대왕 칩!' : '🪙'} +${msg.amount.toLocaleString()}칩 (이번 러시 ${this.mine.toLocaleString()})`, msg.big ? 'big' : undefined);
      } else {
        this.toast(`🪙 ${msg.name}님이 ${msg.big ? '대왕 칩을' : '칩을'} 주웠어요 +${msg.amount.toLocaleString()}`);
      }
      this.lastCount = -1;
      return true;
    }
    return false;
  }

  private setCoins(coins: GoldCoin[]) {
    const keep = new Set(coins.map((c) => c.id));
    for (const id of [...this.pieces.keys()]) if (!keep.has(id)) this.remove(id);
    for (const c of coins) {
      if (this.pieces.has(c.id)) continue;
      const m = this.mats[c.big ? 'big' : 'small'];
      const group = new THREE.Group();
      group.position.set(c.x, 0, c.z);
      if (this.circuit) group.scale.setScalar(1.6);
      const disc = new THREE.Mesh(c.big ? this.bigGeo : this.discGeo, m.disc);
      disc.rotation.x = Math.PI / 2;
      disc.position.y = 0.6;
      disc.castShadow = true;
      const beam = new THREE.Mesh(this.beamGeo, m.beam);
      beam.position.y = 7;
      group.add(disc, beam);
      this.scene.add(group);
      this.pieces.set(c.id, { coin: c, group, disc, beam, t: Math.random() * 6 });
    }
  }

  private remove(id: number) {
    const p = this.pieces.get(id);
    if (!p) return;
    this.scene.remove(p.group);
    this.pieces.delete(id);
  }

  /** 매 프레임: 칩 돌리기, 배너 시간, 가장 가까운 칩 쪽 화살표 */
  /** 미니맵에 그릴 남은 칩 자리 */
  spots(): { x: number; z: number; big: boolean }[] {
    return [...this.pieces.values()].map((p) => p.coin);
  }

  update(dt: number, myPos: THREE.Vector3, camera: THREE.Camera) {
    for (const p of this.pieces.values()) {
      p.t += dt;
      p.disc.rotation.z += dt * 3;
      p.disc.position.y = 0.6 + Math.sin(p.t * 3) * 0.12;
      (p.beam.material as THREE.MeshBasicMaterial).opacity = 0.16 + Math.sin(p.t * 4) * 0.06;
    }
    const left = Math.max(0, this.endsAt - performance.now());
    const sec = Math.ceil(left / 1000);
    // 예고 카운트다운
    const warn = this.phase === 'warn';
    this.countdown.classList.toggle('hidden', !warn);
    if (warn) {
      const txt = `<small>🪙 ${this.circuit ? '서킷 ' : ''}황금 칩 러시</small><b>${sec}</b><span>${this.circuit ? '트랙 위에 칩이 쏟아져요! 차로 지나가며 주워요' : '곧 칩이 쏟아져요!'}</span>`;
      if (this.countdown.innerHTML !== txt) {
        this.countdown.innerHTML = txt;
        sfx.tick();
      }
    }
    // 배너
    const live = this.phase === 'live' && this.pieces.size > 0;
    this.banner.classList.toggle('hidden', !live);
    this.arrow.classList.toggle('hidden', !live);
    if (!live) return;
    const key = this.pieces.size * 1000 + sec;
    if (key !== this.lastCount) {
      this.lastCount = key;
      const big = [...this.pieces.values()].some((p) => p.coin.big);
      this.banner.innerHTML = `🪙 황금 칩 러시 <b>${this.pieces.size}개</b> 남음${big ? ' · 👑 대왕 칩 있음' : ''} <span class="${sec <= 10 ? 'hurry' : ''}">${sec}초</span>`;
    }
    // 가장 가까운 칩
    let best: Piece | null = null, bd = Infinity;
    for (const p of this.pieces.values()) {
      const d = Math.hypot(p.coin.x - myPos.x, p.coin.z - myPos.z);
      if (d < bd) (bd = d), (best = p);
    }
    if (!best) return;
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const dx = best.coin.x - myPos.x, dz = best.coin.z - myPos.z;
    const ang = Math.atan2(dx * right.x + dz * right.z, dx * fwd.x + dz * fwd.z);
    (this.arrow.firstElementChild as HTMLElement).style.transform = `rotate(${ang - Math.PI / 2}rad)`;
    this.arrow.querySelector('small')!.textContent = `${bd < 10 ? bd.toFixed(1) : Math.round(bd)}m${best.coin.big ? ' 👑' : ''}`;
    this.arrow.classList.toggle('close', bd < 4);
  }
}
