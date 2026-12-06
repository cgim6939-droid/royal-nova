// 방 사람 모두가 같은 결과에 거는 라운드 게임: 룰렛, 바카라, 크랩스, 크래시, 경마.
// 흐름: 베팅(첫 베팅 후 카운트다운 또는 '시작' 버튼) → 진행(연출) → 결과 → 다시 베팅

import {
  BACCARAT_PAY, CRASH_RATE, WHEEL_KIND_BY_ID, WHEEL_N, WHEEL_SEGMENTS, type WheelKind, HORSES, RACE_HZ, RACE_LENGTH, ROULETTE_PAY, crapsSettle, crashMultiplier, crashPoint, crashTimeFor,
  DRAGON_PAY, dragonPayout, dragonWinner, type DragonSide,
  dealBaccarat, isBet, rouletteWins, validRouletteBet,
  type BaccaratSide, type CrapsBetType, type RouletteBet,
} from '../../../shared/games.ts';
import type { GameId } from '../../../shared/world.ts';
import { rollDice } from '../physics/dice.ts';
import { RECORD_HZ } from '../../../shared/dice.ts';
import type { GameHost } from '../room.ts';
import { Shoe, amountOf, rand, rint, type GameModule } from './base.ts';

const MAX_BETS = 30;

export interface RoundBet<B> { playerId: string; bet: B }
type Phase = 'betting' | 'running' | 'result';

abstract class RoundTable<B extends { amount: number }> implements GameModule {
  abstract readonly id: GameId;
  protected phase: Phase = 'betting';
  protected bets: RoundBet<B>[] = [];
  protected startAt: number | null = null;
  protected history: unknown[] = [];
  protected last: unknown = null;
  private timer: NodeJS.Timeout | null = null;
  /** 첫 베팅 후 자동 시작까지 */
  protected betMs = 20_000;
  protected resultMs = 4_000;

  constructor(protected host: GameHost) {}

  /** 검사해서 깨끗한 베팅을 돌려준다 (잘못되면 오류 문구) */
  protected abstract parse(d: Record<string, unknown>): B | string;
  protected abstract sameSpot(a: B, b: B): boolean;
  /** 진행: 끝나면 finish() 를 부른다 */
  protected abstract run(starter: string | null, d: Record<string, unknown>): void | Promise<void>;
  protected extra(): Record<string, unknown> {
    return {};
  }

  state() {
    return {
      phase: this.phase,
      startIn: this.startAt ? Math.max(0, this.startAt - Date.now()) : null,
      bets: this.bets,
      history: this.history,
      last: this.last,
      ...this.extra(),
    };
  }
  protected publish(event?: unknown) {
    this.host.broadcast({ t: 'game', game: this.id, s: this.state(), e: event });
  }

  action(pid: string, a: string, d: Record<string, unknown>): string | null | Promise<string | null> {
    if (a === 'bet') return this.placeBet(pid, d);
    if (a === 'clear') return this.clear(pid);
    if (a === 'go') return this.go(pid, d);
    return null;
  }

  protected canBet(_pid: string, _b: B): string | null {
    return null;
  }

  protected placeBet(pid: string, d: Record<string, unknown>): string | null {
    if (this.phase !== 'betting') return '지금은 베팅할 수 없어요';
    const b = this.parse(d);
    if (typeof b === 'string') return b;
    const why = this.canBet(pid, b);
    if (why) return why;
    if (this.bets.filter((x) => x.playerId === pid).length >= MAX_BETS) return '베팅이 너무 많아요';
    const mine = this.bets.reduce((t, x) => t + (x.playerId === pid ? x.bet.amount : 0), 0);
    const cap = this.host.betCap(pid);
    if (mine + b.amount > cap) return `지금 레벨에서는 한 판에 ${cap.toLocaleString()}칩까지 걸 수 있어요`;
    if (!this.host.spend(pid, b.amount)) return '칩이 부족해요';
    const same = this.bets.find((x) => x.playerId === pid && this.sameSpot(x.bet, b));
    if (same) same.bet.amount += b.amount;
    else this.bets.push({ playerId: pid, bet: b });
    this.armTimer();
    this.publish();
    return null;
  }

  protected armTimer() {
    if (this.startAt !== null || this.bets.length === 0) return;
    this.startAt = Date.now() + this.betMs;
    this.schedule(this.betMs, () => this.go(null, {}));
  }

  protected clear(pid: string): string | null {
    if (this.phase !== 'betting') return '지금은 취소할 수 없어요';
    const mine = this.bets.filter((b) => b.playerId === pid && this.clearable(b.bet));
    if (!mine.length) return null;
    this.host.refund(pid, mine.reduce((s, b) => s + b.bet.amount, 0));
    this.bets = this.bets.filter((b) => !mine.includes(b));
    if (!this.bets.length) {
      this.startAt = null;
      this.cancel();
    }
    this.publish();
    return null;
  }
  protected clearable(_b: B) {
    return true;
  }

  protected async go(pid: string | null, d: Record<string, unknown>): Promise<string | null> {
    if (this.phase !== 'betting') return '이미 진행 중이에요';
    if (!this.bets.length) return '먼저 베팅하세요';
    if (pid && !this.bets.some((b) => b.playerId === pid)) return '베팅한 사람만 시작할 수 있어요';
    this.phase = 'running';
    this.startAt = null;
    this.cancel();
    await this.run(pid, d);
    return null;
  }

  /** 정산하고 결과 화면 → 베팅으로. keep 은 다음 판까지 남는 베팅 */
  protected finish(payouts: Record<string, number>, result: unknown, keep: RoundBet<B>[] = []) {
    for (const [pid, amount] of Object.entries(payouts)) if (amount > 0) this.host.credit(pid, amount);
    this.phase = 'result';
    this.last = result;
    this.history = [result, ...this.history].slice(0, 14);
    this.bets = keep;
    this.publish({ kind: 'settle', payouts });
    this.schedule(this.resultMs, () => {
      this.phase = 'betting';
      this.onBetting();
      this.armTimer();
      this.publish();
    });
  }
  protected onBetting() {}

  protected schedule(ms: number, fn: () => void) {
    this.cancel();
    this.timer = setTimeout(fn, ms);
  }
  protected cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  busy() {
    return this.phase !== 'betting';
  }
  dispose() {
    this.cancel();
    for (const { playerId, bet } of this.bets) this.host.refund(playerId, bet.amount);
    this.bets = [];
  }
}

const sum = (xs: Record<string, number>, k: string, v: number) => (xs[k] = (xs[k] ?? 0) + v);

// ───────── 룰렛 ─────────

const SPIN_MS = 7_500;
export class Roulette extends RoundTable<RouletteBet> {
  readonly id = 'roulette' as const;
  protected parse(d: Record<string, unknown>) {
    const b: RouletteBet = { type: d.type as RouletteBet['type'], amount: amountOf(d) };
    if (d.value !== undefined && d.value !== null) b.value = Number(d.value);
    return validRouletteBet(b) ? b : '잘못된 베팅이에요';
  }
  protected sameSpot(a: RouletteBet, b: RouletteBet) {
    return a.type === b.type && a.value === b.value;
  }
  protected run() {
    const n = rint(37);
    this.publish({ kind: 'spin', number: n, ms: SPIN_MS });
    this.schedule(SPIN_MS + 300, () => {
      const pay: Record<string, number> = {};
      for (const { playerId, bet } of this.bets) {
        if (rouletteWins(bet, n)) sum(pay, playerId, bet.amount * (ROULETTE_PAY[bet.type] + 1));
      }
      this.finish(pay, n);
    });
  }
}

// ───────── 바카라 ─────────

interface BacBet { side: BaccaratSide; amount: number }
export class Baccarat extends RoundTable<BacBet> {
  readonly id = 'baccarat' as const;
  private shoe = new Shoe(8, 30);
  protected betMs = 15_000;
  protected parse(d: Record<string, unknown>) {
    const side = d.side as BaccaratSide;
    const amount = amountOf(d);
    if (!(side in BACCARAT_PAY) || !isBet(amount)) return '잘못된 베팅이에요';
    return { side, amount };
  }
  protected sameSpot(a: BacBet, b: BacBet) {
    return a.side === b.side;
  }
  protected run() {
    const deal = dealBaccarat(() => this.shoe.draw());
    const cards = deal.player.length + deal.banker.length;
    const ms = cards * 900 + 1200;
    this.publish({ kind: 'deal', ...deal });
    this.schedule(ms, () => {
      const pay: Record<string, number> = {};
      for (const { playerId, bet } of this.bets) {
        if (bet.side === deal.winner) sum(pay, playerId, bet.amount + Math.floor(bet.amount * BACCARAT_PAY[bet.side]));
        // 타이면 플레이어·뱅커 베팅은 돌려준다
        else if (deal.winner === 'tie') sum(pay, playerId, bet.amount);
      }
      this.finish(pay, { winner: deal.winner, player: deal.player, banker: deal.banker });
    });
  }
}

// ───────── 크랩스 ─────────

interface CrapsBet { type: CrapsBetType; amount: number }
const CRAPS_TYPES: CrapsBetType[] = ['pass', 'dontpass', 'field', 'any7', 'anycraps'];
export class Craps extends RoundTable<CrapsBet> {
  readonly id = 'craps' as const;
  private point: number | null = null;
  protected betMs = 30_000;
  protected resultMs = 3_000;
  protected extra() {
    return { point: this.point };
  }
  protected parse(d: Record<string, unknown>) {
    const type = d.type as CrapsBetType;
    const amount = amountOf(d);
    if (!CRAPS_TYPES.includes(type) || !isBet(amount)) return '잘못된 베팅이에요';
    return { type, amount };
  }
  protected canBet(_pid: string, b: CrapsBet) {
    if ((b.type === 'pass' || b.type === 'dontpass') && this.point !== null) return '포인트가 정해진 뒤에는 패스 라인에 걸 수 없어요';
    return null;
  }
  protected clearable(b: CrapsBet) {
    // 포인트가 생긴 패스/돈트패스는 뺄 수 없다
    return !((b.type === 'pass' || b.type === 'dontpass') && this.point !== null);
  }
  protected sameSpot(a: CrapsBet, b: CrapsBet) {
    return a.type === b.type;
  }
  protected async go(pid: string | null, d: Record<string, unknown>) {
    if (pid && (!Number.isFinite(Number(d.power)) || !Number.isFinite(Number(d.aim)))) return '잘못된 입력이에요';
    return super.go(pid, d);
  }
  protected async run(starter: string | null, d: Record<string, unknown>) {
    const input = starter
      ? { power: Math.min(1, Math.max(0, Number(d.power))), aim: Math.min(1, Math.max(-1, Number(d.aim))) }
      : { power: rand(), aim: rand() * 2 - 1 };
    this.publish();
    const roll = await rollDice(2, input);
    const total = roll.dice[0] + roll.dice[1];
    this.publish({ kind: 'roll', throwerId: starter ?? 'dealer', frames: roll.frames, hz: RECORD_HZ, dice: roll.dice });
    const animMs = (roll.frames.length / RECORD_HZ) * 1000 + 300;
    this.schedule(animMs, () => {
      const pay: Record<string, number> = {};
      const keep: RoundBet<CrapsBet>[] = [];
      for (const b of this.bets) {
        const r = crapsSettle(b.bet.type, b.bet.amount, this.point, total);
        if (r === null) keep.push(b);
        else sum(pay, b.playerId, r);
      }
      const before = this.point;
      if (this.point === null) {
        if ([4, 5, 6, 8, 9, 10].includes(total)) this.point = total;
      } else if (total === this.point || total === 7) this.point = null;
      if (before === null && this.point !== null) this.host.system(`🎲 크랩스 포인트는 ${this.point}!`);
      this.finish(pay, { dice: roll.dice, total, point: before }, keep);
    });
  }
}

// ───────── 크래시 ─────────

interface CrashBet { amount: number; auto: number | null; cashed: number | null }
export class Crash extends RoundTable<CrashBet> {
  readonly id = 'crash' as const;
  protected betMs = 10_000;
  protected resultMs = 4_000;
  private startedAt = 0;
  private crashAt = 1;
  private crashTimer: NodeJS.Timeout | null = null;
  private autoTimers: NodeJS.Timeout[] = [];
  protected extra() {
    return {
      elapsed: this.phase === 'running' ? Date.now() - this.startedAt : null,
      rate: CRASH_RATE,
    };
  }
  protected parse(d: Record<string, unknown>) {
    const amount = amountOf(d);
    const auto = d.auto === null || d.auto === undefined || d.auto === '' ? null : Number(d.auto);
    if (!isBet(amount)) return '베팅 금액이 잘못됐어요';
    if (auto !== null && !(auto >= 1.01 && auto <= 1000)) return '자동 캐시아웃은 1.01배 이상';
    return { amount, auto: auto === null ? null : Math.floor(auto * 100) / 100, cashed: null };
  }
  protected sameSpot() {
    return true; // 한 사람당 베팅 하나
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    if (a === 'cashout') return this.cashout(pid);
    return super.action(pid, a, d);
  }
  protected run() {
    this.crashAt = crashPoint(rand());
    this.startedAt = Date.now() + 1000; // 1초 뒤 출발
    this.publish({ kind: 'launch' });
    const crashMs = 1000 + crashTimeFor(this.crashAt);
    for (const b of this.bets) {
      if (b.bet.auto && b.bet.auto <= this.crashAt) {
        this.autoTimers.push(setTimeout(() => this.cashout(b.playerId, b.bet.auto!), 1000 + crashTimeFor(b.bet.auto)));
      }
    }
    this.crashTimer = setTimeout(() => this.explode(), crashMs);
  }
  private cashout(pid: string, at?: number): string | null {
    if (this.phase !== 'running') return '지금은 캐시아웃할 수 없어요';
    const b = this.bets.find((x) => x.playerId === pid);
    if (!b || b.bet.cashed) return null;
    const now = Date.now() - this.startedAt;
    if (now < 0) return '아직 출발 전이에요';
    const m = at ?? crashMultiplier(now);
    if (m >= this.crashAt) return null;
    b.bet.cashed = m;
    this.host.credit(pid, Math.floor(b.bet.amount * m));
    this.publish({ kind: 'cashout', playerId: pid, at: m });
    return null;
  }
  private explode() {
    this.autoTimers.forEach(clearTimeout);
    this.autoTimers = [];
    this.host.broadcast({ t: 'game', game: this.id, e: { kind: 'crash', at: this.crashAt } });
    if (this.crashAt >= 10) this.host.system(`🚀 크래시 ${this.crashAt}배까지 날아갔어요!`);
    // 이미 캐시아웃한 돈은 지급됨
    this.finish({}, this.crashAt);
  }
  dispose() {
    if (this.crashTimer) clearTimeout(this.crashTimer);
    this.autoTimers.forEach(clearTimeout);
    // 진행 중이면 원금, 캐시아웃한 사람은 이미 받음
    this.bets = this.bets.filter((b) => !b.bet.cashed);
    super.dispose();
  }
}

// ───────── 경마 ─────────

interface HorseBet { horse: number; amount: number }

/** 경주 하나: 말마다 실력(평균 속도)과 기복. frames[i][말] = 위치(0~RACE_LENGTH 이상) */
function simulate(power: number[], record: boolean): { winner: number; frames: number[][] } {
  // 실제 경주는 암호학적 난수, 배당 계산용 연습 경주는 빠른 Math.random
  const rnd = record ? rand : Math.random;
  // 그날 컨디션: 실력이 좋아도 질 수 있게
  const form = power.map((p) => p * (0.9 + rnd() * 0.2));
  const kick = power.map(() => 0.55 + rnd() * 0.35); // 스퍼트 시작 지점
  const n = power.length;
  const pos = new Array(n).fill(0);
  const vel = new Array(n).fill(0);
  const frames: number[][] = [];
  const dt = 1 / RACE_HZ;
  let winner = -1;
  for (let t = 0; t < 600 && winner < 0; t++) {
    const phase = t / (RACE_HZ * 14); // 대략 14초 경주
    for (let i = 0; i < n; i++) {
      // 목표 속도: 실력 + 막판 스퍼트 + 흔들림
      const spurt = phase > kick[i] ? 0.9 * form[i] : 0;
      const target = 7 * form[i] * (1 + 0.1 * Math.sin(phase * 6 + i * 1.7)) + spurt + (rnd() - 0.5) * 3;
      vel[i] += (target - vel[i]) * 0.25;
      pos[i] += Math.max(0, vel[i]) * dt;
    }
    if (record) frames.push(pos.map((p) => Math.round(p * 100) / 100));
    let best = -1;
    for (let i = 0; i < n; i++) if (pos[i] >= RACE_LENGTH && (best < 0 || pos[i] > pos[best])) best = i;
    winner = best;
  }
  if (winner < 0) winner = pos.indexOf(Math.max(...pos));
  if (record) {
    // 결승선 뒤로 1.5초 더 달린다
    for (let k = 0; k < RACE_HZ * 1.5; k++) {
      for (let i = 0; i < n; i++) pos[i] += Math.max(0, vel[i]) * dt;
      frames.push(pos.map((p) => Math.round(p * 100) / 100));
    }
  }
  return { winner, frames };
}

export class HorseRace extends RoundTable<HorseBet> {
  readonly id = 'horse' as const;
  protected betMs = 25_000;
  protected resultMs = 5_000;
  private power: number[] = [];
  private odds: number[] = [];
  private race = 1;
  constructor(host: GameHost) {
    super(host);
    this.newCard();
  }
  /** 새 출전표: 실력을 정하고, 몬테카를로로 우승 확률을 구해 배당을 낸다 */
  private newCard() {
    this.power = HORSES.map(() => 0.95 + rand() * 0.1);
    const wins = new Array(HORSES.length).fill(0);
    const N = 1500;
    for (let k = 0; k < N; k++) wins[simulate(this.power, false).winner]++;
    this.odds = wins.map((w) => {
      const p = Math.max(w, 1) / N;
      return Math.max(1.3, Math.min(60, Math.floor((0.92 / p) * 10) / 10));
    });
  }
  protected extra() {
    return { odds: this.odds, race: this.race };
  }
  protected parse(d: Record<string, unknown>) {
    const horse = Number(d.horse);
    const amount = amountOf(d);
    if (!Number.isInteger(horse) || horse < 0 || horse >= HORSES.length || !isBet(amount)) return '잘못된 베팅이에요';
    return { horse, amount };
  }
  protected sameSpot(a: HorseBet, b: HorseBet) {
    return a.horse === b.horse;
  }
  protected run() {
    const { winner, frames } = simulate(this.power, true);
    this.publish({ kind: 'race', frames, hz: RACE_HZ, winner });
    this.schedule((frames.length / RACE_HZ) * 1000 + 400, () => {
      const pay: Record<string, number> = {};
      for (const { playerId, bet } of this.bets) if (bet.horse === winner) sum(pay, playerId, Math.floor(bet.amount * this.odds[winner]));
      this.host.system(`🏇 ${this.race}경주 우승: ${HORSES[winner].name} (${this.odds[winner]}배)`);
      this.finish(pay, { winner, odds: this.odds[winner] });
    });
  }
  protected onBetting() {
    this.race++;
    this.newCard();
  }
}

// ───────── 머니 휠 ─────────

interface WheelBet { kind: WheelKind; amount: number }
const WHEEL_SPIN_MS = 6_500;
export class MoneyWheel extends RoundTable<WheelBet> {
  readonly id = 'wheel' as const;
  protected betMs = 15_000;
  protected parse(d: Record<string, unknown>) {
    const kind = d.kind as WheelKind;
    const amount = amountOf(d);
    if (!Object.hasOwn(WHEEL_KIND_BY_ID, kind) || !isBet(amount)) return '잘못된 베팅이에요';
    return { kind, amount };
  }
  protected sameSpot(a: WheelBet, b: WheelBet) {
    return a.kind === b.kind;
  }
  protected run() {
    const index = rint(WHEEL_N);
    const kind = WHEEL_SEGMENTS[index];
    this.publish({ kind: 'spin', index, ms: WHEEL_SPIN_MS });
    this.schedule(WHEEL_SPIN_MS + 300, () => {
      const pay: Record<string, number> = {};
      for (const { playerId, bet } of this.bets) {
        if (bet.kind === kind) sum(pay, playerId, bet.amount * WHEEL_KIND_BY_ID[kind].mult);
      }
      this.finish(pay, { index, kind });
    });
  }
}

// ───────── 드래곤 타이거 ─────────

interface DtBet { side: DragonSide; amount: number }

export class DragonTiger extends RoundTable<DtBet> {
  readonly id = 'dragon' as const;
  private shoe = new Shoe(8, 30);
  protected betMs = 12_000;
  protected parse(d: Record<string, unknown>) {
    const side = d.side as DragonSide;
    const amount = amountOf(d);
    if (!(side in DRAGON_PAY) || !isBet(amount)) return '잘못된 베팅이에요';
    return { side, amount };
  }
  protected sameSpot(a: DtBet, b: DtBet) {
    return a.side === b.side;
  }
  protected run() {
    const dragon = this.shoe.draw();
    const tiger = this.shoe.draw();
    const winner = dragonWinner(dragon, tiger);
    this.publish({ kind: 'deal', dragon, tiger, winner });
    this.schedule(2600, () => {
      const pay: Record<string, number> = {};
      for (const { playerId, bet } of this.bets) sum(pay, playerId, dragonPayout(bet.side, bet.amount, winner));
      this.finish(pay, { dragon, tiger, winner });
    });
  }
}
