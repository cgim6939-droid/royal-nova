import { skinRigid } from '../scene/bake.ts';
// 방 사람 모두가 함께 거는 게임 화면: 룰렛, 바카라, 크랩스, 크래시, 경마, 머니 휠, 드래곤 타이거

import * as THREE from 'three';
import { baccaratTotal, type Card } from '../../../shared/cards.ts';
import { DIE_SIZE, type DiceFrame } from '../../../shared/dice.ts';
import {
  DRAGON_PAY, dragonRank, type DragonSide,
  BACCARAT_PAY, CRAPS_LABEL, WHEEL_KINDS, WHEEL_KIND_BY_ID, WHEEL_N, WHEEL_SEGMENTS, type WheelKind, CRAPS_ODDS, HORSES, RACE_LENGTH, REDS, WHEEL_ORDER, crashMultiplier, rouletteLabel, rouletteWins,
  type BaccaratSide, type CrapsBetType, type RouletteBet, type RouletteBetType,
} from '../../../shared/games.ts';
import { sfx } from '../ui/sound.ts';
import { AmountPicker, ChipPiles, ClientGame, TableCards, cardsHtml, deadline, fmt, h, short, type GameCtx } from './kit.ts';
import { fitDie, makeDie } from './sicbo.ts';

interface RoundState<B> {
  phase: 'betting' | 'running' | 'result';
  startIn: number | null;
  bets: { playerId: string; bet: B }[];
  history: unknown[];
  last: unknown;
}

/** 공유 라운드 게임 화면의 공통 부분: 상태줄, 카운트다운, 내 베팅, 취소/시작 버튼 */
abstract class RoundGame<B extends { amount: number }, S extends RoundState<B> = RoundState<B>> extends ClientGame {
  protected s: S | null = null;
  protected startAt: number | null = null;
  protected status!: HTMLElement;
  protected mine!: HTMLElement;
  protected clearBtn!: HTMLButtonElement;
  protected goBtn!: HTMLButtonElement;
  protected abstract goLabel: string;
  /** 연출이 끝나기 전에는 결과 상태를 미뤄 둔다 (스포일러 방지) */
  protected holding = false;
  private pending: { s: S; e: unknown } | null = null;

  protected frame(...content: HTMLElement[]) {
    this.status = h('div', 'status');
    this.mine = h('div', 'my-bets');
    this.clearBtn = h('button', 'ghost', '베팅 취소');
    this.clearBtn.onclick = () => this.send('clear');
    this.goBtn = h('button', 'primary big-btn');
    this.goBtn.onclick = () => this.go();
    const actions = h('div', 'actions');
    actions.append(this.clearBtn, this.goBtn);
    this.body.append(this.status, ...content, this.mine, actions);
  }
  protected go() {
    this.send('go');
  }

  handle(s: unknown, e: unknown) {
    const st = s as S | undefined;
    if (this.holding && st && st.phase !== 'running') {
      this.pending = { s: st, e };
      return;
    }
    if (st) {
      this.s = st;
      this.startAt = deadline(st.startIn);
    }
    this.onEvent(e);
    this.render();
  }
  /** 연출이 끝나면 부른다 */
  protected release() {
    this.holding = false;
    const p = this.pending;
    this.pending = null;
    if (p) this.handle(p.s, p.e);
  }
  protected onEvent(_e: unknown) {}

  protected myBets() {
    return (this.s?.bets ?? []).filter((b) => b.playerId === this.me);
  }
  protected myTotal() {
    return this.myBets().reduce((t, b) => t + b.bet.amount, 0);
  }
  protected bet(d: Record<string, unknown>, amount: number) {
    if (this.ctx.chips() < amount) return this.ctx.toast('칩이 부족해요', 'bad');
    this.send('bet', { ...d, amount });
    sfx.chip();
  }
  /** 칸 위에 다른 사람들 색 점 */
  protected othersDots(match: (b: B) => boolean) {
    const ids = [...new Set((this.s?.bets ?? []).filter((b) => b.playerId !== this.me && match(b.bet)).map((b) => b.playerId))];
    return ids.length ? `<span class="others">${ids.map((id) => `<i style="background:${this.ctx.player(id)?.color ?? '#999'}"></i>`).join('')}</span>` : '';
  }
  protected stake(match: (b: B) => boolean) {
    const v = this.myBets().filter((b) => match(b.bet)).reduce((t, b) => t + b.bet.amount, 0);
    return v ? `<span class="stake">${short(v)}</span>` : '';
  }

  protected renderCommon(idleText: string, runningText: string, resultText: string) {
    const s = this.s;
    if (!s) return;
    const betting = s.phase === 'betting';
    if (betting) {
      const left = this.startAt ? Math.max(0, Math.ceil((this.startAt - performance.now()) / 1000)) : null;
      this.status.innerHTML = left !== null ? `⏱ <b>${left}초</b> 뒤 시작 · 지금 베팅하세요` : idleText;
    } else this.status.innerHTML = s.phase === 'running' ? runningText : resultText;
    const mine = this.myBets();
    this.mine.textContent = mine.length ? `내 베팅 ${fmt(this.myTotal())}칩` : '';
    this.clearBtn.disabled = !betting || !mine.length;
    this.goBtn.disabled = !betting || !mine.length;
    this.goBtn.textContent = mine.length ? this.goLabel : '베팅하면 시작할 수 있어요';
  }

  private shownSec = -1;
  update(_dt: number) {
    if (this.open && this.s?.phase === 'betting' && this.startAt) {
      const sec = Math.ceil((this.startAt - performance.now()) / 1000);
      if (sec !== this.shownSec) {
        this.shownSec = sec;
        this.render();
      }
    }
  }
}

// ───────── 룰렛 ─────────

const pocketIndex = (n: number) => WHEEL_ORDER.indexOf(n);

export class RouletteGame extends RoundGame<RouletteBet> {
  readonly id = 'roulette' as const;
  readonly title = '룰렛';
  readonly sub = '유럽식 0~36';
  protected goLabel = '🎡 지금 돌리기';
  view = { dist: 1.05 };
  private amt = new AmountPicker('roulette', () => this.render(), 50);
  private hist!: HTMLElement;
  private wheel: THREE.Object3D | null;
  private ball: THREE.Mesh;
  private wheelAngle = 0;
  private spin: { t: number; T: number; theta0: number; S: number; a: number; B: number; n: number } | null = null;
  private landed: number | null = null;
  private chips3d: ChipPiles;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.wheel = ctx.table.getObjectByName('wheel') ?? null;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.016, 16, 12), new THREE.MeshStandardMaterial({ color: '#f4f4f4', roughness: 0.15, metalness: 0.1 }));
    this.ball.castShadow = true;
    this.ball.visible = false;
    (this.wheel?.parent ?? ctx.table).add(this.ball);
    this.chips3d = new ChipPiles(ctx.table);
  }

  protected build() {
    this.boardHolder = h('div', 'rl-area');
    this.hist = h('div', 'history');
    this.frame(this.hist, this.amt.el, this.boardHolder);
    this.renderBoard();
  }

  private cell(label: string, cls: string, type: RouletteBetType, value?: number, style = '') {
    const b = h('button', `rl ${cls}`);
    b.dataset.type = type;
    if (value !== undefined) b.dataset.value = String(value);
    if (style) b.setAttribute('style', style);
    b.innerHTML = `<span>${label}</span>`;
    b.onclick = () => this.bet(value === undefined ? { type } : { type, value }, this.amt.value);
    return b;
  }

  /** 세로 배치: 0 / 1~36 (3열) / 열 베팅, 오른쪽에 12개 묶음, 아래에 바깥 베팅 */
  private renderBoard() {
    const grid = h('div', 'rl-board');
    grid.appendChild(this.cell('0', 'green', 'straight', 0, 'grid-column: 1 / 4'));
    for (let n = 1; n <= 36; n++) grid.appendChild(this.cell(String(n), REDS.has(n) ? 'red' : 'black', 'straight', n));
    for (let c = 1; c <= 3; c++) grid.appendChild(this.cell('2:1', 'out', 'column', c));
    const dz = h('div', 'rl-side');
    for (let d = 1; d <= 3; d++) dz.appendChild(this.cell(['1-12', '13-24', '25-36'][d - 1], 'out', 'dozen', d));
    const outs = h('div', 'rl-outs');
    for (const [t, label] of [['low', '1-18'], ['even', '짝'], ['red', '◆'], ['black', '◆'], ['odd', '홀'], ['high', '19-36']] as const) {
      outs.appendChild(this.cell(label, `out ${t}`, t));
    }
    const holder = h('div', 'rl-holder');
    holder.append(grid, dz);
    this.boardHolder.append(holder, outs);
  }
  private boardHolder!: HTMLElement;

  protected onEvent(e: unknown) {
    const ev = e as { kind: string; number: number; ms: number; payouts?: Record<string, number> } | undefined;
    if (ev?.kind === 'spin') this.startSpin(ev.number, ev.ms / 1000);
    if (ev?.kind === 'settle') {
      const won = ev.payouts?.[this.me] ?? 0;
      const n = this.s?.last as number;
      if (won > 0) {
        this.ctx.toast(`🎡 ${n}! +${fmt(won)}칩`, 'big');
        sfx.win(won / Math.max(1, this.lastBet));
      } else if (this.lastBet > 0) {
        this.ctx.toast(`🎡 ${n} · 아쉬워요 -${fmt(this.lastBet)}`, 'bad');
        sfx.lose();
      }
      this.lastBet = 0;
    }
  }
  private lastBet = 0;

  private startSpin(n: number, T: number) {
    this.lastBet = this.myTotal();
    this.landed = null;
    const a = (2 * Math.PI * (pocketIndex(n) + 0.5)) / 37;
    this.spin = { t: 0, T, theta0: this.wheelAngle, S: Math.PI * 2 * (3 + Math.random()), a, B: Math.PI * 2 * (9 + Math.random() * 2), n };
    this.holding = true;
    sfx.spin(T * 0.8);
  }

  update(dt: number) {
    super.update(dt);
    const idle = 0.35;
    if (this.spin) {
      const sp = this.spin;
      sp.t += dt;
      const u = Math.min(1, sp.t / sp.T);
      this.wheelAngle = sp.theta0 + idle * sp.t + sp.S * (1 - (1 - u) * (1 - u));
      const endWheel = sp.theta0 + idle * sp.T + sp.S;
      const psiEnd = sp.a + endWheel;
      // 공은 반대 방향으로 돌다가 점점 느려져 안쪽으로 떨어진다
      const psi = psiEnd + sp.B * (1 - u) * (1 - u);
      const r = u < 0.68 ? 0.47 : u < 0.92 ? 0.47 - ((u - 0.68) / 0.24) * 0.13 : 0.34;
      const bounce = u > 0.68 && u < 0.95 ? Math.abs(Math.sin(u * 60)) * 0.025 * (1 - u) * 4 : 0;
      this.placeBall(psi, r, (u < 0.68 ? 0.07 : 0.035) + bounce);
      const wp = this.wheel ? this.wheel.getWorldPosition(new THREE.Vector3()) : null;
      if (wp) this.ctx.setFocus(wp);
      if (u >= 1) {
        this.landed = sp.a;
        this.spin = null;
        sfx.tick();
        setTimeout(() => {
          this.ctx.setFocus(null);
          this.release();
        }, 900);
      }
    } else {
      this.wheelAngle += idle * dt;
      if (this.landed !== null) this.placeBall(this.landed + this.wheelAngle, 0.34, 0.035);
    }
    if (this.wheel) this.wheel.rotation.y = this.wheelAngle;
  }

  private placeBall(angle: number, r: number, y: number) {
    if (!this.wheel) return;
    this.ball.visible = true;
    const c = this.wheel.position;
    this.ball.position.set(c.x + Math.cos(angle) * r, c.y + y, c.z - Math.sin(angle) * r);
  }

  protected render() {
    if (!this.boardHolder || !this.s) return;
    const s = this.s;
    const last = s.phase === 'result' ? (s.last as number) : null;
    const betting = s.phase === 'betting';
    for (const el of this.boardHolder.querySelectorAll<HTMLButtonElement>('.rl')) {
      const type = el.dataset.type as RouletteBetType;
      const value = el.dataset.value ? Number(el.dataset.value) : undefined;
      const match = (b: RouletteBet) => b.type === type && b.value === value;
      el.querySelector('.stake')?.remove();
      el.querySelector('.others')?.remove();
      el.insertAdjacentHTML('beforeend', this.stake(match) + this.othersDots(match));
      el.classList.toggle('win', last !== null && rouletteWins({ type, value }, last));
      el.disabled = !betting;
    }
    this.hist.innerHTML = (s.history as number[]).map((n) => `<span class="h rlh ${n === 0 ? 'g' : REDS.has(n) ? 'r' : 'b'}">${n}</span>`).join('');
    this.renderCommon('칩을 골라 칸에 거세요 · 0~36', '🎡 돌아가는 중…', last !== null ? `결과: <b class="rlh ${last === 0 ? 'g' : REDS.has(last) ? 'r' : 'b'}">${last}</b>` : '');
    const mine = this.myBets();
    if (mine.length) this.mine.textContent = `내 베팅 ${fmt(this.myTotal())}칩 · ${mine.map((b) => `${rouletteLabel(b.bet)} ${short(b.bet.amount)}`).join(', ')}`;
    // 테이블 위 칩: 베팅한 사람 수만큼 펠트 위에 쌓인다
    const piles: Record<string, [number, number, number]> = {};
    const byPlayer = new Map<string, number>();
    for (const b of s.bets) byPlayer.set(b.playerId, (byPlayer.get(b.playerId) ?? 0) + b.bet.amount);
    [...byPlayer.entries()].forEach(([pid, amt], i) => (piles[pid] = [0.15 + (i % 4) * 0.22, 0.25 + Math.floor(i / 4) * 0.2, amt]));
    this.chips3d.set(piles);
  }
}

// ───────── 바카라 ─────────

interface BacState extends RoundState<{ side: BaccaratSide; amount: number }> {}
interface BacResult { winner: BaccaratSide; player: Card[]; banker: Card[] }

export class BaccaratGame extends RoundGame<{ side: BaccaratSide; amount: number }, BacState> {
  readonly id = 'baccarat' as const;
  readonly title = '바카라';
  readonly sub = '플레이어 vs 뱅커';
  protected goLabel = '🂠 지금 딜';
  private amt = new AmountPicker('baccarat', () => this.render(), 100);
  private boxes!: HTMLElement;
  private bets!: HTMLElement;
  private road!: HTMLElement;
  private cards3d: TableCards;
  private showing: { player: Card[]; banker: Card[]; shown: number } | null = null;
  private lastBet = 0;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.cards3d = new TableCards(ctx.table, 2.0);
  }

  protected build() {
    this.boxes = h('div', 'bac-boxes');
    this.bets = h('div', 'bet-grid cols-3');
    for (const [side, label, cls] of [['player', '플레이어', 'pl'], ['tie', '타이', 'tie'], ['banker', '뱅커', 'bk']] as const) {
      const b = h('button', `bet bac ${cls}`);
      b.dataset.side = side;
      b.onclick = () => this.bet({ side }, this.amt.value);
      b.innerHTML = `<span class="name">${label}</span><span class="odds">${side === 'banker' ? '0.95:1' : `${BACCARAT_PAY[side]}:1`}</span>`;
      this.bets.appendChild(b);
    }
    this.road = h('div', 'bead-road');
    this.frame(this.boxes, this.road, this.amt.el, this.bets);
  }

  protected onEvent(e: unknown) {
    const ev = e as ({ kind: 'deal' } & BacResult) | { kind: 'settle'; payouts: Record<string, number> } | undefined;
    if (ev?.kind === 'deal') {
      this.lastBet = this.myTotal();
      this.holding = true;
      this.showing = { player: ev.player, banker: ev.banker, shown: 0 };
      // 플레이어1, 뱅커1, 플레이어2, 뱅커2, (플레이어3), (뱅커3) 순서로 한 장씩
      const order = this.dealOrder(ev.player.length, ev.banker.length);
      order.forEach((_, i) => setTimeout(() => {
        if (!this.showing) return;
        this.showing.shown = i + 1;
        sfx.card();
        this.paintCards();
        this.render();
      }, 400 + i * 900));
      setTimeout(() => this.release(), 400 + order.length * 900);
    }
    if (ev?.kind === 'settle') {
      const won = ev.payouts[this.me] ?? 0;
      const r = this.s?.last as BacResult;
      const name = { player: '플레이어', banker: '뱅커', tie: '타이' }[r.winner];
      if (won > this.lastBet) {
        this.ctx.toast(`🂡 ${name} 승! +${fmt(won)}칩`, 'big');
        sfx.win(won / Math.max(1, this.lastBet));
      } else if (this.lastBet > 0 && won < this.lastBet) {
        this.ctx.toast(`${name} 승 · 아쉬워요`, 'bad');
        sfx.lose();
      }
      this.lastBet = 0;
    }
  }

  private dealOrder(p: number, b: number) {
    const o: ['p' | 'b', number][] = [['p', 0], ['b', 0], ['p', 1], ['b', 1]];
    if (p > 2) o.push(['p', 2]);
    if (b > 2) o.push(['b', 2]);
    return o;
  }
  private visible(): { p: Card[]; b: Card[] } {
    const sh = this.showing;
    if (!sh) {
      const r = this.s?.phase === 'result' ? (this.s.last as BacResult) : null;
      return { p: r?.player ?? [], b: r?.banker ?? [] };
    }
    const o = this.dealOrder(sh.player.length, sh.banker.length).slice(0, sh.shown);
    return { p: o.filter(([s]) => s === 'p').map(([, i]) => sh.player[i]), b: o.filter(([s]) => s === 'b').map(([, i]) => sh.banker[i]) };
  }
  private paintCards() {
    const v = this.visible();
    this.cards3d.set({ p: { cards: v.p, x: -0.5, z: 0.05 }, b: { cards: v.b, x: 0.25, z: 0.05 } });
  }

  update(dt: number) {
    super.update(dt);
    this.cards3d.update(dt);
  }

  protected render() {
    if (!this.boxes || !this.s) return;
    const s = this.s;
    if (s.phase === 'betting') {
      this.showing = null;
      if (!s.bets.length) this.cards3d.clear();
    }
    const v = this.visible();
    const r = s.phase === 'result' ? (s.last as BacResult) : null;
    this.boxes.innerHTML = `
      <div class="bac-box pl ${r?.winner === 'player' ? 'win' : ''}"><h5>플레이어</h5>${cardsHtml(v.p)}<b>${v.p.length ? baccaratTotal(v.p) : '-'}</b></div>
      <div class="bac-box bk ${r?.winner === 'banker' ? 'win' : ''}"><h5>뱅커</h5>${cardsHtml(v.b)}<b>${v.b.length ? baccaratTotal(v.b) : '-'}</b></div>`;
    for (const el of this.bets.querySelectorAll<HTMLButtonElement>('.bac')) {
      const side = el.dataset.side as BaccaratSide;
      el.querySelector('.stake')?.remove();
      el.querySelector('.others')?.remove();
      el.insertAdjacentHTML('beforeend', this.stake((b) => b.side === side) + this.othersDots((b) => b.side === side));
      el.classList.toggle('win', r?.winner === side);
      el.disabled = s.phase !== 'betting';
    }
    this.road.innerHTML = (s.history as BacResult[]).slice().reverse().map((x) => `<i class="${x.winner}">${{ player: 'P', banker: 'B', tie: 'T' }[x.winner]}</i>`).join('');
    const name = r ? { player: '플레이어', banker: '뱅커', tie: '타이' }[r.winner] : '';
    this.renderCommon('플레이어·뱅커·타이 중 골라 거세요', '🂠 카드를 돌리는 중…', r ? `<b>${name}</b> 승 (${baccaratTotal(r.player)} : ${baccaratTotal(r.banker)})` : '');
    if (s.phase !== 'running' && !this.showing) this.paintCards();
  }
}

// ───────── 크랩스 ─────────

interface CrapsState extends RoundState<{ type: CrapsBetType; amount: number }> { point: number | null }
const POWER_PERIOD = 1.4;

export class CrapsGame extends RoundGame<{ type: CrapsBetType; amount: number }, CrapsState> {
  readonly id = 'craps' as const;
  readonly title = '크랩스';
  readonly sub = '주사위 2개';
  protected goLabel = '꾹 눌러서 던지기';
  view = { side: [-1, 0] as [number, number] };
  private amt = new AmountPicker('craps', () => this.render(), 50);
  private grid!: HTMLElement;
  private pointEl!: HTMLElement;
  private hist!: HTMLElement;
  private tray: THREE.Object3D | null;
  private dice: THREE.Object3D[] = [];
  private playback: { frames: DiceFrame[]; hz: number; t: number; dice: number[] } | null = null;
  private charge: number | null = null;
  private lastY: number[] = [];
  private focusHold = 0;
  private lastBet = 0;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.tray = ctx.table.getObjectByName('tray') ?? null;
    if (this.tray) {
      const model = ctx.models.get('die');
      for (let i = 0; i < 2; i++) {
        const d = model ? fitDie(model.clone()) : makeDie();
        d.position.set(-0.05 + i * 0.12, DIE_SIZE / 2, 0);
        d.rotation.y = i * 0.7;
        d.traverse((o) => ((o as THREE.Mesh).castShadow = true));
        this.tray.add(d);
        this.dice.push(d);
      }
    }
  }

  protected build() {
    this.pointEl = h('div', 'craps-point');
    this.hist = h('div', 'history');
    this.grid = h('div', 'bet-grid');
    for (const t of ['pass', 'dontpass', 'field', 'any7', 'anycraps'] as CrapsBetType[]) {
      const b = h('button', 'bet');
      b.dataset.type = t;
      if (t === 'field') b.style.gridColumn = '1 / -1';
      b.innerHTML = `<span class="name">${CRAPS_LABEL[t]}</span><span class="odds">${CRAPS_ODDS[t]}</span>`;
      b.onclick = () => this.bet({ type: t }, this.amt.value);
      this.grid.appendChild(b);
    }
    this.frame(this.pointEl, this.hist, this.amt.el, this.grid);
    this.goBtn.classList.add('throw');
    this.goBtn.innerHTML = '<span class="label"></span><span class="gauge"><span class="fill"></span></span>';
    this.goBtn.onclick = null;
    this.goBtn.addEventListener('pointerdown', (e) => {
      if (this.goBtn.disabled) return;
      this.goBtn.setPointerCapture(e.pointerId);
      this.charge = performance.now();
      sfx.shake();
    });
    const release = () => {
      if (this.charge === null) return;
      const power = this.power();
      this.charge = null;
      this.send('go', { power, aim: (Math.random() - 0.5) * 0.4 });
    };
    this.goBtn.addEventListener('pointerup', release);
    this.goBtn.addEventListener('pointercancel', () => (this.charge = null));
  }
  private power() {
    if (this.charge === null) return 0;
    const t = ((performance.now() - this.charge) / 1000 / POWER_PERIOD) % 1;
    return t < 0.5 ? t * 2 : 2 - t * 2;
  }

  protected onEvent(e: unknown) {
    const ev = e as { kind: string; frames: DiceFrame[]; hz: number; dice: number[]; payouts?: Record<string, number> } | undefined;
    if (ev?.kind === 'roll') {
      this.lastBet = this.myTotal();
      this.playback = { frames: ev.frames, hz: ev.hz, t: 0, dice: ev.dice };
      this.lastY = [];
      this.holding = true;
      sfx.shake();
    }
    if (ev?.kind === 'settle') {
      const won = ev.payouts?.[this.me] ?? 0;
      const r = this.s?.last as { dice: number[]; total: number };
      if (won > 0) {
        this.ctx.toast(`🎲 ${r.dice.join(' + ')} = ${r.total}  +${fmt(won)}칩`, 'big');
        sfx.win(2);
      } else if (this.lastBet > 0 && this.myTotal() < this.lastBet) sfx.lose();
    }
  }

  update(dt: number) {
    super.update(dt);
    const p = this.playback;
    if (p && this.dice.length) {
      p.t += dt;
      const f = p.t * p.hz;
      const i = Math.min(Math.floor(f), p.frames.length - 1);
      const j = Math.min(i + 1, p.frames.length - 1);
      const a = f - i;
      const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
      this.dice.forEach((die, k) => {
        const A = p.frames[i][k], B = p.frames[j][k];
        die.position.set(A[0] + (B[0] - A[0]) * a, A[1] + (B[1] - A[1]) * a, A[2] + (B[2] - A[2]) * a);
        qa.set(A[3], A[4], A[5], A[6]);
        qb.set(B[3], B[4], B[5], B[6]);
        die.quaternion.slerpQuaternions(qa, qb, a);
        const vy = (B[1] - A[1]) * p.hz;
        const prev = this.lastY[k] ?? vy;
        if (prev < -0.15 && vy >= 0) sfx.dice(Math.min(1, -prev / 2));
        this.lastY[k] = vy;
      });
      const c = new THREE.Vector3();
      for (const d of this.dice) c.add(d.getWorldPosition(new THREE.Vector3()));
      this.ctx.setFocus(c.divideScalar(this.dice.length));
      if (f >= p.frames.length - 1) {
        this.playback = null;
        this.focusHold = 1.5;
        this.release();
      }
    } else if (this.focusHold > 0) {
      this.focusHold -= dt;
      if (this.focusHold <= 0) this.ctx.setFocus(null);
    }
    if (this.charge !== null) (this.goBtn.querySelector('.fill') as HTMLElement).style.width = `${this.power() * 100}%`;
  }

  protected render() {
    if (!this.grid || !this.s) return;
    const s = this.s;
    const r = s.phase === 'result' ? (s.last as { dice: number[]; total: number }) : null;
    this.pointEl.innerHTML = s.point
      ? `<span class="puck on">ON</span> 포인트 <b>${s.point}</b> · ${s.point}이 7보다 먼저 나오면 패스 승`
      : '<span class="puck">OFF</span> 컴아웃 굴림 · 7·11이면 패스 승';
    this.hist.innerHTML = (s.history as { dice: number[]; total: number }[]).map((x) => `<span class="h ${x.total === 7 ? 'triple' : ''}">${x.dice.join('')}=${x.total}</span>`).join('');
    for (const el of this.grid.querySelectorAll<HTMLButtonElement>('.bet')) {
      const t = el.dataset.type as CrapsBetType;
      el.querySelector('.stake')?.remove();
      el.querySelector('.others')?.remove();
      el.insertAdjacentHTML('beforeend', this.stake((b) => b.type === t) + this.othersDots((b) => b.type === t));
      const locked = (t === 'pass' || t === 'dontpass') && s.point !== null;
      el.disabled = s.phase !== 'betting' || locked;
    }
    this.renderCommon('베팅하고 직접 던져 보세요 (30초 뒤 딜러가 던짐)', '🎲 굴러가는 중…', r ? `🎲 ${r.dice.join(' + ')} = <b>${r.total}</b>` : '');
    const label = this.goBtn.querySelector('.label');
    if (label) label.textContent = this.myBets().length ? '꾹 눌러서 던지기' : '베팅하면 던질 수 있어요';
  }
}

// ───────── 크래시 ─────────

interface CrashBet { amount: number; auto: number | null; cashed: number | null }
interface CrashState extends RoundState<CrashBet> { elapsed: number | null; rate: number }

export class CrashGame extends RoundGame<CrashBet, CrashState> {
  readonly id = 'crash' as const;
  readonly title = '크래시';
  readonly sub = '터지기 전에 내려라';
  protected goLabel = '🚀 지금 출발';
  view = { dist: 1.7, lift: 1.3 };
  private amt = new AmountPicker('crash', () => this.render(), 50);
  private canvas!: HTMLCanvasElement;
  private autoInput!: HTMLInputElement;
  private list!: HTMLElement;
  private hist!: HTMLElement;
  private cashBtn!: HTMLButtonElement;
  private runStart: number | null = null; // performance.now 기준 출발 시각
  private crashed: number | null = null;
  private screenTex: THREE.CanvasTexture | null = null;
  private screenCanvas = document.createElement('canvas');
  private screenTimer = 0;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.screenCanvas.width = 1024;
    this.screenCanvas.height = 460;
    const screen = ctx.table.getObjectByName('crashScreen') as THREE.Mesh | undefined;
    if (screen) {
      this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
      this.screenTex.colorSpace = THREE.SRGBColorSpace;
      screen.material = new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false });
    }
  }

  protected build() {
    this.canvas = h('canvas', 'crash-canvas');
    this.canvas.width = 720;
    this.canvas.height = 380;
    this.hist = h('div', 'history');
    this.autoInput = h('input', 'auto-input');
    this.autoInput.type = 'number';
    this.autoInput.step = '0.1';
    this.autoInput.min = '1.01';
    this.autoInput.placeholder = '자동 캐시아웃 (예: 2.0)';
    this.autoInput.value = localStorage.getItem('crash-auto') ?? '';
    this.autoInput.onchange = () => localStorage.setItem('crash-auto', this.autoInput.value);
    const betBtn = h('button', '', '베팅하기');
    betBtn.onclick = () => {
      const auto = this.autoInput.value ? Number(this.autoInput.value) : null;
      this.bet({ auto }, this.amt.value);
    };
    this.cashBtn = h('button', 'primary big-btn cash', '💰 캐시아웃');
    this.cashBtn.onclick = () => this.send('cashout');
    this.list = h('div', 'crash-list');
    const row = h('div', 'row');
    row.append(this.autoInput, betBtn);
    this.frame(this.canvas, this.hist, this.amt.el, row, this.cashBtn, this.list);
    this.betBtn = betBtn;
    addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Space' && (e.target as HTMLElement).tagName !== 'INPUT' && this.s?.phase === 'running') {
        e.preventDefault();
        this.send('cashout');
      }
    });
  }
  private betBtn!: HTMLButtonElement;

  handle(s: unknown, e: unknown) {
    const st = s as CrashState | undefined;
    if (st) {
      if (st.phase === 'running' && st.elapsed !== null) this.runStart = performance.now() - st.elapsed;
      if (st.phase === 'betting') {
        this.crashed = null;
        this.runStart = null;
      }
    }
    const ev = e as { kind: string; at?: number; playerId?: string } | undefined;
    if (ev?.kind === 'launch') {
      this.runStart = performance.now() + 1000;
      this.crashed = null;
      sfx.pop();
    }
    if (ev?.kind === 'crash') {
      this.crashed = ev.at!;
      sfx.boom();
      const mine = this.s?.bets.find((b) => b.playerId === this.me);
      if (mine && !mine.bet.cashed) this.ctx.toast(`💥 ${ev.at}×에서 터졌어요 -${fmt(mine.bet.amount)}`, 'bad');
    }
    if (ev?.kind === 'cashout') {
      if (ev.playerId === this.me) {
        const mine = st?.bets.find((b) => b.playerId === this.me);
        sfx.win(ev.at!);
        if (mine) this.ctx.toast(`💰 ${ev.at}× 캐시아웃! +${fmt(Math.floor(mine.bet.amount * ev.at!))}칩`, 'big');
      } else sfx.coin();
    }
    super.handle(s, undefined);
  }

  private mult(): number {
    if (this.crashed) return this.crashed;
    if (this.runStart === null) return 1;
    return crashMultiplier(performance.now() - this.runStart);
  }

  update(dt: number) {
    super.update(dt);
    if (this.s?.phase === 'running' || this.crashed) {
      if (this.open) {
        this.draw(this.canvas);
        this.renderCash();
      }
    }
    // 3D 화면은 초당 20번만 그린다
    this.screenTimer += dt;
    if (this.screenTex && this.screenTimer > 0.05) {
      this.screenTimer = 0;
      this.draw(this.screenCanvas);
      this.screenTex.needsUpdate = true;
    }
  }

  private draw(cv: HTMLCanvasElement) {
    const g = cv.getContext('2d')!;
    const W = cv.width, H = cv.height;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#0d0820');
    bg.addColorStop(1, '#1a0b2e');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    const m = this.mult();
    const running = this.s?.phase === 'running' && this.runStart !== null;
    const elapsed = running || this.crashed ? Math.max(0, (this.crashed ? Math.log(this.crashed) / (this.s?.rate ?? 7e-5) : performance.now() - this.runStart!)) : 0;
    const tMax = Math.max(8000, elapsed * 1.15);
    const mMax = Math.max(2, m * 1.2);
    const px = (t: number) => 40 + (t / tMax) * (W - 70);
    const py = (v: number) => H - 30 - ((v - 1) / (mMax - 1)) * (H - 70);
    // 눈금
    g.strokeStyle = 'rgba(255,255,255,.08)';
    g.fillStyle = 'rgba(255,255,255,.35)';
    g.font = `${Math.round(H / 22)}px system-ui`;
    for (let k = 1; k <= 4; k++) {
      const v = 1 + ((mMax - 1) * k) / 4;
      g.beginPath();
      g.moveTo(40, py(v));
      g.lineTo(W, py(v));
      g.stroke();
      g.fillText(`${v.toFixed(1)}×`, 4, py(v) - 4);
    }
    if (elapsed > 0) {
      g.beginPath();
      g.moveTo(px(0), py(1));
      const steps = 80;
      for (let i = 1; i <= steps; i++) {
        const t = (elapsed * i) / steps;
        g.lineTo(px(t), py(Math.exp((this.s?.rate ?? 7e-5) * t)));
      }
      const col = this.crashed ? '#ff4d5e' : '#4cffb0';
      g.strokeStyle = col;
      g.lineWidth = H / 70;
      g.shadowColor = col;
      g.shadowBlur = 18;
      g.stroke();
      g.lineTo(px(elapsed), H - 30);
      g.lineTo(px(0), H - 30);
      g.shadowBlur = 0;
      g.fillStyle = this.crashed ? 'rgba(255,77,94,.12)' : 'rgba(76,255,176,.12)';
      g.fill();
      // 로켓
      const rx = px(elapsed), ry = py(m);
      g.font = `${Math.round(H / 9)}px serif`;
      g.textAlign = 'center';
      g.fillText(this.crashed ? '💥' : '🚀', rx, ry + H / 30);
      g.textAlign = 'left';
    }
    g.textAlign = 'center';
    g.font = `900 ${Math.round(H / 4.2)}px system-ui`;
    g.fillStyle = this.crashed ? '#ff4d5e' : running ? '#ffffff' : '#ffd36b';
    g.shadowColor = g.fillStyle;
    g.shadowBlur = 24;
    const label = this.crashed ? `${this.crashed.toFixed(2)}×` : running ? `${m.toFixed(2)}×` : this.startAt ? `${Math.max(0, Math.ceil((this.startAt - performance.now()) / 1000))}` : 'BET';
    g.fillText(label, W / 2, H / 2 + H / 12);
    g.shadowBlur = 0;
    g.font = `700 ${Math.round(H / 16)}px system-ui`;
    g.fillStyle = 'rgba(255,255,255,.7)';
    if (this.crashed) g.fillText('터졌어요!', W / 2, H / 2 + H / 5);
    else if (!running) g.fillText(this.startAt ? '초 뒤 출발 · 베팅하세요' : '베팅하면 카운트다운 시작', W / 2, H / 2 + H / 5);
    g.textAlign = 'left';
  }

  private renderCash() {
    const mine = this.s?.bets.find((b) => b.playerId === this.me);
    const running = this.s?.phase === 'running' && !this.crashed && this.runStart !== null && performance.now() >= this.runStart;
    this.cashBtn.disabled = !mine || !!mine.bet.cashed || !running;
    this.cashBtn.textContent = mine?.bet.cashed ? `✅ ${mine.bet.cashed}× 캐시아웃함` : mine && running ? `💰 캐시아웃 ${fmt(mine.bet.amount * this.mult())}` : '💰 캐시아웃 (Space)';
  }

  protected render() {
    if (!this.canvas || !this.s) return;
    const s = this.s;
    this.draw(this.canvas);
    this.renderCash();
    this.betBtn.disabled = s.phase !== 'betting';
    this.hist.innerHTML = (s.history as number[]).map((m) => `<span class="h ${m >= 10 ? 'triple' : m >= 2 ? 'big' : 'low'}">${m.toFixed(2)}×</span>`).join('');
    this.list.innerHTML = s.bets.map((b) => {
      const p = this.ctx.player(b.playerId);
      return `<div class="cl ${b.bet.cashed ? 'ok' : ''}"><i style="background:${p?.color ?? '#999'}"></i>${p?.nickname ?? '?'}<span>${fmt(b.bet.amount)}</span><b>${b.bet.cashed ? `${b.bet.cashed}×` : b.bet.auto ? `자동 ${b.bet.auto}×` : ''}</b></div>`;
    }).join('');
    this.renderCommon('베팅하면 10초 카운트다운', '🚀 날아가는 중! 터지기 전에 캐시아웃', this.crashed ? `💥 ${this.crashed.toFixed(2)}×에서 터짐` : '');
    this.goBtn.disabled = this.goBtn.disabled || s.phase !== 'betting';
  }
}

// ───────── 경마 ─────────

interface HorseState extends RoundState<{ horse: number; amount: number }> { odds: number[]; race: number }

/** 트랙 위치(0~RACE_LENGTH) → 테이블 로컬 좌표. 앞 직선에서 출발해 한 바퀴 */
function trackPoint(d: number, lane: number): { x: number; z: number } {
  const a = 2.55; // 직선 절반 길이
  const R = 0.4 + lane * 0.085;
  const straight = 2 * a;
  const curve = Math.PI * R;
  const total = 2 * straight + 2 * curve;
  // 출발: 앞 직선 오른쪽 끝에서 왼쪽으로
  let s = (d / RACE_LENGTH) * total * 0.98;
  if (s < straight) return { x: a - s, z: R };
  s -= straight;
  if (s < curve) {
    const t = s / R;
    return { x: -a - Math.sin(t) * R, z: Math.cos(t) * R };
  }
  s -= curve;
  if (s < straight) return { x: -a + s, z: -R };
  s -= straight;
  const t = Math.min(s / R, Math.PI);
  return { x: a + Math.sin(t) * R, z: -Math.cos(t) * R };
}

export class HorseGame extends RoundGame<{ horse: number; amount: number }, HorseState> {
  readonly id = 'horse' as const;
  readonly title = '경마';
  readonly sub = '6마리 · 1등 맞히기';
  protected goLabel = '🏁 지금 출발';
  view = { dist: 1.9, lift: 0.1 };
  private amt = new AmountPicker('horse', () => this.render(), 50);
  private rows!: HTMLElement;
  private horses: THREE.Group[] = [];
  private race: { frames: number[][]; hz: number; t: number; winner: number } | null = null;
  private pos: number[] = HORSES.map(() => 0);
  private lastBet = 0;
  private boardTex: THREE.CanvasTexture | null = null;
  private boardCanvas = document.createElement('canvas');

  constructor(ctx: GameCtx) {
    super(ctx);
    HORSES.forEach((hd, i) => {
      const g = makeHorse(hd.color);
      g.position.y = 0.965;
      g.userData.dynamic = true;
      ctx.table.add(g);
      this.horses.push(g);
    });
    this.boardCanvas.width = 1024;
    this.boardCanvas.height = 480;
    const board = ctx.table.getObjectByName('horseBoard') as THREE.Mesh | undefined;
    if (board) {
      this.boardTex = new THREE.CanvasTexture(this.boardCanvas);
      this.boardTex.colorSpace = THREE.SRGBColorSpace;
      board.material = new THREE.MeshBasicMaterial({ map: this.boardTex, toneMapped: false });
    }
  }

  protected build() {
    this.rows = h('div', 'horse-rows');
    this.frame(this.rows, this.amt.el);
  }

  protected onEvent(e: unknown) {
    const ev = e as { kind: string; frames: number[][]; hz: number; winner: number; payouts?: Record<string, number> } | undefined;
    if (ev?.kind === 'race') {
      this.lastBet = this.myTotal();
      this.race = { frames: ev.frames, hz: ev.hz, t: 0, winner: ev.winner };
      this.holding = true;
      sfx.pop();
    }
    if (ev?.kind === 'settle') {
      const won = ev.payouts?.[this.me] ?? 0;
      const r = this.s?.last as { winner: number; odds: number };
      if (won > 0) {
        this.ctx.toast(`🏇 ${HORSES[r.winner].name} 우승! +${fmt(won)}칩`, 'big');
        sfx.win(r.odds);
      } else if (this.lastBet > 0) {
        this.ctx.toast(`🏇 ${HORSES[r.winner].name} 우승 · 아쉬워요`, 'bad');
        sfx.lose();
      }
      this.lastBet = 0;
    }
  }

  update(dt: number) {
    super.update(dt);
    const r = this.race;
    if (r) {
      r.t += dt;
      const f = r.t * r.hz;
      const i = Math.min(Math.floor(f), r.frames.length - 1);
      const j = Math.min(i + 1, r.frames.length - 1);
      const a = f - i;
      this.pos = r.frames[i].map((p, k) => p + (r.frames[j][k] - p) * a);
      // 카메라: 선두를 따라간다
      const lead = this.pos.indexOf(Math.max(...this.pos));
      this.ctx.setFocus(this.horses[lead].getWorldPosition(new THREE.Vector3()));
      if (f >= r.frames.length - 1) {
        this.race = null;
        setTimeout(() => this.ctx.setFocus(null), 1200);
        this.release();
      }
      if (this.open) this.renderRows();
    }
    const t = performance.now() / 1000;
    this.horses.forEach((g, k) => {
      const d = Math.min(this.pos[k], RACE_LENGTH * 1.02);
      const p = trackPoint(d, k);
      const q = trackPoint(d + 0.4, k);
      const running = !!r;
      g.position.x = p.x;
      g.position.z = p.z;
      // 몸통이 +x를 보므로, 진행 방향 (dx, dz) 에 맞춰 돌린다
      g.rotation.y = Math.atan2(-(q.z - p.z), q.x - p.x);
      // 달리는 모션: 몸이 위아래로, 다리가 앞뒤로
      const gallop = running ? Math.sin(t * 16 + k) : 0;
      const parts = g.userData as { body: THREE.Object3D; legs: THREE.Object3D[] };
      parts.body.position.y = Math.abs(gallop) * 0.02;
      parts.legs.forEach((leg, n) => (leg.rotation.z = running ? Math.sin(t * 16 + k + n * 1.6) * 0.7 : 0));
    });
    if (this.boardTex && Math.floor(t * 10) !== Math.floor((t - dt) * 10)) this.drawBoard();
  }

  private drawBoard() {
    const g = this.boardCanvas.getContext('2d')!;
    const W = 1024, H = 480;
    g.fillStyle = '#07140c';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffd36b';
    g.font = '900 54px system-ui';
    g.fillText(`🏇 ${this.s?.race ?? 1}경주`, 30, 66);
    g.font = '700 30px system-ui';
    g.fillStyle = '#9fe0b0';
    const left = this.startAt ? Math.max(0, Math.ceil((this.startAt - performance.now()) / 1000)) : null;
    g.fillText(this.race ? '경주 중!' : this.s?.phase === 'result' ? '결과' : left !== null ? `${left}초 뒤 출발` : '베팅 받는 중', 640, 60);
    const order = HORSES.map((_, i) => i).sort((a, b) => this.pos[b] - this.pos[a]);
    HORSES.forEach((hd, i) => {
      const y = 110 + i * 60;
      g.fillStyle = hd.color;
      g.fillRect(30, y, 40, 40);
      g.fillStyle = '#fff';
      g.font = '700 34px system-ui';
      g.fillText(`${i + 1}. ${hd.name}`, 90, y + 32);
      g.fillStyle = '#ffd36b';
      g.fillText(`${this.s?.odds[i] ?? '-'}배`, 420, y + 32);
      // 진행 막대
      g.fillStyle = 'rgba(255,255,255,.1)';
      g.fillRect(560, y + 8, 420, 24);
      g.fillStyle = hd.color;
      g.fillRect(560, y + 8, 420 * Math.min(1, this.pos[i] / RACE_LENGTH), 24);
      if (this.race || this.s?.phase === 'result') {
        g.fillStyle = '#fff';
        g.fillText(`${order.indexOf(i) + 1}위`, 990 - 70, y + 32);
      }
    });
    this.boardTex!.needsUpdate = true;
  }

  private rowEls: HTMLButtonElement[] = [];
  private renderRows() {
    const s = this.s!;
    const order = HORSES.map((_, i) => i).sort((a, b) => this.pos[b] - this.pos[a]);
    const result = s.phase === 'result' ? (s.last as { winner: number }) : null;
    if (!this.rowEls.length) {
      HORSES.forEach((_, i) => {
        const b = h('button', 'horse-row');
        b.onclick = () => this.bet({ horse: i }, this.amt.value);
        this.rows.appendChild(b);
        this.rowEls.push(b);
      });
    }
    HORSES.forEach((hd, i) => {
      const b = this.rowEls[i];
      const pct = Math.min(100, (this.pos[i] / RACE_LENGTH) * 100);
      b.className = `horse-row ${result?.winner === i ? 'win' : ''}`;
      b.innerHTML = `<i class="silk" style="background:${hd.color}">${i + 1}</i><span class="nm">${hd.name}</span>
        <span class="bar"><span style="width:${pct}%;background:${hd.color}"></span></span>
        <b class="od">${s.odds[i]}배</b>${this.race || result ? `<span class="rk">${order.indexOf(i) + 1}위</span>` : ''}
        ${this.stake((x) => x.horse === i)}${this.othersDots((x) => x.horse === i)}`;
      b.disabled = s.phase !== 'betting';
    });
  }

  protected render() {
    if (!this.rows || !this.s) return;
    const s = this.s;
    if (s.phase === 'betting' && !this.race) this.pos = HORSES.map(() => 0);
    this.renderRows();
    const r = s.phase === 'result' ? (s.last as { winner: number; odds: number }) : null;
    this.renderCommon(`${s.race}경주 · 말을 눌러 베팅하세요`, '🏇 경주 중!', r ? `🏆 ${HORSES[r.winner].name} 우승 (${r.odds}배)` : '');
  }
}

/** 작은 피규어 말: [몸통, 머리, 갈기, 기수, 다리×4] */
function makeHorse(color: string): THREE.Group {
  const g = new THREE.Group();
  const coat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.1 });
  const dark = new THREE.MeshStandardMaterial({ color: '#1a1410', roughness: 0.6 });
  const silk = new THREE.MeshStandardMaterial({ color: '#f4efe4', roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.09, 4, 10), coat);
  body.rotation.z = Math.PI / 2;
  body.position.y = 0.075;
  const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.045, 4, 8), coat);
  head.position.set(0.075, 0.115, 0);
  head.rotation.z = -0.9;
  const mane = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.01), dark);
  mane.position.set(0.055, 0.12, 0);
  mane.rotation.z = -0.7;
  const rider = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.03, 4, 8), silk);
  rider.position.set(-0.005, 0.135, 0);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), coat);
  cap.position.set(0, 0.168, 0);
  // 몸 전체가 위아래로 들썩이는 관절 하나 + 다리 관절 넷 → 한 번에 그리는 SkinnedMesh 로 합친다
  const torso = new THREE.Group();
  torso.add(body, head, mane, rider, cap);
  g.add(torso);
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[0.045, 0.02], [0.045, -0.02], [-0.045, 0.02], [-0.045, -0.02]]) {
    const leg = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.006, 0.06, 6), dark);
    m.position.y = -0.03;
    leg.add(m);
    leg.position.set(x, 0.06, z);
    g.add(leg);
    legs.push(leg);
  }
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  skinRigid(g, [torso, ...legs]);
  g.userData.body = torso;
  g.userData.legs = legs;
  return g;
}

// ───────── 머니 휠 ─────────

interface WheelResult { index: number; kind: WheelKind }
const WSTEP = (Math.PI * 2) / WHEEL_N;

export class WheelGame extends RoundGame<{ kind: WheelKind; amount: number }> {
  readonly id = 'wheel' as const;
  readonly title = '머니 휠';
  readonly sub = '멈출 칸의 배수를 맞혀요';
  protected goLabel = '🎡 지금 돌리기';
  view = { dist: 1.55, lift: 0.85 };
  private amt = new AmountPicker('wheel', () => this.render(), 50);
  private bets!: HTMLElement;
  private hist!: HTMLElement;
  private wheel: THREE.Object3D | null;
  private pointer: THREE.Object3D | null;
  private angle = 0;
  private spin: { t: number; T: number; from: number; to: number } | null = null;
  private lastPeg = 0;
  private lastBet = 0;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.wheel = ctx.table.getObjectByName('mwheel') ?? null;
    this.pointer = ctx.table.getObjectByName('mwheel-pointer') ?? null;
  }

  protected build() {
    this.hist = h('div', 'history wh-hist');
    this.bets = h('div', 'bet-grid wh-grid');
    for (const k of WHEEL_KINDS) {
      const b = h('button', `bet wh wh-${k.id}`);
      b.dataset.kind = k.id;
      b.style.setProperty('--wc', k.color);
      b.onclick = () => this.bet({ kind: k.id }, this.amt.value);
      const chance = ((k.count / WHEEL_N) * 100).toFixed(k.count < 4 ? 1 : 0);
      b.innerHTML = `<span class="name"><i class="wh-dot"></i>${k.name}</span><span class="odds">${k.count}칸 · ${chance}%</span>`;
      this.bets.appendChild(b);
    }
    this.frame(this.hist, this.amt.el, this.bets);
  }

  protected onEvent(e: unknown) {
    const ev = e as { kind: 'spin'; index: number; ms: number } | { kind: 'settle'; payouts: Record<string, number> } | undefined;
    if (ev?.kind === 'spin') {
      this.lastBet = this.myTotal();
      this.holding = true;
      // 칸 안에서 살짝 비껴 멈추게 (보기만 그렇고 결과는 서버가 정한 칸)
      const target = ev.index * WSTEP + (Math.random() - 0.5) * WSTEP * 0.6;
      const cur = ((this.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      let d = target - cur;
      if (d < 0) d += Math.PI * 2;
      this.spin = { t: 0, T: ev.ms / 1000, from: this.angle, to: this.angle + d + Math.PI * 2 * 5 };
      setTimeout(() => this.release(), ev.ms + 200);
    }
    if (ev?.kind === 'settle') {
      const won = ev.payouts[this.me] ?? 0;
      const r = this.s?.last as WheelResult;
      const k = WHEEL_KIND_BY_ID[r.kind];
      if (won > 0) {
        this.ctx.toast(`🎡 ${k.name} 당첨! +${fmt(won)}칩`, 'big');
        sfx.win(won / Math.max(1, this.lastBet));
      } else if (this.lastBet > 0) {
        this.ctx.toast(`${k.name} 칸 · 아쉬워요`, 'bad');
        sfx.lose();
      }
      this.lastBet = 0;
    }
  }

  update(dt: number) {
    super.update(dt);
    const sp = this.spin;
    if (sp) {
      sp.t = Math.min(sp.T, sp.t + dt);
      const k = sp.t / sp.T;
      const e = 1 - Math.pow(1 - k, 4);
      this.angle = sp.from + (sp.to - sp.from) * e;
      if (k >= 1) this.spin = null;
      // 못이 화살표를 지날 때마다 딸깍
      const peg = Math.floor(this.angle / WSTEP + 0.5);
      if (peg !== this.lastPeg) {
        this.lastPeg = peg;
        if (this.open) sfx.chip();
        if (this.pointer) this.pointer.rotation.z = Math.PI - 0.35;
      }
    }
    if (this.pointer) this.pointer.rotation.z += (Math.PI - this.pointer.rotation.z) * Math.min(1, dt * 14);
    if (this.wheel) this.wheel.rotation.z = this.angle;
  }

  protected render() {
    if (!this.bets || !this.s) return;
    const s = this.s;
    const r = s.phase === 'result' ? (s.last as WheelResult) : null;
    for (const el of this.bets.querySelectorAll<HTMLButtonElement>('.wh')) {
      const kind = el.dataset.kind as WheelKind;
      el.querySelector('.stake')?.remove();
      el.querySelector('.others')?.remove();
      el.insertAdjacentHTML('beforeend', this.stake((b) => b.kind === kind) + this.othersDots((b) => b.kind === kind));
      el.classList.toggle('win', r?.kind === kind);
      el.disabled = s.phase !== 'betting';
    }
    this.hist.innerHTML = (s.history as WheelResult[])
      .map((x) => `<i style="--wc:${WHEEL_KIND_BY_ID[x.kind].color}">${WHEEL_KIND_BY_ID[x.kind].label}</i>`)
      .join('');
    this.renderCommon('배수 칸을 골라 거세요 · 여러 칸에 나눠 걸어도 돼요', '🎡 바퀴가 도는 중…', r ? `<b>${WHEEL_KIND_BY_ID[r.kind].name}</b> 칸에 멈췄어요` : '');
  }
}

// ───────── 드래곤 타이거 ─────────

interface DtResult { dragon: Card; tiger: Card; winner: DragonSide }
const DT_NAME: Record<DragonSide, string> = { dragon: '드래곤', tiger: '타이거', tie: '타이' };

export class DragonGame extends RoundGame<{ side: DragonSide; amount: number }> {
  readonly id = 'dragon' as const;
  readonly title = '드래곤 타이거';
  readonly sub = '한 장씩, 높은 쪽이 이긴다';
  protected goLabel = '🂠 지금 딜';
  private amt = new AmountPicker('dragon', () => this.render(), 100);
  private boxes!: HTMLElement;
  private bets!: HTMLElement;
  private road!: HTMLElement;
  private cards3d: TableCards;
  /** 딜 연출: 0 = 뒷면 두 장, 1 = 드래곤 공개, 2 = 둘 다 공개 */
  private reveal: { r: DtResult; step: number } | null = null;
  private lastBet = 0;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.cards3d = new TableCards(ctx.table, 1.8);
  }

  protected build() {
    this.boxes = h('div', 'bac-boxes dt-boxes');
    this.bets = h('div', 'bet-grid cols-3');
    for (const [side, cls] of [['dragon', 'dr'], ['tie', 'tie'], ['tiger', 'tg']] as const) {
      const b = h('button', `bet dt ${cls}`);
      b.dataset.side = side;
      b.onclick = () => this.bet({ side }, this.amt.value);
      b.innerHTML = `<span class="name">${side === 'dragon' ? '🐉 ' : side === 'tiger' ? '🐯 ' : ''}${DT_NAME[side]}</span><span class="odds">${DRAGON_PAY[side]}:1</span>`;
      this.bets.appendChild(b);
    }
    this.road = h('div', 'bead-road');
    this.frame(this.boxes, this.road, this.amt.el, this.bets);
  }

  protected onEvent(e: unknown) {
    const ev = e as ({ kind: 'deal' } & DtResult) | { kind: 'settle'; payouts: Record<string, number> } | undefined;
    if (ev?.kind === 'deal') {
      this.lastBet = this.myTotal();
      this.holding = true;
      this.reveal = { r: { dragon: ev.dragon, tiger: ev.tiger, winner: ev.winner }, step: 0 };
      this.paintCards();
      this.render();
      setTimeout(() => this.step(1), 1000);
      setTimeout(() => this.step(2), 1900);
      setTimeout(() => this.release(), 2500);
    }
    if (ev?.kind === 'settle') {
      const won = ev.payouts[this.me] ?? 0;
      const r = this.s?.last as DtResult;
      const name = DT_NAME[r.winner];
      if (won > this.lastBet) {
        this.ctx.toast(`${r.winner === 'dragon' ? '🐉' : r.winner === 'tiger' ? '🐯' : '🤝'} ${name} 승! +${fmt(won)}칩`, 'big');
        sfx.win(won / Math.max(1, this.lastBet));
      } else if (this.lastBet > 0 && won < this.lastBet) {
        this.ctx.toast(r.winner === 'tie' ? '타이 · 절반은 돌려받았어요' : `${name} 승 · 아쉬워요`, 'bad');
        sfx.lose();
      }
      this.lastBet = 0;
    }
  }

  private step(n: number) {
    if (!this.reveal) return;
    this.reveal.step = n;
    sfx.card();
    this.paintCards();
    this.render();
  }

  private visible(): { d: Card | null; t: Card | null; any: boolean } {
    const rv = this.reveal;
    if (rv) return { d: rv.step >= 1 ? rv.r.dragon : null, t: rv.step >= 2 ? rv.r.tiger : null, any: true };
    const r = this.s?.phase === 'result' ? (this.s.last as DtResult) : null;
    return r ? { d: r.dragon, t: r.tiger, any: true } : { d: null, t: null, any: false };
  }

  private paintCards() {
    const v = this.visible();
    if (!v.any) return this.cards3d.clear();
    this.cards3d.set({ d: { cards: [v.d], x: -0.45, z: 0.0, scale: 1.5 }, t: { cards: [v.t], x: 0.45, z: 0.0, scale: 1.5 } });
  }

  update(dt: number) {
    super.update(dt);
    this.cards3d.update(dt);
  }

  protected render() {
    if (!this.boxes || !this.s) return;
    const s = this.s;
    if (s.phase === 'betting') {
      this.reveal = null;
      if (!s.bets.length) this.cards3d.clear();
    }
    const v = this.visible();
    const r = s.phase === 'result' ? (s.last as DtResult) : null;
    const pt = (c: Card | null) => (c ? String(dragonRank(c)) : '-');
    this.boxes.innerHTML = `
      <div class="bac-box dr ${r?.winner === 'dragon' ? 'win' : ''}"><h5>🐉 드래곤</h5>${v.any ? cardsHtml([v.d]) : ''}<b>${pt(v.d)}</b></div>
      <div class="bac-box tg ${r?.winner === 'tiger' ? 'win' : ''}"><h5>🐯 타이거</h5>${v.any ? cardsHtml([v.t]) : ''}<b>${pt(v.t)}</b></div>`;
    for (const el of this.bets.querySelectorAll<HTMLButtonElement>('.dt')) {
      const side = el.dataset.side as DragonSide;
      el.querySelector('.stake')?.remove();
      el.querySelector('.others')?.remove();
      el.insertAdjacentHTML('beforeend', this.stake((b) => b.side === side) + this.othersDots((b) => b.side === side));
      el.classList.toggle('win', r?.winner === side);
      el.disabled = s.phase !== 'betting';
    }
    this.road.innerHTML = (s.history as DtResult[]).slice().reverse().map((x) => `<i class="${x.winner}">${{ dragon: 'D', tiger: 'T', tie: '=' }[x.winner]}</i>`).join('');
    this.renderCommon('드래곤·타이거·타이 중 골라 거세요 (A가 가장 낮아요)', '🂠 카드를 돌리는 중…', r ? `<b>${DT_NAME[r.winner]}</b> 승 (${dragonRank(r.dragon)} : ${dragonRank(r.tiger)})` : '');
    if (s.phase !== 'running' && !this.reveal) this.paintCards();
  }
}
