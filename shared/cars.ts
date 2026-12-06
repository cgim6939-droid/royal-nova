// 자동차와 노바 서킷. 차는 상점(폰 → 상점 → 차)에서 사고 가방에서 "장착"하면 그 차를 탄다.
// 안 샀으면 무료 렌터카. 메뉴의 노바 서킷 방에서 C 키로 타고 내린다 (도박장 방에서는 못 탄다).

export interface CarDef {
  id: string;
  name: string;
  /** 최고 속도 (m/s) */
  speed: number;
  /** 가속 (m/s²) */
  accel: number;
  color: string;
  /** 모양: 작은 차 / 세단 / SUV / 스포츠 / 슈퍼 / 하이퍼 */
  body: 'compact' | 'sedan' | 'suv' | 'sport' | 'super' | 'hyper';
}

export const RENTAL: CarDef = { id: 'rental', name: '렌터카 경차', speed: 13, accel: 6, color: '#9aa3b8', body: 'compact' };

/** 상점 아이템 id → 성능. 값과 레벨 제한은 shared/items.ts (등급) */
export const CARS: Record<string, CarDef> = {
  rental: RENTAL,
  car_sedan: { id: 'car_sedan', name: '패밀리 세단', speed: 17, accel: 7, color: '#e6e6ea', body: 'sedan' },
  car_suv: { id: 'car_suv', name: '블랙 SUV', speed: 19, accel: 7.5, color: '#1a1a1f', body: 'suv' },
  car_sport: { id: 'car_sport', name: '레드 스포츠카', speed: 24, accel: 10, color: '#c8102e', body: 'sport' },
  car_super: { id: 'car_super', name: '골드 슈퍼카', speed: 30, accel: 13, color: '#e8b923', body: 'super' },
  car_hyper: { id: 'car_hyper', name: '네온 하이퍼카', speed: 37, accel: 16, color: '#7c3aed', body: 'hyper' },
};
export const carOf = (id: string | undefined) => (id && CARS[id]) || RENTAL;

// ───────── 노바 서킷 (광장 동쪽) ─────────

/** 경기장 모양 트랙: 가운뎃선은 두 반원(중심 x0·x1, z=0, 반지름 r)과 직선 둘. 폭은 half×2 */
export const CIRCUIT = { x0: 62, x1: 98, r: 17, half: 5.5 };
/** 차로 다닐 수 있는 서킷 구역 (밖은 낮은 벽) */
export const CIRCUIT_ZONE = { minX: 34.5, maxX: 122, minZ: -30, maxZ: 36 };
/** 광장 동쪽 담장에 뚫린 서킷 입구 (z 범위) */
export const CIRCUIT_GATE = { z0: 23, z1: 33 };
/** 주차장 (렌터카가 서 있는 곳) */
export const PARKING = { x: 44, z: 29 };
/** 출발선 x (남쪽 직선), 반대편 확인 지점도 같은 x (북쪽 직선) */
export const START_X = (CIRCUIT.x0 + CIRCUIT.x1) / 2;
export const CIRCUIT_LENGTH = 2 * (CIRCUIT.x1 - CIRCUIT.x0) + 2 * Math.PI * CIRCUIT.r;

/** 가운뎃선에서 떨어진 거리 (+면 바깥쪽) */
export function circuitOffset(x: number, z: number): number {
  const { x0, x1, r } = CIRCUIT;
  if (x >= x0 && x <= x1) return Math.abs(z) - r;
  const cx = x < x0 ? x0 : x1;
  return Math.hypot(x - cx, z) - r;
}
export const onTrack = (x: number, z: number) => Math.abs(circuitOffset(x, z)) <= CIRCUIT.half;
export const inCircuitZone = (x: number, z: number) =>
  x >= CIRCUIT_ZONE.minX && x <= CIRCUIT_ZONE.maxX && z >= CIRCUIT_ZONE.minZ && z <= CIRCUIT_ZONE.maxZ;

// ───────── 도장 (차고) ─────────

/** 0번은 공장 출고 색(무료). 나머지는 칠할 때마다 PAINT_COST */
export const CAR_PAINTS: { name: string; color: string }[] = [
  { name: '출고 색', color: '' },
  { name: '퓨어 화이트', color: '#f2f2f4' },
  { name: '미드나잇 블랙', color: '#121216' },
  { name: '건메탈', color: '#4a4f58' },
  { name: '로쏘 레드', color: '#c8102e' },
  { name: '선셋 오렌지', color: '#f2701c' },
  { name: '로열 골드', color: '#d4af37' },
  { name: '라임 그린', color: '#7ed321' },
  { name: '브리티시 그린', color: '#1f4d36' },
  { name: '베이비 블루', color: '#7fb8ff' },
  { name: '네이비', color: '#1c2f66' },
  { name: '네온 퍼플', color: '#8b3dff' },
  { name: '핫 핑크', color: '#ff4fa3' },
  { name: '버건디', color: '#6e1426' },
];
export const PAINT_COST = 2_000;
/** 장착한 차와 그 차에 칠한 색으로 실제 몸체 색 */
export function paintOf(car: CarDef, paint?: Record<string, number>): string {
  return CAR_PAINTS[paint?.[car.id] ?? 0]?.color || car.color;
}

// ───────── 친구끼리 레이스 ─────────

export const RACE_LAPS = 3;
/** 참가 모집 시간, 출발 카운트다운, 최대 경주 시간 */
export const RACE_JOIN_MS = 20_000;
export const RACE_COUNTDOWN_MS = 5_000;
export const RACE_MAX_MS = 240_000;
export const RACE_FEE_CUT = 0.05;
export const RACE_MAX = 8;
/** 구경꾼 배팅: 모집·카운트다운 동안 참가하지 않은 사람이 우승자를 맞힌다. 맞힌 사람은 건 돈을 돌려받고, 틀린 사람들 돈(5% 수수료 뺀)을 건 만큼 나눈다 */
export const RACE_BET_AMOUNTS = [50, 100, 200, 500, 1_000, 5_000];
export const RACE_BET_CUT = 0.05;
export interface RaceBet { id: string; name: string; on: string; amount: number }
/** 이 선수에게 걸면 받는 배당 (건 돈 × 배당). 아무도 안 걸었으면 0 */
export function betOdds(bets: RaceBet[], on: string): number {
  const total = bets.reduce((t, b) => t + b.amount, 0);
  const mine = bets.filter((b) => b.on === on).reduce((t, b) => t + b.amount, 0);
  return mine ? betPot(total, mine) / mine : 0;
}
/** 맞힌 사람들이 나눌 돈: 자기들이 건 돈 + 틀린 사람들 돈의 95% */
export function betPot(total: number, right: number): number {
  return right + Math.floor((total - right) * (1 - RACE_BET_CUT));
}
/** 참가비 고르기 (0 = 명예만) */
export const RACE_FEES = [0, 100, 500, 1_000, 5_000, 10_000];
/** 상금: 3명 이상이면 1등 70% · 2등 30%, 아니면 1등이 다 */
export function racePrizes(fee: number, racers: number): number[] {
  const pot = Math.floor(fee * racers * (1 - RACE_FEE_CUT));
  if (racers >= 3) return [Math.floor(pot * 0.7), pot - Math.floor(pot * 0.7)];
  return [pot];
}
/** 출발 그리드: 출발선 동쪽(뒤)에 두 줄, 서쪽(-x)을 보고 선다 */
export function gridSlot(i: number) {
  return { x: START_X + 5 + Math.floor(i / 2) * 5.5, z: CIRCUIT.r + (i % 2 ? 2.4 : -2.4), rotY: Math.PI / 2 };
}

/** 드리프트 배틀: 60초 동안 드리프트 점수 합이 높은 순서. 연달아 이으면 콤보 배율 */
export const DRIFT_BATTLE_MS = 60_000;
/** 앞 드리프트가 끝나고 이 시간 안에 다음 드리프트를 끝내면 콤보 +1 */
export const DRIFT_COMBO_MS = 2_500;
export const DRIFT_COMBO_MAX = 5;
/** 초당 이보다 많이 벌 수는 없다 (최고 속도·최대 미끄러짐·최대 콤보 기준 넉넉하게) */
export const DRIFT_MAX_PPS = 1_500;

export type RaceMode = 'race' | 'drift';
export interface RaceRacer { id: string; name: string; lap: number; ms?: number; place?: number; score?: number }
export interface RaceView {
  mode: RaceMode;
  /** 구경꾼 배팅 */
  bets: RaceBet[];
  phase: 'lobby' | 'countdown' | 'racing';
  host: string;
  fee: number;
  laps: number;
  /** lobby: 모집 끝까지, countdown: 출발까지, racing: 시간 제한까지 (ms) */
  left: number;
  racers: RaceRacer[];
}
export interface RaceResult { name: string; id: string; place: number; ms: number; prize: number; score?: number }

/** 부스트 패드: 트랙 한가운데 화살표. 밟으면 BOOST_MS 동안 최고 속도 ×BOOST_X */
export const BOOST_PADS: { x: number; z: number; dir: 1 | -1 }[] = [
  { x: (CIRCUIT.x0 + CIRCUIT.x1) / 2 - 12, z: CIRCUIT.r, dir: -1 }, // 앞 직선 (출발선 지나 서쪽으로)
  { x: (CIRCUIT.x0 + CIRCUIT.x1) / 2, z: -CIRCUIT.r, dir: 1 }, // 뒤 직선 (동쪽으로)
];
export const BOOST_X = 1.3;
export const BOOST_MS = 1500;
/** 드리프트를 1초 넘게 이어 가면 끝날 때 받는 짧은 부스트 */
export const DRIFT_BOOST_MS = 700;

/** 이 차로 가능한 가장 빠른 랩(ms). 이보다 빠르면 부정으로 본다 (부스트 패드·드리프트 부스트 여유 포함) */
export const minLapMs = (car: CarDef) => Math.floor(((CIRCUIT_LENGTH * 0.7) / car.speed) * 1000);
