// 🎟️ 행운 추첨 진행: 대기 → 판매(1분) → 뽑기 연출(4초) → 지급 → 대기. 방마다 하나.

import { LOTTO, lottoPrize, type LottoView } from '../../shared/lotto.ts';
import type { ServerMsg } from '../../shared/protocol.ts';
import { rand } from './games/base.ts';

export interface LottoHost {
  sendTo(pid: string, msg: ServerMsg): void;
  onlineIds(): string[];
  system(text: string): void;
  spend(pid: string, amount: number): boolean;
  credit(pid: string, amount: number): void;
  nameOf(pid: string): string;
  /** 이 방에서 추첨을 하나 (서킷 방은 미니맵 자리라 쉰다) */
  enabled?(): boolean;
}

const between = ([a, b]: readonly [number, number]) => a + Math.floor(rand() * (b - a + 1));

export class Lotto {
  private phase: LottoView['phase'] = 'idle';
  private endsAt = 0;
  private timer: NodeJS.Timeout | null = null;
  /** 사람마다 산 장수 (산 순서대로) */
  private bought = new Map<string, number>();

  constructor(private host: LottoHost, private opts: { firstMs?: number; everyMs?: number } = {}) {
    this.wait(opts.firstMs ?? between(LOTTO.firstMs));
  }

  private later(ms: number, f: () => void) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(f, ms);
    this.timer.unref?.();
  }
  private wait(ms: number) {
    this.phase = 'idle';
    this.bought.clear();
    this.later(ms, () => this.open());
  }
  private next() {
    this.wait(this.opts.everyMs ?? between(LOTTO.everyMs));
  }

  private open() {
    if (this.host.onlineIds().length === 0 || this.host.enabled?.() === false) return this.next();
    this.phase = 'sell';
    this.endsAt = Date.now() + LOTTO.sellMs;
    this.sendAll();
    this.host.system(`🎟️ 행운 추첨권 판매 시작! 1분 동안 한 장 ${LOTTO.price}칩 (한 사람 ${LOTTO.maxPer}장까지)`);
    this.later(LOTTO.sellMs, () => this.draw());
  }

  private get tickets() {
    let n = 0;
    for (const v of this.bought.values()) n += v;
    return n;
  }

  private draw() {
    const buyers = this.bought.size;
    if (buyers < 2) {
      // 혼자(또는 아무도) 샀으면 취소하고 돌려준다
      for (const [pid, n] of this.bought) this.host.credit(pid, n * LOTTO.price);
      if (buyers === 1) this.host.system('🎟️ 추첨권을 산 사람이 한 명뿐이라 이번 추첨은 취소됐어요 (돌려줬어요)');
      this.sendAll(true);
      return this.next();
    }
    // 추첨권 한 장을 뽑는다
    let k = Math.floor(rand() * this.tickets);
    let winner = '';
    for (const [pid, n] of this.bought) {
      if (k < n) {
        winner = pid;
        break;
      }
      k -= n;
    }
    const amount = lottoPrize(this.tickets, buyers);
    const names = [...this.bought.keys()].map((p) => this.host.nameOf(p));
    const name = this.host.nameOf(winner);
    this.phase = 'draw';
    this.endsAt = Date.now() + LOTTO.drawMs;
    for (const pid of this.host.onlineIds()) this.host.sendTo(pid, { t: 'lotto:draw', names, winner: name, amount, you: pid === winner, ms: LOTTO.drawMs });
    this.sendAll();
    this.later(LOTTO.drawMs, () => {
      this.host.credit(winner, amount);
      this.host.system(`🎟️ 행운 추첨 당첨: ${name}님 +${amount.toLocaleString()}칩!`);
      this.sendAll(true);
      this.next();
    });
  }

  view(pid: string, idle = false): LottoView {
    if (idle || this.phase === 'idle') return { phase: 'idle', left: 0, prize: 0, buyers: 0, tickets: 0, mine: 0 };
    return {
      phase: this.phase,
      left: Math.max(0, this.endsAt - Date.now()),
      prize: lottoPrize(this.tickets, this.bought.size),
      buyers: this.bought.size,
      tickets: this.tickets,
      mine: this.bought.get(pid) ?? 0,
    };
  }

  private sendAll(idle = false) {
    for (const pid of this.host.onlineIds()) this.host.sendTo(pid, { t: 'lotto', v: this.view(pid, idle) });
  }

  sendState(pid: string) {
    if (this.phase !== 'idle') this.host.sendTo(pid, { t: 'lotto', v: this.view(pid) });
  }

  /** 추첨권 한 장 사기. 오류 문구 또는 null */
  buy(pid: string): string | null {
    if (this.phase !== 'sell') return '지금은 추첨권을 팔지 않아요';
    const n = this.bought.get(pid) ?? 0;
    if (n >= LOTTO.maxPer) return `추첨권은 한 사람 ${LOTTO.maxPer}장까지예요`;
    if (!this.host.spend(pid, LOTTO.price)) return '칩이 부족해요';
    const first = !this.bought.has(pid);
    this.bought.set(pid, n + 1);
    if (first) this.host.system(`🎟️ ${this.host.nameOf(pid)}님이 행운 추첨에 참가했어요`);
    this.sendAll();
    return null;
  }

  /** 판매나 뽑기 중이면 방을 닫으면 안 된다 */
  busy(): boolean {
    return this.phase !== 'idle';
  }

  /** 방이 닫힐 때: 판매 중이면 돌려준다 */
  dispose() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.phase === 'sell') for (const [pid, n] of this.bought) this.host.credit(pid, n * LOTTO.price);
    this.bought.clear();
  }
}
