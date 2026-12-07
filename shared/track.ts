// 노바 서킷 트랙 모양: 제어점을 부드러운 곡선(centripetal Catmull-Rom)으로 이은 닫힌 길.
// 서버(랩 검사 길이)와 클라이언트(주행·랩·그리기·미니맵)가 같이 쓴다.
// 진행 방향: 출발선(남쪽 긴 직선)에서 서쪽으로 → T1 왼쪽 → 북쪽 S자 → 헤어핀 → 북쪽 뒤 직선 동쪽 → 동쪽 S자 → 마지막 코너 → 출발선.
// 좌표: x 동쪽, z 남쪽(+z 가 광장 쪽). s = 출발선부터 트랙을 따라 간 거리(m).

/** 트랙 폭의 절반 (m) */
export const TRACK_HALF = 6.5;

/** 제어점 (진행 순서). 첫 점이 출발선 */
const CTRL: [number, number][] = [
  [150, 24], [118, 24], [86, 23], // 메인 직선 (서쪽으로)
  [62, 16], [52, -2], // T1 왼쪽으로 꺾어 북쪽
  [55, -22], [70, -34], // T2 오른쪽 킹크
  [90, -37], [102, -48], // T3
  [98, -65], [80, -75], [62, -79], // 길게 도는 왼쪽 U
  [50, -93], [60, -107], [84, -110], // 헤어핀
  [120, -102], [150, -106], // 뒤 직선 (동쪽으로, 살짝 출렁)
  [176, -97], [187, -79], // 오른쪽으로 남쪽
  [177, -59], [159, -51], [151, -35], // S자
  [163, -19], [188, -15], [207, -9], // 쭉 뻗는 오른쪽
  [224, 0], [233, 13], [226, 25], [200, 26], // 마지막 코너 → 출발선
];

export interface TrackPt {
  x: number;
  z: number;
  /** 출발선부터 거리 */
  s: number;
  /** 진행 방향 (단위 벡터) */
  tx: number;
  tz: number;
  /** 굽은 정도 (1/반지름, 왼쪽으로 굽으면 +) */
  k: number;
}

function catmull(p0: number[], p1: number[], p2: number[], p3: number[], t: number): [number, number] {
  // centripetal: 매듭 간격을 거리의 제곱근으로 (뾰족해지거나 고리 생기는 걸 막는다)
  const d = (a: number[], b: number[]) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const lerp = (a: number[], b: number[], ta: number, tb: number) => {
    const w = (u - ta) / (tb - ta);
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
  };
  const a1 = lerp(p0, p1, t0, t1), a2 = lerp(p1, p2, t1, t2), a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2), b2 = lerp(a2, a3, t1, t3);
  const c = lerp(b1, b2, t1, t2);
  return [c[0], c[1]];
}

const SMOOTH = 400;
/** 곡선을 약 1.5m 간격으로 고르게 나눈 점들 */
function build(): { pts: TrackPt[]; length: number } {
  const raw: [number, number][] = [];
  const n = CTRL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CTRL[(i - 1 + n) % n], p1 = CTRL[i], p2 = CTRL[(i + 1) % n], p3 = CTRL[(i + 2) % n];
    for (let k = 0; k < 40; k++) raw.push(catmull(p0, p1, p2, p3, k / 40));
  }
  // 이웃과 평균 내기를 여러 번: 매듭 근처 꺾임을 펴서 가장 급한 코너도 반지름 10m 넘게
  let cur = raw;
  for (let it = 0; it < SMOOTH; it++) {
    const m = cur.length;
    cur = cur.map((p, i) => {
      const a = cur[(i - 1 + m) % m], b = cur[(i + 1) % m];
      return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4] as [number, number];
    });
  }
  raw.splice(0, raw.length, ...cur);
  // 고른 간격으로 다시 뽑기
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1], b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[raw.length];
  const count = Math.round(total / 1.5);
  const pts: TrackPt[] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = (i / count) * total;
    while (cum[j + 1] < s) j++;
    const a = raw[j], b = raw[(j + 1) % raw.length];
    const w = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    pts.push({ x: a[0] + (b[0] - a[0]) * w, z: a[1] + (b[1] - a[1]) * w, s, tx: 0, tz: 0, k: 0 });
  }
  for (let i = 0; i < count; i++) {
    const a = pts[(i - 1 + count) % count], b = pts[(i + 1) % count];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
    pts[i].tx = dx / l;
    pts[i].tz = dz / l;
  }
  for (let i = 0; i < count; i++) {
    const a = pts[(i - 1 + count) % count], b = pts[(i + 1) % count];
    // 방향이 바뀐 각도 / 거리. 위에서 볼 때(x 오른쪽, z 아래) 왼쪽으로 돌면 +
    const cross = a.tx * b.tz - a.tz * b.tx;
    pts[i].k = -Math.asin(Math.max(-1, Math.min(1, cross))) / 3;
  }
  return { pts, length: total };
}

const built = build();
export const TRACK: TrackPt[] = built.pts;
/** 한 바퀴 길이 (m) */
export const TRACK_LENGTH = built.length;
/** 점 사이 간격 (약 1.5m) */
const STEP = TRACK_LENGTH / TRACK.length;

/** 진행 방향의 오른쪽 (단위 벡터) */
export const rightOf = (p: TrackPt) => ({ x: -p.tz, z: p.tx });

let hint = 0;
/** 가장 가까운 트랙 점과 옆으로 떨어진 거리(off, 진행 방향 오른쪽이 +), 진행 거리 s */
export function trackNearest(x: number, z: number): { i: number; off: number; s: number; dist: number } {
  const n = TRACK.length;
  let best = hint, bd = Infinity;
  // 지난번 근처부터 보고, 트랙 폭보다 멀면 전체를 본다 (16m 로 두면 크게 이동했을 때 옆 구간을 잘못 고를 수 있었다)
  let edge = false;
  for (let k = -30; k <= 30; k++) {
    const i = (hint + k + n) % n;
    const d = (TRACK[i].x - x) ** 2 + (TRACK[i].z - z) ** 2;
    if (d < bd) [bd, best, edge] = [d, i, Math.abs(k) === 30];
  }
  // 가장 가까운 점이 찾는 범위 끝이면 더 먼 곳에 진짜 가까운 점이 있을 수 있다
  if (edge || bd > (TRACK_HALF + 3) ** 2) {
    for (let i = 0; i < n; i++) {
      const d = (TRACK[i].x - x) ** 2 + (TRACK[i].z - z) ** 2;
      if (d < bd) [bd, best] = [d, i];
    }
  }
  hint = best;
  const p = TRACK[best];
  const r = rightOf(p);
  const dx = x - p.x, dz = z - p.z;
  return { i: best, off: dx * r.x + dz * r.z, s: p.s + dx * p.tx + dz * p.tz, dist: Math.sqrt(bd) };
}

/** 진행 거리 s 에 있는 점 (트랙을 한 바퀴 넘으면 돌아온다) */
export function trackAt(s: number): TrackPt {
  const L = TRACK_LENGTH;
  const u = (((s % L) + L) % L) / STEP;
  const i = Math.floor(u) % TRACK.length;
  const a = TRACK[i], b = TRACK[(i + 1) % TRACK.length];
  const w = u - Math.floor(u);
  return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w, s, tx: a.tx, tz: a.tz, k: a.k };
}

/** 진행 방향을 보는 회전 (아바타·차는 rotY=0 일 때 -z 를 본다) */
export const headingOf = (p: { tx: number; tz: number }) => Math.atan2(-p.tx, -p.tz);

/** 트랙이 차지하는 범위 */
export const TRACK_BOUNDS = TRACK.reduce(
  (b, p) => ({ minX: Math.min(b.minX, p.x), maxX: Math.max(b.maxX, p.x), minZ: Math.min(b.minZ, p.z), maxZ: Math.max(b.maxZ, p.z) }),
  { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity },
);
