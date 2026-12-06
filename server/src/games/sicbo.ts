// 식보 테이블: 방 안의 모든 플레이어가 같은 주사위에 베팅하는 공유 라운드 게임

import { isValidBet, payout, type SicBoBet } from '../../../shared/sicbo.ts';
import type { SicBoState } from '../../../shared/protocol.ts';
import { RECORD_HZ } from '../../../shared/dice.ts';
import { rollDice, type ThrowInput } from '../physics/dice.ts';
import type { GameHost } from '../room.ts';

const AUTO_THROW_MS = 30_000; // 첫 베팅 후 아무도 안 던지면 딜러가 대신 던짐
const RESULT_MS = 4_000;
const MAX_BETS_PER_PLAYER = 20;
const HISTORY = 12;

export class SicBoTable {
  private phase: SicBoState['phase'] = 'betting';
  private bets: { playerId: string; bet: SicBoBet }[] = [];
  private lastDice: number[] | null = null;
  private history: number[][] = [];
  private autoThrowAt: number | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(private host: GameHost) {}

  state(): SicBoState {
    return {
      phase: this.phase,
      autoThrowAt: this.autoThrowAt ? this.autoThrowAt - Date.now() : null,
      bets: this.bets,
      lastDice: this.lastDice,
      history: this.history,
    };
  }

  private publish() {
    this.host.broadcast({ t: 'sicbo:state', state: this.state() });
  }

  bet(playerId: string, bet: SicBoBet): string | null {
    if (this.phase !== 'betting') return '지금은 베팅할 수 없어요';
    const clean: SicBoBet = { type: bet.type, value: bet.value, amount: bet.amount };
    if (clean.value === undefined || clean.value === null) delete clean.value;
    if (!isValidBet(clean)) return '잘못된 베팅이에요';
    if (this.bets.filter((b) => b.playerId === playerId).length >= MAX_BETS_PER_PLAYER) return '베팅이 너무 많아요';
    const mine = this.bets.reduce((t, b) => t + (b.playerId === playerId ? b.bet.amount : 0), 0);
    const cap = this.host.betCap(playerId);
    if (mine + clean.amount > cap) return `지금 레벨에서는 한 판에 ${cap.toLocaleString()}칩까지 걸 수 있어요`;
    if (!this.host.spend(playerId, clean.amount)) return '칩이 부족해요';

    // 같은 칸에 또 걸면 합친다
    const same = this.bets.find(
      (b) => b.playerId === playerId && b.bet.type === clean.type && b.bet.value === clean.value,
    );
    if (same) same.bet.amount += clean.amount;
    else this.bets.push({ playerId, bet: clean });

    if (this.autoThrowAt === null) {
      this.autoThrowAt = Date.now() + AUTO_THROW_MS;
      this.schedule(AUTO_THROW_MS, () => this.throwDice(null, { power: Math.random(), aim: Math.random() * 2 - 1 }));
    }
    this.publish();
    return null;
  }

  clear(playerId: string): string | null {
    if (this.phase !== 'betting') return '지금은 취소할 수 없어요';
    const mine = this.bets.filter((b) => b.playerId === playerId);
    if (mine.length === 0) return null;
    const refund = mine.reduce((s, b) => s + b.bet.amount, 0);
    this.bets = this.bets.filter((b) => b.playerId !== playerId);
    this.host.refund(playerId, refund);
    if (this.bets.length === 0) {
      this.autoThrowAt = null;
      this.cancelTimer();
    }
    this.publish();
    return null;
  }

  /** 플레이어가 던진다. 자기 베팅이 있어야 던질 수 있다. playerId가 null이면 딜러. */
  async throwDice(playerId: string | null, input: ThrowInput): Promise<string | null> {
    if (this.phase !== 'betting') return '이미 굴리는 중이에요';
    if (this.bets.length === 0) return '먼저 베팅하세요';
    if (playerId && !this.bets.some((b) => b.playerId === playerId)) return '베팅한 사람만 던질 수 있어요';
    if (!Number.isFinite(input.power) || !Number.isFinite(input.aim)) return '잘못된 입력이에요';

    this.phase = 'rolling';
    this.autoThrowAt = null;
    this.cancelTimer();
    this.publish();

    const roll = await rollDice(3, input);
    const payouts: Record<string, number> = {};
    for (const { playerId: pid, bet } of this.bets) {
      payouts[pid] = (payouts[pid] ?? 0) + payout(bet, roll.dice);
    }

    this.host.broadcast({
      t: 'sicbo:roll',
      throwerId: playerId ?? 'dealer',
      frames: roll.frames,
      hz: RECORD_HZ,
      dice: roll.dice,
      payouts,
    });
    if (roll.rethrows > 0) this.host.system(`주사위가 기울어져서 다시 던졌어요 (${roll.rethrows}회)`);

    // 애니메이션이 끝난 뒤에 칩을 지급해서 결과를 미리 알 수 없게 한다
    const animMs = (roll.frames.length / RECORD_HZ) * 1000 + 300;
    this.schedule(animMs, () => {
      for (const [pid, amount] of Object.entries(payouts)) if (amount > 0) this.host.credit(pid, amount);
      this.phase = 'result';
      this.lastDice = roll.dice;
      this.history = [roll.dice, ...this.history].slice(0, HISTORY);
      this.bets = [];
      this.publish();
      this.schedule(RESULT_MS, () => {
        this.phase = 'betting';
        this.publish();
      });
    });
    return null;
  }

  private schedule(ms: number, fn: () => void) {
    this.cancelTimer();
    this.timer = setTimeout(fn, ms);
  }
  private cancelTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** 주사위가 굴러가는 중이거나 정산 대기 중이면 true */
  busy(): boolean {
    return this.phase !== 'betting';
  }

  /** 방이 닫힐 때: 아직 안 굴린 베팅은 돌려준다 */
  dispose() {
    this.cancelTimer();
    for (const { playerId, bet } of this.bets) this.host.refund(playerId, bet.amount);
    this.bets = [];
  }
}
