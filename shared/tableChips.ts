// 테이블 위 칩: 딜러 테이블에서 칩을 걸면 그 사람 앞 펠트에 칩 더미가 놓이고,
// 이기면 딜러가 얹어 준 칩과 함께 돌아오고, 지면 딜러 쪽으로 쓸려 간다.
// 서버는 건 칩·받은 칩만 알린다 (지는 건 따로 알 수 없어 화면이 시간으로 정한다).

import type { GameId } from './world.ts';

/** 칩 더미를 보여 주는 테이블 (룰렛은 자기 칩 표시가 있고, 홀덤은 팟이 따로라 뺀다) */
export const CHIP_TABLES: GameId[] = ['blackjack', 'baccarat', 'craps', 'sicbo', 'hilo', 'keno', 'mines', 'dragon'];

/** 한 판 동안 베팅을 여러 번 하는 테이블 (이 시간 안의 베팅은 한 더미로 합친다) */
export const CHIP_MERGE_MS: Partial<Record<GameId, number>> = { baccarat: 25_000, craps: 25_000, sicbo: 25_000, dragon: 25_000 };
/** 그 밖의 테이블: 이 시간 안의 베팅만 합친다 (블랙잭 더블다운 등) */
export const CHIP_MERGE_DEFAULT = 6_000;
/** 이 시간 동안 이긴 소식이 없으면 진 것으로 보고 딜러가 쓸어 간다 */
export const CHIP_TTL_MS = 30_000;
