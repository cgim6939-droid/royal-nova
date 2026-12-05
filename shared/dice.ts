// 주사위 트레이 치수와 주사위 면 배치. 서버 물리와 클라이언트 렌더링이 똑같이 써야 한다.
// 단위는 미터. 트레이 좌표는 테이블 기준 로컬 좌표(트레이 바닥 중심이 원점).

export const DIE_SIZE = 0.07;

export const TRAY = {
  width: 1.3, // x 방향 (던지는 방향)
  depth: 0.8, // z 방향
  /** 나무 테두리 높이 (보이는 부분) */
  rimHeight: 0.06,
  /** 유리 돔 높이 = 물리 천장. 주사위가 튕겨도 눈에 보이는 유리에 부딪힌다 */
  wallHeight: 0.42,
  wallThickness: 0.04,
};

/** 테이블 상판 높이 (월드 y). 트레이 바닥이 이 높이에 놓인다. */
export const TABLE_TOP_Y = 0.9;

/**
 * 주사위 로컬 축 → 눈. 마주보는 면의 합이 7.
 * +Y:1, -Y:6, +X:2, -X:5, +Z:3, -Z:4
 */
export const FACE_AXES: { axis: [number, number, number]; value: number }[] = [
  { axis: [0, 1, 0], value: 1 },
  { axis: [0, -1, 0], value: 6 },
  { axis: [1, 0, 0], value: 2 },
  { axis: [-1, 0, 0], value: 5 },
  { axis: [0, 0, 1], value: 3 },
  { axis: [0, 0, -1], value: 4 },
];

/** three.js BoxGeometry 재질 순서(+X,-X,+Y,-Y,+Z,-Z)에 맞춘 눈 */
export const BOX_FACE_VALUES = [2, 5, 1, 6, 3, 4];

/** 쿼터니언으로 돌린 벡터의 y 성분만 계산 */
function rotatedY(q: { x: number; y: number; z: number; w: number }, v: [number, number, number]): number {
  const [vx, vy, vz] = v;
  const { x, y, z, w } = q;
  // v' = q v q^-1 의 y 성분
  const ix = w * vx + y * vz - z * vy;
  const iy = w * vy + z * vx - x * vz;
  const iz = w * vz + x * vy - y * vx;
  const iw = -x * vx - y * vy - z * vz;
  return iy * w + iw * -y + iz * -x - ix * -z;
}

/** 윗면 눈과 얼마나 똑바로 섰는지(1이면 완전히 평평) */
export function topFace(q: { x: number; y: number; z: number; w: number }): { value: number; flatness: number } {
  let best = { value: 1, flatness: -Infinity };
  for (const f of FACE_AXES) {
    const up = rotatedY(q, f.axis);
    if (up > best.flatness) best = { value: f.value, flatness: up };
  }
  return best;
}

/** 녹화 프레임: 주사위마다 [x,y,z,qx,qy,qz,qw] */
export type DiceFrame = number[][];

export const RECORD_HZ = 30;
