// 텍사스 홀덤: 최대 6명이 앉아 서로 겨룬다. 사람이 모자라면 봇을 앉힐 수 있다.
// 칩은 앉을 때 바이인으로 테이블에 올리고, 일어날 때 남은 스택을 돌려받는다.

import type { Card } from '../../../shared/cards.ts';
import { HOLDEM, bestHand, compareHands, type HoldemSeatView, type HoldemView } from '../../../shared/holdem.ts';
import type { GameHost } from '../room.ts';
import { Shoe, rand, rint, type GameModule } from './base.ts';

const BOT_NAMES = ['봇 민수', '봇 지현', '봇 태호', '봇 수아', '봇 도윤'];

interface Seat {
  pid: string | null; // 봇이면 null
  name: string;
  stack: number;
  cards: Card[];
  bet: number; // 이번 스트리트에 낸 돈
  committed: number; // 이번 판에 낸 돈 전체
  folded: boolean;
  allin: boolean;
  acted: boolean;
  inHand: boolean;
  leaving: boolean;
  last: string | null;
}

type Street = HoldemView['street'];

export class Holdem implements GameModule {
  readonly id = 'holdem' as const;
  private seats: (Seat | null)[] = new Array(HOLDEM.seats).fill(null);
  private shoe = new Shoe(1);
  private board: Card[] = [];
  private street: Street = 'waiting';
  private button = -1;
  private toAct = -1;
  private currentBet = 0;
  private minRaise = HOLDEM.bb;
  private turnEnds = 0;
  private timer: NodeJS.Timeout | null = null;
  private showdown: HoldemView['showdown'] = null;
  private hand = 0;

  constructor(private host: GameHost) {}

  // ───────── 보기 ─────────

  state(pid: string): HoldemView {
    const reveal = this.street === 'showdown';
    const seats: (HoldemSeatView | null)[] = this.seats.map((s) => {
      if (!s) return null;
      const mine = s.pid === pid;
      const show = mine || (reveal && s.inHand && !s.folded);
      return {
        pid: s.pid, name: s.name, bot: !s.pid, stack: s.stack, bet: s.bet, folded: s.folded, allin: s.allin,
        inHand: s.inHand, last: s.last, cards: s.inHand ? (show ? s.cards : s.cards.map(() => null)) : [],
      };
    });
    return {
      seats, board: this.board, street: this.street, button: this.button, toAct: this.toAct,
      currentBet: this.currentBet, minRaise: this.minRaise, pot: this.pot(),
      turnLeft: this.toAct >= 0 ? Math.max(0, this.turnEnds - Date.now()) : null,
      showdown: this.showdown, hand: this.hand,
    };
  }
  private pot() {
    return this.seats.reduce((t, s) => t + (s?.committed ?? 0), 0);
  }
  private publish(event?: unknown) {
    for (const pid of this.host.onlineIds()) this.host.sendTo(pid, { t: 'game', game: this.id, s: this.state(pid), e: event });
  }

  // ───────── 행동 ─────────

  action(pid: string, a: string, d: Record<string, unknown>): string | null {
    switch (a) {
      case 'sit': return this.sit(pid, Number(d.amount), Number(d.seat));
      case 'stand': return this.stand(pid);
      case 'bot': return this.addBot();
      case 'botout': return this.removeBot();
    }
    const i = this.seats.findIndex((s) => s?.pid === pid);
    if (i < 0) return '먼저 자리에 앉으세요';
    if (i !== this.toAct) return '내 차례가 아니에요';
    return this.act(i, a, Number(d.to));
  }

  private sit(pid: string, amount: number, seat: number): string | null {
    if (this.seats.some((s) => s?.pid === pid)) return '이미 앉아 있어요';
    if (!Number.isInteger(amount) || amount < HOLDEM.minBuyIn || amount > HOLDEM.maxBuyIn) return `바이인은 ${HOLDEM.minBuyIn}~${HOLDEM.maxBuyIn.toLocaleString()}칩`;
    let idx = Number.isInteger(seat) && seat >= 0 && seat < HOLDEM.seats && !this.seats[seat] ? seat : this.seats.findIndex((s) => !s);
    if (idx < 0) {
      // 빈자리가 없으면 봇 하나를 내보낸다
      const bot = this.seats.findIndex((s) => s && !s.pid && !s.inHand);
      if (bot < 0) return '자리가 꽉 찼어요';
      this.seats[bot] = null;
      idx = bot;
    }
    if (!this.host.spend(pid, amount)) return '칩이 부족해요';
    this.seats[idx] = this.newSeat(pid, this.host.nameOf(pid), amount);
    this.host.system(`🃏 ${this.host.nameOf(pid)}님이 홀덤 테이블에 앉았어요`);
    this.maybeStart();
    this.publish();
    return null;
  }
  private newSeat(pid: string | null, name: string, stack: number): Seat {
    return { pid, name, stack, cards: [], bet: 0, committed: 0, folded: false, allin: false, acted: false, inHand: false, leaving: false, last: null };
  }

  private stand(pid: string): string | null {
    const i = this.seats.findIndex((s) => s?.pid === pid);
    if (i < 0) return null;
    const s = this.seats[i]!;
    if (s.inHand && !s.folded && this.street !== 'showdown' && this.street !== 'waiting') {
      s.leaving = true;
      this.foldOut(i);
    }
    if (this.street === 'waiting' || this.street === 'showdown' || !s.inHand || s.folded) this.removeSeat(i);
    this.publish();
    return null;
  }
  private removeSeat(i: number) {
    const s = this.seats[i];
    if (!s) return;
    if (s.pid && s.stack > 0) this.host.credit(s.pid, s.stack);
    // 판이 진행 중이면 낸 돈(committed)은 팟에 남겨야 하므로, 판 끝에 지운다
    if (s.inHand && this.street !== 'waiting' && this.street !== 'showdown') {
      s.stack = 0;
      s.leaving = true;
      return;
    }
    this.seats[i] = null;
  }

  private addBot(): string | null {
    const i = this.seats.findIndex((s) => !s);
    if (i < 0) return '자리가 꽉 찼어요';
    if (this.seats.filter((s) => s && !s.pid).length >= 4) return '봇은 4명까지';
    const used = new Set(this.seats.map((s) => s?.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) ?? '봇';
    this.seats[i] = this.newSeat(null, name, 2000);
    this.maybeStart();
    this.publish();
    return null;
  }
  private removeBot(): string | null {
    const i = this.seats.findIndex((s) => s && !s.pid && !s.inHand);
    const j = i >= 0 ? i : this.seats.findIndex((s) => s && !s.pid);
    if (j < 0) return '봇이 없어요';
    const s = this.seats[j]!;
    if (s.inHand && this.street !== 'waiting' && this.street !== 'showdown') {
      s.leaving = true;
      if (!s.folded) this.foldOut(j);
    } else this.seats[j] = null;
    this.publish();
    return null;
  }

  /** 차례가 아닐 때도 폴드시킨다 (자리를 뜨거나 봇을 뺄 때) */
  private foldOut(i: number) {
    const s = this.seats[i]!;
    if (this.toAct === i) {
      this.act(i, 'fold', 0);
      return;
    }
    s.folded = true;
    s.last = '폴드';
    const alive = this.seats.filter((o) => o?.inHand && !o.folded) as Seat[];
    if (alive.length === 1) this.award([[alive[0]]], true);
  }

  leave(pid: string) {
    this.stand(pid);
  }

  // ───────── 판 진행 ─────────

  private ready() {
    return this.seats.filter((s) => s && s.stack > 0 && !s.leaving) as Seat[];
  }

  private maybeStart() {
    if (this.street !== 'waiting' || this.timer) return;
    if (this.ready().length < 2) return;
    this.schedule(2500, () => this.startHand());
  }

  private startHand() {
    this.timer = null;
    // 빈 스택·나간 자리 정리
    this.seats.forEach((s, i) => {
      if (!s) return;
      if (s.leaving || s.stack <= 0) {
        if (s.pid && s.stack > 0) this.host.credit(s.pid, s.stack);
        // 봇이 다 잃으면 다시 충전해서 앉아 있는다
        if (!s.pid && !s.leaving && s.stack <= 0) {
          s.stack = 2000;
          return;
        }
        this.seats[i] = null;
      }
    });
    if (this.ready().length < 2) {
      this.street = 'waiting';
      this.toAct = -1;
      this.publish();
      return;
    }
    this.hand++;
    this.shoe.reset();
    this.board = [];
    this.showdown = null;
    for (const s of this.seats) {
      if (!s) continue;
      Object.assign(s, { cards: [], bet: 0, committed: 0, folded: false, allin: false, acted: false, inHand: s.stack > 0, last: null });
    }
    this.button = this.nextSeat(this.button, (s) => s.inHand);
    const players = this.seats.filter((s) => s?.inHand).length;
    // 헤즈업이면 버튼이 스몰 블라인드
    const sb = players === 2 ? this.button : this.nextSeat(this.button, (s) => s.inHand);
    const bb = this.nextSeat(sb, (s) => s.inHand);
    for (let k = 0; k < 2; k++) for (const s of this.seats) if (s?.inHand) s.cards.push(this.shoe.draw());
    this.post(sb, HOLDEM.sb, 'SB');
    this.post(bb, HOLDEM.bb, 'BB');
    this.currentBet = HOLDEM.bb;
    this.minRaise = HOLDEM.bb;
    this.street = 'preflop';
    const first = this.nextSeat(bb, (s) => this.canAct(s));
    if (first < 0) {
      // 모두 블라인드로 올인: 보드를 끝까지 깐다
      this.toAct = -1;
      this.schedule(1400, () => this.nextStreet());
    } else this.setTurn(first);
    this.publish({ kind: 'deal' });
  }

  private post(i: number, amount: number, label: string) {
    const s = this.seats[i]!;
    const a = Math.min(amount, s.stack);
    s.stack -= a;
    s.bet += a;
    s.committed += a;
    if (s.stack === 0) s.allin = true;
    s.last = label;
  }

  private canAct(s: Seat) {
    return s.inHand && !s.folded && !s.allin;
  }

  private nextSeat(from: number, ok: (s: Seat) => boolean): number {
    for (let k = 1; k <= HOLDEM.seats; k++) {
      const i = (from + k + HOLDEM.seats) % HOLDEM.seats;
      const s = this.seats[i];
      if (s && ok(s)) return i;
    }
    return -1;
  }

  private setTurn(i: number) {
    this.toAct = i;
    if (i < 0) return;
    const s = this.seats[i]!;
    const ms = s.pid ? HOLDEM.turnMs : 900 + rint(1400);
    this.turnEnds = Date.now() + ms;
    this.schedule(ms, () => {
      if (this.toAct !== i) return;
      if (s.pid) {
        // 시간 초과: 체크할 수 있으면 체크, 아니면 폴드
        this.act(i, s.bet >= this.currentBet ? 'check' : 'fold', 0);
      } else this.botMove(i);
    });
  }

  private act(i: number, a: string, to: number): string | null {
    const s = this.seats[i]!;
    const owe = this.currentBet - s.bet;
    switch (a) {
      case 'fold':
        s.folded = true;
        s.last = '폴드';
        break;
      case 'check':
        if (owe > 0) return '체크할 수 없어요 (콜 또는 폴드)';
        s.last = '체크';
        break;
      case 'call': {
        if (owe <= 0) return this.act(i, 'check', 0);
        const pay = Math.min(owe, s.stack);
        s.stack -= pay;
        s.bet += pay;
        s.committed += pay;
        if (s.stack === 0) s.allin = true;
        s.last = s.allin ? '올인' : '콜';
        break;
      }
      case 'raise':
      case 'allin': {
        const max = s.bet + s.stack;
        let target = a === 'allin' ? max : Math.floor(to);
        if (!Number.isFinite(target)) return '금액이 잘못됐어요';
        target = Math.min(target, max);
        const minTo = this.currentBet + this.minRaise;
        if (target < minTo && target < max) return `최소 ${minTo.toLocaleString()}까지 올려야 해요`;
        if (target <= this.currentBet) return this.act(i, 'call', 0);
        const pay = target - s.bet;
        s.stack -= pay;
        s.bet = target;
        s.committed += pay;
        if (target - this.currentBet >= this.minRaise) {
          this.minRaise = target - this.currentBet;
          // 제대로 된 레이즈면 다른 사람들이 다시 행동해야 한다
          for (const o of this.seats) if (o && o !== s && this.canAct(o)) o.acted = false;
        }
        this.currentBet = target;
        if (s.stack === 0) s.allin = true;
        s.last = s.allin ? '올인' : `레이즈 ${target.toLocaleString()}`;
        break;
      }
      default:
        return null;
    }
    s.acted = true;
    this.cancel();
    this.afterAction();
    this.publish({ kind: 'act', seat: i, act: s.last });
    return null;
  }

  private afterAction() {
    const alive = this.seats.filter((s) => s?.inHand && !s.folded) as Seat[];
    if (alive.length === 1) return this.award([[alive[0]]], true);
    const actors = alive.filter((s) => !s.allin);
    const roundDone = actors.every((s) => s.acted && s.bet === this.currentBet);
    if (!roundDone) {
      this.setTurn(this.nextSeat(this.toAct, (s) => this.canAct(s) && (!s.acted || s.bet < this.currentBet)));
      return;
    }
    this.nextStreet();
  }

  private nextStreet() {
    for (const s of this.seats) if (s) {
      s.bet = 0;
      s.acted = false;
    }
    this.currentBet = 0;
    this.minRaise = HOLDEM.bb;
    const order: Street[] = ['preflop', 'flop', 'turn', 'river', 'showdown'];
    this.street = order[order.indexOf(this.street) + 1];
    if (this.street === 'flop') this.board.push(this.shoe.draw(), this.shoe.draw(), this.shoe.draw());
    else if (this.street === 'turn' || this.street === 'river') this.board.push(this.shoe.draw());
    if (this.street === 'showdown') return this.toShowdown();
    const actors = this.seats.filter((s) => s && this.canAct(s));
    for (const s of this.seats) if (s && !s.folded && s.inHand && !s.allin) s.last = null;
    if (actors.length < 2) {
      // 다 올인이면 보드를 끝까지 깐다
      this.toAct = -1;
      this.publish({ kind: 'street' });
      this.schedule(1400, () => this.nextStreet());
      return;
    }
    this.setTurn(this.nextSeat(this.button, (s) => this.canAct(s)));
    this.publish({ kind: 'street' });
  }

  private toShowdown() {
    this.toAct = -1;
    const alive = this.seats.filter((s) => s?.inHand && !s.folded) as Seat[];
    // 사이드 팟: 낸 금액 층마다 따로 나눈다
    const levels = [...new Set(this.seats.filter((s) => s?.inHand).map((s) => s!.committed))].sort((a, b) => a - b);
    const pots: Seat[][] = [];
    const amounts: number[] = [];
    let prev = 0;
    for (const lv of levels) {
      const contrib = this.seats.reduce((t, s) => t + (s ? Math.max(0, Math.min(s.committed, lv) - prev) : 0), 0);
      const eligible = alive.filter((s) => s.committed >= lv);
      if (contrib > 0 && eligible.length) {
        pots.push(eligible);
        amounts.push(contrib);
      } else if (contrib > 0 && amounts.length) amounts[amounts.length - 1] += contrib;
      prev = lv;
    }
    this.award(pots, false, amounts);
  }

  /** pots[k] 에 참여한 사람 중 가장 센 패가 가져간다 */
  private award(pots: Seat[][], uncontested: boolean, amounts?: number[]) {
    this.cancel();
    const total = this.pot();
    const results: NonNullable<HoldemView['showdown']> = { winners: [], hands: {} };
    const gain = new Map<Seat, number>();
    if (uncontested) {
      gain.set(pots[0][0], total);
    } else {
      const scored = new Map<Seat, ReturnType<typeof bestHand>>();
      for (const s of new Set(pots.flat())) scored.set(s, bestHand([...s.cards, ...this.board]));
      pots.forEach((eligible, k) => {
        const amount = amounts![k];
        let best: Seat[] = [];
        for (const s of eligible) {
          if (!best.length) best = [s];
          else {
            const c = compareHands(scored.get(s)!, scored.get(best[0])!);
            if (c > 0) best = [s];
            else if (c === 0) best.push(s);
          }
        }
        const share = Math.floor(amount / best.length);
        best.forEach((s, j) => gain.set(s, (gain.get(s) ?? 0) + share + (j === 0 ? amount - share * best.length : 0)));
      });
      for (const [s, h] of scored) results.hands[this.seats.indexOf(s)] = h.name;
    }
    // 봇 칩은 카지노 돈: 봇이 잃은 만큼 사람에게 간 몫은 하루 한도까지만 인정한다
    const botLoss = this.seats.reduce((t, s) => t + (s && !s.pid ? s.committed - (gain.get(s) ?? 0) : 0), 0);
    if (botLoss > 0) {
      const humans = [...gain].filter(([s, g]) => s.pid && g > s.committed);
      const sumNet = humans.reduce((t, [s, g]) => t + g - s.committed, 0);
      for (const [s, g] of humans) {
        const share = Math.floor((botLoss * (g - s.committed)) / sumNet);
        const allowed = this.host.botWin(s.pid!, share);
        if (allowed < share) {
          gain.set(s, g - (share - allowed));
          this.host.sendTo(s.pid!, { t: 'error', message: `🤖 오늘 봇에게서 딸 수 있는 칩을 다 땄어요. 이번 판 ${(share - allowed).toLocaleString()}칩은 카지노 몫이에요 (내일 0시 초기화)` });
        }
      }
    }
    for (const [s, g] of gain) {
      s.stack += g;
      results.winners.push({ seat: this.seats.indexOf(s), amount: g });
      s.last = `+${g.toLocaleString()}`;
    }
    // 팟은 이제 비었다
    for (const s of this.seats) if (s) {
      s.committed = 0;
      s.bet = 0;
    }
    this.showdown = results;
    this.street = 'showdown';
    this.toAct = -1;
    const top = results.winners.sort((a, b) => b.amount - a.amount)[0];
    if (top && total >= 2000) {
      const name = this.seats[top.seat]?.name;
      this.host.system(`🃏 홀덤: ${name}님이 ${total.toLocaleString()}칩 팟을 가져갔어요${results.hands[top.seat] ? ` (${results.hands[top.seat]})` : ''}`);
    }
    this.publish({ kind: 'showdown' });
    this.schedule(uncontested ? 3000 : 6000, () => {
      this.street = 'waiting';
      this.timer = null;
      for (const s of this.seats) if (s) s.inHand = false;
      this.startHand();
    });
  }

  // ───────── 봇 ─────────

  private botMove(i: number) {
    const s = this.seats[i]!;
    const owe = this.currentBet - s.bet;
    const opponents = this.seats.filter((o) => o && o !== s && o.inHand && !o.folded).length;
    const eq = equity(s.cards, this.board, Math.max(1, opponents));
    const pot = this.pot();
    const odds = owe / (pot + owe || 1);
    const r = rand();
    if (eq > 0.72 || (eq > 0.55 && r < 0.3)) {
      const target = this.currentBet + Math.max(this.minRaise, Math.floor(pot * (0.5 + rand() * 0.5)));
      if (r < 0.08 && eq > 0.85) return this.act(i, 'allin', 0);
      return this.act(i, 'raise', target);
    }
    if (owe === 0) {
      // 가끔 블러핑
      if (r < 0.08) return this.act(i, 'raise', this.currentBet + this.minRaise);
      return this.act(i, 'check', 0);
    }
    if (eq > odds + 0.05 || (owe <= HOLDEM.bb && eq > 0.25)) return this.act(i, 'call', 0);
    return this.act(i, 'fold', 0);
  }

  // ───────── 타이머 ─────────

  private schedule(ms: number, fn: () => void) {
    this.cancel();
    this.timer = setTimeout(fn, ms);
  }
  private cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  busy() {
    return this.street !== 'waiting' && this.street !== 'showdown' && this.seats.some((s) => s?.pid && s.inHand);
  }

  dispose() {
    this.cancel();
    // 진행 중인 판의 낸 돈 + 스택을 사람에게 돌려준다
    for (const s of this.seats) if (s?.pid) this.host.credit(s.pid, s.stack + s.committed);
    this.seats.fill(null);
  }
}

/** 몬테카를로로 내 패의 승률을 어림한다 (봇용) */
function equity(hole: Card[], board: Card[], opponents: number, sims = 160): number {
  const used = new Set([...hole, ...board].map((c) => c.r * 4 + c.s));
  const deck: Card[] = [];
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) if (!used.has(r * 4 + s)) deck.push({ r, s });
  let score = 0;
  for (let k = 0; k < sims; k++) {
    // 부분 셔플
    const need = 5 - board.length + opponents * 2;
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(Math.random() * (deck.length - i));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const full = [...board, ...deck.slice(0, 5 - board.length)];
    const mine = bestHand([...hole, ...full]);
    let win = 1;
    for (let o = 0; o < opponents; o++) {
      const off = 5 - board.length + o * 2;
      const c = compareHands(mine, bestHand([deck[off], deck[off + 1], ...full]));
      if (c < 0) { win = 0; break; }
      if (c === 0) win = Math.min(win, 0.5);
    }
    score += win;
  }
  return score / sims;
}
