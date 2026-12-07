// 황금 칩 러시: 도박장 방에 가끔 황금 칩이 쏟아진다. 먼저 달려가서 밟는 사람이 갖는다.
// 노바 서킷 방에서는 트랙 위에 칩이 깔리고 차로 지나가며 줍는다 (레이스 중에는 쉰다).
// 서버가 칩 자리를 정하고 줍기를 판정한다. 화면은 칩을 그리고 가장 가까운 칩 쪽으로 화살표를 띄운다.

import { HALL, OBSTACLES, TABLES, WORLD } from './world.ts';
import { TRACK_HALF, TRACK_LENGTH, rightOf, trackAt } from './track.ts';

export const GOLD = {
  /** 첫 러시까지 (방에 사람이 생긴 뒤) */
  firstMs: [120_000, 200_000] as [number, number],
  /** 러시 사이 간격 */
  everyMs: [240_000, 420_000] as [number, number],
  /** 예고 (카운트다운) */
  warnMs: 5_000,
  /** 칩이 깔려 있는 시간 */
  liveMs: 40_000,
  /** 이만큼 가까이 가면 줍는다 */
  pickR: 1.1,
  /** 일반 칩 값 범위, 대왕 칩 값 범위 */
  small: [15, 60] as [number, number],
  big: [150, 300] as [number, number],
  /** 칩 개수 = base + 접속자 수 (최대 max) */
  base: 3,
  max: 9,
} as const;

export interface GoldCoin { id: number; x: number; z: number; value: number; big: boolean }

/** 걸어서 갈 수 있는 구역: 홀 안(살롱 포함)과 앞 광장 */
const REGIONS = [
  { minX: HALL.minX + 1, maxX: HALL.maxX - 1, minZ: HALL.minZ + 1, maxZ: HALL.maxZ - 1 },
  { minX: WORLD.minX + 1, maxX: WORLD.maxX - 1, minZ: HALL.maxZ + 1.4, maxZ: WORLD.maxZ - 1 },
];

/** 장애물·테이블과 겹치지 않는 자리인지 */
export function goldSpotFree(x: number, z: number): boolean {
  for (const o of OBSTACLES) if (Math.abs(x - o.x) < o.w / 2 + 0.9 && Math.abs(z - o.z) < o.d / 2 + 0.9) return false;
  for (const t of TABLES) if (Math.abs(x - t.x) < t.w / 2 + 1.1 && Math.abs(z - t.z) < t.d / 2 + 1.1) return false;
  return true;
}

/** 서로 떨어진 칩 자리 n개 (rnd 는 0~1) */
export function goldSpots(n: number, rnd: () => number): [number, number][] {
  const out: [number, number][] = [];
  for (let tries = 0; out.length < n && tries < 2000; tries++) {
    // 넓이 비율대로 구역을 고른다
    const r = REGIONS[rnd() < 0.6 ? 0 : 1];
    const x = r.minX + rnd() * (r.maxX - r.minX);
    const z = r.minZ + rnd() * (r.maxZ - r.minZ);
    if (!goldSpotFree(x, z)) continue;
    if (out.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < 6)) continue;
    out.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10]);
  }
  return out;
}

export type GoldMode = 'casino' | 'circuit';

/** 서킷 러시: 트랙이 길어서 칩이 더 많고, 차가 넓어서 줍는 거리가 길다. 빨리 달리니 순간 이동 판정도 느슨하게 */
export const GOLD_CIRCUIT = {
  pickR: 2.3,
  base: 8,
  max: 16,
  /** 초당 이만큼(m)까지는 정상 이동 (하이퍼카 37m/s × 부스트 1.3 + 여유) */
  maxSpeed: 60,
} as const;

/** 줍는 거리·개수·속도 한도 */
export function goldRules(mode: GoldMode) {
  return mode === 'circuit'
    ? { pickR: GOLD_CIRCUIT.pickR, base: GOLD_CIRCUIT.base, max: GOLD_CIRCUIT.max, slack: 8, speed: GOLD_CIRCUIT.maxSpeed }
    : { pickR: GOLD.pickR, base: GOLD.base, max: GOLD.max, slack: 4, speed: 8 };
}

/** 트랙 위 칩 자리 n개: 트랙을 따라 고르게 나누고 조금씩 흔든다, 옆으로는 아스팔트 안 */
export function goldTrackSpots(n: number, rnd: () => number): [number, number][] {
  const out: [number, number][] = [];
  const gap = TRACK_LENGTH / n;
  const start = rnd() * TRACK_LENGTH;
  for (let i = 0; i < n; i++) {
    const p = trackAt(start + i * gap + (rnd() - 0.5) * gap * 0.5);
    const r = rightOf(p);
    const off = (rnd() * 2 - 1) * (TRACK_HALF - 1.6);
    out.push([Math.round((p.x + r.x * off) * 10) / 10, Math.round((p.z + r.z * off) * 10) / 10]);
  }
  return out;
}
