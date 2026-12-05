// 텍사스 홀덤 공통: 테이블 설정, 화면 상태 타입, 족보 계산

import type { Card } from './cards.ts';

export const HOLDEM = { seats: 6, sb: 10, bb: 20, minBuyIn: 200, maxBuyIn: 20_000, turnMs: 25_000 };

export interface HoldemSeatView {
  pid: string | null;
  name: string;
  bot: boolean;
  stack: number;
  bet: number;
  folded: boolean;
  allin: boolean;
  inHand: boolean;
  last: string | null;
  /** 남의 카드는 null(뒷면) */
  cards: (Card | null)[];
}

export interface HoldemView {
  seats: (HoldemSeatView | null)[];
  board: Card[];
  street: 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  button: number;
  toAct: number;
  currentBet: number;
  minRaise: number;
  pot: number;
  turnLeft: number | null;
  showdown: { winners: { seat: number; amount: number }[]; hands: Record<number, string> } | null;
  hand: number;
}

export const HAND_NAMES = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시'];

export interface HandScore {
  /** [족보, 비교용 숫자들...] */
  score: number[];
  name: string;
}

/** 5장 족보 */
function score5(cs: Card[]): number[] {
  const rs = cs.map((c) => c.r).sort((a, b) => b - a);
  const flush = cs.every((c) => c.s === cs[0].s);
  const uniq = [...new Set(rs)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (rs[0] - rs[4] === 4) straightHigh = rs[0];
    else if (rs[0] === 14 && rs[1] === 5) straightHigh = 5; // A-2-3-4-5
  }
  const counts = new Map<number, number>();
  for (const r of rs) counts.set(r, (counts.get(r) ?? 0) + 1);
  // 개수 많은 순, 같으면 높은 숫자 순
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map((g) => g[0]);
  if (straightHigh && flush) return [8, straightHigh];
  if (groups[0][1] === 4) return [7, ...byGroup];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...byGroup];
  if (flush) return [5, ...rs];
  if (straightHigh) return [4, straightHigh];
  if (groups[0][1] === 3) return [3, ...byGroup];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...byGroup];
  if (groups[0][1] === 2) return [1, ...byGroup];
  return [0, ...rs];
}

const cmp = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
};

/** 5~7장 중 가장 센 5장 */
export function bestHand(cards: Card[]): HandScore {
  let best: number[] | null = null;
  const n = cards.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    // 빼는 두 장 (7장일 때). 5~6장이면 남는 조합만 본다
    const pick = cards.filter((_, i) => i !== a && i !== b);
    if (n === 7) {
      const s = score5(pick);
      if (!best || cmp(s, best) > 0) best = s;
    }
  }
  if (n === 6) for (let a = 0; a < 6; a++) {
    const s = score5(cards.filter((_, i) => i !== a));
    if (!best || cmp(s, best) > 0) best = s;
  }
  if (n <= 5) best = score5(cards);
  return { score: best!, name: HAND_NAMES[best![0]] };
}

export const compareHands = (a: HandScore, b: HandScore) => Math.sign(cmp(a.score, b.score));
