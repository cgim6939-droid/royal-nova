// 자동차와 노바 서킷. 차는 상점(폰 → 상점 → 차)에서 사고 가방에서 "장착"하면 그 차를 탄다.
// 안 샀으면 무료 렌터카. 밖(광장·서킷)에서 C 키로 타고 내린다.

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

// ───────── 친구끼리 레이스 ─────────

export const RACE_LAPS = 3;
/** 참가 모집 시간, 출발 카운트다운, 최대 경주 시간 */
export const RACE_JOIN_MS = 20_000;
export const RACE_COUNTDOWN_MS = 5_000;
export const RACE_MAX_MS = 240_000;
export const RACE_FEE_CUT = 0.05;
export const RACE_MAX = 8;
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

export interface RaceRacer { id: string; name: string; lap: number; ms?: number; place?: number }
export interface RaceView {
  phase: 'lobby' | 'countdown' | 'racing';
  host: string;
  fee: number;
  laps: number;
  /** lobby: 모집 끝까지, countdown: 출발까지, racing: 시간 제한까지 (ms) */
  left: number;
  racers: RaceRacer[];
}
export interface RaceResult { name: string; id: string; place: number; ms: number; prize: number }

/** 이 차로 가능한 가장 빠른 랩(ms). 이보다 빠르면 부정으로 본다 */
export const minLapMs = (car: CarDef) => Math.floor(((CIRCUIT_LENGTH * 0.85) / car.speed) * 1000);
