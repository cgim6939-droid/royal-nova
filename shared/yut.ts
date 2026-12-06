// 윷놀이 규칙: 판(29칸), 지름길, 윷 던지기, 말 이동. 서버(판정)와 화면(미리보기)이 같이 쓴다.
//
// 칸 번호: 바깥 0~19 (0 = 출발·참먹이, 오른쪽 아래 모서리에서 시계 반대 방향으로 위로)
//   모서리 5(오른쪽 위), 10(왼쪽 위), 15(왼쪽 아래)
//   지름길 A: 5 → 20 → 21 → 22(방) → 23 → 24 → 15
//   지름길 B: 10 → 25 → 26 → 22(방) → 27 → 28 → 0
// 모서리(5, 10)나 방(22)에 "멈춘" 말은 다음에 지름길로 들어간다.
// 참먹이(0)에 멈춘 말은 한 칸이라도 더 가야 난다. 0을 지나치면 바로 난다.

export const YUT = {
  seats: 4,
  pieces: 2,
  turnMs: 20_000,
  lobbyMs: 90_000,
  cut: 0.05,
  fees: [0, 100, 500, 1000, 5000],
  /** 윷가락이 멍석 밖으로 떨어지는 '낙': 그 던지기는 무효 */
  nak: 0.05,
} as const;

/** 판마다 무작위로 정하는 특수 칸 후보 (출발·모서리·방은 뺀다) */
export const SPECIAL_NODES = [1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19, 20, 21, 23, 24, 25, 26, 27, 28];

export const HOME = -1;
export const DONE = 99;

/** 던진 결과: -1 빽도, 1 도, 2 개, 3 걸, 4 윷, 5 모 */
export type Throw = -1 | 1 | 2 | 3 | 4 | 5;
export const THROW_NAME: Record<Throw, string> = { [-1]: '빽도', 1: '도', 2: '개', 3: '걸', 4: '윷', 5: '모' } as Record<Throw, string>;
/** 윷·모가 나오면 한 번 더 */
export const bonusThrow = (t: Throw) => t === 4 || t === 5;

export const SEAT_COLORS = ['#e5484d', '#3e7bfa', '#f5c02a', '#30b46c'];
export const SEAT_COLOR_NAMES = ['빨강', '파랑', '노랑', '초록'];

/** 칸 위치 (0~1, 왼쪽 위가 0,0) — 판 그림과 3D 말이 같이 쓴다 */
export const NODE_POS: [number, number][] = (() => {
  const p: [number, number][] = [];
  for (let k = 0; k < 5; k++) p[k] = [1, 1 - k / 5];
  for (let k = 0; k < 5; k++) p[5 + k] = [1 - k / 5, 0];
  for (let k = 0; k < 5; k++) p[10 + k] = [0, k / 5];
  for (let k = 0; k < 5; k++) p[15 + k] = [k / 5, 1];
  const lerp = (a: [number, number], b: [number, number], t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const c: [number, number] = [0.5, 0.5];
  p[20] = lerp(p[5], c, 1 / 3);
  p[21] = lerp(p[5], c, 2 / 3);
  p[22] = c;
  p[23] = lerp(c, p[15], 1 / 3);
  p[24] = lerp(c, p[15], 2 / 3);
  p[25] = lerp(p[10], c, 1 / 3);
  p[26] = lerp(p[10], c, 2 / 3);
  p[27] = lerp(c, p[0], 1 / 3);
  p[28] = lerp(c, p[0], 2 / 3);
  return p;
})();
/** 크게 그리는 칸: 모서리와 방 */
export const BIG_NODES = [0, 5, 10, 15, 22];

function step(cur: number, prev: number, first: boolean): number {
  if (cur === HOME) return 1;
  if (first) {
    if (cur === 5) return 20;
    if (cur === 10) return 25;
    if (cur === 22) return 27;
  }
  if (cur === 0) return DONE;
  if (cur === 19 || cur === 28) return 0;
  if (cur === 24) return 15;
  if (cur === 26) return 22;
  if (cur === 22) return prev === 26 ? 27 : 23;
  return cur + 1;
}

const BACK: Record<number, number> = { 0: 19, 20: 5, 21: 20, 22: 21, 23: 22, 24: 23, 25: 10, 26: 25, 27: 22, 28: 27 };

/** pos 에서 t 만큼 갔을 때 지나는 칸들 (마지막이 도착, DONE 이면 남). 못 가면 null */
export function movePath(pos: number, t: Throw): number[] | null {
  if (pos === DONE) return null;
  if (t === -1) {
    if (pos === HOME) return null;
    return [BACK[pos] ?? pos - 1];
  }
  const out: number[] = [];
  let cur = pos, prev = -2;
  for (let i = 0; i < t; i++) {
    const nx = step(cur, prev, i === 0);
    out.push(nx);
    if (nx === DONE) break;
    prev = cur;
    cur = nx;
  }
  return out;
}
export const dest = (pos: number, t: Throw) => movePath(pos, t)?.at(-1) ?? null;

/** 나기까지 남은 칸 수 (가장 짧은 길로) */
export function distLeft(pos: number): number {
  if (pos === DONE) return 0;
  let n = 0, cur = pos, prev = -2;
  while (cur !== DONE && n < 40) {
    const nx = step(cur, prev, n === 0);
    prev = cur;
    cur = nx;
    n++;
  }
  return n;
}

/** 윷가락 네 개를 던진다 (true = 배가 위). rnd 는 0~1 */
export function throwSticks(rnd: () => number): { sticks: boolean[]; result: Throw } {
  const sticks = [0, 1, 2, 3].map(() => rnd() < 0.5);
  const up = sticks.filter(Boolean).length;
  // 0번 가락에 표시가 있다: 그것 하나만 배가 위면 빽도
  const result: Throw = up === 0 ? 5 : up === 4 ? 4 : up === 1 && sticks[0] ? -1 : (up as Throw);
  return { sticks, result };
}

export interface YutSeatView { pid: string | null; name: string; pieces: number[]; out: boolean }
export interface YutView {
  phase: 'idle' | 'lobby' | 'playing' | 'over';
  fee: number;
  /** 판을 연 사람 */
  host: string | null;
  seats: YutSeatView[];
  turn: number;
  pending: Throw[];
  canThrow: boolean;
  turnLeft: number | null;
  startsIn: number | null;
  winner: number | null;
  prize: number;
  log: string[];
  /** 이번 판의 특수 칸: 🌟 황금칸(멈추면 한 번 더) · 💣 함정칸(멈추면 처음으로) */
  gold: number;
  trap: number;
}
