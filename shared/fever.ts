// 🔥 피버 타임: 도박장 방에서 몇 분마다 테이블 하나가 1분 동안 "뜨거워진다".
// 그동안 그 테이블에서 딴 칩에 보너스를 얹어 준다 (한 번에 받는 보너스는 그 사람의 베팅 한도까지).
// 서버가 테이블을 고르고 보너스를 준다. 화면은 그 테이블 위에 불기둥과 위쪽 배너를 띄운다.

import type { GameId } from './world.ts';

export const FEVER = {
  /** 첫 피버까지 (방이 생긴 뒤) */
  firstMs: [60_000, 120_000] as [number, number],
  /** 피버가 끝나고 다음 피버까지 */
  everyMs: [180_000, 300_000] as [number, number],
  /** 피버 길이 */
  liveMs: 60_000,
  /** 당첨금(돌려받는 칩 전체)에 얹는 비율 */
  bonus: 0.25,
} as const;

/** 피버가 걸리지 않는 게임: 사람끼리 칩을 주고받는 게임 (보너스가 판돈을 키운다) */
export const FEVER_SKIP: GameId[] = ['holdem', 'yut'];

/** 당첨금 win 에 얹을 보너스 (cap: 한 번에 받을 수 있는 최대) */
export function feverBonus(win: number, cap: number): number {
  return Math.max(0, Math.min(cap, Math.floor(win * FEVER.bonus)));
}
