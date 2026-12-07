// 🎟️ 행운 추첨: 도박장 방마다 몇 분에 한 번 1분 동안 추첨권을 판다. 끝나면 추첨권 한 장을 뽑아
// 그 주인이 판돈 전부 + 방 보너스를 가져간다. 추첨권이 많을수록 뽑힐 확률이 높다.
// 혼자 산 추첨은 취소하고 돌려준다 (혼자 보너스만 받아 가지 않도록).

export const LOTTO = {
  /** 첫 추첨까지 (방이 생긴 뒤) */
  firstMs: [90_000, 150_000] as [number, number],
  /** 추첨이 끝나고 다음 판매까지 */
  everyMs: [300_000, 480_000] as [number, number],
  /** 추첨권 파는 시간 */
  sellMs: 60_000,
  /** 뽑는 연출 시간 (이게 끝나야 칩을 준다) */
  drawMs: 4_000,
  /** 추첨권 한 장 값 */
  price: 100,
  /** 한 사람이 살 수 있는 장수 */
  maxPer: 5,
  /** 두 명 이상 샀을 때 방이 얹어 주는 보너스: 기본 + 판돈 비율 */
  seed: 100,
  bonus: 0.1,
} as const;

/** 판돈 tickets 장에 대한 당첨금 (buyers: 산 사람 수) */
export function lottoPrize(tickets: number, buyers: number): number {
  const pot = tickets * LOTTO.price;
  return buyers >= 2 ? pot + LOTTO.seed + Math.floor(pot * LOTTO.bonus) : pot;
}

export interface LottoView {
  phase: 'idle' | 'sell' | 'draw';
  /** 남은 ms */
  left: number;
  /** 당첨되면 받는 칩 (지금까지 기준) */
  prize: number;
  buyers: number;
  tickets: number;
  /** 내가 산 장수 */
  mine: number;
}
