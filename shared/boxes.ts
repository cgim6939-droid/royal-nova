// 랜덤 박스와 온라인 장터.
// 박스를 열면 꽝 없이 수집품이 하나 나온다. 수집품은 10~1000칩짜리이고, 비쌀수록 확률이 극악이다.
// 수집품은 고물상(즉시 판매)에 정가로 팔거나, 온라인 장터에 올려 다른 사람에게 팔 수 있다.

export const BOX_PRICE = 50;
/** 한 번에 여러 개 열기 */
export const BOX_BULK = 10;

export interface GoodDef {
  id: string;
  name: string;
  emoji: string;
  /** 고물상이 사 주는 값 = 이 수집품의 정가 */
  value: number;
  /** 10만 번 중 몇 번 나오는지 */
  weight: number;
  color: string;
}

/** 기대값은 박스 하나에 약 21칩 (박스 값 50칩의 42%) */
export const GOODS: GoodDef[] = [
  { id: 'copper', name: '구리 동전', emoji: '🪙', value: 10, weight: 70_000, color: '#b87333' },
  { id: 'silver', name: '은 동전', emoji: '🥈', value: 20, weight: 18_500, color: '#c9d2dc' },
  { id: 'gold', name: '금화', emoji: '🏅', value: 50, weight: 7_400, color: '#f2c94c' },
  { id: 'ruby', name: '루비', emoji: '❤️', value: 100, weight: 3_000, color: '#e0405a' },
  { id: 'sapphire', name: '사파이어', emoji: '💙', value: 250, weight: 800, color: '#4c7ee8' },
  { id: 'emerald', name: '에메랄드', emoji: '💚', value: 500, weight: 250, color: '#3ccf7a' },
  { id: 'blackdia', name: '블랙 다이아', emoji: '🖤', value: 1000, weight: 50, color: '#d9b8ff' },
];
export const GOOD_BY_ID: Record<string, GoodDef> = Object.fromEntries(GOODS.map((g) => [g.id, g]));
const TOTAL = GOODS.reduce((t, g) => t + g.weight, 0);

/** u: 0 이상 1 미만 난수 */
export function rollGood(u: number): GoodDef {
  let x = Math.floor(u * TOTAL);
  for (const g of GOODS) {
    if (x < g.weight) return g;
    x -= g.weight;
  }
  return GOODS[0];
}

/** 확률 표시용: "0.05%" */
export const goodChance = (g: GoodDef) => {
  const p = (g.weight / TOTAL) * 100;
  return `${p >= 1 ? +p.toFixed(1) : +p.toFixed(2)}%`;
};

/** 장터: 판매 수수료, 가격 범위 (정가보다 싸게 올리면 되팔기로 칩을 찍어낼 수 있어서 막는다) */
export const MARKET_FEE = 0.05;
export const MARKET_MAX_X = 50;
export const MARKET_MAX_MINE = 20;

export interface Listing {
  id: number;
  good: string;
  price: number;
  seller: string;
  mine: boolean;
  at: number;
}

/** 도감: 7종을 하나씩 바치면 한 번만 주는 보상 */
export const COLLECTION_REWARD = { chips: 3_000, trophy: 'collector' };
