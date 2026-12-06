// 게임 공통 도구: 게임 패널(제목·규칙·나가기), 베팅 금액 고르기, 카드 그림, 테이블 위 3D 카드

import * as THREE from 'three';
import { SUITS, isRed, rankLabel, type Card } from '../../../shared/cards.ts';
import type { GameId } from '../../../shared/world.ts';
import { TABLE_TOP_Y } from '../../../shared/dice.ts';
import type { Net } from '../net.ts';
import { sfx } from '../ui/sound.ts';
import { RULES } from './rules.ts';
import { maxBet } from '../../../shared/limits.ts';
import { profile } from '../ui/profile.ts';

export interface GameCtx {
  net: Net;
  me(): string;
  player(id: string): { nickname: string; color: string; chips: number } | undefined;
  chips(): number;
  toast(text: string, kind?: 'big' | 'bad'): void;
  setFocus(p: THREE.Vector3 | null): void;
  table: THREE.Group;
  models: Map<string, THREE.Group>;
}

/** 각 게임 클라이언트가 구현한다 */
export abstract class ClientGame {
  abstract readonly id: GameId;
  abstract readonly title: string;
  abstract readonly sub: string;
  /** 테이블 카메라 설정 */
  view: { dist?: number; lift?: number; side?: [number, number] } = {};
  protected body!: HTMLElement;
  protected open = false;
  constructor(protected ctx: GameCtx) {}

  /** 패널 안 내 영역을 받는다 (한 번) */
  attach(body: HTMLElement) {
    this.body = body;
    this.build();
  }
  protected abstract build(): void;
  /** 서버 상태(s)·이벤트(e) */
  abstract handle(s: unknown, e: unknown): void;
  update(_dt: number) {}
  setOpen(open: boolean) {
    this.open = open;
    if (open) this.render();
  }
  protected abstract render(): void;

  protected send(a: string, d: Record<string, unknown> = {}) {
    this.ctx.net.send({ t: 'game', game: this.id, a, d });
  }
  protected get me() {
    return this.ctx.me();
  }
}

// ───────── 패널 ─────────

const $ = (id: string) => document.getElementById(id)!;

/** 화면 오른쪽(모바일은 아래) 게임 패널. 게임마다 자기 영역을 갖고, 지금 테이블 것만 보인다. */
export class GamePanel {
  readonly el = $('game-panel');
  private title = $('gp-title');
  private rules = $('gp-rules');
  private bodies = $('gp-bodies');
  private current: ClientGame | null = null;
  onExit: () => void = () => {};

  constructor() {
    $('gp-exit').onclick = () => this.onExit();
    $('gp-help').onclick = () => {
      this.rules.classList.toggle('hidden');
      $('gp-help').classList.toggle('on', !this.rules.classList.contains('hidden'));
    };
  }

  add(game: ClientGame) {
    const body = document.createElement('div');
    body.className = 'gp-body hidden';
    body.dataset.game = game.id;
    this.bodies.appendChild(body);
    game.attach(body);
  }

  show(game: ClientGame | null) {
    this.current?.setOpen(false);
    this.current = game;
    this.el.classList.toggle('hidden', !game);
    for (const b of this.bodies.children) (b as HTMLElement).classList.toggle('hidden', !game || (b as HTMLElement).dataset.game !== game.id);
    if (!game) return;
    this.title.innerHTML = `${game.title} <small>${game.sub}</small>`;
    this.el.dataset.game = game.id;
    const r = RULES[game.id];
    this.rules.innerHTML = r ? `<h4>${game.title} 하는 법</h4>${r}` : '';
    // 처음 보는 게임이면 규칙을 펼쳐 둔다
    const seen = JSON.parse(localStorage.getItem('rules-seen') ?? '[]') as string[];
    const first = !seen.includes(game.id);
    this.rules.classList.toggle('hidden', !first);
    $('gp-help').classList.toggle('on', first);
    if (first) localStorage.setItem('rules-seen', JSON.stringify([...seen, game.id]));
    game.setOpen(true);
  }
}

// ───────── 베팅 금액 ─────────

const PRESETS = [10, 50, 100, 500, 1000, 5000];
export const fmt = (n: number) => Math.floor(n).toLocaleString();
export const short = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}K` : String(n));

/** 금액 버튼 줄 + ½ / ×2. 값은 게임마다 따로 기억한다 */
/** 지금 레벨에서 한 번에 걸 수 있는 최대 칩 */
export const myBetCap = () => maxBet(profile.account?.progress.level ?? 1);

export class AmountPicker {
  private raw: number;
  /** 레벨 한도를 넘지 않는 값 */
  get value() {
    return Math.max(this.step, Math.min(this.raw, Math.floor(myBetCap() / this.step) * this.step));
  }
  readonly el = document.createElement('div');
  constructor(private key: string, private onChange: () => void = () => {}, def = 50, private step = 1) {
    this.raw = Number(localStorage.getItem(`amt-${key}`)) || def;
    this.el.className = 'amounts';
    for (const a of PRESETS) {
      const b = document.createElement('button');
      b.textContent = short(a);
      b.dataset.amount = String(a);
      b.onclick = () => this.set(a);
      this.el.appendChild(b);
    }
    const half = document.createElement('button');
    half.textContent = '½';
    half.className = 'mini';
    half.onclick = () => this.set(Math.max(this.step, Math.floor(this.value / 2)));
    const dbl = document.createElement('button');
    dbl.textContent = '×2';
    dbl.className = 'mini';
    dbl.onclick = () => this.set(Math.min(myBetCap(), this.value * 2));
    this.el.append(half, dbl);
    this.paint();
  }
  set(v: number) {
    v = Math.max(this.step, Math.round(v / this.step) * this.step);
    if (v > myBetCap()) {
      v = Math.floor(myBetCap() / this.step) * this.step;
      document.dispatchEvent(new CustomEvent('casino:toast', { detail: `지금 레벨에서는 한 번에 ${myBetCap().toLocaleString()}칩까지예요` }));
    }
    this.raw = v;
    localStorage.setItem(`amt-${this.key}`, String(v));
    this.paint();
    sfx.tick();
    this.onChange();
  }
  private paint() {
    for (const b of this.el.children) {
      const el = b as HTMLElement;
      if (el.dataset.amount) {
        el.classList.toggle('on', Number(el.dataset.amount) === this.value);
        el.classList.toggle('over', Number(el.dataset.amount) > myBetCap());
      }
    }
    this.el.dataset.value = short(this.value);
  }
}

// ───────── 카드 그림 (패널) ─────────

export function cardHtml(c: Card | null, extra = ''): string {
  if (!c) return `<span class="pc back ${extra}"></span>`;
  return `<span class="pc ${isRed(c) ? 'red' : ''} ${extra}"><b>${rankLabel(c.r)}</b><i>${SUITS[c.s]}</i></span>`;
}
export const cardsHtml = (cs: (Card | null)[], extra = '') => `<span class="pcs">${cs.map((c) => cardHtml(c, extra)).join('')}</span>`;

/** 작은 HTML 조각 만들기 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

/** 남은 시간 문구 */
export const secs = (ms: number) => `${Math.ceil(ms / 1000)}초`;

/** 상대 시간 → 내 시계 기준 마감 시각 */
export const deadline = (ms: number | null) => (ms === null ? null : performance.now() + ms);

// ───────── 3D 카드 ─────────

const CARD_W = 0.13;
const CARD_H = 0.188;
const texCache = new Map<string, THREE.Texture>();

function cardTexture(c: Card | null): THREE.Texture {
  const key = c ? `${c.r}-${c.s}` : 'back';
  let t = texCache.get(key);
  if (t) return t;
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 184;
  const g = cv.getContext('2d')!;
  const r = 12;
  g.beginPath();
  g.roundRect(2, 2, 124, 180, r);
  if (!c) {
    const grad = g.createLinearGradient(0, 0, 128, 184);
    grad.addColorStop(0, '#5a0f1c');
    grad.addColorStop(1, '#2a0610');
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = '#d4af37';
    g.lineWidth = 5;
    g.stroke();
    g.strokeStyle = 'rgba(212,175,55,.45)';
    g.lineWidth = 2;
    for (let i = -184; i < 184; i += 14) {
      g.beginPath();
      g.moveTo(10 + i, 10);
      g.lineTo(10 + i + 164, 174);
      g.stroke();
    }
    g.fillStyle = '#d4af37';
    g.font = 'bold 44px serif';
    g.textAlign = 'center';
    g.fillText('♛', 64, 108);
  } else {
    g.fillStyle = '#fbf8f1';
    g.fill();
    g.strokeStyle = '#c9c1b0';
    g.lineWidth = 2;
    g.stroke();
    const col = isRed(c) ? '#c8102e' : '#16161c';
    g.fillStyle = col;
    g.textAlign = 'center';
    g.font = 'bold 40px Georgia, serif';
    g.fillText(rankLabel(c.r), 28, 46);
    g.font = '30px serif';
    g.fillText(SUITS[c.s], 28, 78);
    g.font = '78px serif';
    g.fillText(SUITS[c.s], 72, 140);
  }
  t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
cardGeo.rotateX(-Math.PI / 2);

interface Live { mesh: THREE.Mesh; key: string; from: THREE.Vector3; to: THREE.Vector3; t: number; rotY: number }

/**
 * 테이블 위에 카드를 깐다. slots 이름별로 카드 줄을 주면, 바뀐 카드만 딜러 쪽에서 날아온다.
 * 좌표는 테이블 로컬 (x 오른쪽, z 플레이어 쪽).
 */
export class TableCards {
  private root = new THREE.Group();
  private live = new Map<string, Live>();
  private dealer: THREE.Vector3;
  constructor(table: THREE.Group, depth: number, private y = TABLE_TOP_Y + 0.004) {
    table.add(this.root);
    this.root.userData.dynamic = true;
    this.dealer = new THREE.Vector3(0.4, y + 0.1, -depth / 2 + 0.15);
  }

  /** rows: 이름 → {카드들, 시작 x, z, 간격, 회전} */
  set(rows: Record<string, { cards: (Card | null)[]; x: number; z: number; gap?: number; rotY?: number; scale?: number }>) {
    const keep = new Set<string>();
    let delay = 0;
    for (const [name, row] of Object.entries(rows)) {
      const gap = row.gap ?? CARD_W * 1.15;
      row.cards.forEach((c, i) => {
        const id = `${name}:${i}`;
        keep.add(id);
        const key = c ? `${c.r}-${c.s}` : 'back';
        const to = new THREE.Vector3(row.x + i * gap, this.y + i * 0.0006, row.z);
        let l = this.live.get(id);
        if (l && l.key === key) {
          l.to.copy(to);
          return;
        }
        if (l && l.key === 'back' && key !== 'back') {
          // 뒤집기: 같은 자리에서 앞면으로
          (l.mesh.material as THREE.MeshStandardMaterial).map = cardTexture(c);
          l.key = key;
          l.mesh.rotation.z = Math.PI;
          l.t = 1;
          return;
        }
        if (l) this.drop(id);
        const mesh = new THREE.Mesh(cardGeo, new THREE.MeshStandardMaterial({ map: cardTexture(c), roughness: 0.55, side: THREE.DoubleSide }));
        mesh.scale.setScalar(row.scale ?? 1);
        mesh.castShadow = true;
        mesh.position.copy(this.dealer);
        this.root.add(mesh);
        l = { mesh, key, from: this.dealer.clone(), to, t: -delay, rotY: row.rotY ?? 0 };
        delay += 0.18;
        this.live.set(id, l);
      });
    }
    for (const id of [...this.live.keys()]) if (!keep.has(id)) this.drop(id);
  }

  clear() {
    for (const id of [...this.live.keys()]) this.drop(id);
  }

  private drop(id: string) {
    const l = this.live.get(id)!;
    l.mesh.removeFromParent();
    (l.mesh.material as THREE.Material).dispose();
    this.live.delete(id);
  }

  update(dt: number) {
    for (const l of this.live.values()) {
      if (l.t < 1) {
        const before = l.t;
        l.t = Math.min(1, l.t + dt * 2.6);
        if (before <= 0 && l.t > 0) sfx.card();
        const k = Math.max(0, l.t);
        const e = 1 - Math.pow(1 - k, 3);
        l.mesh.position.lerpVectors(l.from, l.to, e);
        l.mesh.position.y += Math.sin(k * Math.PI) * 0.08;
        l.mesh.rotation.y = l.rotY + (1 - e) * 2.4;
      } else {
        l.mesh.position.lerp(l.to, Math.min(1, dt * 10));
        l.mesh.rotation.y = l.rotY;
      }
      // 뒤집기 애니메이션
      if (l.mesh.rotation.z > 0) l.mesh.rotation.z = Math.max(0, l.mesh.rotation.z - dt * 9);
    }
  }
}

/** 테이블 위에 칩 더미 (베팅 표시) */
export class ChipPiles {
  private root = new THREE.Group();
  private piles = new Map<string, THREE.Group>();
  private static geo = new THREE.CylinderGeometry(0.022, 0.022, 0.007, 20);
  private static mats = ['#e8604c', '#4c9be8', '#5cc98a', '#111', '#a66be0', '#e8b84c'].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.1 }),
  );
  constructor(table: THREE.Group, private y = TABLE_TOP_Y + 0.004) {
    table.add(this.root);
    this.root.userData.dynamic = true;
  }
  /** key → [x, z, 금액] */
  set(items: Record<string, [number, number, number]>) {
    for (const [k, g] of this.piles) if (!items[k]) {
      g.removeFromParent();
      this.piles.delete(k);
    }
    for (const [k, [x, z, amount]] of Object.entries(items)) {
      const n = Math.min(12, Math.max(1, Math.ceil(Math.log10(amount + 1) * 2.5)));
      let g = this.piles.get(k);
      if (g && g.children.length === n) {
        g.position.set(x, this.y, z);
        continue;
      }
      g?.removeFromParent();
      g = new THREE.Group();
      const tier = Math.min(5, Math.floor(Math.log10(Math.max(1, amount))));
      for (let i = 0; i < n; i++) {
        const c = new THREE.Mesh(ChipPiles.geo, ChipPiles.mats[(tier + (i % 2)) % 6]);
        c.position.set((Math.random() - 0.5) * 0.004, 0.0035 + i * 0.0072, (Math.random() - 0.5) * 0.004);
        c.castShadow = true;
        g.add(c);
      }
      g.position.set(x, this.y, z);
      this.root.add(g);
      this.piles.set(k, g);
    }
  }
}
