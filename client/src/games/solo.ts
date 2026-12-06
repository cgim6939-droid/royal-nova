// 혼자 하는 게임 화면: 슬롯, 플링코, 마인스, 키노, 하이로우, 블랙잭

import { celebrateWin } from '../ui/fx.ts';
import * as THREE from 'three';
import { SUITS, blackjackValue, hiloRank, rankLabel, type Card } from '../../../shared/cards.ts';
import { SLOT_PAY, SLOT_CHERRY_PAIR } from '../../../shared/games.ts';
import {
  TOWER_CFG, TOWER_FLOORS, VPOKER_NAME, VPOKER_ORDER, VPOKER_PAY, pokerHand, towerMultiplier,
  type PokerHand, type TowerLevel, type TowerState, type VpokerState,
  HILO_EDGE, KENO_NUMBERS, KENO_PAY, MINES_CELLS, PLINKO_3D, PLINKO_PAY, PLINKO_ROWS, SLOT_LINES, SLOT_SYMBOLS,
  hiloChance, minesMultiplier, type BlackjackView, type HiloState, type MinesState, type PlinkoRisk,
} from '../../../shared/games.ts';
import { sfx } from '../ui/sound.ts';
import { AmountPicker, ClientGame, TableCards, cardHtml, cardsHtml, fmt, h, type GameCtx } from './kit.ts';

// ───────── 슬롯 ─────────

const REEL_H = 64; // 한 칸 높이(px)

export class SlotsGame extends ClientGame {
  readonly id = 'slots' as const;
  readonly title = '슬롯머신';
  readonly sub = '5라인 · 최대 500배';
  view = { dist: 0.9, lift: 0.5 };
  private amt = new AmountPicker('slots', () => this.render(), 50, 5);
  private reels: HTMLElement[] = [];
  private lines!: HTMLElement;
  private btn!: HTMLButtonElement;
  private info!: HTMLElement;
  private spinning = false;
  private auto = false;
  private autoBtn!: HTMLButtonElement;
  private grid: number[][] = [[0, 1, 2], [3, 4, 5], [1, 2, 0]];

  protected build() {
    const machine = h('div', 'slot-machine');
    const win = h('div', 'slot-window');
    for (let r = 0; r < 3; r++) {
      const reel = h('div', 'reel');
      reel.appendChild(h('div', 'strip'));
      win.appendChild(reel);
      this.reels.push(reel);
    }
    this.lines = h('div', 'slot-lines');
    win.appendChild(this.lines);
    machine.append(h('div', 'slot-top', '★ ROYAL 777 ★'), win);
    this.info = h('div', 'status', '레버를 당겨 보세요');
    this.btn = h('button', 'primary big-btn', '🎰 SPIN');
    this.btn.onclick = () => this.spin();
    this.autoBtn = h('button', 'ghost', '자동');
    this.autoBtn.onclick = () => {
      this.auto = !this.auto;
      this.autoBtn.classList.toggle('on', this.auto);
      if (this.auto && !this.spinning) this.spin();
    };
    const pay = h('div', 'paytable', SLOT_SYMBOLS.map((s, i) => `<span>${s}${s}${s} <b>${SLOT_PAY[i]}×</b></span>`).join('') + `<span>🍒🍒 <b>${SLOT_CHERRY_PAIR}×</b></span>`);
    const actions = h('div', 'actions');
    actions.append(this.autoBtn, this.btn);
    this.body.append(machine, this.info, h('div', 'label', '총 베팅 (5줄에 나눠 걸림)'), this.amt.el, pay, actions);
    this.paintStatic();
    addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Space' && !e.repeat && (e.target as HTMLElement).tagName !== 'INPUT') {
        e.preventDefault();
        this.spin();
      }
    });
  }

  private paintStatic() {
    this.reels.forEach((reel, r) => {
      const strip = reel.firstElementChild as HTMLElement;
      strip.style.transition = 'none';
      strip.style.transform = 'translateY(0)';
      strip.innerHTML = this.grid[r].map((s) => `<div class="sym">${SLOT_SYMBOLS[s]}</div>`).join('');
    });
  }

  private spin() {
    if (this.spinning) return;
    if (this.ctx.chips() < this.amt.value) {
      this.auto = false;
      this.autoBtn.classList.remove('on');
      return this.ctx.toast('칩이 부족해요', 'bad');
    }
    this.send('spin', { amount: this.amt.value });
    this.spinning = true;
    this.render();
  }

  handle(s: unknown, e: unknown) {
    const st = s as { grid: number[][] } | undefined;
    const ev = e as { kind: string; wins: { line: number; mult: number }[]; won: number; bet: number } | undefined;
    if (!st) return;
    if (ev?.kind !== 'spin') {
      this.grid = st.grid;
      this.paintStatic();
      return;
    }
    this.grid = st.grid;
    dispatchEvent(new CustomEvent('casino:slot3d', { detail: { grid: st.grid, won: ev.won, who: null } }));
    this.lines.innerHTML = '';
    sfx.spin(1.9);
    this.reels.forEach((reel, r) => {
      const strip = reel.firstElementChild as HTMLElement;
      const filler = Array.from({ length: 14 + r * 5 }, () => SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)]);
      const syms = [...st.grid[r].map((s) => SLOT_SYMBOLS[s]), ...filler];
      strip.style.transition = 'none';
      strip.innerHTML = syms.map((s) => `<div class="sym">${s}</div>`).join('');
      // 아래(필러 끝)에서 시작해 위(결과)로 감기듯 멈춘다
      strip.style.transform = `translateY(${-(syms.length - 3) * REEL_H}px)`;
      void strip.offsetHeight;
      strip.style.transition = `transform ${1 + r * 0.4}s cubic-bezier(.12,.8,.25,1.04)`;
      strip.style.transform = 'translateY(0)';
      setTimeout(() => sfx.tick(), (1 + r * 0.4) * 1000);
    });
    setTimeout(() => {
      this.spinning = false;
      // 같은 그림 3개인 줄만 선을 긋는다. 체리 2개는 그 두 칸만 살짝 표시 (줄이 다 맞은 것처럼 보이지 않게)
      const svg = ['<svg viewBox="0 0 3 3" preserveAspectRatio="none">'];
      let triples = 0;
      for (const w of ev.wins) {
        const cells = SLOT_LINES[w.line];
        const syms = cells.map(([rr, row]) => st.grid[rr][row]);
        const triple = syms[0] === syms[1] && syms[1] === syms[2];
        const hit = triple ? cells : cells.slice(0, 2);
        for (const [rr, row] of hit) this.reels[rr].querySelectorAll('.sym')[row]?.classList.add(triple ? 'hit' : 'half');
        if (triple) {
          triples++;
          svg.push(`<polyline points="${cells.map(([rr, row]) => `${rr + 0.5},${row + 0.5}`).join(' ')}" />`);
        }
      }
      svg.push('</svg>');
      this.lines.innerHTML = triples ? svg.join('') : '';
      const net = ev.won - ev.bet;
      if (ev.won > 0 && net > 0) {
        this.info.innerHTML = `🎉 <b>+${fmt(ev.won)}</b>칩 · ${triples}줄 당첨 (순이익 +${fmt(net)})`;
        sfx.win(ev.won / ev.bet);
        celebrateWin(ev.won, ev.won / ev.bet);
        if (ev.won >= ev.bet * 10) this.ctx.toast(`🎰 대박! +${fmt(ev.won)}칩`, 'big');
      } else if (ev.won > 0) {
        // 체리 보너스 등: 건 것보다 적게 돌려받은 경우는 당첨 연출을 하지 않는다
        this.info.innerHTML = `${triples ? '' : '🍒 체리 2개 · '}<b>${fmt(ev.won)}</b>칩 돌려받음 <span class="loss">(${fmt(net)})</span>`;
        sfx.tick();
      } else this.info.textContent = '꽝… 한 번 더?';
      this.render();
      if (this.auto && this.open) setTimeout(() => this.auto && this.open && this.spin(), 700);
    }, 2000);
  }

  protected render() {
    if (!this.btn) return;
    this.btn.disabled = this.spinning;
    this.btn.textContent = this.spinning ? '돌아가는 중…' : `🎰 SPIN · ${fmt(this.amt.value)}`;
  }

  setOpen(open: boolean) {
    super.setOpen(open);
    if (!open) {
      this.auto = false;
      this.autoBtn?.classList.remove('on');
    }
  }
}

// ───────── 플링코 ─────────

interface Ball { path: number[]; t: number; slot: number; mult: number; won: number; bet: number; mesh?: THREE.Mesh }

export class PlinkoGame extends ClientGame {
  readonly id = 'plinko' as const;
  readonly title = '플링코';
  readonly sub = '최대 160배';
  view = { dist: 0.95, lift: 0.55 };
  private amt = new AmountPicker('plinko', () => this.render(), 10);
  private risk: PlinkoRisk = (localStorage.getItem('plinko-risk') as PlinkoRisk) || 'mid';
  private canvas!: HTMLCanvasElement;
  private balls: Ball[] = [];
  private last: number[] = [];
  private hist!: HTMLElement;
  private tabs!: HTMLElement;
  private btn!: HTMLButtonElement;
  private flash = new Map<number, number>();
  private ballGeo = new THREE.SphereGeometry(0.022, 16, 12);
  private ballMat = new THREE.MeshStandardMaterial({ color: '#ff5fa2', emissive: '#ff2f7a', emissiveIntensity: 1.2, roughness: 0.2 });

  protected build() {
    this.tabs = h('nav', 'tabs');
    for (const [r, label] of [['low', '낮음'], ['mid', '보통'], ['high', '높음']] as const) {
      const b = h('button', '', label);
      b.dataset.r = r;
      b.onclick = () => {
        this.risk = r;
        localStorage.setItem('plinko-risk', r);
        this.render();
      };
      this.tabs.appendChild(b);
    }
    this.canvas = h('canvas', 'plinko-canvas');
    this.canvas.width = 720;
    this.canvas.height = 600;
    this.hist = h('div', 'history');
    this.btn = h('button', 'primary big-btn', '공 떨어뜨리기');
    this.btn.onclick = () => this.drop();
    const actions = h('div', 'actions');
    actions.append(this.btn);
    this.body.append(h('div', 'label', '위험도'), this.tabs, this.canvas, this.hist, this.amt.el, actions);
    addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Space' && (e.target as HTMLElement).tagName !== 'INPUT') {
        e.preventDefault();
        this.drop();
      }
    });
  }

  private drop() {
    if (this.ctx.chips() < this.amt.value) return this.ctx.toast('칩이 부족해요', 'bad');
    this.send('drop', { amount: this.amt.value, risk: this.risk });
    sfx.pop();
  }

  handle(s: unknown, e: unknown) {
    const st = s as { last: number[] } | undefined;
    if (st) this.last = st.last;
    const ev = e as { kind: string; path: number[]; slot: number; mult: number; won: number; bet: number } | undefined;
    if (ev?.kind === 'drop') {
      const ball: Ball = { path: ev.path, t: 0, slot: ev.slot, mult: ev.mult, won: ev.won, bet: ev.bet };
      // 3D 판에도 공을 떨어뜨린다
      ball.mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
      ball.mesh.castShadow = true;
      this.ctx.table.add(ball.mesh);
      this.balls.push(ball);
    }
    this.renderHist();
  }

  /** t(줄 단위 시간) → 공 위치 (x는 핀 간격 단위, y는 줄 단위) */
  private pos(b: Ball, t: number): [number, number] {
    const row = Math.min(Math.floor(t), PLINKO_ROWS);
    let x = 0;
    for (let i = 0; i < row; i++) x += b.path[i] ? 0.5 : -0.5;
    if (row >= PLINKO_ROWS) return [x, PLINKO_ROWS + Math.min(0.6, t - PLINKO_ROWS)];
    const f = t - row;
    const dir = b.path[row] ? 0.5 : -0.5;
    // 핀에 부딪혀 살짝 튀었다가 옆으로 떨어진다
    return [x + dir * f, row + f * f - Math.sin(f * Math.PI) * 0.25];
  }

  update(dt: number) {
    for (const b of this.balls) {
      const before = Math.floor(b.t);
      b.t += dt * 5.2;
      if (Math.floor(b.t) !== before && b.t < PLINKO_ROWS) sfx.tick();
      const [x, y] = this.pos(b, b.t);
      b.mesh?.position.set(x * PLINKO_3D.gap, PLINKO_3D.top - y * PLINKO_3D.rowGap + 0.035, PLINKO_3D.z);
    }
    const done = this.balls.filter((b) => b.t >= PLINKO_ROWS + 0.6);
    for (const b of done) {
      b.mesh?.removeFromParent();
      this.flash.set(b.slot, 1);
      if (b.won > b.bet) sfx.win(b.mult);
      else sfx.chip();
      if (b.mult >= 2) celebrateWin(b.won, b.mult);
      if (b.mult >= 10) this.ctx.toast(`🔻 ${b.mult}배! +${fmt(b.won)}칩`, 'big');
    }
    this.balls = this.balls.filter((b) => !done.includes(b));
    for (const [k, v] of this.flash) this.flash.set(k, Math.max(0, v - dt * 1.5));
    if (this.open) this.draw();
  }

  private draw() {
    const g = this.canvas.getContext('2d')!;
    const W = this.canvas.width, H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    const gap = W / (PLINKO_ROWS + 3);
    const rowH = (H - 90) / (PLINKO_ROWS + 0.5);
    const cx = W / 2;
    const y0 = 30;
    g.fillStyle = 'rgba(255,255,255,.85)';
    for (let r = 0; r < PLINKO_ROWS; r++) {
      for (let c = 0; c < r + 3; c++) {
        g.beginPath();
        g.arc(cx + (c - (r + 2) / 2) * gap, y0 + r * rowH, 5, 0, Math.PI * 2);
        g.fill();
      }
    }
    // 배수 칸
    const pays = PLINKO_PAY[this.risk];
    pays.forEach((m, k) => {
      const x = cx + (k - PLINKO_ROWS / 2) * gap;
      const y = y0 + PLINKO_ROWS * rowH - 6;
      const hot = Math.min(1, Math.log10(m + 1) / 2.2);
      const f = this.flash.get(k) ?? 0;
      g.fillStyle = `hsl(${50 - hot * 50}, 90%, ${42 + f * 25}%)`;
      g.beginPath();
      g.roundRect(x - gap / 2 + 3, y + f * 6, gap - 6, 40, 8);
      g.fill();
      g.fillStyle = '#1a0d00';
      g.font = `bold ${m >= 100 ? 17 : 20}px system-ui`;
      g.textAlign = 'center';
      g.fillText(`${m}×`, x, y + 27 + f * 6);
    });
    for (const b of this.balls) {
      const [x, y] = this.pos(b, b.t);
      const px = cx + x * gap, py = y0 + y * rowH - 14;
      const grad = g.createRadialGradient(px - 4, py - 4, 2, px, py, 13);
      grad.addColorStop(0, '#fff');
      grad.addColorStop(1, '#ff2f7a');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(px, py, 12, 0, Math.PI * 2);
      g.fill();
    }
  }

  private renderHist() {
    this.hist.innerHTML = this.last.map((m) => `<span class="h ${m >= 10 ? 'triple' : m >= 1 ? 'big' : ''}">${m}×</span>`).join('');
  }

  protected render() {
    if (!this.tabs) return;
    for (const b of this.tabs.children) (b as HTMLElement).classList.toggle('on', (b as HTMLElement).dataset.r === this.risk);
    this.btn.textContent = `공 떨어뜨리기 · ${fmt(this.amt.value)}`;
    this.renderHist();
  }
}

// ───────── 마인스 ─────────

export class MinesGame extends ClientGame {
  readonly id = 'mines' as const;
  readonly title = '마인스';
  readonly sub = '💎 찾고 💣 피하기';
  private amt = new AmountPicker('mines', () => this.render(), 50);
  private mines = Number(localStorage.getItem('mines-count')) || 3;
  private s: MinesState | null = null;
  private grid!: HTMLElement;
  private info!: HTMLElement;
  private btn!: HTMLButtonElement;
  private pick!: HTMLElement;
  private setup!: HTMLElement;

  protected build() {
    this.info = h('div', 'status');
    this.grid = h('div', 'mines-grid');
    for (let i = 0; i < MINES_CELLS; i++) {
      const c = h('button', 'mcell');
      c.onclick = () => {
        if (!this.s?.active) return;
        this.send('reveal', { cell: i });
        sfx.pop();
      };
      this.grid.appendChild(c);
    }
    this.pick = h('div', 'amounts');
    for (const n of [1, 3, 5, 10, 15, 24]) {
      const b = h('button', '', `💣${n}`);
      b.dataset.n = String(n);
      b.onclick = () => {
        this.mines = n;
        localStorage.setItem('mines-count', String(n));
        this.render();
      };
      this.pick.appendChild(b);
    }
    this.btn = h('button', 'primary big-btn');
    this.btn.onclick = () => {
      if (this.s?.active) this.send('cashout');
      else {
        if (this.ctx.chips() < this.amt.value) return this.ctx.toast('칩이 부족해요', 'bad');
        this.send('start', { amount: this.amt.value, mines: this.mines });
      }
    };
    this.setup = h('div', 'setup');
    this.setup.append(h('div', 'label', '지뢰 개수'), this.pick, h('div', 'label', '베팅'), this.amt.el);
    const actions = h('div', 'actions');
    actions.append(this.btn);
    this.body.append(this.info, this.grid, this.setup, actions);
  }

  handle(s: unknown, e: unknown) {
    this.s = s as MinesState;
    const ev = e as { kind: string; won?: number } | undefined;
    if (ev?.kind === 'gem') sfx.coin();
    if (ev?.kind === 'boom') {
      sfx.boom();
      this.grid.classList.add('shake');
      setTimeout(() => this.grid.classList.remove('shake'), 500);
    }
    if (ev?.kind === 'cashout') {
      sfx.win(this.s.multiplier);
      celebrateWin(ev.won ?? 0, this.s.multiplier);
      if (this.s.multiplier >= 5) this.ctx.toast(`💎 ${this.s.multiplier}배 성공! +${fmt(ev.won!)}칩`, 'big');
    }
    this.render();
  }

  protected render() {
    if (!this.grid) return;
    const s = this.s;
    const cells = this.grid.children;
    for (let i = 0; i < MINES_CELLS; i++) {
      const c = cells[i] as HTMLButtonElement;
      const open = s?.revealed.includes(i);
      const bomb = s?.bombs?.includes(i);
      c.className = 'mcell' + (open ? (bomb ? ' boom' : ' gem') : s?.bombs ? (bomb ? ' bomb-dim' : ' gem-dim') : '');
      c.textContent = open || s?.bombs ? (bomb ? '💣' : '💎') : '';
      c.disabled = !s?.active || !!open;
    }
    for (const b of this.pick.children) (b as HTMLElement).classList.toggle('on', Number((b as HTMLElement).dataset.n) === this.mines);
    this.setup.classList.toggle('dim', !!s?.active);
    for (const b of this.setup.querySelectorAll('button')) (b as HTMLButtonElement).disabled = !!s?.active;
    if (s?.active) {
      const next = minesMultiplier(s.mines, s.revealed.length + 1);
      this.info.innerHTML = `지금 <b>${s.multiplier}×</b> = ${fmt(s.bet * s.multiplier)}칩 · 다음 칸 ${next}×`;
      this.btn.textContent = s.revealed.length ? `💰 캐시아웃 ${fmt(s.bet * s.multiplier)}` : '칸을 골라 열어요';
      this.btn.disabled = s.revealed.length === 0;
    } else {
      this.info.innerHTML = s?.result === 'win' ? `🎉 ${s.multiplier}× 성공! +${fmt(s.bet * s.multiplier)}칩`
        : s?.result === 'lose' ? '💥 펑! 다음엔 조금 일찍…' : `💣 ${this.mines}개 · 첫 칸 ${minesMultiplier(this.mines, 1)}×`;
      this.btn.textContent = `시작 · ${fmt(this.amt.value)}`;
      this.btn.disabled = false;
    }
  }
}

// ───────── 키노 ─────────

export class KenoGame extends ClientGame {
  readonly id = 'keno' as const;
  readonly title = '키노';
  readonly sub = '1~40 중 최대 10개';
  private amt = new AmountPicker('keno', () => this.render(), 50);
  private picks = new Set<number>(JSON.parse(localStorage.getItem('keno-picks') ?? '[]'));
  private shown = new Set<number>();
  private drawn: number[] = [];
  private hits: number[] = [];
  private drawing = false;
  private grid!: HTMLElement;
  private table!: HTMLElement;
  private info!: HTMLElement;
  private btn!: HTMLButtonElement;

  protected build() {
    this.info = h('div', 'status');
    this.grid = h('div', 'keno-grid');
    for (let n = 1; n <= KENO_NUMBERS; n++) {
      const b = h('button', 'kn', String(n));
      b.onclick = () => {
        if (this.drawing) return;
        if (this.picks.has(n)) this.picks.delete(n);
        else if (this.picks.size < 10) this.picks.add(n);
        this.shown.clear();
        sfx.tick();
        this.save();
        this.render();
      };
      this.grid.appendChild(b);
    }
    this.table = h('div', 'paytable keno-pay');
    const rnd = h('button', 'ghost', '🎲 자동 선택');
    rnd.onclick = () => {
      if (this.drawing) return;
      const k = this.picks.size || 5;
      this.picks = new Set([...Array(KENO_NUMBERS).keys()].map((i) => i + 1).sort(() => Math.random() - 0.5).slice(0, k));
      this.shown.clear();
      this.save();
      this.render();
    };
    const clr = h('button', 'ghost', '지우기');
    clr.onclick = () => {
      if (this.drawing) return;
      this.picks.clear();
      this.shown.clear();
      this.save();
      this.render();
    };
    this.btn = h('button', 'primary big-btn');
    this.btn.onclick = () => {
      if (!this.picks.size) return this.ctx.toast('숫자를 골라 주세요', 'bad');
      if (this.ctx.chips() < this.amt.value) return this.ctx.toast('칩이 부족해요', 'bad');
      this.send('play', { amount: this.amt.value, picks: [...this.picks] });
    };
    const tools = h('div', 'row');
    tools.append(rnd, clr);
    const actions = h('div', 'actions');
    actions.append(this.btn);
    this.body.append(this.info, this.grid, tools, this.table, this.amt.el, actions);
  }
  private save() {
    localStorage.setItem('keno-picks', JSON.stringify([...this.picks]));
  }

  handle(s: unknown, e: unknown) {
    const st = s as { picks: number[]; drawn: number[]; hits: number[]; won: number; mult: number };
    if ((e as { kind?: string } | undefined)?.kind !== 'draw') return;
    this.drawn = st.drawn;
    this.hits = st.hits;
    this.shown.clear();
    this.drawing = true;
    this.render();
    st.drawn.forEach((n, i) => {
      setTimeout(() => {
        this.shown.add(n);
        if (this.picks.has(n)) sfx.coin();
        else sfx.tick();
        this.render();
      }, 250 + i * 270);
    });
    setTimeout(() => {
      this.drawing = false;
      if (st.won > 0) {
        this.info.innerHTML = `🎉 ${st.hits.length}개 적중 · ${st.mult}× · <b>+${fmt(st.won)}</b>칩`;
        sfx.win(st.mult);
        celebrateWin(st.won, st.mult);
        if (st.mult >= 20) this.ctx.toast(`🎱 키노 ${st.hits.length}개 적중! +${fmt(st.won)}칩`, 'big');
      } else this.info.textContent = `${st.hits.length}개 적중 · 아쉬워요`;
      this.render();
    }, 250 + 10 * 270);
  }

  protected render() {
    if (!this.grid) return;
    [...this.grid.children].forEach((b, i) => {
      const n = i + 1;
      const drawn = this.shown.has(n);
      (b as HTMLElement).className = 'kn' + (this.picks.has(n) ? ' pick' : '') + (drawn ? (this.picks.has(n) ? ' hit' : ' drawn') : '');
    });
    const k = this.picks.size;
    const pay = KENO_PAY[k];
    this.table.innerHTML = k
      ? Object.entries(pay).sort((a, b) => Number(b[0]) - Number(a[0])).map(([hit, m]) => `<span>${hit}개 <b>${m}×</b></span>`).join('')
      : '<span>숫자를 골라 보세요</span>';
    if (!this.drawing) {
      if (!this.drawn.length || !this.shown.size) this.info.textContent = `${k}개 선택됨 (최대 10)`;
    } else this.info.textContent = `추첨 중… ${this.shown.size}/10`;
    this.btn.disabled = this.drawing;
    this.btn.textContent = this.drawing ? '추첨 중…' : `추첨 · ${fmt(this.amt.value)}`;
  }
}

// ───────── 하이로우 ─────────

export class HiloGame extends ClientGame {
  readonly id = 'hilo' as const;
  readonly title = '하이로우';
  readonly sub = '높을까 낮을까';
  private amt = new AmountPicker('hilo', () => this.render(), 50);
  private s: HiloState | null = null;
  private cards3d: TableCards;
  private card!: HTMLElement;
  private info!: HTMLElement;
  private hist!: HTMLElement;
  private hi!: HTMLButtonElement;
  private lo!: HTMLButtonElement;
  private main!: HTMLButtonElement;
  private skip!: HTMLButtonElement;
  private setup!: HTMLElement;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.cards3d = new TableCards(ctx.table, 1.4);
  }

  protected build() {
    this.info = h('div', 'status');
    this.card = h('div', 'hilo-card');
    this.hist = h('div', 'hilo-hist');
    this.hi = h('button', 'choice hi');
    this.lo = h('button', 'choice lo');
    this.hi.onclick = () => this.send('hi');
    this.lo.onclick = () => this.send('lo');
    const choices = h('div', 'row');
    choices.append(this.lo, this.hi);
    this.skip = h('button', 'ghost', '넘기기 ⏭');
    this.skip.onclick = () => this.send('skip');
    this.main = h('button', 'primary big-btn');
    this.main.onclick = () => {
      if (this.s?.active) this.send('cashout');
      else {
        if (this.ctx.chips() < this.amt.value) return this.ctx.toast('칩이 부족해요', 'bad');
        this.send('start', { amount: this.amt.value });
      }
    };
    this.setup = h('div', 'setup');
    this.setup.append(h('div', 'label', '베팅'), this.amt.el);
    const actions = h('div', 'actions');
    actions.append(this.skip, this.main);
    this.body.append(this.info, this.card, choices, this.hist, this.setup, actions);
  }

  handle(s: unknown, e: unknown) {
    this.s = s as HiloState;
    const ev = e as { kind: string; won?: number } | undefined;
    if (ev?.kind === 'right') sfx.coin();
    if (ev?.kind === 'wrong') sfx.lose();
    if (ev?.kind === 'cashout') {
      sfx.win(this.s.multiplier);
      celebrateWin(ev.won ?? 0, this.s.multiplier);
      if (this.s.multiplier >= 5) this.ctx.toast(`🃏 ${this.s.multiplier}배! +${fmt(ev.won!)}칩`, 'big');
    }
    if (ev) sfx.card();
    // 테이블 위: 지금 카드 + 지난 카드들
    const hist = this.s.history.slice(-6);
    this.cards3d.set({
      cur: { cards: this.s.card ? [this.s.card] : [], x: 0, z: 0.1, scale: 1.6 },
      hist: { cards: hist, x: -0.55, z: -0.15, gap: 0.11 },
    });
    this.render();
  }

  update(dt: number) {
    this.cards3d.update(dt);
  }

  protected render() {
    if (!this.card) return;
    const s = this.s;
    this.card.innerHTML = s?.card ? cardHtml(s.card, 'xl') : cardHtml(null, 'xl');
    this.hist.innerHTML = s?.history.length ? cardsHtml(s.history.slice(-10), 'sm') : '';
    const active = !!s?.active && !!s.card;
    if (active) {
      const r = hiloRank(s!.card!);
      const ph = hiloChance(r, 'hi'), pl = hiloChance(r, 'lo');
      this.hi.innerHTML = `▲ 높음 (같거나)<small>${Math.round(ph * 100)}% · ${(HILO_EDGE / ph).toFixed(2)}×</small>`;
      this.lo.innerHTML = `▼ 낮음 (같거나)<small>${Math.round(pl * 100)}% · ${(HILO_EDGE / pl).toFixed(2)}×</small>`;
      this.info.innerHTML = `지금 <b>${s!.multiplier}×</b> = ${fmt(s!.bet * s!.multiplier)}칩`;
      this.main.textContent = s!.multiplier > 1 ? `💰 캐시아웃 ${fmt(s!.bet * s!.multiplier)}` : '높음/낮음을 골라요';
      this.main.disabled = s!.multiplier <= 1;
    } else {
      this.hi.innerHTML = '▲ 높음';
      this.lo.innerHTML = '▼ 낮음';
      this.info.innerHTML = s?.result === 'win' ? `🎉 ${s.multiplier}× 캐시아웃!` : s?.result === 'lose' ? '틀렸어요… 다시 도전!' : '베팅하고 시작하세요';
      this.main.textContent = `시작 · ${fmt(this.amt.value)}`;
      this.main.disabled = false;
    }
    this.hi.disabled = this.lo.disabled = this.skip.disabled = !active;
    this.setup.classList.toggle('dim', active);
  }
}

// ───────── 블랙잭 ─────────

const RESULT: Record<string, string> = { win: '승리', lose: '패배', push: '무승부', blackjack: '블랙잭!', bust: '버스트' };

export class BlackjackGame extends ClientGame {
  readonly id = 'blackjack' as const;
  readonly title = '블랙잭';
  readonly sub = '딜러와 1:1 · 블랙잭 3:2';
  private amt = new AmountPicker('blackjack', () => this.render(), 100);
  private s: BlackjackView | null = null;
  private cards3d: TableCards;
  private dealer!: HTMLElement;
  private hands!: HTMLElement;
  private info!: HTMLElement;
  private btns: Record<string, HTMLButtonElement> = {};
  private setup!: HTMLElement;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.cards3d = new TableCards(ctx.table, 2.0);
  }

  protected build() {
    this.info = h('div', 'status');
    this.dealer = h('div', 'bj-row');
    this.hands = h('div', 'bj-hands');
    const play = h('div', 'row bj-actions');
    for (const [a, label] of [['hit', '히트'], ['stand', '스탠드'], ['double', '더블'], ['split', '스플릿']]) {
      const b = h('button', a === 'stand' ? 'primary' : '', label);
      b.onclick = () => this.send(a);
      this.btns[a] = b;
      play.appendChild(b);
    }
    this.btns.deal = h('button', 'primary big-btn');
    this.btns.deal.onclick = () => {
      if (this.ctx.chips() < this.amt.value) return this.ctx.toast('칩이 부족해요', 'bad');
      this.send('deal', { amount: this.amt.value });
    };
    this.setup = h('div', 'setup');
    this.setup.append(h('div', 'label', '베팅'), this.amt.el);
    const actions = h('div', 'actions');
    actions.append(this.btns.deal);
    this.body.append(this.info, h('div', 'label', '딜러'), this.dealer, h('div', 'label', '내 패'), this.hands, play, this.setup, actions);
    addEventListener('keydown', (e) => {
      if (!this.open || (e.target as HTMLElement).tagName === 'INPUT') return;
      const map: Record<string, string> = { KeyH: 'hit', KeyS: 'stand', KeyD: 'double', KeyP: 'split' };
      if (this.s?.phase === 'player' && map[e.code]) this.send(map[e.code]);
      if (e.code === 'Space' && this.s?.phase !== 'player') {
        e.preventDefault();
        this.btns.deal.click();
      }
    });
  }

  handle(s: unknown, e: unknown) {
    this.s = s as BlackjackView;
    const ev = e as { kind: string } | undefined;
    if (ev?.kind === 'done') {
      setTimeout(() => {
        const s2 = this.s!;
        const bet = s2.hands.reduce((t, x) => t + x.bet, 0);
        if (s2.won > bet) {
          sfx.win(s2.won / bet);
          celebrateWin(s2.won, s2.won / bet);
          if (s2.hands.some((x) => x.result === 'blackjack')) this.ctx.toast(`🂡 블랙잭! +${fmt(s2.won)}칩`, 'big');
        } else if (s2.won < bet) sfx.lose();
      }, 700);
    }
    const rows: Parameters<TableCards['set']>[0] = { dealer: { cards: this.s.dealer, x: -0.1, z: -0.45 } };
    const n = this.s.hands.length;
    this.s.hands.forEach((hand, i) => (rows[`p${i}`] = { cards: hand.cards, x: (i - (n - 1) / 2) * 0.42 - 0.08, z: 0.35 }));
    this.cards3d.set(rows);
    this.render();
  }

  update(dt: number) {
    this.cards3d.update(dt);
  }

  protected render() {
    if (!this.dealer) return;
    const s = this.s;
    const playing = s?.phase === 'player';
    if (s && s.phase !== 'idle') {
      const known = s.dealer.filter((c): c is Card => !!c);
      const dv = blackjackValue(known).total;
      this.dealer.innerHTML = `${cardsHtml(s.dealer)}<span class="score">${playing ? `${dv} + ?` : dv}</span>`;
      this.hands.innerHTML = s.hands.map((hd, i) => {
        const v = blackjackValue(hd.cards);
        const cls = ['bj-hand', playing && i === s.active ? 'active' : '', hd.result ?? ''].join(' ');
        return `<div class="${cls}">${cardsHtml(hd.cards)}<span class="score">${v.soft && v.total < 21 ? `${v.total - 10}/${v.total}` : v.total}</span>
          <span class="bet">${fmt(hd.bet)}${hd.doubled ? ' ×2' : ''}</span>${hd.result ? `<span class="res">${RESULT[hd.result]}</span>` : ''}</div>`;
      }).join('');
    } else {
      this.dealer.innerHTML = cardsHtml([null, null]);
      this.hands.innerHTML = '<div class="bj-hand">베팅하고 딜을 눌러요</div>';
    }
    const hand = s?.hands[s.active];
    this.btns.hit.disabled = this.btns.stand.disabled = !playing;
    this.btns.double.disabled = !playing || hand?.cards.length !== 2;
    this.btns.split.disabled = !playing || hand?.cards.length !== 2 || Math.min(hand.cards[0].r, 10) !== Math.min(hand.cards[1].r, 10);
    this.btns.deal.disabled = playing;
    this.btns.deal.textContent = s?.phase === 'done' ? `다시 딜 · ${fmt(this.amt.value)}` : `딜 · ${fmt(this.amt.value)}`;
    this.setup.classList.toggle('dim', playing);
    if (s?.phase === 'done') {
      const bet = s.hands.reduce((t, x) => t + x.bet, 0);
      const net = s.won - bet;
      this.info.innerHTML = net > 0 ? `🎉 <b>+${fmt(net)}</b>칩` : net < 0 ? `아쉬워요 ${fmt(net)}칩` : '본전!';
    } else this.info.textContent = playing ? 'H 히트 · S 스탠드 · D 더블 · P 스플릿' : '딜러를 이겨 보세요';
  }
}

// ───────── 비디오 포커 ─────────

export class VideoPokerGame extends ClientGame {
  readonly id = 'vpoker' as const;
  readonly title = '비디오 포커';
  readonly sub = '잭스 오어 베터 · 남길 카드를 골라요';
  view = { dist: 1.05, lift: 0.55 };
  private amt = new AmountPicker('vpoker', () => this.render(), 50);
  private s: VpokerState | null = null;
  private held = [false, false, false, false, false];
  private table!: HTMLElement;
  private hand!: HTMLElement;
  private info!: HTMLElement;
  private btn!: HTMLButtonElement;
  private setup!: HTMLElement;
  private cards3d: TableCards;
  private screen: THREE.Mesh | null;

  constructor(ctx: GameCtx) {
    super(ctx);
    this.cards3d = new TableCards(ctx.table, 0.9);
    this.screen = (ctx.table.getObjectByName('vpokerScreen') as THREE.Mesh) ?? null;
  }

  protected build() {
    this.info = h('div', 'status');
    // 페이테이블: 지금 패가 어디인지 불이 들어온다
    this.table = h('div', 'vp-pay');
    this.table.innerHTML = VPOKER_ORDER.map((k) => `<div data-k="${k}"><span>${VPOKER_NAME[k]}</span><b>${VPOKER_PAY[k]}×</b></div>`).join('');
    this.hand = h('div', 'vp-hand');
    for (let i = 0; i < 5; i++) {
      const c = h('button', 'vp-card');
      c.onclick = () => {
        if (this.s?.phase !== 'deal') return;
        this.held[i] = !this.held[i];
        sfx.tick();
        this.render();
      };
      this.hand.appendChild(c);
    }
    this.btn = h('button', 'primary big-btn');
    this.btn.onclick = () => {
      if (this.s?.phase === 'deal') this.send('draw', { held: this.held });
      else {
        if (this.ctx.chips() < this.amt.value) return this.ctx.toast('칩이 부족해요', 'bad');
        this.send('deal', { amount: this.amt.value });
      }
    };
    this.setup = h('div', 'setup');
    this.setup.append(h('div', 'label', '베팅'), this.amt.el);
    const actions = h('div', 'actions');
    actions.append(this.btn);
    this.body.append(this.table, this.info, this.hand, this.setup, actions);
  }

  handle(s: unknown, e: unknown) {
    const prev = this.s?.phase;
    this.s = s as VpokerState;
    const ev = e as { kind: string } | undefined;
    if (ev?.kind === 'deal') {
      // 처음 받은 패에서 이미 된 족보는 그 카드들을 미리 잡아 준다 (바꿔도 됨)
      this.held = autoHold(this.s.cards);
      sfx.card();
    }
    if (ev?.kind === 'draw') {
      const mult = VPOKER_PAY[this.s.hand ?? 'none'];
      if (this.s.won > 0) {
        sfx.win(mult);
        celebrateWin(this.s.won, mult);
        if (mult >= 8) this.ctx.toast(`🂡 ${VPOKER_NAME[this.s.hand!]}! +${fmt(this.s.won)}칩`, 'big');
      } else sfx.lose();
    }
    if (prev !== this.s.phase || ev) this.paint3d();
    this.render();
  }

  update(dt: number) {
    this.cards3d.update(dt);
  }

  /** 기계 앞 받침대에 카드 5장 */
  private paint3d() {
    const cs = this.s?.cards ?? [];
    this.cards3d.set({ hand: { cards: cs, x: -0.32, z: 0.32, gap: 0.16, scale: 1.05 } });
    this.paintScreen();
  }

  /** 기계 화면: 카드 5장 + 잡은 카드 표시 + 족보 (캔버스) */
  private screenCv: HTMLCanvasElement | null = null;
  private paintScreen() {
    if (!this.screen) return;
    if (!this.screenCv) {
      this.screenCv = document.createElement('canvas');
      this.screenCv.width = 512;
      this.screenCv.height = 320;
      const tex = new THREE.CanvasTexture(this.screenCv);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = this.screen.material as THREE.MeshBasicMaterial;
      m.map = tex;
      m.color.set('#ffffff');
    }
    const c = this.screenCv.getContext('2d')!;
    const s = this.s;
    const g = c.createLinearGradient(0, 0, 0, 320);
    g.addColorStop(0, '#0d1f3a');
    g.addColorStop(1, '#06101f');
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 320);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const cs = s?.cards ?? [];
    for (let i = 0; i < 5; i++) {
      const x = 22 + i * 96, y = 70;
      c.fillStyle = cs[i] ? '#fbf8f1' : '#7a1a28';
      c.beginPath();
      c.roundRect(x, y, 84, 120, 8);
      c.fill();
      const card = cs[i];
      if (card) {
        c.fillStyle = card.s === 1 || card.s === 2 ? '#c8102e' : '#16161c';
        c.font = '700 40px Georgia, serif';
        c.fillText(rankLabel(card.r), x + 42, y + 42);
        c.font = '44px serif';
        c.fillText(SUITS[card.s], x + 42, y + 88);
      }
      if (s?.phase === 'deal' && this.held[i]) {
        c.fillStyle = '#f0d27a';
        c.font = '700 22px sans-serif';
        c.fillText('HELD', x + 42, y + 142);
      }
    }
    c.fillStyle = '#f0d27a';
    c.font = '700 30px Georgia, serif';
    const hand = s?.hand && s.hand !== 'none' ? VPOKER_NAME[s.hand] : '';
    c.fillText(s?.phase === 'done' ? (s.won > 0 ? `${hand}  +${fmt(s.won)}` : 'GAME OVER') : s?.phase === 'deal' ? (hand || '카드를 고르세요') : 'JACKS OR BETTER', 256, 36);
    c.fillStyle = '#8fb0d8';
    c.font = '600 20px sans-serif';
    c.fillText(`BET ${fmt(s?.bet || this.amt.value)}`, 256, 290);
    ((this.screen.material as THREE.MeshBasicMaterial).map as THREE.CanvasTexture).needsUpdate = true;
  }

  protected render() {
    if (!this.hand) return;
    const s = this.s;
    const dealing = s?.phase === 'deal';
    this.paintScreen();
    const cs = s?.cards ?? [];
    [...this.hand.children].forEach((el, i) => {
      const b = el as HTMLButtonElement;
      const c = cs[i] ?? null;
      b.innerHTML = cardHtml(c, 'lg') + `<small>${dealing ? (this.held[i] ? '잡음' : '바꿈') : ''}</small>`;
      b.classList.toggle('held', dealing && this.held[i]);
      b.disabled = !dealing;
    });
    const cur = s?.hand ?? null;
    for (const row of this.table.children) {
      const el = row as HTMLElement;
      el.classList.toggle('on', !!cur && cur !== 'none' && el.dataset.k === cur);
      el.querySelector('b')!.textContent = `${fmt(VPOKER_PAY[el.dataset.k as PokerHand] * (dealing || s?.phase === 'done' ? s!.bet : this.amt.value))}`;
    }
    this.setup.classList.toggle('dim', dealing);
    for (const b of this.setup.querySelectorAll('button')) (b as HTMLButtonElement).disabled = dealing;
    if (dealing) {
      this.info.innerHTML = cur && cur !== 'none' ? `지금 패: <b>${VPOKER_NAME[cur]}</b> · 남길 카드를 누르세요` : '남길 카드를 누르고 <b>바꾸기</b>';
      this.btn.textContent = `🔄 바꾸기 (${this.held.filter((x) => !x).length}장)`;
    } else {
      this.info.innerHTML = s?.phase === 'done'
        ? s.won > 0 ? `🎉 <b>${VPOKER_NAME[s.hand!]}</b> · +${fmt(s.won)}칩` : `${VPOKER_NAME[s.hand ?? 'none']} · 다음 판엔…`
        : '5장을 받고, 남길 카드를 골라 한 번 바꿔요';
      this.btn.textContent = `🂠 딜 · ${fmt(this.amt.value)}`;
    }
  }
}

/** 첫 패에서 이미 된 족보 카드를 잡아 준다: 5장 족보는 전부, 아니면 짝이 맞는 카드(낮은 페어 포함) */
function autoHold(cs: Card[]): boolean[] {
  const hand = pokerHand(cs);
  if (['royal', 'sflush', 'four', 'full', 'flush', 'straight'].includes(hand)) return cs.map(() => true);
  const count = new Map<number, number>();
  for (const c of cs) count.set(c.r, (count.get(c.r) ?? 0) + 1);
  return cs.map((c) => (count.get(c.r) ?? 0) >= 2);
}

// ───────── 타워 ─────────

export class TowerGame extends ClientGame {
  readonly id = 'tower' as const;
  readonly title = '타워';
  readonly sub = '함정을 피해 한 층씩 올라가요';
  view = { dist: 1.25, lift: 1.0 };
  private amt = new AmountPicker('tower', () => this.render(), 50);
  private level = (localStorage.getItem('tower-level') as TowerLevel) || 'mid';
  private s: TowerState | null = null;
  private grid!: HTMLElement;
  private info!: HTMLElement;
  private btn!: HTMLButtonElement;
  private pick!: HTMLElement;
  private setup!: HTMLElement;
  /** 3D 탑의 발판 (층 × 4칸 인스턴스) */
  private tiles: THREE.InstancedMesh | null;
  private glow = 0;
  private m4 = new THREE.Matrix4();
  private col = new THREE.Color();

  constructor(ctx: GameCtx) {
    super(ctx);
    this.tiles = (ctx.table.getObjectByName('towerTiles') as THREE.InstancedMesh) ?? null;
  }

  protected build() {
    this.info = h('div', 'status');
    this.grid = h('div', 'tower-grid');
    this.pick = h('div', 'amounts');
    for (const lv of ['easy', 'mid', 'hard'] as TowerLevel[]) {
      const b = h('button', '', `${TOWER_CFG[lv].name}`);
      b.dataset.lv = lv;
      b.onclick = () => {
        this.level = lv;
        localStorage.setItem('tower-level', lv);
        this.render();
      };
      this.pick.appendChild(b);
    }
    this.btn = h('button', 'primary big-btn');
    this.btn.onclick = () => {
      if (this.s?.active) this.send('cashout');
      else {
        if (this.ctx.chips() < this.amt.value) return this.ctx.toast('칩이 부족해요', 'bad');
        this.send('start', { amount: this.amt.value, level: this.level });
      }
    };
    this.setup = h('div', 'setup');
    this.setup.append(h('div', 'label', '난이도'), this.pick, h('div', 'label', '베팅'), this.amt.el);
    const actions = h('div', 'actions');
    actions.append(this.btn);
    this.body.append(this.info, this.grid, this.setup, actions);
  }

  handle(s: unknown, e: unknown) {
    this.s = s as TowerState;
    const ev = e as { kind: string; won?: number } | undefined;
    if (ev?.kind === 'up') sfx.coin();
    if (ev?.kind === 'fall') {
      sfx.boom();
      this.grid.classList.add('shake');
      setTimeout(() => this.grid.classList.remove('shake'), 500);
    }
    if (ev?.kind === 'cashout') {
      sfx.win(this.s.multiplier);
      celebrateWin(ev.won ?? 0, this.s.multiplier);
      if (this.s.multiplier >= 5) this.ctx.toast(`🗼 ${this.s.path.length}층 ${this.s.multiplier}배! +${fmt(ev.won!)}칩`, 'big');
    }
    if (ev) this.glow = 1;
    this.paint3d();
    this.render();
  }

  update(dt: number) {
    if (this.glow > 0) {
      this.glow = Math.max(0, this.glow - dt * 1.5);
      this.paint3d();
    }
  }

  /** 3D 탑: 밟은 칸은 금색, 함정은 붉게, 지금 층은 은은한 파랑. 칸 수에 맞춰 너비도 바꾼다 */
  private paint3d() {
    const t = this.tiles;
    if (!t) return;
    const s = this.s;
    const lv = s?.level ?? this.level;
    const cols = TOWER_CFG[lv].cols;
    const w = 0.66 / cols;
    for (let f = 0; f < TOWER_FLOORS; f++) {
      const y = t.userData.y0 + f * t.userData.step;
      for (let c = 0; c < 4; c++) {
        const i = f * 4 + c;
        // 안 쓰는 4번째 칸은 아주 작게 해서 받침 안에 숨긴다 (크기 0이면 법선이 NaN 이 되어 블룸이 화면을 까맣게 만든다)
        if (c < cols) t.setMatrixAt(i, this.m4.makeScale(w * 0.86, 1, 1).setPosition((c - (cols - 1) / 2) * w, y, 0));
        else t.setMatrixAt(i, this.m4.makeScale(0.01, 0.01, 0.01).setPosition(0, 0.4, 0));
        const stepped = s?.path[f] === c;
        const trap = s?.traps?.[f]?.includes(c);
        const current = !!s?.active && f === s.path.length;
        let hex = '#232838';
        if (stepped && trap) hex = '#e0404a';
        else if (stepped) hex = '#d4af37';
        else if (trap) hex = '#6a2028';
        else if (current) hex = '#3a5a9a';
        this.col.set(hex);
        if (stepped && !trap) this.col.multiplyScalar(1 + this.glow * 0.5);
        t.setColorAt(i, this.col);
      }
    }
    t.instanceMatrix.needsUpdate = true;
    if (t.instanceColor) t.instanceColor.needsUpdate = true;
  }

  protected render() {
    if (!this.grid) return;
    const s = this.s;
    const lv = s?.active || s?.result ? s.level : this.level;
    const { cols, traps } = TOWER_CFG[lv];
    // 위층이 위에 오게 거꾸로 그린다
    this.grid.style.setProperty('--cols', String(cols));
    let html = '';
    for (let f = TOWER_FLOORS - 1; f >= 0; f--) {
      const mult = towerMultiplier(lv, f + 1);
      const current = !!s?.active && f === s.path.length;
      html += `<div class="tw-row ${current ? 'cur' : ''}"><span class="tw-mult">${mult}×</span>`;
      for (let c = 0; c < cols; c++) {
        const stepped = s?.path[f] === c;
        const trap = s?.traps?.[f]?.includes(c);
        const cls = stepped ? (trap ? 'boom' : 'gem') : s?.traps ? (trap ? 'bomb-dim' : 'gem-dim') : '';
        const icon = stepped || s?.traps ? (trap ? '🔥' : '💠') : '';
        html += `<button class="tw-cell ${cls}" data-c="${c}" ${current ? '' : 'disabled'}>${icon}</button>`;
      }
      html += '</div>';
    }
    this.grid.innerHTML = html;
    for (const b of this.grid.querySelectorAll<HTMLButtonElement>('.tw-row.cur .tw-cell')) {
      b.onclick = () => {
        this.send('step', { col: Number(b.dataset.c) });
        sfx.pop();
      };
    }
    for (const b of this.pick.children) (b as HTMLElement).classList.toggle('on', (b as HTMLElement).dataset.lv === this.level);
    this.setup.classList.toggle('dim', !!s?.active);
    for (const b of this.setup.querySelectorAll('button')) (b as HTMLButtonElement).disabled = !!s?.active;
    if (s?.active) {
      const next = towerMultiplier(s.level, s.path.length + 1);
      this.info.innerHTML = `${s.path.length}층 · 지금 <b>${s.multiplier}×</b> = ${fmt(s.bet * s.multiplier)}칩 · 다음 층 ${next}×`;
      this.btn.textContent = s.path.length ? `💰 캐시아웃 ${fmt(s.bet * s.multiplier)}` : '맨 아래 칸을 골라요';
      this.btn.disabled = s.path.length === 0;
    } else {
      this.info.innerHTML = s?.result === 'win' ? `🎉 ${s.path.length}층 ${s.multiplier}× 성공! +${fmt(s.bet * s.multiplier)}칩`
        : s?.result === 'lose' ? `🔥 ${s.path.length}층에서 미끄러졌어요` : `층마다 ${cols}칸 중 ${traps}칸이 함정 · 꼭대기 ${towerMultiplier(lv, TOWER_FLOORS)}×`;
      this.btn.textContent = `시작 · ${fmt(this.amt.value)}`;
      this.btn.disabled = false;
    }
  }
}
