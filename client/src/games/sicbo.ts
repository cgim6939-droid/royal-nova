// 식보 클라이언트: 서버가 보낸 물리 궤적 재생, 던지기 조작(세기·조준), 베팅 패널.

import { won } from '../../../shared/format.ts';
import * as THREE from 'three';
import { BOX_FACE_VALUES, DIE_SIZE, TRAY, type DiceFrame } from '../../../shared/dice.ts';
import { PAYOUT_LABEL, TOTAL_PAYOUT, betLabel, payout, type SicBoBet, type SicBoBetType } from '../../../shared/sicbo.ts';
import type { ServerMsg, SicBoState } from '../../../shared/protocol.ts';
import type { Net } from '../net.ts';
import { sfx } from '../ui/sound.ts';

export interface SicBoContext {
  net: Net;
  me(): string;
  player(id: string): { nickname: string; color: string; chips: number } | undefined;
  toast(text: string, kind?: 'big' | 'bad'): void;
  /** 주사위가 굴러가는 동안 카메라가 따라갈 지점 (null이면 테이블 전체) */
  setFocus(p: THREE.Vector3 | null): void;
}

const AMOUNTS = [10, 50, 100, 500, 1000];
type Tab = 'basic' | 'total' | 'single' | 'combo';
const TABS: [Tab, string][] = [['basic', '기본'], ['total', '합계'], ['single', '단일'], ['combo', '더블·트리플']];
const POWER_PERIOD = 1.4; // 세기 게이지가 0→1→0 도는 시간(초)

export class SicBoGame {
  private dice: THREE.Object3D[] = [];
  private tray: THREE.Object3D;
  private aimArrow: THREE.Group;
  private state: SicBoState | null = null;
  private playback: { frames: DiceFrame[]; hz: number; t: number; dice: number[]; payouts: Record<string, number>; myBet: number; throwerId: string } | null = null;
  private lastY: number[] = [];
  /** 주사위가 멈춘 뒤에도 잠깐 클로즈업을 유지하는 시간 */
  private focusHold = 0;
  private pendingState: SicBoState | null = null;
  private amount = 50;
  private tab: Tab = 'basic';
  private charging: { start: number; x: number; aim: number; pointer: number | null } | null = null;
  private open = false;
  private els = {
    panel: $('sicbo-panel'), status: $('sicbo-status'), history: $('sicbo-history'), amounts: $('sicbo-amounts'),
    tabs: $('sicbo-tabs'), board: $('sicbo-board'), mybets: $('sicbo-mybets'), clear: $('sicbo-clear') as HTMLButtonElement,
    throwBtn: $('sicbo-throw') as HTMLButtonElement,
  };

  constructor(table: THREE.Group, private ctx: SicBoContext, dieModel?: THREE.Object3D) {
    this.tray = table.getObjectByName('tray')!;
    for (let i = 0; i < 3; i++) {
      const d = dieModel ? fitDie(dieModel.clone()) : makeDie();
      d.position.set(-0.1 + i * 0.12, DIE_SIZE / 2, 0.05 * (i - 1));
      d.rotation.y = i * 0.6;
      d.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      this.tray.add(d);
      this.dice.push(d);
    }
    this.aimArrow = makeArrow();
    this.aimArrow.visible = false;
    this.tray.add(this.aimArrow);
    this.buildPanel();
  }

  // ───────── 서버 메시지 ─────────

  handle(msg: ServerMsg) {
    if (msg.t === 'welcome') this.setState(msg.sicbo);
    if (msg.t === 'sicbo:state') this.setState(msg.state);
    if (msg.t === 'sicbo:roll') {
      const myBet = (this.state?.bets ?? []).filter((b) => b.playerId === this.ctx.me()).reduce((s, b) => s + b.bet.amount, 0);
      this.playback = { frames: msg.frames, hz: msg.hz, t: 0, dice: msg.dice, payouts: msg.payouts, myBet, throwerId: msg.throwerId };
      this.lastY = [];
      this.focusHold = 0;
      sfx.shake();
      this.render();
    }
  }

  private setState(s: SicBoState) {
    // 자동 던지기 남은 시간을 내 시계 기준으로 바꿔 둔다
    if (s.autoThrowAt !== null) s.autoThrowAt = performance.now() + s.autoThrowAt;
    // 내 화면에서 주사위가 아직 구르는 중이면 결과는 멈춘 뒤에 보여준다 (스포일러 방지)
    if (this.playback && s.phase !== 'rolling') {
      this.pendingState = s;
      return;
    }
    this.state = s;
    this.render();
  }

  // ───────── 3D ─────────

  update(dt: number) {
    if (this.playback) {
      const p = this.playback;
      p.t += dt;
      const f = p.t * p.hz;
      const i = Math.min(Math.floor(f), p.frames.length - 1);
      const j = Math.min(i + 1, p.frames.length - 1);
      const a = f - i;
      const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
      this.dice.forEach((die, k) => {
        const A = p.frames[i][k], B = p.frames[j][k];
        die.position.set(lerp(A[0], B[0], a), lerp(A[1], B[1], a), lerp(A[2], B[2], a));
        qa.set(A[3], A[4], A[5], A[6]);
        qb.set(B[3], B[4], B[5], B[6]);
        die.quaternion.slerpQuaternions(qa, qb, a);
        // 튕길 때 소리 (위로 다시 올라가기 시작하는 순간)
        const vy = (B[1] - A[1]) * p.hz;
        const prev = this.lastY[k] ?? vy;
        if (prev < -0.15 && vy >= 0) sfx.dice(Math.min(1, -prev / 2));
        this.lastY[k] = vy;
      });
      if (f >= p.frames.length - 1) this.finishPlayback();
    }

    // 카메라: 주사위 세 개의 가운데를 따라간다 (멈춘 뒤 1.6초 더 보여줌)
    if (this.playback || this.focusHold > 0) {
      if (!this.playback) this.focusHold -= dt;
      const c = new THREE.Vector3();
      for (const d of this.dice) c.add(d.getWorldPosition(new THREE.Vector3()));
      this.ctx.setFocus(c.divideScalar(this.dice.length));
      if (this.focusHold <= 0 && !this.playback) this.ctx.setFocus(null);
    }

    if (this.charging) {
      const power = this.power();
      this.aimArrow.visible = true;
      this.aimArrow.rotation.y = -this.charging.aim * 0.45;
      this.aimArrow.scale.set(0.4 + power * 1.2, 1, 1);
      (this.els.throwBtn.querySelector('.fill') as HTMLElement).style.width = `${power * 100}%`;
    } else {
      this.aimArrow.visible = false;
    }

    if (this.open && this.state?.phase === 'betting' && this.state.autoThrowAt) this.renderStatus();
  }

  private finishPlayback() {
    const p = this.playback!;
    this.playback = null;
    this.focusHold = 1.6;
    if (this.pendingState) {
      this.state = this.pendingState;
      this.pendingState = null;
      this.render();
    }
    const sum = p.dice.reduce((a, b) => a + b, 0);
    const won = p.payouts[this.ctx.me()] ?? 0;
    if (p.myBet > 0) {
      if (won > 0) {
        this.ctx.toast(`🎉 ${p.dice.join(' · ')} = ${sum}  +${won.toLocaleString()}칩`, 'big');
        sfx.win(won / p.myBet);
      } else {
        this.ctx.toast(`${p.dice.join(' · ')} = ${sum}  아쉬워요 -${p.myBet.toLocaleString()}`, 'bad');
        sfx.lose();
      }
    }
  }

  // ───────── 패널 ─────────

  setOpen(open: boolean) {
    this.open = open;
    this.els.panel.classList.toggle('hidden', !open);
    if (!open) this.cancelCharge();
    this.render();
  }

  get isOpen() {
    return this.open;
  }

  private buildPanel() {
    const { amounts, tabs, clear, throwBtn } = this.els;
    amounts.innerHTML = '';
    for (const a of AMOUNTS) {
      const b = document.createElement('button');
      b.textContent = won(a);
      b.onclick = () => { this.amount = a; this.render(); sfx.tick(); };
      b.dataset.amount = String(a);
      amounts.appendChild(b);
    }
    tabs.innerHTML = '';
    for (const [id, label] of TABS) {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.tab = id;
      b.onclick = () => { this.tab = id; this.render(); };
      tabs.appendChild(b);
    }
    clear.onclick = () => this.ctx.net.send({ t: 'sicbo:clear' });

    // 꾹 눌러서 세기 조절, 끌어서 조준, 떼면 던지기
    throwBtn.addEventListener('pointerdown', (e) => {
      if (throwBtn.disabled) return;
      throwBtn.setPointerCapture(e.pointerId);
      this.startCharge(e.clientX, e.pointerId);
    });
    throwBtn.addEventListener('pointermove', (e) => {
      if (!this.charging || this.charging.pointer !== e.pointerId) return;
      this.charging.aim = clamp((e.clientX - this.charging.x) / 120, -1, 1);
    });
    throwBtn.addEventListener('pointerup', (e) => {
      if (this.charging?.pointer === e.pointerId) this.release();
    });
    throwBtn.addEventListener('pointercancel', () => this.cancelCharge());

    // 키보드: 스페이스 꾹 → 떼면 던지기, ←/→ 조준
    addEventListener('keydown', (e) => {
      if (!this.open || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.code === 'Space' && !e.repeat && !throwBtn.disabled) { e.preventDefault(); this.startCharge(0, null); }
      if (this.charging && e.code === 'ArrowLeft') this.charging.aim = clamp(this.charging.aim - 0.25, -1, 1);
      if (this.charging && e.code === 'ArrowRight') this.charging.aim = clamp(this.charging.aim + 0.25, -1, 1);
    });
    addEventListener('keyup', (e) => {
      if (e.code === 'Space' && this.charging && this.charging.pointer === null) this.release();
    });
  }

  private startCharge(x: number, pointer: number | null) {
    this.charging = { start: performance.now(), x, aim: 0, pointer };
    this.els.throwBtn.classList.add('charging');
    sfx.shake();
  }

  private power(): number {
    if (!this.charging) return 0;
    const t = ((performance.now() - this.charging.start) / 1000 / POWER_PERIOD) % 1;
    return t < 0.5 ? t * 2 : 2 - t * 2; // 0→1→0 삼각파: 타이밍 맞추는 재미
  }

  private release() {
    const power = this.power();
    const aim = this.charging!.aim;
    this.cancelCharge();
    this.ctx.net.send({ t: 'sicbo:throw', power, aim });
  }

  private cancelCharge() {
    this.charging = null;
    this.els.throwBtn.classList.remove('charging');
    (this.els.throwBtn.querySelector('.fill') as HTMLElement).style.width = '0';
  }

  private bet(type: SicBoBetType, value?: number) {
    const bet: SicBoBet = { type, amount: this.amount };
    if (value !== undefined) bet.value = value;
    this.ctx.net.send({ t: 'sicbo:bet', bet });
    sfx.chip();
  }

  private render() {
    if (!this.open || !this.state) return;
    const s = this.state;
    const me = this.ctx.me();
    const { amounts, tabs, board, mybets, clear, throwBtn, history } = this.els;

    for (const b of amounts.children) (b as HTMLElement).classList.toggle('on', Number((b as HTMLElement).dataset.amount) === this.amount);
    for (const b of tabs.children) (b as HTMLElement).classList.toggle('on', (b as HTMLElement).dataset.tab === this.tab);

    // 베팅 칸
    const cells: { type: SicBoBetType; value?: number; name: string; odds: string; span?: boolean }[] = [];
    if (this.tab === 'basic') {
      cells.push(
        { type: 'small', name: '스몰', odds: '합 4~10 · 1:1' },
        { type: 'big', name: '빅', odds: '합 11~17 · 1:1' },
        { type: 'odd', name: '홀', odds: '1:1' },
        { type: 'even', name: '짝', odds: '1:1' },
        { type: 'anyTriple', name: '아무 트리플', odds: PAYOUT_LABEL.anyTriple, span: true },
      );
    } else if (this.tab === 'total') {
      for (let v = 4; v <= 17; v++) cells.push({ type: 'total', value: v, name: String(v), odds: `${TOTAL_PAYOUT[v]}:1` });
    } else if (this.tab === 'single') {
      for (let v = 1; v <= 6; v++) cells.push({ type: 'single', value: v, name: pip(v), odds: '나온 개수 × 1:1' });
    } else {
      for (let v = 1; v <= 6; v++) cells.push({ type: 'double', value: v, name: `${pip(v)}${pip(v)}`, odds: PAYOUT_LABEL.double });
      for (let v = 1; v <= 6; v++) cells.push({ type: 'triple', value: v, name: `${pip(v)}${pip(v)}${pip(v)}`, odds: PAYOUT_LABEL.triple });
    }
    board.className = 'bet-grid' + (this.tab === 'total' ? ' cols-4' : this.tab === 'basic' ? '' : ' cols-3');
    board.innerHTML = '';
    const betting = s.phase === 'betting';
    const showWin = s.phase === 'result' && s.lastDice;
    for (const c of cells) {
      const el = document.createElement('button');
      el.className = 'bet';
      if (c.span) el.style.gridColumn = '1 / -1';
      el.innerHTML = `<span class="name">${c.name}</span><span class="odds">${c.odds}</span>`;
      const here = s.bets.filter((b) => b.bet.type === c.type && b.bet.value === c.value);
      const mine = here.filter((b) => b.playerId === me).reduce((a, b) => a + b.bet.amount, 0);
      if (mine) el.insertAdjacentHTML('beforeend', `<span class="stake">${mine.toLocaleString()}</span>`);
      const others = [...new Set(here.filter((b) => b.playerId !== me).map((b) => b.playerId))];
      if (others.length) {
        el.insertAdjacentHTML('beforeend', `<span class="others">${others.map((id) => `<i style="background:${this.ctx.player(id)?.color ?? '#999'}"></i>`).join('')}</span>`);
      }
      if (showWin && payout({ type: c.type, value: c.value, amount: 1 }, s.lastDice!) > 0) el.classList.add('win');
      el.disabled = !betting;
      el.onclick = () => this.bet(c.type, c.value);
      board.appendChild(el);
    }

    const myBets = s.bets.filter((b) => b.playerId === me);
    const total = myBets.reduce((a, b) => a + b.bet.amount, 0);
    mybets.textContent = myBets.length
      ? `내 베팅 ${total.toLocaleString()}칩 · ${myBets.map((b) => `${betLabel(b.bet)} ${b.bet.amount}`).join(', ')}`
      : '칩 크기를 고르고 칸을 눌러 베팅하세요';
    clear.disabled = !betting || myBets.length === 0;
    throwBtn.disabled = !betting || myBets.length === 0;
    (throwBtn.querySelector('.label') as HTMLElement).textContent = myBets.length ? '꾹 눌러서 던지기' : '베팅하면 던질 수 있어요';

    history.innerHTML = s.history
      .map((d) => {
        const sum = d[0] + d[1] + d[2];
        const triple = d[0] === d[1] && d[1] === d[2];
        return `<span class="h ${triple ? 'triple' : sum >= 11 ? 'big' : ''}">${d.join('')} = ${sum}</span>`;
      })
      .join('');
    this.renderStatus();
  }

  private renderStatus() {
    const s = this.state!;
    let text = '';
    if (s.phase === 'betting') {
      if (s.autoThrowAt) {
        const sec = Math.max(0, Math.ceil((s.autoThrowAt - performance.now()) / 1000));
        text = `베팅 중 · ${sec}초 뒤 딜러가 던져요`;
      } else text = '베팅하고 직접 주사위를 던져보세요';
    } else if (s.phase === 'rolling') {
      const who = this.playback?.throwerId;
      const name = who === 'dealer' ? '딜러' : who ? `${this.ctx.player(who)?.nickname ?? '누군가'}님` : '누군가';
      text = `🎲 ${name}${who === 'dealer' ? '가' : '이'} 던졌어요…`;
    } else if (s.lastDice) {
      const d = s.lastDice;
      const sum = d[0] + d[1] + d[2];
      const triple = d[0] === d[1] && d[1] === d[2];
      text = `결과 ${d.join(' · ')} = ${sum} ${triple ? '트리플!' : sum >= 11 ? '(빅)' : '(스몰)'}`;
    }
    this.els.status.textContent = text;
  }
}

// ───────── 주사위 모델 ─────────

const PIPS: Record<number, [number, number][]> = {
  1: [[0.5, 0.5]],
  2: [[0.27, 0.27], [0.73, 0.73]],
  3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]],
  4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
  5: [[0.25, 0.25], [0.75, 0.25], [0.5, 0.5], [0.25, 0.75], [0.75, 0.75]],
  6: [[0.27, 0.22], [0.73, 0.22], [0.27, 0.5], [0.73, 0.5], [0.27, 0.78], [0.73, 0.78]],
};

function faceTexture(n: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e8e4dc';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#fbfaf7';
  g.beginPath();
  g.roundRect(4, 4, 120, 120, 22);
  g.fill();
  // 아시아식 주사위처럼 1과 4는 빨간 눈
  g.fillStyle = n === 1 || n === 4 ? '#c8283a' : '#1d1d1f';
  const r = n === 1 ? 17 : 11;
  for (const [x, y] of PIPS[n]) {
    g.beginPath();
    g.arc(x * 128, y * 128, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let dieMaterials: THREE.Material[] | null = null;
export function makeDie(): THREE.Mesh {
  dieMaterials ??= BOX_FACE_VALUES.map((n) => new THREE.MeshStandardMaterial({ map: faceTexture(n), roughness: 0.3 }));
  return new THREE.Mesh(new THREE.BoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE), dieMaterials);
}

/** Blender 주사위를 DIE_SIZE에 맞추고 중심을 원점으로 */
export function fitDie(model: THREE.Object3D): THREE.Object3D {
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const s = DIE_SIZE / Math.max(size.x, size.y, size.z);
  const inner = model;
  inner.position.sub(center).multiplyScalar(s);
  inner.scale.multiplyScalar(s);
  const wrap = new THREE.Group();
  wrap.add(inner);
  return wrap;
}

function makeArrow(): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: '#e8b84c', transparent: true, opacity: 0.85, depthTest: false });
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.004, 0.02), m);
  shaft.position.x = 0.15;
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.07, 3), m);
  head.rotation.z = -Math.PI / 2;
  head.position.x = 0.33;
  g.add(shaft, head);
  g.position.set(-TRAY.width / 2 + 0.12, 0.01, 0);
  g.renderOrder = 5;
  return g;
}

const pip = (v: number) => '⚀⚁⚂⚃⚄⚅'[v - 1];
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
function $(id: string) {
  return document.getElementById(id)!;
}
