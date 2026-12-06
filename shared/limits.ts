// 레벨 제한: 레벨이 낮을 때는 할 수 있는 게임·한 번에 걸 수 있는 칩·사업·상품을 묶어 둔다.
// 서버가 지키고(server/src/room.ts, db.ts), 화면은 같은 표로 자물쇠를 보여 준다.

import type { GameId } from './world.ts';

/** 게임이 열리는 레벨. 배수가 크게 터지는 게임일수록 늦게 열린다 */
export const GAME_UNLOCK: Record<GameId, number> = {
  slots: 1,
  blackjack: 1,
  roulette: 1,
  baccarat: 1,
  hilo: 2,
  sicbo: 3,
  wheel: 3,
  keno: 4,
  dragon: 5,
  holdem: 5,
  craps: 6,
  horse: 7,
  vpoker: 8,
  plinko: 10,
  mines: 12,
  crash: 14,
  tower: 16,
  yut: 1,
};

/** 레벨별 한 번에 걸 수 있는 최대 칩 (함께 하는 게임은 한 판 합계) */
const BET_CAPS: [level: number, cap: number][] = [
  [1, 200],
  [3, 500],
  [5, 1_000],
  [8, 2_500],
  [12, 5_000],
  [15, 10_000],
  [20, 30_000],
  [30, 100_000],
  [40, 300_000],
  [50, 1_000_000],
  [75, 10_000_000],
];

export function maxBet(level: number): number {
  let cap = BET_CAPS[0][1];
  for (const [lv, c] of BET_CAPS) if (level >= lv) cap = c;
  return cap;
}

/** 다음으로 베팅 한도가 오르는 레벨 */
export function nextBetCap(level: number): { level: number; cap: number } | null {
  const n = BET_CAPS.find(([lv]) => lv > level);
  return n ? { level: n[0], cap: n[1] } : null;
}

/** 사업이 열리는 레벨 (shared/economy.ts 의 id) */
export const BIZ_UNLOCK: Record<string, number> = {
  resell: 1,
  blog: 3,
  shop: 6,
  youtube: 10,
  delivery: 15,
  exchange: 22,
  hotel: 30,
  resort: 40,
};

/** 상품 등급별로 살 수 있는 레벨 */
export const RARITY_UNLOCK = { common: 1, rare: 5, epic: 12, legendary: 25 } as const;

/** 랜덤 박스는 이 레벨부터 */
export const BOX_UNLOCK = 2;

export const lockedMsg = (need: number) => `Lv.${need}부터 할 수 있어요`;

/** 홀덤 봇에게서 하루에 딸 수 있는 칩 (봇 칩은 카지노 돈이라, 넘으면 카지노가 가져간다) */
export const botDailyCap = (level: number) => 1000 + 200 * level;
/** 선물: 수수료와 하루에 보낼 수 있는 한도 (다른 계정으로 칩 모으기 방지) */
export const GIFT_FEE = 0.1;
export const giftDailyCap = (level: number) => 2000 + 500 * level;
