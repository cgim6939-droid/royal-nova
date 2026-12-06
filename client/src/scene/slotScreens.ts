// 홀 3D 슬롯머신 화면: 릴 3개에 진짜 심볼이 보이고, 가끔 혼자 돌아간다(손님 끌기).
// 내가 슬롯을 돌리면 가운데 기계가, 같은 방의 다른 사람이 돌리면 그 사람 몫의 기계가 진짜 결과로 돌아간다.

import * as THREE from 'three';
import { SLOT_SYMBOLS } from '../../../shared/games.ts';

const W = 384, H = 276, CELL = H / 3, COL = W / 3;
const N = SLOT_SYMBOLS.length;
const rnd = () => Math.floor(Math.random() * N);

interface Reel {
  /** 위에서부터 보이는 3칸 */
  syms: number[];
  /** 위에서 들어오는 다음 칸 */
  next: number;
  /** 0~1 칸만큼 내려간 정도 */
  off: number;
  speed: number;
  /** 이 시간이 지나면 멈출 준비 */
  stopAt: number;
  target: number[] | null;
  spinning: boolean;
  /** 멈출 때 살짝 튕기는 연출 (초) */
  bounce: number;
  /** 멈출 때 위에서 들여보낼 결과 심볼 (아래 칸부터) */
  queue: number[] | null;
}

interface Machine {
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  reels: Reel[];
  dirty: boolean;
  /** 멈추면 금테 반짝임을 켤지 */
  pendingWin: boolean;
  /** 금테 반짝임 남은 시간 */
  win: number;
  /** 사람이 마지막으로 돌린 시각 (그동안은 혼자 돌지 않는다) */
  real: number;
}

const machines: Machine[] = [];
let clock = 0;
let idleIn = 4;

function makeMachine(): { mesh: THREE.Mesh; m: Machine } {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const reels: Reel[] = [0, 1, 2].map(() => ({ syms: [rnd(), rnd(), rnd()], next: rnd(), off: 0, speed: 0, stopAt: 0, target: null, spinning: false, bounce: 0, queue: null }));
  const m: Machine = { ctx, tex, reels, dirty: true, pendingWin: false, win: 0, real: -99 };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.4), new THREE.MeshBasicMaterial({ map: tex }));
  mesh.userData.noShadow = true;
  mesh.userData.dynamic = true;
  mesh.name = 'slotScreen';
  draw(m);
  return { mesh, m };
}

function draw(m: Machine) {
  const c = m.ctx;
  c.fillStyle = '#f6f1e4';
  c.fillRect(0, 0, W, H);
  c.font = `${Math.floor(CELL * 0.62)}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  m.reels.forEach((r, i) => {
    const x = i * COL;
    c.save();
    c.beginPath();
    c.rect(x, 0, COL, H);
    c.clip();
    const bob = r.bounce > 0 ? Math.sin(r.bounce * 26) * r.bounce * 26 : 0;
    const list = [r.next, ...r.syms];
    list.forEach((s, k) => {
      const y = (k - 1 + r.off) * CELL + CELL / 2 + bob;
      if (r.spinning && r.speed > 6) {
        // 빨리 돌 때는 위아래로 번진 느낌
        c.globalAlpha = 0.35;
        c.fillText(SLOT_SYMBOLS[s], x + COL / 2, y - CELL * 0.18);
        c.fillText(SLOT_SYMBOLS[s], x + COL / 2, y + CELL * 0.18);
        c.globalAlpha = 1;
      } else c.fillText(SLOT_SYMBOLS[s], x + COL / 2, y);
    });
    c.restore();
  });
  // 원통처럼 보이도록 위아래 그늘
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(20,14,6,.55)');
  g.addColorStop(0.22, 'rgba(20,14,6,0)');
  g.addColorStop(0.78, 'rgba(20,14,6,0)');
  g.addColorStop(1, 'rgba(20,14,6,.55)');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // 릴 사이 금색 칸막이
  c.fillStyle = '#b8902f';
  for (let i = 1; i < 3; i++) c.fillRect(i * COL - 3, 0, 6, H);
  // 가운데 당첨선
  c.strokeStyle = 'rgba(208,68,55,.55)';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(0, H / 2);
  c.lineTo(W, H / 2);
  c.stroke();
  // 당첨: 금테가 깜빡인다
  if (m.win > 0) {
    c.strokeStyle = `rgba(255,207,90,${0.55 + 0.45 * Math.sin(m.win * 14)})`;
    c.lineWidth = 14;
    c.strokeRect(7, 7, W - 14, H - 14);
  }
  m.tex.needsUpdate = true;
  m.dirty = false;
}

/** grid[r] = r번째 릴의 위→아래 3칸. 없으면 아무 결과로 멈춘다 */
function spin(m: Machine, grid?: number[][], secs = 1.4, won = false) {
  m.pendingWin = won;
  m.win = 0;
  if (grid) m.real = clock;
  m.reels.forEach((r, i) => {
    r.spinning = true;
    r.speed = 14;
    r.stopAt = clock + secs + i * 0.35;
    r.target = grid?.[i] ? [...grid[i]] : [rnd(), rnd(), rnd()];
    r.bounce = 0;
    r.queue = null;
  });
}

/** 모델(또는 기본 도형)의 슬롯 기계마다 화면을 붙인다 */
export function attachSlotScreens(table: THREE.Object3D) {
  machines.length = 0;
  for (let i = 0; i < 5; i++) {
    const node = table.getObjectByName(`slot_${i}`);
    if (!node) continue;
    // 모델 안의 흰 원통 릴은 유리 밖으로 튀어나와 하얗게만 보여서 뺀다
    for (let k = 0; k < 3; k++) {
      const reel = node.getObjectByName(`slot_${i}_reel_${k}`);
      reel?.removeFromParent(); // 숨기기만 하면 정적 병합 때 다시 합쳐진다
    }
    const { mesh, m } = makeMachine();
    mesh.position.set(0, 1.25, 0.386);
    node.add(mesh);
    machines.push(m);
  }
}

export function updateSlotScreens(dt: number) {
  if (!machines.length) return;
  clock += dt;
  // 아무도 안 돌릴 때도 가끔 한 대씩 돌아간다
  idleIn -= dt;
  if (idleIn <= 0) {
    idleIn = 3 + Math.random() * 5;
    const m = machines[Math.floor(Math.random() * machines.length)];
    if (!m.reels.some((r) => r.spinning) && clock - m.real > 12) spin(m, undefined, 1 + Math.random());
  }
  for (const m of machines) {
    if (m.win > 0) {
      m.win = Math.max(0, m.win - dt);
      m.dirty = true;
    }
    for (const r of m.reels) {
      if (r.bounce > 0) {
        r.bounce = Math.max(0, r.bounce - dt);
        m.dirty = true;
      }
      if (!r.spinning) continue;
      m.dirty = true;
      const stopping = clock >= r.stopAt;
      if (stopping) r.speed = Math.max(5, r.speed - dt * 20);
      r.off += r.speed * dt;
      while (r.off >= 1) {
        r.off -= 1;
        r.syms = [r.next, r.syms[0], r.syms[1]];
        // 멈출 때가 되면 결과 심볼을 아래에서부터 차례로 들여보낸다
        if (stopping && r.target) {
          const t = r.target;
          r.queue ??= [t[2], t[1], t[0]];
          if (!r.queue.length && r.syms[0] === t[0] && r.syms[1] === t[1] && r.syms[2] === t[2]) {
            r.off = 0;
            r.spinning = false;
            r.speed = 0;
            r.target = null;
            r.queue = null;
            r.bounce = 0.12;
            break;
          }
          r.next = r.queue.length ? r.queue.shift()! : rnd();
        } else r.next = rnd();
      }
    }
    if (m.pendingWin && !m.reels.some((r) => r.spinning)) {
      m.pendingWin = false;
      m.win = 2.6;
    }
    if (m.dirty) draw(m);
  }
}

/** 다른 사람 id → 그 사람이 쓰는 기계. 가운데(2번)는 내 자리 */
const seats = new Map<string, number>();
function seatOf(id: string) {
  let k = seats.get(id);
  if (k !== undefined) return k;
  const others = [0, 1, 3, 4];
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const taken = new Set(seats.values());
  // 겹치면 빈 기계로 (다 차면 그냥 겹친다)
  k = others[h % 4];
  for (let i = 0; i < 4 && taken.has(k); i++) k = others[(h + i + 1) % 4];
  seats.set(id, k);
  return k;
}

export interface SlotSpin {
  grid: number[][];
  won: number;
  /** 다른 사람이면 그 사람 id, 나면 null */
  who: string | null;
}

addEventListener('casino:slot3d', (e) => {
  const d = (e as CustomEvent<SlotSpin>).detail;
  const m = machines[d.who ? seatOf(d.who) : 2] ?? machines[0];
  if (m) spin(m, d.grid, 1.2, d.won > 0);
});

/** 방을 나간 사람의 자리를 비운다 */
export function freeSlotSeat(id: string) {
  seats.delete(id);
}
