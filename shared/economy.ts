// 휴대폰 온라인 사업. 10초마다 서버가 수익을 지급한다.
// 균형: 천천히 키우되 적당히 벌리게. 첫 사업은 약 1시간 7분에 본전, 위로 갈수록 6시간 반 정도로 길어진다.

export const INCOME_TICK_MS = 10_000;
/** 접속하지 않은 동안 받는 비율과 최대 시간 */
export const OFFLINE_RATE = 0.25;
export const OFFLINE_MAX_MS = 4 * 60 * 60 * 1000;
export const MAX_BUSINESS_LEVEL = 50;

export interface BusinessDef {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  /** 처음 여는 비용 */
  cost: number;
  /** 레벨당 10초 수익 */
  income: number;
}

export const BUSINESSES: BusinessDef[] = [
  { id: 'resell', name: '중고 리셀', emoji: '📦', desc: '한정판 운동화를 사서 되판다', cost: 400, income: 1 },
  { id: 'blog', name: '블로그 광고', emoji: '✍️', desc: '맛집 후기에 광고를 붙인다', cost: 3_000, income: 3 },
  { id: 'shop', name: '온라인 쇼핑몰', emoji: '🛒', desc: '직구 상품을 파는 스마트스토어', cost: 20_000, income: 17 },
  { id: 'youtube', name: '유튜브 채널', emoji: '🎬', desc: '카지노 브이로그 채널', cost: 120_000, income: 84 },
  { id: 'delivery', name: '배달 플랫폼', emoji: '🛵', desc: '동네 배달 앱을 운영한다', cost: 700_000, income: 420 },
  { id: 'exchange', name: '코인 거래소', emoji: '💎', desc: '수수료가 쏟아지는 거래소', cost: 4_000_000, income: 2_100 },
  { id: 'hotel', name: '부티크 호텔', emoji: '🏨', desc: '한 층 전체가 스위트룸', cost: 25_000_000, income: 10_800 },
  { id: 'resort', name: '카지노 리조트', emoji: '🏝️', desc: '언젠가는 이 카지노도 내 것', cost: 150_000_000, income: 63_000 },
];

export const BUSINESS_BY_ID = Object.fromEntries(BUSINESSES.map((b) => [b.id, b])) as Record<string, BusinessDef>;

/** 레벨 level(0=없음) 에서 다음 레벨로 가는 비용 */
export function nextLevelCost(def: BusinessDef, level: number): number {
  if (level <= 0) return def.cost;
  return Math.round(def.cost * Math.pow(1.2, level));
}

/** 보유 사업의 10초 수익 합계 */
export function incomePerTick(owned: Record<string, number>): number {
  let sum = 0;
  for (const [id, level] of Object.entries(owned)) {
    const def = BUSINESS_BY_ID[id];
    if (def && level > 0) sum += def.income * Math.min(level, MAX_BUSINESS_LEVEL);
  }
  return sum;
}

/** 오프라인 동안 쌓인 수익 */
export function offlineIncome(owned: Record<string, number>, awayMs: number): number {
  const ticks = Math.floor(Math.min(Math.max(0, awayMs), OFFLINE_MAX_MS) / INCOME_TICK_MS);
  return Math.floor(incomePerTick(owned) * ticks * OFFLINE_RATE);
}
