// 테이블 위 칩 더미 (모든 딜러 테이블 공통, 사람마다·테이블마다 한 더미):
// 걸면 손에서 펠트로 놓이고, 이기면 딜러가 얹어 준 칩과 함께 그 사람 쪽으로 돌아오고,
// 이긴 소식 없이 시간이 지나거나 자리를 뜨면 딜러 쪽으로 쓸려 간다.
// 칩 모양·재질은 하나씩만 만들어 같이 쓴다.

import * as THREE from 'three';
import { TABLE_TOP_Y } from '../../../shared/dice.ts';
import { CHIP_MERGE_DEFAULT, CHIP_MERGE_MS, CHIP_TABLES, CHIP_TTL_MS } from '../../../shared/tableChips.ts';
import { TABLES, dealerSpot, type GameId, type TableSpot } from '../../../shared/world.ts';

const CHIP_H = 0.0085;
const geo = new THREE.CylinderGeometry(0.03, 0.03, CHIP_H * 0.92, 24);
const mat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.05 });
/** 금액별 칩 색 (큰 금액일수록 진한 색) */
const DENOM: [number, THREE.Material][] = [
  [5000, mat('#7b3fc4')],
  [1000, mat('#1c1c22')],
  [500, mat('#14804a')],
  [100, mat('#1d4ed8')],
  [25, mat('#c9152e')],
  [0, mat('#e9e4d8')],
];
const MAX_PILES = 24;

interface Tween { from: THREE.Vector3; to: THREE.Vector3; t: number; dur: number; arc: number; done?: () => void }
interface Pile { key: string; pid: string; game: GameId; group: THREE.Group; born: number; amount: number; tween: Tween | null; leaving: boolean }

function stack(amount: number): THREE.Group {
  const g = new THREE.Group();
  const n = Math.max(2, Math.min(14, Math.round(Math.log10(Math.max(1, amount)) * 3)));
  const m = DENOM.find(([v]) => amount >= v * 2)?.[1] ?? DENOM[DENOM.length - 1][1];
  for (let i = 0; i < n; i++) {
    const c = new THREE.Mesh(geo, m);
    c.position.set((Math.random() - 0.5) * 0.003, CHIP_H / 2 + i * CHIP_H, (Math.random() - 0.5) * 0.003);
    c.rotation.y = Math.random() * 6;
    g.add(c);
  }
  return g;
}

export class TableChips {
  private piles = new Map<string, Pile>();
  private loose = new Set<Pile>();

  constructor(
    private scene: THREE.Scene,
    /** 사람 위치 (없으면 방을 나간 사람) */
    private posOf: (pid: string) => THREE.Vector3 | null,
    /** 딜러 손동작 */
    private dealerAct: (game: GameId) => void,
  ) {}

  private spot(game: GameId) {
    return TABLES.find((t) => t.game === game)!;
  }

  /** 테이블 로컬 (x 오른쪽, z 플레이어 쪽) → 월드 */
  private world(t: TableSpot, lx: number, lz: number, y = TABLE_TOP_Y): THREE.Vector3 {
    const c = Math.cos(t.rotY), s = Math.sin(t.rotY);
    return new THREE.Vector3(t.x + lx * c + lz * s, y, t.z - lx * s + lz * c);
  }

  /** 이 사람이 칩을 놓는 자리: 서 있는 쪽 테이블 가장자리 */
  private seat(t: TableSpot, p: THREE.Vector3, side = 0): THREE.Vector3 {
    const c = Math.cos(t.rotY), s = Math.sin(t.rotY);
    const dx = p.x - t.x, dz = p.z - t.z;
    const lx = Math.max(-t.w / 2 + 0.22, Math.min(t.w / 2 - 0.22, dx * c - dz * s));
    return this.world(t, lx + side, t.d / 2 - 0.42);
  }

  private dealer(t: TableSpot): THREE.Vector3 {
    const d = dealerSpot(t);
    return new THREE.Vector3(d.x, TABLE_TOP_Y, d.z).lerp(new THREE.Vector3(t.x, TABLE_TOP_Y, t.z), 0.45);
  }

  private hand(p: THREE.Vector3) {
    return new THREE.Vector3(p.x, 1.0, p.z);
  }

  private move(pile: Pile, to: THREE.Vector3, dur: number, arc: number, done?: () => void) {
    pile.tween = { from: pile.group.position.clone(), to, t: 0, dur, arc, done };
  }

  private add(pid: string, game: GameId, amount: number, at: THREE.Vector3): Pile {
    const group = stack(amount);
    group.position.copy(at);
    group.userData.dynamic = true;
    this.scene.add(group);
    return { key: `${pid}:${game}`, pid, game, group, born: performance.now(), amount, tween: null, leaving: false };
  }

  private drop(p: Pile) {
    p.group.removeFromParent();
    this.loose.delete(p);
    if (this.piles.get(p.key) === p) this.piles.delete(p.key);
  }

  /** 진 칩: 딜러 쪽으로 쓸어 간다 */
  private sweep(p: Pile) {
    if (p.leaving) return;
    p.leaving = true;
    this.piles.delete(p.key);
    this.loose.add(p);
    this.dealerAct(p.game);
    setTimeout(() => this.move(p, this.dealer(this.spot(p.game)), 0.55, 0.02, () => this.drop(p)), 350);
  }

  /** 누가 칩을 걸었다 */
  bet(pid: string, game: GameId, amount: number) {
    if (!CHIP_TABLES.includes(game)) return;
    const who = this.posOf(pid);
    const t = this.spot(game);
    if (!who || Math.hypot(who.x - t.x, who.z - t.z) > Math.max(t.w, t.d) / 2 + 3) return;
    const key = `${pid}:${game}`;
    const old = this.piles.get(key);
    const merge = CHIP_MERGE_MS[game] ?? CHIP_MERGE_DEFAULT;
    if (old && !old.leaving && performance.now() - old.born < merge) {
      // 같은 판: 더미를 다시 쌓는다
      const at = old.group.position.clone();
      old.group.removeFromParent();
      const fresh = this.add(pid, game, old.amount + amount, at);
      fresh.born = old.born;
      this.piles.set(key, fresh);
      return;
    }
    if (old) this.sweep(old);
    if (this.piles.size + this.loose.size >= MAX_PILES) return;
    const pile = this.add(pid, game, amount, this.hand(who));
    this.piles.set(key, pile);
    this.move(pile, this.seat(t, who), 0.4, 0.18);
  }

  /** 누가 칩을 받았다: 딜러가 얹어 주고 둘 다 그 사람에게 */
  win(pid: string, game: GameId, amount: number) {
    if (!CHIP_TABLES.includes(game)) return;
    const who = this.posOf(pid);
    const t = this.spot(game);
    if (!who || Math.hypot(who.x - t.x, who.z - t.z) > Math.max(t.w, t.d) / 2 + 3) return;
    this.dealerAct(game);
    const key = `${pid}:${game}`;
    const bet = this.piles.get(key);
    if (bet) this.piles.delete(key);
    const pay = this.add(pid, game, amount, this.dealer(t));
    this.loose.add(pay);
    if (bet) {
      bet.leaving = true;
      this.loose.add(bet);
    }
    const besides = bet ? bet.group.position.clone().add(new THREE.Vector3(0.075, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), t.rotY)) : this.seat(t, who);
    this.move(pay, besides, 0.5, 0.05, () => {
      setTimeout(() => {
        for (const p of bet ? [bet, pay] : [pay]) {
          const now = this.posOf(pid) ?? who;
          this.move(p, this.hand(now), 0.4, 0.1, () => this.drop(p));
        }
      }, 650);
    });
  }

  update(dt: number) {
    const now = performance.now();
    for (const p of [...this.piles.values(), ...this.loose]) {
      const tw = p.tween;
      if (tw) {
        tw.t = Math.min(1, tw.t + dt / tw.dur);
        const e = tw.t < 0.5 ? 2 * tw.t * tw.t : 1 - (-2 * tw.t + 2) ** 2 / 2;
        p.group.position.lerpVectors(tw.from, tw.to, e);
        p.group.position.y += Math.sin(tw.t * Math.PI) * tw.arc;
        if (tw.t >= 1) {
          p.tween = null;
          tw.done?.();
        }
        continue;
      }
      if (p.leaving) continue;
      // 이긴 소식이 오래 없거나, 그 사람이 자리를 떴으면 진 것으로
      const who = this.posOf(p.pid);
      const far = !who || who.distanceTo(new THREE.Vector3(p.group.position.x, who.y, p.group.position.z)) > 3.5;
      if (now - p.born > CHIP_TTL_MS || (far && now - p.born > 1500)) this.sweep(p);
    }
  }
}
