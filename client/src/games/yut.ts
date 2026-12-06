// 윷놀이 화면: 판 열기·참가·봇, 윷판(SVG)에서 결과를 골라 말 옮기기, 윷가락 던지기 연출(화면 + 3D 상 위), 3D 말.

import * as THREE from 'three';
import { TABLE_TOP_Y } from '../../../shared/dice.ts';
import {
  BIG_NODES, DONE, HOME, NODE_POS, SEAT_COLORS, THROW_NAME, YUT, dest, type Throw, type YutView,
} from '../../../shared/yut.ts';
import { sfx } from '../ui/sound.ts';
import { ClientGame, h, short, type GameCtx } from './kit.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** 판 그림 좌표 (0~100) */
const SV = (i: number) => [8 + NODE_POS[i][0] * 84, 8 + NODE_POS[i][1] * 84] as const;
/** 3D 윷판: 상 위 칸 간격 (world.ts 의 yutModel 과 같은 치수) */
const BOARD = 1.5 * (416 / 512);
const TOP = TABLE_TOP_Y - 0.015;

interface Token { mesh: THREE.Mesh; goal: THREE.Vector3 }
interface Stick { mesh: THREE.Mesh; t: number; flat: boolean; x: number; z: number; spin: number; off?: boolean }

export class YutGame extends ClientGame {
  readonly id = 'yut' as const;
  readonly title = '윷놀이';
  readonly sub = '2~4명 · 이기면 판돈';
  view = { dist: 1.7, lift: 0.9 };
  private s: YutView | null = null;
  private fee = Number(localStorage.getItem('yut-fee') ?? 100);
  private sel = 0;
  private turnEnds = 0;
  private startsAt = 0;
  private els: Record<string, HTMLElement> = {};
  private tokens: Token[][] = [];
  private sticks: Stick[] = [];
  /** 3D 판 위 특수 칸 표시 (황금·함정) */
  private marks: THREE.Mesh[] = [];

  constructor(ctx: GameCtx) {
    super(ctx);
    this.makeSticks();
  }

  protected build() {
    const e = this.els;
    e.status = h('div', 'status');
    e.seats = h('div', 'yut-seats');
    e.board = h('div', 'yut-board');
    e.sticks = h('div', 'yut-sticks');
    e.result = h('div', 'yut-result');
    e.sticks.append(...[0, 1, 2, 3].map((i) => h('i', i === 0 ? 'mark' : '')), e.result);
    e.pending = h('div', 'yut-pending');
    e.act = h('div', 'yut-act');
    e.lobby = h('div', 'yut-lobby');
    e.log = h('div', 'yut-log');
    this.body.append(e.status, e.seats, e.board, e.sticks, e.pending, e.act, e.lobby, e.log);
    e.board.addEventListener('click', (ev) => {
      const el = (ev.target as Element).closest('[data-piece]') as SVGElement | null;
      if (el) this.move(Number(el.dataset.piece));
    });
    addEventListener('keydown', (ev) => {
      if (!this.open || (ev.target as HTMLElement).tagName === 'INPUT') return;
      if (ev.code === 'Space' && this.myTurn() && this.s!.canThrow) {
        ev.preventDefault();
        this.send('throw');
      }
    });
  }

  private mySeat() {
    return this.s ? this.s.seats.findIndex((x) => x.pid === this.me) : -1;
  }
  private myTurn() {
    const s = this.s;
    return !!s && s.phase === 'playing' && s.seats[s.turn]?.pid === this.me;
  }

  handle(raw: unknown, e: unknown) {
    const s = raw as YutView;
    const was = this.s;
    this.s = s;
    if (s.turnLeft !== null) this.turnEnds = performance.now() + s.turnLeft;
    if (s.startsIn !== null) this.startsAt = performance.now() + s.startsIn;
    if (this.sel >= s.pending.length) this.sel = 0;
    const ev = e as { kind?: string; seat?: number; sticks?: boolean[]; result?: Throw | 0; caught?: number; to?: number; prize?: number; special?: 'gold' | 'trap' | null } | undefined;
    if (ev?.kind === 'throw') this.showThrow(ev.sticks!, ev.result!, ev.seat!);
    if (ev?.kind === 'move') {
      if (ev.special === 'trap') {
        sfx.boom();
        if (this.open) this.ctx.toast(`💣 함정칸! ${s.seats[ev.seat!].name}님 말이 처음으로`, 'bad');
      }
      if (ev.special === 'gold') {
        sfx.win(1);
        if (this.open) this.ctx.toast(`🌟 황금칸! ${s.seats[ev.seat!].name}님 한 번 더`, 'big');
      } else if (ev.special === 'trap') {
        // 위에서 알림
      } else if (ev.caught) {
        sfx.boom();
        if (this.open) this.ctx.toast(`💥 ${s.seats[ev.seat!].name}님이 말을 잡았어요!`, 'big');
      } else if (ev.to === DONE) sfx.coin();
      else sfx.chip();
    }
    if (ev?.kind === 'turn' && s.seats[ev.seat!]?.pid === this.me) {
      sfx.tick();
      if (this.open) this.ctx.toast('🎴 내 차례! 윷을 던지세요 (스페이스)');
    }
    if (ev?.kind === 'win' && s.seats[ev.seat!]?.pid === this.me) {
      sfx.win(3);
      this.ctx.toast(`🏆 윷놀이 우승!${ev.prize ? ` +${ev.prize.toLocaleString()}칩` : ''}`, 'big');
    }
    if (!was || was.phase !== s.phase || ev) this.sync3d();
    if (this.open) this.render();
  }

  // ───────── 패널 ─────────

  protected render() {
    const s = this.s;
    const e = this.els;
    if (!e.status) return;
    const mine = this.mySeat();
    const phase = s?.phase ?? 'idle';
    // 상태 줄
    if (phase === 'idle') e.status.innerHTML = '열린 판이 없어요. 참가비를 골라 판을 열어 보세요!';
    else if (phase === 'lobby') e.status.innerHTML = `참가자 모집 중 · 참가비 <b>${s!.fee ? `${short(s!.fee)}칩` : '무료'}</b>`;
    else if (phase === 'playing') {
      const who = s!.seats[s!.turn];
      e.status.innerHTML = this.myTurn()
        ? (s!.canThrow ? '<b>내 차례!</b> 윷을 던지세요' : '<b>결과를 골라</b> 옮길 말을 누르세요')
        : `<b style="color:${SEAT_COLORS[s!.turn]}">${esc(who.name)}</b> 차례`;
    } else if (phase === 'over') {
      const w = s!.seats[s!.winner!];
      e.status.innerHTML = `🏆 <b style="color:${SEAT_COLORS[s!.winner!]}">${esc(w.name)}</b> 승리!${s!.prize ? ` +${short(s!.prize)}칩` : ''}`;
    }
    // 자리
    e.seats.innerHTML = (s?.seats ?? []).map((x, i) => {
      const home = x.pieces.filter((p) => p === HOME).length;
      const done = x.pieces.filter((p) => p === DONE).length;
      const turn = phase === 'playing' && s!.turn === i;
      return `<div class="ys ${turn ? 'turn' : ''} ${x.out ? 'out' : ''} ${x.pid === this.me ? 'me' : ''}">
        <i style="background:${SEAT_COLORS[i]}"></i><span>${esc(x.name)}${x.pid ? '' : ' 🤖'}</span>
        <em>${'○'.repeat(home)}${'●'.repeat(done)}</em>${x.out ? '<small>기권</small>' : ''}</div>`;
    }).join('');
    e.board.classList.toggle('hidden', phase === 'idle');
    e.board.innerHTML = this.boardSvg();
    // 결과 칩 (내 차례에 고른다)
    e.pending.innerHTML = '';
    if (phase === 'playing' && s!.pending.length) {
      s!.pending.forEach((t, k) => {
        const b = h('button', `yp ${k === this.sel && this.myTurn() ? 'on' : ''} ${t === -1 ? 'back' : ''}`, THROW_NAME[t]);
        b.onclick = () => {
          this.sel = k;
          this.render();
        };
        b.disabled = !this.myTurn();
        e.pending.appendChild(b);
      });
    }
    // 행동
    e.act.innerHTML = '';
    if (this.myTurn()) {
      if (s!.canThrow) {
        const b = h('button', 'primary big-btn yut-throw', '🎴 윷 던지기 <small>스페이스</small>');
        b.onclick = () => this.send('throw');
        e.act.appendChild(b);
      } else {
        const t = s!.pending[this.sel];
        const home = s!.seats[mine].pieces.findIndex((p) => p === HOME);
        if (t !== undefined && home >= 0 && dest(HOME, t) !== null) {
          const b = h('button', 'ghost', `새 말 놓기 (${THROW_NAME[t]})`);
          b.onclick = () => this.move(home);
          e.act.appendChild(b);
        }
      }
    }
    // 모집·참가
    e.lobby.innerHTML = '';
    if (phase === 'idle' || phase === 'over') {
      const pick = h('div', 'amounts');
      for (const f of YUT.fees) {
        const b = h('button', f === this.fee ? 'on' : '', f ? short(f) : '무료');
        b.onclick = () => {
          this.fee = f;
          localStorage.setItem('yut-fee', String(f));
          this.render();
        };
        pick.appendChild(b);
      }
      const open = h('button', 'primary big-btn', `🎴 판 열기 · ${this.fee ? `${short(this.fee)}칩` : '무료'}`);
      open.onclick = () => {
        if (this.ctx.chips() < this.fee) return this.ctx.toast('칩이 부족해요', 'bad');
        this.send('open', { fee: this.fee });
      };
      e.lobby.append(h('div', 'label', '참가비 (우승자가 합계의 95%를 가져가요)'), pick, open);
    } else if (phase === 'lobby') {
      const row = h('div', 'row');
      if (mine < 0) {
        const join = h('button', 'primary big-btn', `참가 · ${s!.fee ? `${short(s!.fee)}칩` : '무료'}`);
        join.onclick = () => {
          if (this.ctx.chips() < s!.fee) return this.ctx.toast('칩이 부족해요', 'bad');
          this.send('join');
        };
        row.appendChild(join);
      } else {
        if (s!.seats.length < YUT.seats) {
          const bot = h('button', 'ghost', '🤖 봇 추가');
          bot.onclick = () => this.send('bot');
          row.appendChild(bot);
        }
        if (s!.host === this.me) {
          const start = h('button', 'primary', `▶ 시작 (${s!.seats.length}명)`);
          start.disabled = s!.seats.length < 2;
          start.onclick = () => this.send('start');
          row.appendChild(start);
        }
        const leave = h('button', 'ghost', '빠지기');
        leave.onclick = () => this.send('leave');
        row.appendChild(leave);
      }
      e.lobby.append(row, h('div', 'hint yut-starts', ''));
    } else if (phase === 'playing' && mine >= 0 && !s!.seats[mine].out) {
      const quit = h('button', 'ghost mini', '기권');
      quit.onclick = () => confirm('기권하면 참가비를 잃어요. 기권할까요?') && this.send('leave');
      e.lobby.appendChild(quit);
    } else if (phase === 'playing') e.lobby.innerHTML = '<div class="hint">구경 중이에요. 판이 끝나면 새 판을 열 수 있어요.</div>';
    e.log.innerHTML = (s?.log ?? []).slice(-4).map((l) => `<div>${esc(l)}</div>`).join('');
    this.tickTexts();
  }

  private boardSvg() {
    const s = this.s;
    const parts: string[] = [];
    parts.push(`<rect x="2" y="2" width="96" height="96" rx="4" class="yb-bg"/>`);
    const line = (a: number, b: number) => `<line x1="${SV(a)[0]}" y1="${SV(a)[1]}" x2="${SV(b)[0]}" y2="${SV(b)[1]}"/>`;
    parts.push(`<g class="yb-lines">${line(0, 5)}${line(5, 10)}${line(10, 15)}${line(15, 0)}${line(5, 15)}${line(10, 0)}</g>`);
    NODE_POS.forEach((_, i) => {
      const [x, y] = SV(i);
      parts.push(`<circle cx="${x}" cy="${y}" r="${BIG_NODES.includes(i) ? 4.4 : 2.8}" class="yb-node ${BIG_NODES.includes(i) ? 'big' : ''}"/>`);
    });
    parts.push(`<text x="${SV(0)[0]}" y="${SV(0)[1] + 1.4}" class="yb-start">출</text>`);
    // 이번 판의 특수 칸
    if (s && s.gold >= 0) parts.push(`<circle cx="${SV(s.gold)[0]}" cy="${SV(s.gold)[1]}" r="4" class="yb-gold"/><text x="${SV(s.gold)[0]}" y="${SV(s.gold)[1] + 1.5}" class="yb-sp">★</text>`);
    if (s && s.trap >= 0) parts.push(`<circle cx="${SV(s.trap)[0]}" cy="${SV(s.trap)[1]}" r="4" class="yb-trap"/><text x="${SV(s.trap)[0]}" y="${SV(s.trap)[1] + 1.5}" class="yb-sp">✕</text>`);
    if (s && s.phase !== 'idle') {
      // 이동 미리보기: 내 차례에 고른 결과로 갈 수 있는 곳
      const mine = this.mySeat();
      const t = s.pending[this.sel];
      const movable = new Set<number>();
      if (this.myTurn() && !s.canThrow && t !== undefined) {
        const seen = new Set<number>();
        s.seats[mine].pieces.forEach((p, j) => {
          if (p === DONE || seen.has(p)) return;
          seen.add(p);
          const to = dest(p, t);
          if (to === null) return;
          movable.add(j);
          if (to !== DONE) {
            const [x, y] = SV(to);
            parts.push(`<circle cx="${x}" cy="${y}" r="5.4" class="yb-target" data-piece="${j}" style="stroke:${SEAT_COLORS[mine]}"/>`);
          }
        });
      }
      // 말: 같은 칸이면 겹쳐서 숫자
      const at = new Map<number, { seat: number; piece: number; n: number }[]>();
      s.seats.forEach((x, si) => {
        if (x.out) return;
        x.pieces.forEach((p, j) => {
          if (p < 0 || p === DONE) return;
          const list = at.get(p) ?? [];
          const same = list.find((q) => q.seat === si);
          if (same) same.n++;
          else list.push({ seat: si, piece: j, n: 1 });
          at.set(p, list);
        });
      });
      for (const [node, list] of at) {
        const [x, y] = SV(node);
        list.forEach((q, k) => {
          const ox = (k - (list.length - 1) / 2) * 3;
          const can = q.seat === mine && movable.has(q.piece);
          parts.push(`<g class="yb-piece ${can ? 'can' : ''}" ${can ? `data-piece="${q.piece}"` : ''}><circle cx="${x + ox}" cy="${y}" r="3.6" style="fill:${SEAT_COLORS[q.seat]}"/>${q.n > 1 ? `<text x="${x + ox}" y="${y + 1.3}">${q.n}</text>` : ''}</g>`);
        });
      }
    }
    return `<svg viewBox="0 0 100 100">${parts.join('')}</svg>`;
  }

  private move(piece: number) {
    if (!this.myTurn() || this.s!.canThrow) return;
    this.send('move', { piece, k: this.sel });
  }

  private showThrow(sticks: boolean[], result: Throw | 0, seat: number) {
    const nak = result === 0;
    sfx.dice(0.6);
    const e = this.els;
    if (e.sticks) {
      const is = e.sticks.querySelectorAll('i');
      is.forEach((el, i) => {
        el.classList.remove('flat', 'roll', 'nak');
        void (el as HTMLElement).offsetWidth;
        el.classList.add(nak && i % 2 ? 'nak' : 'roll');
        el.classList.toggle('flat', sticks[i]);
      });
      e.result.textContent = '';
      e.result.className = 'yut-result';
      setTimeout(() => {
        if (result === 0) {
          e.result.textContent = '낙!';
          e.result.className = 'yut-result show rnak';
          e.result.style.color = '';
          sfx.boom();
          if (this.open) this.ctx.toast(`😵 낙! ${this.s?.seats[seat]?.name ?? ''} 윷가락이 멍석 밖으로 떨어졌어요`, 'bad');
          return;
        }
        e.result.textContent = `${THROW_NAME[result]}${result === 4 || result === 5 ? '!' : ''}`;
        e.result.className = `yut-result show r${result < 0 ? 'b' : result}`;
        e.result.style.color = SEAT_COLORS[seat];
        if (result >= 4) sfx.win(1);
      }, 650);
    }
    // 3D: 상 위에서 윷가락이 튀어 오르고 떨어진다
    this.sticks.forEach((st, i) => {
      st.t = 0;
      st.flat = sticks[i];
      st.x = (i - 1.5) * 0.12 + (Math.random() - 0.5) * 0.06;
      st.z = BOARD / 2 + 0.2 + (Math.random() - 0.5) * 0.06;
      // 낙: 가락 두 개가 상 밖 바닥으로 튕겨 나간다
      st.off = nak && i % 2 === 1;
      if (st.off) {
        st.x = (i - 1.5) * 0.5;
        st.z = BOARD / 2 + 0.9;
      }
      st.spin = (Math.random() - 0.5) * 0.8;
    });
  }

  // ───────── 3D ─────────

  private makeSticks() {
    const light = new THREE.MeshStandardMaterial({ color: '#f1d9a6', roughness: 0.6 });
    const dark = new THREE.MeshStandardMaterial({ color: '#8a5a2b', roughness: 0.5 });
    const marked = new THREE.MeshStandardMaterial({ color: '#d9a07a', roughness: 0.6 });
    for (let i = 0; i < 4; i++) {
      const geo = new THREE.BoxGeometry(0.03, 0.022, 0.26);
      // 면 6개를 3묶음으로 (등 · 배 · 등): 그리는 횟수를 반으로
      geo.clearGroups();
      geo.addGroup(0, 12, 0);
      geo.addGroup(12, 6, 2);
      geo.addGroup(18, 18, 0);
      // +y 면(배)은 밝고, 나머지(등)는 어둡다. 0번 가락 배엔 표시(빽도)
      const m = new THREE.Mesh(geo, [dark, dark, i === 0 ? marked : light, dark, dark, dark]);
      m.castShadow = true;
      m.position.set((i - 1.5) * 0.12, TOP + 0.012, BOARD / 2 + 0.2);
      this.ctx.table.add(m);
      this.sticks.push({ mesh: m, t: 2, flat: true, x: m.position.x, z: m.position.z, spin: 0 });
    }
  }

  /** 말 위치 목표를 다시 잡는다 */
  private sync3d() {
    const s = this.s;
    const seats = s?.phase === 'idle' || !s ? [] : s.seats;
    // 자리 수만큼 말 만들기
    while (this.tokens.length < seats.length) {
      const i = this.tokens.length;
      const mat = new THREE.MeshStandardMaterial({ color: SEAT_COLORS[i], roughness: 0.35, metalness: 0.1 });
      this.tokens.push(
        Array.from({ length: YUT.pieces }, () => {
          const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 20), mat);
          mesh.castShadow = true;
          mesh.visible = false;
          this.ctx.table.add(mesh);
          return { mesh, goal: new THREE.Vector3() };
        }),
      );
    }
    // 특수 칸: 황금은 금빛, 함정은 붉게 빛나는 원판
    if (!this.marks.length) {
      for (const c of ['#ffcc33', '#ff3b3b']) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.006, 24), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.9, roughness: 0.4 }));
        m.visible = false;
        this.ctx.table.add(m);
        this.marks.push(m);
      }
    }
    [s?.gold ?? -2, s?.trap ?? -2].forEach((n, k) => {
      const m = this.marks[k];
      m.visible = !!s && s.phase !== 'idle' && n >= 0;
      if (m.visible) m.position.set((NODE_POS[n][0] - 0.5) * BOARD, TOP + 0.004, (NODE_POS[n][1] - 0.5) * BOARD);
    });
    const stack = new Map<number, number>();
    this.tokens.forEach((list, si) => {
      const seat = seats[si];
      list.forEach((tk, j) => {
        const p = seat?.pieces[j];
        if (!seat || seat.out || p === undefined || p === DONE) {
          tk.mesh.visible = false;
          return;
        }
        tk.mesh.visible = true;
        if (p === HOME) {
          // 집: 상 모서리, 자리마다 한 귀퉁이
          const cx = si % 2 ? -1 : 1, cz = si < 2 ? 1 : -1;
          tk.goal.set(cx * (BOARD / 2 + 0.15) - cx * j * 0.11, TOP + 0.03, cz * (BOARD / 2 + 0.12));
        } else {
          const n = stack.get(p) ?? 0;
          stack.set(p, n + 1);
          tk.goal.set((NODE_POS[p][0] - 0.5) * BOARD, TOP + 0.03 + n * 0.052, (NODE_POS[p][1] - 0.5) * BOARD);
        }
        if (!tk.mesh.userData.placed) {
          tk.mesh.position.copy(tk.goal);
          tk.mesh.userData.placed = true;
        }
      });
    });
  }

  update(dt: number) {
    for (const list of this.tokens) for (const tk of list) {
      if (!tk.mesh.visible) continue;
      const d = tk.mesh.position.distanceTo(tk.goal);
      tk.mesh.position.lerp(tk.goal, 1 - Math.exp(-7 * dt));
      // 움직이는 동안 살짝 뛰어오른다
      tk.mesh.position.y = Math.max(tk.mesh.position.y, tk.goal.y + Math.min(0.08, d * 0.3));
    }
    for (const st of this.sticks) {
      if (st.t >= 1) continue;
      st.t = Math.min(1, st.t + dt / 0.75);
      const k = st.t;
      const floorY = st.off ? -TOP + 0.012 : 0;
      st.mesh.position.set(st.x, TOP + 0.012 + Math.sin(Math.PI * k) * 0.45 + floorY * k * k, st.z);
      st.mesh.rotation.set((1 - k) * 9 + (st.flat ? 0 : Math.PI), st.spin * k, (1 - k) * 4);
    }
    if (this.open) this.tickTexts();
  }

  private tickTexts() {
    const s = this.s;
    const e = this.els;
    if (!s || !e.status) return;
    const st = e.lobby.querySelector('.yut-starts');
    if (st && s.phase === 'lobby') st.textContent = `${Math.max(0, Math.ceil((this.startsAt - performance.now()) / 1000))}초 뒤 자동 시작 (2명 이상일 때)`;
    e.status.dataset.left = s.phase === 'playing' && s.turnLeft !== null ? `${Math.max(0, Math.ceil((this.turnEnds - performance.now()) / 1000))}초` : '';
  }
}


