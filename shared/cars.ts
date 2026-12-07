import { TRACK_BOUNDS, TRACK_HALF, TRACK_LENGTH, headingOf, trackAt, trackNearest } from './track.ts';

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
  /** 블렌더 모델 (client/public/cars/<model>.glb). 없으면 코드로 만든 모양 */
  model?: string;
}

export const RENTAL: CarDef = { id: 'rental', name: '렌터카 해치백', speed: 13, accel: 6, color: '#9aa3b8', body: 'compact', model: 'hatch' };

/** 상점 아이템 id → 성능. 값과 레벨 제한은 shared/items.ts (등급) */
export const CARS: Record<string, CarDef> = {
  rental: RENTAL,
  // 아이템 id 는 예전 차(세단·SUV…)를 산 사람이 그대로 갖도록 유지하고 모양·이름만 바꿨다
  car_sedan: { id: 'car_sedan', name: '블랙 오프로더', speed: 17, accel: 7, color: '#1a1a1f', body: 'suv', model: 'offroad' },
  car_suv: { id: 'car_suv', name: '사이버 픽업', speed: 19.5, accel: 9, color: '#aeb4bd', body: 'suv', model: 'pickup' },
  car_sport: { id: 'car_sport', name: '웨지 클래식', speed: 24, accel: 10, color: '#f2c230', body: 'sport', model: 'wedge' },
  car_gt: { id: 'car_gt', name: 'GT 쿠페', speed: 26.5, accel: 11.5, color: '#e9eaee', body: 'sport', model: 'gt_coupe' },
  car_rs: { id: 'car_rs', name: '레전드 V8', speed: 28, accel: 12, color: '#c8102e', body: 'super', model: 'legend_v8' },
  car_super: { id: 'car_super', name: 'V10 슈퍼카', speed: 30, accel: 13, color: '#7ed321', body: 'super', model: 'v10' },
  car_hyper: { id: 'car_hyper', name: '콘셉트 하이퍼카', speed: 37, accel: 16, color: '#7c3aed', body: 'hyper', model: 'concept' },
};
export const carOf = (id: string | undefined) => (id && CARS[id]) || RENTAL;

// ───────── 노바 서킷 (광장 동쪽) ─────────

// 트랙 모양은 shared/track.ts (곡선 서킷). 여기는 구역·주차장·출발·부스트 같은 경기 규칙.
/** 차로 다닐 수 있는 서킷 구역 (밖은 낮은 벽). 서쪽은 광장 담장, 남쪽은 광장 앞 길 */
export const CIRCUIT_ZONE = { minX: 34.5, maxX: Math.ceil(TRACK_BOUNDS.maxX + 14), minZ: Math.floor(TRACK_BOUNDS.minZ - 14), maxZ: 36 };
/** 광장 동쪽 담장에 뚫린 서킷 입구 (z 범위) */
export const CIRCUIT_GATE = { z0: 23, z1: 33 };
/** 주차장 (렌터카가 서 있는 곳) */
export const PARKING = { x: 44, z: 29 };
/** 출발선 (트랙 진행 거리 0) */
export const START = trackAt(0);
export const CIRCUIT_LENGTH = TRACK_LENGTH;

/** 가운뎃선에서 옆으로 떨어진 거리 (진행 방향 오른쪽이 +) */
export const circuitOffset = (x: number, z: number) => trackNearest(x, z).off;
export const onTrack = (x: number, z: number) => Math.abs(circuitOffset(x, z)) <= TRACK_HALF;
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
/** 출발 그리드: 출발선 뒤에 두 줄, 진행 방향을 보고 선다 */
export function gridSlot(i: number) {
  const p = trackAt(-6 - Math.floor(i / 2) * 6.5);
  const side = i % 2 ? 2.6 : -2.6;
  return { x: p.x - p.tz * side, z: p.z + p.tx * side, rotY: headingOf(p) };
}

/** 드리프트 배틀: 60초 동안 드리프트 점수 합이 높은 순서. 연달아 이으면 콤보 배율 */
export const DRIFT_BATTLE_MS = 60_000;
/** 앞 드리프트가 끝나고 이 시간 안에 다음 드리프트를 끝내면 콤보 +1 */
export const DRIFT_COMBO_MS = 2_500;
export const DRIFT_COMBO_MAX = 5;
/** 초당 이보다 많이 벌 수는 없다 (최고 속도·최대 미끄러짐·최대 콤보 기준 넉넉하게) */
export const DRIFT_MAX_PPS = 1_500;

/** 술래잡기: 90초 동안 술래 차가 다른 차에 닿으면 술래가 넘어간다. 술래였던 시간이 짧은 순서로 등수 */
export const TAG_BATTLE_MS = 90_000;
/** 두 차 가운데가 이만큼 가까우면 닿은 것 */
export const TAG_HIT_R = 3.4;
/** 술래가 넘어간 뒤 이 시간 동안은 다시 못 넘긴다 (바로 되받기 금지) */
export const TAG_IMMUNE_MS = 2_500;
/** 출발 뒤 이 시간 동안은 술래가 못 잡는다 (도망갈 시간) */
export const TAG_START_MS = 4_000;
/** 초당 이보다 멀리 움직이면 순간 이동으로 보고 무시 */
export const TAG_MAX_SPEED = 60;

export type RaceMode = 'race' | 'drift' | 'tag';
export const RACE_MODES: Record<RaceMode, { icon: string; name: string }> = {
  race: { icon: '🏁', name: '레이스' },
  drift: { icon: '💨', name: '드리프트 배틀' },
  tag: { icon: '🚓', name: '술래잡기' },
};
/** score: 드리프트는 점수, 술래잡기는 술래였던 시간(ms) */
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
  /** 술래잡기: 지금 술래와 술래가 된 뒤 지난 시간(ms), 잡기 금지가 풀릴 때까지(ms) */
  it?: string;
  itFor?: number;
  safe?: number;
}
export interface RaceResult { name: string; id: string; place: number; ms: number; prize: number; score?: number; /** 술래잡기: 술래였던 시간 */ it?: number }

/** 부스트 패드: 트랙 한가운데 화살표. 밟으면 BOOST_MS 동안 최고 속도 ×BOOST_X */
export const BOOST_PADS: { x: number; z: number; rot: number }[] = [30, 315, 610].map((s) => {
  const p = trackAt(s); // 메인 직선 · 뒤 직선 · 동쪽 쭉 뻗는 길
  return { x: p.x, z: p.z, rot: headingOf(p) };
});
/** 부스트 패드 위인지 (패드는 길이 6m · 폭 5m) */
export const onPad = (p: { x: number; z: number }, x: number, z: number) => Math.hypot(x - p.x, z - p.z) < 3;
export const BOOST_X = 1.3;
export const BOOST_MS = 1500;
/** 드리프트를 1초 넘게 이어 가면 끝날 때 받는 짧은 부스트 */
export const DRIFT_BOOST_MS = 700;

/** 이 차로 가능한 가장 빠른 랩(ms). 이보다 빠르면 부정으로 본다 (부스트 패드·드리프트 부스트 여유 포함) */
export const minLapMs = (car: CarDef) => Math.floor(((CIRCUIT_LENGTH * 0.7) / car.speed) * 1000);
