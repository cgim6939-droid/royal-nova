// 텍사스 홀덤 화면: 자리 6개, 바닥 카드, 내 차례 행동(폴드·체크/콜·레이즈·올인), 봇 추가

import { HOLDEM, bestHand, type HoldemView } from '../../../shared/holdem.ts';
import type { Card } from '../../../shared/cards.ts';
import { sfx } from '../ui/sound.ts';
import { ClientGame, TableCards, cardsHtml, deadline, fmt, h, short, type GameCtx } from './kit.ts';

/** 테이블 위 자리 위치 (로컬 x, z) — 딜러는 뒤쪽(-z) */
const SEATS: [number, number][] = [[-1.3, 0.12], [-0.78, 0.6], [0, 0.72], [0.78, 0.6], [1.3, 0.12], [0, -0.55]];
const BUYINS = [500, 1000, 2000, 5000, 10000, 20000];
const STREET: Record<HoldemView['street'], string> = { waiting: '대기 중', preflop: '프리플랍', flop: '플랍', turn: '턴', river: '리버', showdown: '쇼다운' };

export class HoldemGame extends ClientGame {
  readonly id = 'holdem' as const;
  readonly title = '텍사스 홀덤';
  readonly sub = '블라인드 10/20';
  view = { dist: 1.1 };
  private s: HoldemView | null = null;
  private turnEnds: number | null = null;
  private buyIn = Number(localStorage.getItem('holdem-buyin')) || 1000;
  private cards3d: TableCards;
  private els: Record<string, HTMLElement> = {};
  private raise!: HTMLInputElement;
  private lastTurn = -1;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.cards3d = new TableCards(ctx.table, 2.2);
  }

  protected build() {
    const e = this.els;
    e.status = h('div', 'status');
    e.board = h('div', 'he-board');
    e.seats = h('div', 'he-seats');
    e.mine = h('div', 'he-mine');
    // 행동 버튼
    e.act = h('div', 'he-act');
    const fold = h('button', 'danger', '폴드');
    fold.onclick = () => this.send('fold');
    const call = h('button', '', '체크');
    call.onclick = () => {
      const s = this.s!;
      const me = this.mySeat();
      this.send(me && s.currentBet > me.bet ? 'call' : 'check');
    };
    e.call = call;
    this.raise = h('input', 'he-range');
    this.raise.type = 'range';
    this.raise.oninput = () => this.paintRaise();
    const raiseBtn = h('button', 'primary', '레이즈');
    raiseBtn.onclick = () => this.send('raise', { to: Number(this.raise.value) });
    e.raiseBtn = raiseBtn;
    const quick = h('div', 'row');
    for (const [label, f] of [['½팟', 0.5], ['팟', 1], ['올인', -1]] as const) {
      const b = h('button', 'ghost mini', label);
      b.onclick = () => {
        if (f < 0) return this.send('allin');
        const s = this.s!;
        const me = this.mySeat()!;
        const owe = s.currentBet - me.bet;
        this.raise.value = String(Math.round(s.currentBet + (s.pot + owe) * f));
        this.paintRaise();
      };
      quick.appendChild(b);
    }
    const row1 = h('div', 'row');
    row1.append(fold, call, raiseBtn);
    e.act.append(this.raise, quick, row1);
    // 앉기
    e.sit = h('div', 'he-sit');
    const pick = h('div', 'amounts');
    for (const v of BUYINS) {
      const b = h('button', '', short(v));
      b.dataset.v = String(v);
      b.onclick = () => {
        this.buyIn = v;
        localStorage.setItem('holdem-buyin', String(v));
        this.render();
      };
      pick.appendChild(b);
    }
    const sitBtn = h('button', 'primary big-btn', '앉기');
    sitBtn.onclick = () => {
      if (this.ctx.chips() < this.buyIn) return this.ctx.toast('칩이 부족해요', 'bad');
      this.send('sit', { amount: this.buyIn });
    };
    e.sitBtn = sitBtn;
    e.sit.append(h('div', 'label', '바이인 (테이블에 가져갈 칩)'), pick, sitBtn);
    // 기타
    const tools = h('div', 'row');
    const bot = h('button', 'ghost', '🤖 봇 추가');
    bot.onclick = () => this.send('bot');
    const botOut = h('button', 'ghost', '봇 빼기');
    botOut.onclick = () => this.send('botout');
    const stand = h('button', 'ghost', '일어나기');
    stand.onclick = () => this.send('stand');
    e.stand = stand;
    tools.append(bot, botOut, stand);
    this.body.append(e.status, e.board, e.seats, e.mine, e.act, e.sit, tools);
    addEventListener('keydown', (ev) => {
      if (!this.open || (ev.target as HTMLElement).tagName === 'INPUT' || !this.myTurn()) return;
      if (ev.code === 'KeyF') this.send('fold');
      if (ev.code === 'KeyC') call.click();
      if (ev.code === 'KeyR') raiseBtn.click();
    });
  }

  private mySeat() {
    return this.s?.seats.find((x) => x?.pid === this.me) ?? null;
  }
  private myIndex() {
    return this.s?.seats.findIndex((x) => x?.pid === this.me) ?? -1;
  }
  private myTurn() {
    return !!this.s && this.s.toAct >= 0 && this.s.toAct === this.myIndex();
  }

  handle(s: unknown, e: unknown) {
    this.s = s as HoldemView;
    this.turnEnds = deadline(this.s.turnLeft);
    const ev = e as { kind: string; act?: string } | undefined;
    if (ev?.kind === 'act') {
      if (ev.act?.startsWith('레이즈') || ev.act === '올인' || ev.act === '콜') sfx.chip();
      else sfx.tick();
    }
    if (ev?.kind === 'showdown') {
      const mine = this.myIndex();
      const w = this.s.showdown?.winners.find((x) => x.seat === mine);
      if (w) {
        sfx.win(3);
        this.ctx.toast(`🃏 팟 획득! +${fmt(w.amount)}칩`, 'big');
      }
    }
    if (this.myTurn() && this.lastTurn !== this.s.hand * 100 + this.s.board.length) {
      this.lastTurn = this.s.hand * 100 + this.s.board.length;
      sfx.pop();
    }
    this.paint3d();
    this.render();
  }

  private paint3d() {
    const s = this.s!;
    const rows: Parameters<TableCards['set']>[0] = { board: { cards: s.board, x: -0.24, z: -0.08, gap: 0.12 } };
    s.seats.forEach((seat, i) => {
      if (!seat?.inHand || seat.folded || !seat.cards.length) return;
      const [x, z] = SEATS[i];
      const rot = Math.atan2(x, z);
      rows[`s${i}`] = { cards: seat.cards, x: x * 0.72 - 0.05, z: z * 0.72, gap: 0.1, rotY: rot };
    });
    this.cards3d.set(rows);
  }

  update(dt: number) {
    this.cards3d.update(dt);
    if (this.open && this.turnEnds) {
      const bar = this.body.querySelector('.he-seat.turn .timer > span') as HTMLElement | null;
      if (bar) bar.style.width = `${Math.max(0, ((this.turnEnds - performance.now()) / HOLDEM.turnMs) * 100)}%`;
    }
  }

  private paintRaise() {
    const s = this.s;
    const me = this.mySeat();
    if (!s || !me) return;
    const v = Number(this.raise.value);
    const max = me.bet + me.stack;
    this.els.raiseBtn.textContent = v >= max ? `올인 ${fmt(max)}` : `레이즈 ${fmt(v)}`;
  }

  protected render() {
    if (!this.els.status || !this.s) return;
    const s = this.s;
    const e = this.els;
    const meIdx = this.myIndex();
    const me = this.mySeat();
    const seated = !!me;
    // 상태줄
    const actor = s.toAct >= 0 ? s.seats[s.toAct] : null;
    e.status.innerHTML = s.street === 'waiting'
      ? (s.seats.filter(Boolean).length < 2 ? '2명 이상 앉으면 시작해요 (봇 추가 가능)' : '곧 다음 판이 시작돼요…')
      : `${STREET[s.street]} · 팟 <b>${fmt(s.pot)}</b>${actor ? ` · ${actor.pid === this.me ? '<b class="you">내 차례!</b>' : `${actor.name} 차례`}` : ''}`;
    e.board.innerHTML = `${cardsHtml([...s.board, ...Array(5 - s.board.length).fill(null)].map((c, i) => (i < s.board.length ? c : null)), 'board')}`;
    for (let i = s.board.length; i < 5; i++) e.board.querySelectorAll('.pc')[i]?.classList.add('empty');
    // 자리
    e.seats.innerHTML = '';
    s.seats.forEach((seat, i) => {
      const el = h('div', 'he-seat');
      if (!seat) {
        el.classList.add('empty');
        el.innerHTML = `<span class="no">${i + 1}</span><span class="nm">빈자리</span>`;
        if (!seated) {
          const b = h('button', 'ghost mini', '여기 앉기');
          b.onclick = () => {
            if (this.ctx.chips() < this.buyIn) return this.ctx.toast('칩이 부족해요', 'bad');
            this.send('sit', { amount: this.buyIn, seat: i });
          };
          el.appendChild(b);
        }
        e.seats.appendChild(el);
        return;
      }
      const color = seat.pid ? this.ctx.player(seat.pid)?.color ?? '#999' : '#6a6a7a';
      const win = s.showdown?.winners.find((w) => w.seat === i);
      el.className = ['he-seat', i === s.toAct ? 'turn' : '', seat.folded ? 'folded' : '', i === meIdx ? 'me' : '', win ? 'win' : ''].join(' ');
      const hand = s.showdown?.hands[i];
      el.innerHTML = `<span class="no" style="background:${color}">${seat.bot ? '🤖' : i + 1}</span>
        <span class="nm">${seat.name}${i === s.button ? ' <i class="dbtn">D</i>' : ''}<small>${fmt(seat.stack)}칩${seat.allin ? ' · 올인' : ''}</small></span>
        <span class="cs">${seat.inHand && !seat.folded ? cardsHtml(seat.cards, 'sm') : ''}</span>
        <span class="la">${seat.bet ? `<b>${short(seat.bet)}</b>` : ''}${seat.last ? `<em>${seat.last}</em>` : ''}${hand ? `<em class="hn">${hand}</em>` : ''}</span>
        ${i === s.toAct ? '<span class="timer"><span></span></span>' : ''}`;
      e.seats.appendChild(el);
    });
    // 내 패 족보
    if (me && me.inHand && me.cards[0] && s.board.length >= 3) {
      const best = bestHand([...(me.cards as Card[]), ...s.board]);
      e.mine.innerHTML = `내 족보: <b>${best.name}</b>`;
    } else e.mine.textContent = seated ? `내 스택 ${fmt(me!.stack)}칩` : '';
    // 행동
    const turn = this.myTurn();
    e.act.classList.toggle('hidden', !turn);
    if (turn && me) {
      const owe = s.currentBet - me.bet;
      e.call.textContent = owe > 0 ? (owe >= me.stack ? `콜 (올인) ${fmt(me.stack)}` : `콜 ${fmt(owe)}`) : '체크';
      const minTo = Math.min(s.currentBet + s.minRaise, me.bet + me.stack);
      this.raise.min = String(minTo);
      this.raise.max = String(me.bet + me.stack);
      this.raise.step = String(HOLDEM.bb / 2);
      if (Number(this.raise.value) < minTo || Number(this.raise.value) > me.bet + me.stack) this.raise.value = String(minTo);
      this.paintRaise();
    }
    e.sit.classList.toggle('hidden', seated);
    for (const b of e.sit.querySelectorAll<HTMLElement>('[data-v]')) b.classList.toggle('on', Number(b.dataset.v) === this.buyIn);
    e.sitBtn.textContent = `${fmt(this.buyIn)}칩 들고 앉기`;
    (e.stand as HTMLButtonElement).disabled = !seated;
  }
}
