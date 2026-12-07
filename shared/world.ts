// 카지노 홀 배치. 클라이언트(렌더링·충돌)와 서버(입장 위치)가 함께 쓴다.

export type GameId =
  | 'slots' | 'blackjack' | 'roulette' | 'holdem' | 'baccarat' | 'craps' | 'sicbo'
  | 'hilo' | 'crash' | 'plinko' | 'keno' | 'horse' | 'mines' | 'wheel'
  | 'dragon' | 'vpoker' | 'tower' | 'yut';

export interface TableSpot {
  game: GameId;
  name: string;
  x: number;
  z: number;
  rotY: number;
  /** 충돌 상자 크기 (회전 전 x, z) */
  w: number;
  d: number;
  /** 지금 플레이 가능한지 */
  open: boolean;
}

/** 카지노 실내 */
export const HALL = { minX: -24, maxX: 24, minZ: -30, maxZ: 18, height: 7 };

/** 뒤쪽 VIP 살롱: 아치 칸막이(z = SALON.wallZ)와 그 안쪽 */
export const SALON = { wallZ: -16, doorW: 6, z: -23 };

/** 정문: 홀 앞벽(z = HALL.maxZ) 가운데 뚫린 입구 */
export const ENTRANCE = { x: 0, width: 5, height: 3.4 };

/** 밖(광장)까지 포함한 걸어다닐 수 있는 범위 */
export const WORLD = { minX: -34, maxX: 34, minZ: HALL.minZ, maxZ: 36 };

/** 입장 위치: 카지노 앞 광장, 정문을 바라보며 시작 */
export const SPAWN = { x: 0, z: 31 };

/** 건물 앞면 두께 (z = HALL.maxZ 부터 바깥으로) */
export const FACADE_DEPTH = 0.4;

/** 바 (실내 왼쪽 벽) */
export const BAR = { x: -21.6, z: 0, w: 0.9, d: 7 };
/** 라운지 (실내 오른쪽 벽) */
export const LOUNGE = { x: 22.2, z: 0 };

/** 실내외 장식 위치 */
export const PALMS: [number, number][] = [[-7, 23], [7, 23], [-19, 23], [19, 23], [-29, 31], [29, 31]];
export const FOUNTAINS: [number, number][] = [[-14, 29.5], [14, 29.5]];
export const LAMPS: [number, number][] = [[-10, 35.4], [10, 35.4], [-24, 35.4], [24, 35.4]];
/** 레드카펫 양옆 벨벳 로프 */
export const ROPE = { x: 2.4, z0: 19.2, z1: 27 };
/** 광장 소품: 벤치(회전 = 앉는 방향), 꽃 화단, 황금 칩 조형물, 발레 파킹 차 */
export const BENCHES: [number, number, number][] = [[-10, 26.6, 0], [10, 26.6, 0], [-21.5, 33.6, Math.PI], [21.5, 33.6, Math.PI]];
export const PLANTERS: [number, number][] = [[-4.4, 19.6], [4.4, 19.6], [-11, 19.6], [11, 19.6], [-26, 19.6], [26, 19.6]];
export const SCULPTURE = { x: -25, z: 27 };
/** 정문 양옆 경비원 (로프와 화단 사이) */
export const GUARDS: [number, number][] = [[-3.05, 19.0], [3.05, 19.0]];
export const VALET = { x: 25.5, z: 27, podiumX: 4, podiumZ: 26 };

/** 딜러 자리가 있는 테이블 */
export const DEALER_GAMES: GameId[] = ['roulette', 'craps', 'baccarat', 'holdem', 'blackjack', 'hilo', 'sicbo', 'keno', 'mines', 'dragon'];

/** 테이블 뒤(로컬 -z) 딜러 위치 */
export function dealerSpot(t: { x: number; z: number; rotY: number; d: number }) {
  const off = -(t.d / 2 + 0.45);
  return { x: t.x + Math.sin(t.rotY) * off, z: t.z + Math.cos(t.rotY) * off, rotY: t.rotY + Math.PI };
}

/** 정적인 축 정렬 장애물 (가운데 x,z / 크기 w,d / 높이 h) */
export interface Obstacle { x: number; z: number; w: number; d: number; h: number }

/** 레벨 구역: 입구에서 가까운 줄일수록 낮은 레벨. 안쪽 VIP 살롱이 최고 레벨 */
export const ZONES = [
  { z: 10, name: '입문', levels: 'Lv.1~2', color: '#7ee0a1' },
  { z: 0, name: '중급', levels: 'Lv.3~5', color: '#6ec3ff' },
  { z: -10, name: '고급', levels: 'Lv.6~10', color: '#c99bff' },
  { z: -23, name: 'VIP', levels: 'Lv.12+', color: '#ffcf6e' },
] as const;

export const TABLES: TableSpot[] = [
  // 앞줄 · 입문 Lv.1~2 (가운데는 입구 통로)
  { game: 'slots', name: '슬롯머신', x: -15, z: 10, rotY: 0, w: 6, d: 1.0, open: true },
  { game: 'blackjack', name: '블랙잭', x: -7, z: 10, rotY: 0, w: 3.0, d: 2.0, open: true },
  { game: 'roulette', name: '룰렛', x: 6, z: 10, rotY: 0, w: 3.2, d: 2.2, open: true },
  { game: 'baccarat', name: '바카라', x: 11.6, z: 10, rotY: 0, w: 3.2, d: 2.0, open: true },
  { game: 'hilo', name: '하이로우', x: 17, z: 10, rotY: 0, w: 2.2, d: 1.4, open: true },
  // 가운뎃줄 · 중급 Lv.3~5
  { game: 'sicbo', name: '식보', x: -16, z: 0, rotY: 0, w: 2.4, d: 1.6, open: true },
  { game: 'wheel', name: '머니 휠', x: -8, z: 0.6, rotY: 0, w: 2.6, d: 0.9, open: true },
  { game: 'keno', name: '키노', x: 0, z: 0, rotY: 0, w: 2.2, d: 1.4, open: true },
  { game: 'dragon', name: '드래곤 타이거', x: 8, z: 0, rotY: 0, w: 3.0, d: 1.8, open: true },
  { game: 'holdem', name: '텍사스 홀덤', x: 16, z: 0, rotY: 0, w: 3.4, d: 2.2, open: true },
  // 뒷줄 · 고급 Lv.6~10
  { game: 'craps', name: '크랩스', x: -16, z: -10, rotY: 0, w: 3.6, d: 2.0, open: true },
  { game: 'horse', name: '경마', x: -5, z: -10, rotY: 0, w: 8, d: 3.0, open: true },
  { game: 'plinko', name: '플링코', x: 5, z: -10, rotY: 0, w: 2.0, d: 1.0, open: true },
  { game: 'vpoker', name: '비디오 포커', x: 13, z: -10.4, rotY: 0, w: 4.6, d: 0.9, open: true },
  // VIP 살롱 · Lv.12+ (뒤쪽 칸막이 안)
  { game: 'mines', name: '마인스', x: -12, z: -23, rotY: 0, w: 2.2, d: 1.4, open: true },
  { game: 'crash', name: '크래시', x: 0, z: -27.4, rotY: 0, w: 5, d: 1.2, open: true },
  { game: 'tower', name: '타워', x: 12, z: -23, rotY: 0, w: 2.0, d: 1.2, open: true },
  // 입구 옆 마당: 친구끼리 하는 윷놀이 (누구나)
  { game: 'yut', name: '윷놀이', x: 14, z: 14.6, rotY: 0, w: 2.3, d: 2.3, open: true },
];

/** 테이블 앞에서 게임 패널을 열 수 있는 거리 */
export const INTERACT_DISTANCE = 3;

export const OBSTACLES: Obstacle[] = [
  // 바 카운터와 바텐더
  { x: BAR.x, z: BAR.z, w: BAR.w, d: BAR.d, h: 1.1 },
  { x: -23.2, z: 0, w: 0.6, d: 0.6, h: 1.8 },
  // 라운지 소파·테이블
  { x: 23.4, z: 0, w: 1.0, d: 4.2, h: 0.9 },
  { x: 21.6, z: 0, w: 1.0, d: 1.8, h: 0.5 },
  // VIP 살롱 칸막이 (가운데 아치만 뚫림)
  ...[-1, 1].map((sx) => {
    const inner = SALON.doorW / 2;
    const w = HALL.maxX - inner;
    return { x: sx * (inner + w / 2), z: SALON.wallZ, w, d: 0.5, h: HALL.height };
  }),
  // 살롱 소파와 낮은 테이블
  ...[-1, 1].flatMap((sx) => [
    { x: sx * 23.4, z: SALON.z, w: 1.0, d: 4.2, h: 0.9 },
    { x: sx * 21.6, z: SALON.z, w: 1.0, d: 1.8, h: 0.5 },
  ]),
  // 딜러
  ...TABLES.filter((t) => DEALER_GAMES.includes(t.game)).map((t) => ({ ...dealerSpot(t), w: 0.6, d: 0.6, h: 1.8 })),
  // 밖: 로프, 야자수, 분수, 가로등
  { x: -ROPE.x, z: (ROPE.z0 + ROPE.z1) / 2, w: 0.15, d: ROPE.z1 - ROPE.z0, h: 1 },
  { x: ROPE.x, z: (ROPE.z0 + ROPE.z1) / 2, w: 0.15, d: ROPE.z1 - ROPE.z0, h: 1 },
  ...PALMS.map(([x, z]) => ({ x, z, w: 0.7, d: 0.7, h: 6 })),
  ...FOUNTAINS.map(([x, z]) => ({ x, z, w: 4.4, d: 4.4, h: 0.8 })),
  ...LAMPS.map(([x, z]) => ({ x, z, w: 0.35, d: 0.35, h: 5 })),
  ...BENCHES.map(([x, z]) => ({ x, z, w: 1.9, d: 0.7, h: 0.5 })),
  ...PLANTERS.map(([x, z]) => ({ x, z, w: 1.6, d: 0.9, h: 0.6 })),
  { x: SCULPTURE.x, z: SCULPTURE.z, w: 2.6, d: 2.6, h: 1 },
  { x: VALET.x, z: VALET.z, w: 3, d: 4.6, h: 1.2 },
  { x: VALET.podiumX, z: VALET.podiumZ, w: 0.6, d: 0.5, h: 1.1 },
  ...GUARDS.map(([x, z]) => ({ x, z, w: 0.55, d: 0.55, h: 1.9 })),
];
