// 황금 칩 러시 진행: 대기 → 예고(5초) → 칩이 깔림(40초) → 결과. 도박장 방마다 하나.

import { GOLD, goldRules, goldSpots, goldTrackSpots, type GoldCoin, type GoldMode } from '../../shared/goldrush.ts';
import type { ServerMsg } from '../../shared/protocol.ts';
import { rand } from './games/base.ts';

export interface GoldHost {
  broadcast(msg: ServerMsg): void;
  sendTo(pid: string, msg: ServerMsg): void;
  system(text: string): void;
  credit(pid: string, amount: number): void;
  nameOf(pid: string): string;
  onlineCount(): number;
  /** 도박장/서킷 (방 종류는 만든 뒤에 정해지니 그때그때 묻는다) */
  mode?(): GoldMode;
  /** 지금은 러시를 쉬어야 하나 (서킷 레이스 중) */
  busy?(): boolean;
}

/** 점 (px,pz) 에서 선분 a-b 까지 거리 */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az;
  const L = dx * dx + dz * dz;
  const t = L > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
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
    if (this.host.onlineCount() === 0 || this.host.busy?.()) return this.next();
    this.phase = 'warn';
    this.endsAt = Date.now() + GOLD.warnMs;
    this.host.broadcast(this.view());
    this.timer = setTimeout(() => this.start(), GOLD.warnMs);
  }

  private start() {
    if (this.host.busy?.()) return this.next(); // 예고 중에 레이스가 시작됐으면 취소
    const rules = goldRules(this.mode);
    const n = Math.min(rules.max, rules.base + this.host.onlineCount());
    const spots = this.mode === 'circuit' ? goldTrackSpots(n, rand) : goldSpots(n, rand);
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
    if (board.length) this.host.system(`🪙 ${this.mode === 'circuit' ? '서킷 ' : ''}황금 칩 러시 끝! 1등 ${board[0].name}님 (+${board[0].amount.toLocaleString()}칩)`);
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
    const rules = goldRules(this.mode);
    if (prev && now - prev.t < 1500 && Math.hypot(x - prev.x, z - prev.z) > rules.slack + ((now - prev.t) / 1000) * rules.speed) return;
    // 빨리 달리면 보내는 위치 사이가 몇 m 씩 벌어지니, 지난 위치→지금 위치 선분에 가까운지 본다
    const from = prev && now - prev.t < 1500 ? prev : { x, z };
    const i = this.coins.findIndex((c) => segDist(c.x, c.z, from.x, from.z, x, z) < rules.pickR);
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

  private get mode(): GoldMode {
    return this.host.mode?.() ?? 'casino';
  }

  leave(pid: string) {
    this.last.delete(pid);
  }

  dispose() {
    this.clear();
  }
}
