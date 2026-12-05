// 트럼프 카드 공통. r: 2~14 (11=J, 12=Q, 13=K, 14=A), s: 0♠ 1♥ 2♦ 3♣

export interface Card {
  r: number;
  s: number;
}

export const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

export const rankLabel = (r: number) => RANKS[r] ?? String(r);
export const cardText = (c: Card) => `${rankLabel(c.r)}${SUITS[c.s]}`;
export const isRed = (c: Card) => c.s === 1 || c.s === 2;

/** 블랙잭 점수 (A는 11 또는 1) */
export function blackjackValue(cards: Card[]): { total: number; soft: boolean } {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.r === 14) {
      aces++;
      total += 11;
    } else total += Math.min(c.r, 10);
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

/** 바카라 점수: A=1, 10·J·Q·K=0, 합의 일의 자리 */
export const baccaratPoint = (c: Card) => (c.r === 14 ? 1 : c.r >= 10 ? 0 : c.r);
export const baccaratTotal = (cards: Card[]) => cards.reduce((s, c) => s + baccaratPoint(c), 0) % 10;

/** 하이로우 순위: A=1 ... K=13 */
export const hiloRank = (c: Card) => (c.r === 14 ? 1 : c.r);
