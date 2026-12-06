// 게임 공통 규칙: 베팅 한도, 하우스 게임 배당 계산 (서버가 결과를 정하고 클라이언트는 표시만 한다)

import type { Card } from './cards.ts';

export const MIN_BET = 1;
export const MAX_BET = 1_000_000;
export const isBet = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= MIN_BET && (n as number) <= MAX_BET;

// ───────── 슬롯 (3×3, 5라인) ─────────

export const SLOT_SYMBOLS = ['🍒', '🍋', '🔔', '⭐', '💎', '7️⃣'];
export const SLOT_WEIGHTS = [7, 6, 4, 3, 2, 1];
/** 같은 그림 3개일 때 라인 베팅의 몇 배 */
export const SLOT_PAY = [7, 12, 25, 50, 100, 500];
/** 체리 2개(앞의 두 칸) */
export const SLOT_CHERRY_PAIR = 2;
/** 가로 3줄 + 대각선 2줄: 각 줄의 [릴, 줄] */
export const SLOT_LINES: [number, number][][] = [
  [[0, 1], [1, 1], [2, 1]],
  [[0, 0], [1, 0], [2, 0]],
  [[0, 2], [1, 2], [2, 2]],
  [[0, 0], [1, 1], [2, 2]],
  [[0, 2], [1, 1], [2, 0]],
];

/** grid[릴][줄] → 줄마다 배수 */
export function slotWins(grid: number[][]): { line: number; mult: number }[] {
  const out: { line: number; mult: number }[] = [];
  SLOT_LINES.forEach((cells, line) => {
    const [a, b, c] = cells.map(([r, row]) => grid[r][row]);
    if (a === b && b === c) out.push({ line, mult: SLOT_PAY[a] });
    else if (a === 0 && b === 0) out.push({ line, mult: SLOT_CHERRY_PAIR });
  });
  return out;
}

// ───────── 플링코 (12줄) ─────────

export const PLINKO_ROWS = 12;
/** 3D 플링코 판 치수: 핀 간격, 줄 간격, 맨 윗줄 높이, 앞뒤 위치 */
export const PLINKO_3D = { gap: 0.1, rowGap: 0.12, top: 2.22, z: 0.1 };
export type PlinkoRisk = 'low' | 'mid' | 'high';
export const PLINKO_PAY: Record<PlinkoRisk, number[]> = {
  low: [9, 3, 1.5, 1.3, 1.1, 0.9, 0.5, 0.9, 1.1, 1.3, 1.5, 3, 9],
  mid: [30, 10, 3.8, 1.9, 1, 0.6, 0.3, 0.6, 1, 1.9, 3.8, 10, 30],
  high: [160, 22, 7.5, 1.9, 0.6, 0.2, 0.2, 0.2, 0.6, 1.9, 7.5, 22, 160],
};

// ───────── 블랙잭 ─────────

export interface BlackjackView {
  phase: 'idle' | 'player' | 'done';
  hands: { cards: Card[]; bet: number; done: boolean; doubled: boolean; result?: 'win' | 'lose' | 'push' | 'blackjack' | 'bust' }[];
  active: number;
  /** 플레이어 차례에는 두 번째 카드가 null(뒷면) */
  dealer: (Card | null)[];
  won: number;
}

// ───────── 마인스 (5×5) ─────────

export const MINES_CELLS = 25;
export const MINES_EDGE = 0.94;
/** 지뢰 m개에서 k칸을 무사히 열었을 때 배수 */
export function minesMultiplier(m: number, k: number): number {
  let p = 1;
  for (let i = 0; i < k; i++) p *= (MINES_CELLS - m - i) / (MINES_CELLS - i);
  return k === 0 ? 1 : Math.floor((MINES_EDGE / p) * 100) / 100;
}

export interface MinesState {
  active: boolean;
  bet: number;
  mines: number;
  revealed: number[];
  /** 끝났을 때만 공개 */
  bombs: number[] | null;
  multiplier: number;
  result: 'win' | 'lose' | null;
}

// ───────── 키노 (1~40 중 최대 10개 선택, 10개 추첨) ─────────

export const KENO_NUMBERS = 40;
export const KENO_DRAW = 10;
/** KENO_PAY[고른 개수][맞힌 개수] = 배수 */
export const KENO_PAY: Record<number, Record<number, number>> = {
  1: { 1: 3.8 },
  2: { 2: 8.4, 1: 1.2 },
  3: { 3: 34, 2: 3.9 },
  4: { 4: 78, 3: 8.7, 2: 2 },
  5: { 5: 280, 4: 28, 3: 5.1, 2: 0.6 },
  6: { 6: 750, 5: 93, 4: 14, 3: 3.1 },
  7: { 7: 1870, 6: 280, 5: 39, 4: 6.2, 3: 1.9 },
  8: { 8: 3890, 7: 840, 6: 120, 5: 20, 4: 4.2, 3: 0.8 },
  9: { 9: 8230, 8: 2260, 7: 340, 6: 57, 5: 11, 4: 3.8 },
  10: { 10: 12110, 9: 4400, 8: 730, 7: 130, 6: 26, 5: 5.9, 4: 2.2, 0: 2.9 },
};
export const kenoMultiplier = (picks: number, hits: number) => KENO_PAY[picks]?.[hits] ?? 0;

// ───────── 하이로우 ─────────

export const HILO_EDGE = 0.95;
/** 다음 카드가 '같거나 높을' / '같거나 낮을' 확률 (A=1 ... K=13) */
export const hiloChance = (rank: number, dir: 'hi' | 'lo') => (dir === 'hi' ? (14 - rank) / 13 : rank / 13);
export const hiloStep = (rank: number, dir: 'hi' | 'lo') => HILO_EDGE / hiloChance(rank, dir);

export interface HiloState {
  active: boolean;
  bet: number;
  card: Card | null;
  history: Card[];
  multiplier: number;
  result: 'win' | 'lose' | null;
}

// ───────── 룰렛 (유럽식 0~36) ─────────

export const WHEEL_ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const REDS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export type RouletteBetType = 'straight' | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high' | 'dozen' | 'column';
export interface RouletteBet { type: RouletteBetType; value?: number; amount: number }
export const ROULETTE_PAY: Record<RouletteBetType, number> = { straight: 35, red: 1, black: 1, odd: 1, even: 1, low: 1, high: 1, dozen: 2, column: 2 };

export function rouletteWins(b: { type: RouletteBetType; value?: number }, n: number): boolean {
  if (b.type === 'straight') return b.value === n;
  if (n === 0) return false;
  switch (b.type) {
    case 'red': return REDS.has(n);
    case 'black': return !REDS.has(n);
    case 'odd': return n % 2 === 1;
    case 'even': return n % 2 === 0;
    case 'low': return n <= 18;
    case 'high': return n >= 19;
    case 'dozen': return Math.ceil(n / 12) === b.value;
    case 'column': return ((n - 1) % 3) + 1 === b.value;
  }
  return false;
}
export function validRouletteBet(b: RouletteBet): boolean {
  if (!isBet(b.amount) || !(b.type in ROULETTE_PAY)) return false;
  if (b.type === 'straight') return Number.isInteger(b.value) && b.value! >= 0 && b.value! <= 36;
  if (b.type === 'dozen' || b.type === 'column') return b.value === 1 || b.value === 2 || b.value === 3;
  return b.value === undefined;
}
export function rouletteLabel(b: { type: RouletteBetType; value?: number }): string {
  const names: Record<RouletteBetType, string> = { straight: '', red: '빨강', black: '검정', odd: '홀', even: '짝', low: '1-18', high: '19-36', dozen: '', column: '' };
  if (b.type === 'straight') return `${b.value}번`;
  if (b.type === 'dozen') return ['1-12', '13-24', '25-36'][b.value! - 1];
  if (b.type === 'column') return `${b.value}열`;
  return names[b.type];
}

// ───────── 바카라 ─────────

export type BaccaratSide = 'player' | 'banker' | 'tie';
export const BACCARAT_PAY: Record<BaccaratSide, number> = { player: 1, banker: 0.95, tie: 8 };

/** 표준 3번째 카드 규칙으로 패를 돌린다 (draw 는 카드 한 장씩 뽑는 함수) */
export function dealBaccarat(draw: () => Card): { player: Card[]; banker: Card[]; winner: BaccaratSide } {
  const pt = (cs: Card[]) => cs.reduce((s, c) => s + (c.r === 14 ? 1 : c.r >= 10 ? 0 : c.r), 0) % 10;
  const player = [draw(), draw()];
  const banker = [draw(), draw()];
  const p0 = pt(player), b0 = pt(banker);
  if (p0 < 8 && b0 < 8) {
    let p3: Card | null = null;
    if (p0 <= 5) {
      p3 = draw();
      player.push(p3);
    }
    const b = pt(banker);
    let bankerDraws: boolean;
    if (!p3) bankerDraws = b <= 5;
    else {
      const v = p3.r === 14 ? 1 : p3.r >= 10 ? 0 : p3.r;
      bankerDraws = b <= 2 || (b === 3 && v !== 8) || (b === 4 && v >= 2 && v <= 7) || (b === 5 && v >= 4 && v <= 7) || (b === 6 && (v === 6 || v === 7));
    }
    if (bankerDraws) banker.push(draw());
  }
  const p = pt(player), b = pt(banker);
  return { player, banker, winner: p > b ? 'player' : b > p ? 'banker' : 'tie' };
}

// ───────── 크랩스 (주사위 2개) ─────────

export type CrapsBetType = 'pass' | 'dontpass' | 'field' | 'any7' | 'anycraps';
export const CRAPS_LABEL: Record<CrapsBetType, string> = { pass: '패스 라인', dontpass: '돈트 패스', field: '필드', any7: '애니 7', anycraps: '애니 크랩스' };
export const CRAPS_ODDS: Record<CrapsBetType, string> = { pass: '1:1', dontpass: '1:1', field: '1:1 · 2·12는 2:1', any7: '4:1', anycraps: '7:1' };

/**
 * 한 번 굴렸을 때 베팅 하나의 결과.
 * 'win'/'lose'/'push' 면 정산, null 이면 계속 (포인트가 정해진 패스/돈트패스).
 * 돌려주는 값은 '돌려받는 총액'(원금 포함).
 */
export function crapsSettle(type: CrapsBetType, amount: number, point: number | null, sum: number): number | null {
  switch (type) {
    case 'field':
      return sum === 2 || sum === 12 ? amount * 3 : [3, 4, 9, 10, 11].includes(sum) ? amount * 2 : 0;
    case 'any7':
      return sum === 7 ? amount * 5 : 0;
    case 'anycraps':
      return sum === 2 || sum === 3 || sum === 12 ? amount * 8 : 0;
    case 'pass':
      if (point === null) return sum === 7 || sum === 11 ? amount * 2 : [2, 3, 12].includes(sum) ? 0 : null;
      return sum === point ? amount * 2 : sum === 7 ? 0 : null;
    case 'dontpass':
      if (point === null) return sum === 2 || sum === 3 ? amount * 2 : sum === 12 ? amount : sum === 7 || sum === 11 ? 0 : null;
      return sum === 7 ? amount * 2 : sum === point ? 0 : null;
  }
}

// ───────── 크래시 ─────────

/** 경과 ms → 배수. 10초에 약 2배, 30초에 약 8배 */
export const CRASH_RATE = 0.00007;
export const crashMultiplier = (ms: number) => Math.floor(Math.exp(CRASH_RATE * Math.max(0, ms)) * 100) / 100;
export const crashTimeFor = (mult: number) => Math.log(mult) / CRASH_RATE;
/** 하우스 몫 6%: 6% 확률로 1.00배에서 바로 터진다 */
export function crashPoint(u: number): number {
  const v = Math.floor(94 / (1 - u)) / 100;
  return Math.max(1, Math.min(v, 1000));
}

// ───────── 경마 ─────────

export const HORSES = [
  { name: '번개', color: '#e8604c' },
  { name: '흑진주', color: '#2b2b30' },
  { name: '황금마차', color: '#e8b84c' },
  { name: '푸른바람', color: '#4c9be8' },
  { name: '백설', color: '#f4f1ea' },
  { name: '자수정', color: '#a66be0' },
];
export const RACE_LENGTH = 100;
export const RACE_HZ = 10;

// ───────── 머니 휠 ─────────
// 62칸짜리 큰 바퀴. 칸에 적힌 배수(원금 포함)를 받는다. 칸 수 × 배수 ≈ 60 이라 돌려받는 비율은 약 97% (7배만 90%).

export type WheelKind = 'x2' | 'x3' | 'x7' | 'x20' | 'x60';
export const WHEEL_KINDS: { id: WheelKind; mult: number; count: number; label: string; color: string; name: string }[] = [
  { id: 'x2', mult: 2, count: 30, label: '2', color: '#e9e2cf', name: '2배' },
  { id: 'x3', mult: 3, count: 20, label: '3', color: '#4c9be8', name: '3배' },
  { id: 'x7', mult: 7, count: 8, label: '7', color: '#5cc98a', name: '7배' },
  { id: 'x20', mult: 20, count: 3, label: '20', color: '#e8604c', name: '20배' },
  { id: 'x60', mult: 60, count: 1, label: '👑', color: '#ffd166', name: '👑 60배' },
];
export const WHEEL_N = WHEEL_KINDS.reduce((s, k) => s + k.count, 0);
export const WHEEL_KIND_BY_ID = Object.fromEntries(WHEEL_KINDS.map((k) => [k.id, k])) as Record<WheelKind, (typeof WHEEL_KINDS)[number]>;

/** 칸 순서: 같은 배수가 몰리지 않게 고르게 섞는다 (매번 같은 배치) */
export const WHEEL_SEGMENTS: WheelKind[] = (() => {
  const placed = WHEEL_KINDS.map(() => 0);
  const out: WheelKind[] = [];
  for (let i = 0; i < WHEEL_N; i++) {
    let best = 0;
    let score = -Infinity;
    WHEEL_KINDS.forEach((k, j) => {
      const s = ((i + 1) * k.count) / WHEEL_N - placed[j];
      if (placed[j] < k.count && s > score) {
        best = j;
        score = s;
      }
    });
    placed[best]++;
    out.push(WHEEL_KINDS[best].id);
  }
  return out;
})();

// ───────── 드래곤 타이거: 카드 한 장씩, 높은 쪽이 이긴다 (A=1 ~ K=13) ─────────
export type DragonSide = 'dragon' | 'tiger' | 'tie';
/** 이익 배수 (원금 제외). 타이면 드래곤·타이거 베팅은 절반만 돌려준다 */
export const DRAGON_PAY: Record<DragonSide, number> = { dragon: 1, tiger: 1, tie: 8 };
export const dragonRank = (c: Card) => (c.r === 14 ? 1 : c.r);
export function dragonWinner(dragon: Card, tiger: Card): DragonSide {
  const a = dragonRank(dragon), b = dragonRank(tiger);
  return a === b ? 'tie' : a > b ? 'dragon' : 'tiger';
}
/** 한 베팅의 돌려받는 총액 (원금 포함) */
export function dragonPayout(side: DragonSide, amount: number, winner: DragonSide): number {
  if (side === winner) return amount + amount * DRAGON_PAY[side];
  if (winner === 'tie') return Math.floor(amount / 2);
  return 0;
}

// ───────── 비디오 포커 (잭스 오어 베터) ─────────
export type PokerHand = 'royal' | 'sflush' | 'four' | 'full' | 'flush' | 'straight' | 'three' | 'twopair' | 'jacks' | 'none';
/** 돌려받는 배수 (원금 포함). 8/5 페이테이블(환수율 약 97%) · 로열은 800배 */
export const VPOKER_PAY: Record<PokerHand, number> = { royal: 800, sflush: 50, four: 25, full: 7, flush: 5, straight: 4, three: 3, twopair: 2, jacks: 1, none: 0 };
export const VPOKER_NAME: Record<PokerHand, string> = {
  royal: '로열 플러시', sflush: '스트레이트 플러시', four: '포카드', full: '풀하우스', flush: '플러시',
  straight: '스트레이트', three: '트리플', twopair: '투페어', jacks: '잭 이상 원페어', none: '노 페어',
};
export const VPOKER_ORDER: PokerHand[] = ['royal', 'sflush', 'four', 'full', 'flush', 'straight', 'three', 'twopair', 'jacks'];

export function pokerHand(cards: Card[]): PokerHand {
  const rs = cards.map((c) => c.r).sort((a, b) => a - b);
  const flush = cards.every((c) => c.s === cards[0].s);
  const uniq = [...new Set(rs)];
  const wheel = uniq.length === 5 && rs.join() === '2,3,4,5,14';
  const straight = uniq.length === 5 && (rs[4] - rs[0] === 4 || wheel);
  if (straight && flush) return rs[0] === 10 ? 'royal' : 'sflush';
  const counts = new Map<number, number>();
  for (const r of rs) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.values()].sort((a, b) => b - a);
  if (groups[0] === 4) return 'four';
  if (groups[0] === 3 && groups[1] === 2) return 'full';
  if (flush) return 'flush';
  if (straight) return 'straight';
  if (groups[0] === 3) return 'three';
  if (groups[0] === 2 && groups[1] === 2) return 'twopair';
  if (groups[0] === 2) {
    const pair = [...counts].find(([, n]) => n === 2)![0];
    if (pair >= 11) return 'jacks';
  }
  return 'none';
}

export interface VpokerState {
  /** 'deal' = 카드를 받고 고르는 중 */
  phase: 'idle' | 'deal' | 'done';
  bet: number;
  cards: Card[];
  held: boolean[];
  hand: PokerHand | null;
  won: number;
}

// ───────── 타워: 층마다 칸 중 하나(또는 여럿)에 함정, 안전한 칸을 밟고 올라간다 ─────────
export type TowerLevel = 'easy' | 'mid' | 'hard';
export const TOWER_FLOORS = 9;
/** 층마다 칸 수와 함정 수 */
export const TOWER_CFG: Record<TowerLevel, { cols: number; traps: number; name: string }> = {
  easy: { cols: 4, traps: 1, name: '쉬움' },
  mid: { cols: 3, traps: 1, name: '보통' },
  hard: { cols: 3, traps: 2, name: '어려움' },
};
export const TOWER_EDGE = 0.94;
/** floors층을 오른 뒤의 배수 */
export function towerMultiplier(level: TowerLevel, floors: number): number {
  if (floors <= 0) return 1;
  const { cols, traps } = TOWER_CFG[level];
  const p = Math.pow((cols - traps) / cols, floors);
  return Math.floor((TOWER_EDGE / p) * 100) / 100;
}
export interface TowerState {
  active: boolean;
  bet: number;
  level: TowerLevel;
  /** 밟은 칸 (층 순서대로) */
  path: number[];
  /** 끝난 뒤 공개되는 층별 함정 위치 */
  traps: number[][] | null;
  multiplier: number;
  result: 'win' | 'lose' | null;
}
