// 전체 서버 프로그레시브 잭팟: 모든 게임 베팅의 1%가 하나의 판돈에 모이고,
// 슬롯을 돌릴 때마다 건 칩에 비례한 확률로 판돈 전체가 터진다. 터지면 시드(카지노 돈)부터 다시 쌓인다.

export const JACKPOT_CUT = 0.01;
export const JACKPOT_SEED = 5_000;
/** 슬롯 한 판에 잭팟이 터질 확률: 많이 걸수록 높다 (100칩이면 1만 분의 1, 최대 1%) */
export const jackpotChance = (bet: number) => Math.min(0.01, Math.max(0, bet) / 1_000_000);
