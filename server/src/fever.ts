// 🔥 피버 타임 진행: 대기 → 테이블 하나가 1분 동안 피버 → 대기. 도박장 방마다 하나.

import { FEVER, FEVER_SKIP, feverBonus } from '../../shared/fever.ts';
import type { ServerMsg } from '../../shared/protocol.ts';
import type { GameId } from '../../shared/world.ts';
import { rand } from './games/base.ts';

export interface FeverHost {
  broadcast(msg: ServerMsg): void;
  sendTo(pid: string, msg: ServerMsg): void;
  system(text: string): void;
  credit(pid: string, amount: number): void;
  betCap(pid: string): number;
  /** 지금 방에 있는 사람 중 누군가는 할 수 있는 게임들 (도박장이 아니면 빈 배열) */
  playable(): GameId[];
  tableName(game: GameId): string;
}

const between = ([a, b]: readonly [number, number]) => a + Math.floor(rand() * (b - a + 1));

export class Fever {
  private hot: GameId | null = null;
  private endsAt = 0;
  private timer: NodeJS.Timeout | null = null;
  private last: GameId | null = null;
  /** 이번 피버에서 사람마다 받은 보너스 */
  private got = new Map<string, number>();

  constructor(private host: FeverHost, private opts: { firstMs?: number; everyMs?: number } = {}) {
    this.wait(opts.firstMs ?? between(FEVER.firstMs));
  }

  get game(): GameId | null {
    return this.hot;
  }

  private wait(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.start(), ms);
    this.timer.unref?.();
  }

  private start() {
    // 바로 전 테이블은 피하고, 사람이 할 수 있는 테이블 중에서 고른다
    const list = this.host.playable().filter((g) => !FEVER_SKIP.includes(g));
    const pool = list.length > 1 ? list.filter((g) => g !== this.last) : list;
    if (!pool.length) return this.wait(this.opts.everyMs ?? between(FEVER.everyMs));
    this.hot = this.last = pool[Math.floor(rand() * pool.length)];
    this.endsAt = Date.now() + FEVER.liveMs;
    this.got.clear();
    this.host.broadcast(this.view());
    this.host.system(`🔥 피버 타임! ${this.host.tableName(this.hot)}에서 1분 동안 당첨금 +${FEVER.bonus * 100}%`);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.end(), FEVER.liveMs);
    this.timer.unref?.();
  }

  private end() {
    const game = this.hot;
    this.hot = null;
    this.host.broadcast(this.view());
    const total = [...this.got.values()].reduce((a, b) => a + b, 0);
    if (game && total > 0) this.host.system(`🔥 ${this.host.tableName(game)} 피버 끝! 모두 합쳐 보너스 ${total.toLocaleString()}칩`);
    this.wait(this.opts.everyMs ?? between(FEVER.everyMs));
  }

  view(): Extract<ServerMsg, { t: 'fever' }> {
    return { t: 'fever', game: this.hot, left: this.hot ? Math.max(0, this.endsAt - Date.now()) : 0 };
  }

  sendState(pid: string) {
    if (this.hot) this.host.sendTo(pid, this.view());
  }

  /** 게임이 당첨금을 줄 때마다: 피버 테이블이면 보너스를 얹는다. 준 보너스를 돌려준다 */
  won(pid: string, game: GameId, amount: number): number {
    if (game !== this.hot || amount <= 0) return 0;
    const b = feverBonus(amount, this.host.betCap(pid));
    if (b <= 0) return 0;
    this.host.credit(pid, b);
    this.got.set(pid, (this.got.get(pid) ?? 0) + b);
    this.host.sendTo(pid, { t: 'fever:bonus', game, amount: b });
    return b;
  }

  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
