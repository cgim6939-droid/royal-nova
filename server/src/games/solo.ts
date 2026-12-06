// 혼자 하는 하우스 게임: 슬롯, 플링코, 마인스, 키노, 하이로우, 블랙잭, 비디오 포커, 타워.
// 결과는 모두 서버가 정하고, 칩은 서버에서만 오간다.

import { blackjackValue, hiloRank, type Card } from '../../../shared/cards.ts';
import {
  TOWER_CFG, TOWER_FLOORS, VPOKER_NAME, VPOKER_PAY, pokerHand, towerMultiplier, type TowerLevel, type TowerState, type VpokerState,
  HILO_EDGE, KENO_DRAW, KENO_NUMBERS, MINES_CELLS, PLINKO_PAY, PLINKO_ROWS, SLOT_WEIGHTS, hiloChance, isBet,
  kenoMultiplier, minesMultiplier, slotWins, type BlackjackView, type HiloState, type MinesState, type PlinkoRisk,
} from '../../../shared/games.ts';
import { Shoe, SoloGame, amountOf, rint, shoe, shuffle } from './base.ts';

const NO_CHIPS = '칩이 부족해요';
const BAD_BET = '베팅 금액이 잘못됐어요';

// ───────── 슬롯 ─────────

function weighted(): number {
  const total = SLOT_WEIGHTS.reduce((a, b) => a + b, 0);
  let r = rint(total);
  for (let i = 0; i < SLOT_WEIGHTS.length; i++) {
    if ((r -= SLOT_WEIGHTS[i]) < 0) return i;
  }
  return 0;
}

interface SlotState { grid: number[][]; lastWin: number; spins: number }
export class Slots extends SoloGame<SlotState> {
  readonly id = 'slots' as const;
  protected initial(): SlotState {
    return { grid: [[0, 1, 2], [3, 4, 5], [1, 2, 0]], lastWin: 0, spins: 0 };
  }
  protected view(s: SlotState) {
    return s;
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    if (a !== 'spin') return null;
    const bet = amountOf(d);
    // 5줄에 똑같이 나눠 건다
    if (!isBet(bet) || bet % 5 !== 0) return '베팅은 5의 배수여야 해요';
    if (!this.host.spend(pid, bet)) return NO_CHIPS;
    const s = this.get(pid);
    s.grid = [0, 1, 2].map(() => [weighted(), weighted(), weighted()]);
    const wins = slotWins(s.grid);
    const won = Math.floor(wins.reduce((t, w) => t + w.mult, 0) * (bet / 5));
    s.lastWin = won;
    s.spins++;
    // 릴이 멈춘 뒤 지급 (클라이언트 연출 2초)
    // 전체 서버 잭팟 추첨 (판돈은 모든 베팅의 1%가 모인 것)
    const jackpot = this.host.jackpot(pid, bet);
    setTimeout(() => won + jackpot > 0 && this.host.credit(pid, won + jackpot), 2100);
    if (won >= bet * 20) setTimeout(() => this.host.system(`🎰 ${this.host.nameOf(pid)}님 슬롯 잭팟! +${won.toLocaleString()}칩`), 2200);
    this.push(pid, { kind: 'spin', wins, won, bet, jackpot });
    this.host.broadcast({ t: 'slot:spin', id: pid, grid: s.grid, won });
    return null;
  }
}

// ───────── 플링코 ─────────

interface PlinkoState { last: number[] }
export class Plinko extends SoloGame<PlinkoState> {
  readonly id = 'plinko' as const;
  private balls = new Map<string, number>();
  protected initial(): PlinkoState {
    return { last: [] };
  }
  protected view(s: PlinkoState) {
    return s;
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    if (a !== 'drop') return null;
    const bet = amountOf(d);
    const risk = d.risk as PlinkoRisk;
    if (!isBet(bet)) return BAD_BET;
    if (!PLINKO_PAY[risk]) return '위험도를 골라 주세요';
    if ((this.balls.get(pid) ?? 0) >= 10) return '공이 너무 많아요';
    if (!this.host.spend(pid, bet)) return NO_CHIPS;
    // 핀마다 왼쪽(0)/오른쪽(1)
    const path = Array.from({ length: PLINKO_ROWS }, () => rint(2));
    const slot = path.reduce((x, y) => x + y, 0);
    const mult = PLINKO_PAY[risk][slot];
    const won = Math.floor(bet * mult);
    this.balls.set(pid, (this.balls.get(pid) ?? 0) + 1);
    setTimeout(() => {
      this.balls.set(pid, (this.balls.get(pid) ?? 1) - 1);
      if (won > 0) this.host.credit(pid, won);
      const s = this.get(pid);
      s.last = [mult, ...s.last].slice(0, 12);
      if (mult >= 20) this.host.system(`🔻 ${this.host.nameOf(pid)}님 플링코 ${mult}배! +${won.toLocaleString()}칩`);
    }, 2600);
    this.push(pid, { kind: 'drop', path, slot, mult, won, bet, risk });
    return null;
  }
}

// ───────── 마인스 ─────────

interface MinesInner extends MinesState { bombSet: number[] }
export class Mines extends SoloGame<MinesInner> {
  readonly id = 'mines' as const;
  protected initial(): MinesInner {
    return { active: false, bet: 0, mines: 3, revealed: [], bombs: null, multiplier: 1, result: null, bombSet: [] };
  }
  protected view(s: MinesInner): MinesState {
    const { bombSet: _hidden, ...pub } = s;
    return pub;
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    const s = this.get(pid);
    if (a === 'start') {
      if (s.active) return '이미 진행 중이에요';
      const bet = amountOf(d);
      const mines = Number(d.mines);
      if (!isBet(bet)) return BAD_BET;
      if (!Number.isInteger(mines) || mines < 1 || mines > 24) return '지뢰는 1~24개';
      if (!this.host.spend(pid, bet)) return NO_CHIPS;
      Object.assign(s, {
        active: true, bet, mines, revealed: [], bombs: null, multiplier: 1, result: null,
        bombSet: shuffle([...Array(MINES_CELLS).keys()]).slice(0, mines),
      });
      this.push(pid, { kind: 'start' });
      return null;
    }
    if (a === 'reveal') {
      const cell = Number(d.cell);
      if (!s.active) return '먼저 시작하세요';
      if (!Number.isInteger(cell) || cell < 0 || cell >= MINES_CELLS || s.revealed.includes(cell)) return null;
      if (s.bombSet.includes(cell)) {
        s.active = false;
        s.result = 'lose';
        s.bombs = s.bombSet;
        s.revealed.push(cell);
        this.push(pid, { kind: 'boom', cell });
        return null;
      }
      s.revealed.push(cell);
      s.multiplier = minesMultiplier(s.mines, s.revealed.length);
      // 다 열면 자동 정산
      if (s.revealed.length === MINES_CELLS - s.mines) return this.cashout(pid, s);
      this.push(pid, { kind: 'gem', cell });
      return null;
    }
    if (a === 'cashout') {
      if (!s.active || s.revealed.length === 0) return '한 칸 이상 열어야 해요';
      return this.cashout(pid, s);
    }
    return null;
  }
  private cashout(pid: string, s: MinesInner) {
    const won = Math.floor(s.bet * s.multiplier);
    this.host.credit(pid, won);
    s.active = false;
    s.result = 'win';
    s.bombs = s.bombSet;
    if (s.multiplier >= 20) this.host.system(`💎 ${this.host.nameOf(pid)}님 마인스 ${s.multiplier}배 성공! +${won.toLocaleString()}칩`);
    this.push(pid, { kind: 'cashout', won });
    return null;
  }
  dispose() {
    // 진행 중이던 판은 원금만 돌려준다
    for (const [pid, s] of this.states) if (s.active) this.host.refund(pid, s.bet);
  }
  leave(pid: string) {
    const s = this.states.get(pid);
    if (s?.active && s.revealed.length > 0) this.cashout(pid, s);
    else if (s?.active) {
      this.host.refund(pid, s.bet);
      s.active = false;
    }
  }
}

// ───────── 키노 ─────────

interface KenoState { picks: number[]; drawn: number[]; hits: number[]; won: number; mult: number }
export class Keno extends SoloGame<KenoState> {
  readonly id = 'keno' as const;
  protected initial(): KenoState {
    return { picks: [], drawn: [], hits: [], won: 0, mult: 0 };
  }
  protected view(s: KenoState) {
    return s;
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    if (a !== 'play') return null;
    const bet = amountOf(d);
    const picks = Array.isArray(d.picks) ? [...new Set(d.picks.map(Number))] : [];
    if (!isBet(bet)) return BAD_BET;
    if (picks.length < 1 || picks.length > 10 || picks.some((n) => !Number.isInteger(n) || n < 1 || n > KENO_NUMBERS)) return '숫자를 1~10개 골라 주세요';
    if (!this.host.spend(pid, bet)) return NO_CHIPS;
    const drawn = shuffle(Array.from({ length: KENO_NUMBERS }, (_, i) => i + 1)).slice(0, KENO_DRAW);
    const hits = picks.filter((n) => drawn.includes(n));
    const mult = kenoMultiplier(picks.length, hits.length);
    const won = Math.floor(bet * mult);
    Object.assign(this.get(pid), { picks, drawn, hits, won, mult });
    // 공 10개가 하나씩 뽑히는 연출 뒤 지급
    setTimeout(() => won > 0 && this.host.credit(pid, won), 3000);
    if (mult >= 100) setTimeout(() => this.host.system(`🎱 ${this.host.nameOf(pid)}님 키노 ${hits.length}개 적중! +${won.toLocaleString()}칩`), 3100);
    this.push(pid, { kind: 'draw', bet });
    return null;
  }
}

// ───────── 하이로우 ─────────

export class Hilo extends SoloGame<HiloState> {
  readonly id = 'hilo' as const;
  private shoe = new Shoe(4, 20);
  protected initial(): HiloState {
    return { active: false, bet: 0, card: null, history: [], multiplier: 1, result: null };
  }
  protected view(s: HiloState) {
    return s;
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    const s = this.get(pid);
    if (a === 'start') {
      if (s.active) return '이미 진행 중이에요';
      const bet = amountOf(d);
      if (!isBet(bet)) return BAD_BET;
      if (!this.host.spend(pid, bet)) return NO_CHIPS;
      Object.assign(s, { active: true, bet, card: this.shoe.draw(), history: [], multiplier: 1, result: null });
      this.push(pid, { kind: 'start' });
      return null;
    }
    if (a === 'skip') {
      if (!s.active) return null;
      if (s.history.length >= 30) return '더 넘길 수 없어요';
      s.history.push(s.card!);
      s.card = this.shoe.draw();
      this.push(pid, { kind: 'skip' });
      return null;
    }
    if (a === 'hi' || a === 'lo') {
      if (!s.active || !s.card) return '먼저 시작하세요';
      const cur = hiloRank(s.card);
      // 끝 카드에서 불가능한 쪽은 막는다 (A에서 낮게 = 같은 A만, K에서 높게 = 같은 K만)
      const next = this.shoe.draw();
      const nr = hiloRank(next);
      const ok = a === 'hi' ? nr >= cur : nr <= cur;
      s.history.push(s.card);
      s.card = next;
      if (ok) {
        s.multiplier = Math.floor(s.multiplier * (HILO_EDGE / hiloChance(cur, a)) * 100) / 100;
        this.push(pid, { kind: 'right', dir: a });
      } else {
        s.active = false;
        s.result = 'lose';
        this.push(pid, { kind: 'wrong', dir: a });
      }
      return null;
    }
    if (a === 'cashout') {
      if (!s.active || s.history.length === 0 || s.multiplier <= 1) return '한 번 이상 맞혀야 해요';
      const won = Math.floor(s.bet * s.multiplier);
      this.host.credit(pid, won);
      s.active = false;
      s.result = 'win';
      if (s.multiplier >= 20) this.host.system(`🃏 ${this.host.nameOf(pid)}님 하이로우 ${s.multiplier}배! +${won.toLocaleString()}칩`);
      this.push(pid, { kind: 'cashout', won });
      return null;
    }
    return null;
  }
  leave(pid: string) {
    const s = this.states.get(pid);
    if (!s?.active) return;
    if (s.multiplier > 1) this.host.credit(pid, Math.floor(s.bet * s.multiplier));
    else this.host.refund(pid, s.bet);
    s.active = false;
  }
  dispose() {
    for (const pid of this.states.keys()) this.leave(pid);
  }
}

// ───────── 블랙잭 (딜러와 1:1) ─────────

interface BjHand { cards: Card[]; bet: number; done: boolean; doubled: boolean; result?: 'win' | 'lose' | 'push' | 'blackjack' | 'bust' }
interface BjInner { phase: 'idle' | 'player' | 'done'; hands: BjHand[]; active: number; dealer: Card[]; won: number }

export class Blackjack extends SoloGame<BjInner> {
  readonly id = 'blackjack' as const;
  private shoe = new Shoe(6, 60);
  protected initial(): BjInner {
    return { phase: 'idle', hands: [], active: 0, dealer: [], won: 0 };
  }
  protected view(s: BjInner): BlackjackView {
    // 플레이어 차례에는 딜러의 두 번째 카드를 숨긴다
    const dealer = s.phase === 'player' ? [s.dealer[0], null] : s.dealer;
    return { phase: s.phase, hands: s.hands, active: s.active, dealer, won: s.won };
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    const s = this.get(pid);
    if (a === 'deal') {
      if (s.phase === 'player') return '진행 중이에요';
      const bet = amountOf(d);
      if (!isBet(bet)) return BAD_BET;
      if (!this.host.spend(pid, bet)) return NO_CHIPS;
      const draw = () => this.shoe.draw();
      s.hands = [{ cards: [draw(), draw()], bet, done: false, doubled: false }];
      s.dealer = [draw(), draw()];
      s.active = 0;
      s.won = 0;
      s.phase = 'player';
      const pBJ = blackjackValue(s.hands[0].cards).total === 21;
      const dBJ = blackjackValue(s.dealer).total === 21;
      if (pBJ || dBJ) return this.finish(pid, s);
      this.push(pid, { kind: 'deal' });
      return null;
    }
    if (s.phase !== 'player') return null;
    const hand = s.hands[s.active];
    switch (a) {
      case 'hit': {
        hand.cards.push(this.shoe.draw());
        const v = blackjackValue(hand.cards).total;
        if (v >= 21) hand.done = true;
        break;
      }
      case 'stand':
        hand.done = true;
        break;
      case 'double': {
        if (hand.cards.length !== 2) return '처음 두 장일 때만 더블할 수 있어요';
        if (!this.host.spend(pid, hand.bet)) return NO_CHIPS;
        hand.bet *= 2;
        hand.doubled = true;
        hand.cards.push(this.shoe.draw());
        hand.done = true;
        break;
      }
      case 'split': {
        if (hand.cards.length !== 2 || Math.min(hand.cards[0].r, 10) !== Math.min(hand.cards[1].r, 10)) return '같은 숫자 두 장일 때만 나눌 수 있어요';
        if (s.hands.length >= 4) return '더 나눌 수 없어요';
        if (!this.host.spend(pid, hand.bet)) return NO_CHIPS;
        const second: BjHand = { cards: [hand.cards.pop()!, this.shoe.draw()], bet: hand.bet, done: false, doubled: false };
        hand.cards.push(this.shoe.draw());
        s.hands.splice(s.active + 1, 0, second);
        // A를 나누면 한 장씩만 받는다
        if (hand.cards[0].r === 14) {
          hand.done = true;
          second.done = true;
        }
        break;
      }
      default:
        return null;
    }
    while (s.active < s.hands.length && s.hands[s.active].done) s.active++;
    if (s.active >= s.hands.length) return this.finish(pid, s);
    this.push(pid, { kind: a });
    return null;
  }

  private finish(pid: string, s: BjInner) {
    s.active = Math.min(s.active, s.hands.length - 1);
    const anyAlive = s.hands.some((h) => blackjackValue(h.cards).total <= 21);
    const natural = (cs: Card[], split: boolean) => !split && cs.length === 2 && blackjackValue(cs).total === 21;
    const split = s.hands.length > 1;
    // 딜러: 소프트 17 포함 17 이상이면 선다
    if (anyAlive && !natural(s.hands[0].cards, split)) {
      while (blackjackValue(s.dealer).total < 17) s.dealer.push(this.shoe.draw());
    }
    const dv = blackjackValue(s.dealer).total;
    const dBJ = natural(s.dealer, false);
    let won = 0;
    for (const h of s.hands) {
      const v = blackjackValue(h.cards).total;
      const pBJ = natural(h.cards, split);
      if (v > 21) h.result = 'bust';
      else if (pBJ && !dBJ) {
        h.result = 'blackjack';
        won += h.bet + Math.floor(h.bet * 1.5);
      } else if (dBJ && !pBJ) h.result = 'lose';
      else if (dv > 21 || v > dv) {
        h.result = 'win';
        won += h.bet * 2;
      } else if (v === dv) {
        h.result = 'push';
        won += h.bet;
      } else h.result = 'lose';
    }
    s.won = won;
    s.phase = 'done';
    if (won > 0) setTimeout(() => this.host.credit(pid, won), 900);
    this.push(pid, { kind: 'done' });
    return null;
  }
  leave(pid: string) {
    const s = this.states.get(pid);
    if (s?.phase === 'player') {
      // 나가면 지금 패 그대로 선다
      for (const h of s.hands) h.done = true;
      this.finish(pid, s);
    }
  }
  dispose() {
    for (const pid of this.states.keys()) this.leave(pid);
  }
}

// ───────── 비디오 포커 ─────────

interface VpokerInner extends VpokerState { deck: Card[] }

export class VideoPoker extends SoloGame<VpokerInner> {
  readonly id = 'vpoker' as const;
  protected initial(): VpokerInner {
    return { phase: 'idle', bet: 0, cards: [], held: [false, false, false, false, false], hand: null, won: 0, deck: [] };
  }
  protected view(s: VpokerInner): VpokerState {
    const { deck: _hidden, ...pub } = s;
    return pub;
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    const s = this.get(pid);
    if (a === 'deal') {
      if (s.phase === 'deal') return '먼저 카드를 바꾸세요';
      const bet = amountOf(d);
      if (!isBet(bet)) return BAD_BET;
      if (!this.host.spend(pid, bet)) return NO_CHIPS;
      const deck = shoe(1);
      Object.assign(s, { phase: 'deal', bet, deck, cards: deck.splice(0, 5), held: [false, false, false, false, false], won: 0 });
      s.hand = pokerHand(s.cards);
      this.push(pid, { kind: 'deal' });
      return null;
    }
    if (a === 'draw') {
      if (s.phase !== 'deal') return '먼저 카드를 받으세요';
      const held = Array.isArray(d.held) ? (d.held as unknown[]).slice(0, 5).map(Boolean) : [];
      while (held.length < 5) held.push(false);
      s.held = held;
      s.cards = s.cards.map((c, i) => (held[i] ? c : s.deck.shift()!));
      return this.settle(pid, s);
    }
    return null;
  }
  private settle(pid: string, s: VpokerInner) {
    s.hand = pokerHand(s.cards);
    s.won = s.bet * VPOKER_PAY[s.hand];
    s.phase = 'done';
    s.deck = [];
    if (s.won > 0) this.host.credit(pid, s.won);
    if (VPOKER_PAY[s.hand] >= 25) this.host.system(`🂡 ${this.host.nameOf(pid)}님 비디오 포커 ${VPOKER_NAME[s.hand]}! +${s.won.toLocaleString()}칩`);
    this.push(pid, { kind: 'draw' });
    return null;
  }
  leave(pid: string) {
    // 고르던 중에 나가면 지금 패 그대로 정산
    const s = this.states.get(pid);
    if (s?.phase === 'deal') this.settle(pid, s);
  }
  dispose() {
    for (const [pid, s] of this.states) if (s.phase === 'deal') this.settle(pid, s);
  }
}

// ───────── 타워 ─────────

interface TowerInner extends TowerState { trapSet: number[][] }

export class Tower extends SoloGame<TowerInner> {
  readonly id = 'tower' as const;
  protected initial(): TowerInner {
    return { active: false, bet: 0, level: 'mid', path: [], traps: null, multiplier: 1, result: null, trapSet: [] };
  }
  protected view(s: TowerInner): TowerState {
    const { trapSet: _hidden, ...pub } = s;
    return pub;
  }
  action(pid: string, a: string, d: Record<string, unknown>) {
    const s = this.get(pid);
    if (a === 'start') {
      if (s.active) return '이미 진행 중이에요';
      const bet = amountOf(d);
      const level = d.level as TowerLevel;
      if (!isBet(bet)) return BAD_BET;
      if (!(level in TOWER_CFG)) return '난이도를 골라 주세요';
      if (!this.host.spend(pid, bet)) return NO_CHIPS;
      const { cols, traps } = TOWER_CFG[level];
      const trapSet = Array.from({ length: TOWER_FLOORS }, () => shuffle([...Array(cols).keys()]).slice(0, traps));
      Object.assign(s, { active: true, bet, level, path: [], traps: null, multiplier: 1, result: null, trapSet });
      this.push(pid, { kind: 'start' });
      return null;
    }
    if (a === 'step') {
      if (!s.active) return '먼저 시작하세요';
      const col = Number(d.col);
      const { cols } = TOWER_CFG[s.level];
      if (!Number.isInteger(col) || col < 0 || col >= cols) return null;
      const floor = s.path.length;
      s.path.push(col);
      if (s.trapSet[floor].includes(col)) {
        s.active = false;
        s.result = 'lose';
        s.traps = s.trapSet;
        this.push(pid, { kind: 'fall', floor, col });
        return null;
      }
      s.multiplier = towerMultiplier(s.level, s.path.length);
      if (s.path.length === TOWER_FLOORS) return this.cashout(pid, s);
      this.push(pid, { kind: 'up', floor, col });
      return null;
    }
    if (a === 'cashout') {
      if (!s.active || s.path.length === 0) return '한 층 이상 올라가야 해요';
      return this.cashout(pid, s);
    }
    return null;
  }
  private cashout(pid: string, s: TowerInner) {
    const won = Math.floor(s.bet * s.multiplier);
    this.host.credit(pid, won);
    s.active = false;
    s.result = 'win';
    s.traps = s.trapSet;
    if (s.multiplier >= 20) this.host.system(`🗼 ${this.host.nameOf(pid)}님 타워 ${s.path.length}층 ${s.multiplier}배! +${won.toLocaleString()}칩`);
    this.push(pid, { kind: 'cashout', won });
    return null;
  }
  leave(pid: string) {
    const s = this.states.get(pid);
    if (s?.active && s.path.length > 0) this.cashout(pid, s);
    else if (s?.active) {
      this.host.refund(pid, s.bet);
      s.active = false;
    }
  }
  dispose() {
    for (const [pid, s] of this.states) if (s.active) this.host.refund(pid, s.bet);
  }
}
