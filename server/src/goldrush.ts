// 황금 칩 러시 진행: 대기 → 예고(5초) → 칩이 깔림(40초) → 결과. 도박장 방마다 하나.

import { GOLD, goldSpots, type GoldCoin } from '../../shared/goldrush.ts';
import type { ServerMsg } from '../../shared/protocol.ts';
import { rand } from './games/base.ts';

export interface GoldHost {
  broadcast(msg: ServerMsg): void;
  sendTo(pid: string, msg: ServerMsg): void;
  system(text: string): void;
  credit(pid: string, amount: number): void;
  nameOf(pid: string): string;
  onlineCount(): number;
}

const between = ([a, b]: readonly [number, number]) => a + Math.floor(rand() * (b - a + 1));

export class GoldRush {
  private phase: 'wait' | 'warn' | 'live' = 'wait';
  private coins: GoldCoin[] = [];
  private endsAt = 0;
  private timer: NodeJS.Timeout | null = null;
  private got = new Map<string, number>();
  /** 순간 이동 막기: 사람마다 마지막 위치와 시각 */
  private last = new Map<string, { x: number; z: number; t: number }>();
  private nextId = 1;

  constructor(private host: GoldHost, private opts: { firstMs?: number; everyMs?: number } = {}) {
    this.schedule(opts.firstMs ?? between(GOLD.firstMs));
  }

  private schedule(ms: number) {
    this.clear();
    this.phase = 'wait';
    this.timer = setTimeout(() => this.warn(), ms);
    this.timer.unref?.();
  }
  private clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private next() {
    this.schedule(this.opts.everyMs ?? between(GOLD.everyMs));
  }

  private warn() {
    // 아무도 없으면 건너뛴다
    if (this.host.onlineCount() === 0) return this.next();
    this.phase = 'warn';
    this.endsAt = Date.now() + GOLD.warnMs;
    this.host.broadcast(this.view());
    this.timer = setTimeout(() => this.start(), GOLD.warnMs);
  }

  private start() {
    const n = Math.min(GOLD.max, GOLD.base + this.host.onlineCount());
    const spots = goldSpots(n, rand);
    const bigAt = Math.floor(rand() * spots.length);
    this.coins = spots.map(([x, z], i) => ({ id: this.nextId++, x, z, big: i === bigAt, value: between(i === bigAt ? GOLD.big : GOLD.small) }));
    this.got.clear();
    this.phase = 'live';
    this.endsAt = Date.now() + GOLD.liveMs;
    this.host.broadcast(this.view());
    this.timer = setTimeout(() => this.end(), GOLD.liveMs);
  }

  private end() {
    const board = [...this.got.entries()].sort((a, b) => b[1] - a[1]).map(([pid, amount]) => ({ name: this.host.nameOf(pid), amount }));
    this.coins = [];
    this.phase = 'wait';
    this.host.broadcast({ t: 'gold', phase: 'end', coins: [], left: 0, board });
    if (board.length) this.host.system(`🪙 황금 칩 러시 끝! 1등 ${board[0].name}님 (+${board[0].amount.toLocaleString()}칩)`);
    this.next();
  }

  view(): Extract<ServerMsg, { t: 'gold' }> {
    const left = Math.max(0, this.endsAt - Date.now());
    if (this.phase === 'wait') return { t: 'gold', phase: 'end', coins: [], left: 0 };
    return { t: 'gold', phase: this.phase, coins: this.coins, left };
  }

  /** 들어온 사람에게 지금 상태 */
  sendState(pid: string) {
    if (this.phase !== 'wait') this.host.sendTo(pid, this.view());
  }

  /** 움직일 때마다: 칩 가까이 왔으면 줍는다 */
  moved(pid: string, x: number, z: number) {
    const now = Date.now();
    const prev = this.last.get(pid);
    this.last.set(pid, { x, z, t: now });
    if (this.phase !== 'live' || !this.coins.length) return;
    // 한 번에 너무 멀리 뛰었으면 (순간 이동) 이번엔 못 줍는다
    if (prev && now - prev.t < 1500 && Math.hypot(x - prev.x, z - prev.z) > 4 + ((now - prev.t) / 1000) * 8) return;
    const i = this.coins.findIndex((c) => Math.hypot(c.x - x, c.z - z) < GOLD.pickR);
    if (i < 0) return;
    const [c] = this.coins.splice(i, 1);
    this.host.credit(pid, c.value);
    this.got.set(pid, (this.got.get(pid) ?? 0) + c.value);
    this.host.broadcast({ t: 'gold:take', coin: c.id, id: pid, name: this.host.nameOf(pid), amount: c.value, big: c.big });
    if (c.big) this.host.system(`👑 ${this.host.nameOf(pid)}님이 대왕 황금 칩을 주웠어요! +${c.value.toLocaleString()}칩`);
    if (!this.coins.length) {
      this.clear();
      this.timer = setTimeout(() => this.end(), 800);
    }
  }

  leave(pid: string) {
    this.last.delete(pid);
  }

  dispose() {
    this.clear();
  }
}
