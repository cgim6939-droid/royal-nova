// 노바 서킷 바닥: 잔디 → 자갈 런오프 → 아스팔트 → 흰 선·가운데 점선 → 코너 연석(빨강·하양, 살짝 볼록).
// 모두 shared/track.ts 의 가운뎃선을 따라가는 띠(ribbon)라 네모 판 없이 곡선 그대로.
// 겹친 바닥이 깜빡이며 깨지지 않게(z-fighting) 층마다 높이를 조금씩 올리고 polygonOffset 으로 그리는 순서를 정한다.
// 급한 코너 안쪽은 띠가 접혀 자기끼리 겹치지 않게 옆 폭을 곡률 반지름 안으로 줄인다.

import * as THREE from 'three';
import { TRACK, TRACK_HALF, TRACK_LENGTH, headingOf, rightOf, trackAt } from '../../../../shared/track.ts';
import { CIRCUIT_ZONE, gridSlot, RACE_MAX } from '../../../../shared/cars.ts';

/** 바닥 층: 높이(m)와 그리는 순서 (작을수록 위) */
const LAYER = {
  grass: { y: 0.0, po: 2 },
  gravel: { y: 0.012, po: 0 },
  asphalt: { y: 0.024, po: -1 },
  paint: { y: 0.034, po: -2 },
  kerb: { y: 0.03, po: -2 },
  start: { y: 0.038, po: -3 },
} as const;

function layered<T extends THREE.Material>(m: T, po: number): T {
  m.polygonOffset = po !== 0;
  m.polygonOffsetFactor = po;
  m.polygonOffsetUnits = po * 2;
  return m;
}

/** 곡률을 이웃끼리 평균 (한 점만 튀는 값에 띠가 들쭉날쭉하지 않게) */
const SMOOTH_K = TRACK.map((_, i) => {
  let t = 0;
  for (let d = -4; d <= 4; d++) t += TRACK[(i + d + TRACK.length) % TRACK.length].k;
  return t / 9;
});
/** 옆으로 off 만큼 갔을 때 코너 안쪽이면 반지름의 85% 안으로 줄인다 */
function clampOff(i: number, off: number) {
  const k = SMOOTH_K[i];
  if (Math.abs(k) < 1e-4) return off;
  const lim = 0.85 / Math.abs(k);
  // 왼쪽으로 돌면(k>0) 안쪽은 왼쪽(off<0)
  if (k > 0 && off < 0) return Math.max(off, -lim);
  if (k < 0 && off > 0) return Math.min(off, lim);
  return off;
}

interface RibbonOpts {
  /** 옆 단면: [옆 거리, 높이] 들 (왼쪽부터) */
  profile: [number, number][];
  /** 이 점만 (없으면 한 바퀴 전부) */
  keep?: (i: number) => boolean;
  /** 텍스처 u 한 칸 길이 (m) */
  uLen?: number;
}

/** 가운뎃선을 따라가는 띠. keep 으로 일부 구간만 만들 수 있다 */
function ribbon(o: RibbonOpts): THREE.BufferGeometry {
  const n = TRACK.length, cols = o.profile.length;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const width = o.profile[cols - 1][0] - o.profile[0][0];
  let run = -1; // 지금 이어지는 줄의 첫 꼭짓점 번호
  const step = TRACK_LENGTH / n;
  for (let k = 0; k <= n; k++) {
    const i = k % n;
    if (o.keep && !o.keep(i)) {
      run = -1;
      continue;
    }
    const p = TRACK[i], r = rightOf(p);
    const base = pos.length / 3;
    for (let c = 0; c < cols; c++) {
      const [off0, y] = o.profile[c];
      const off = clampOff(i, off0);
      pos.push(p.x + r.x * off, y, p.z + r.z * off);
      uv.push((k * step) / (o.uLen ?? 8), (off0 - o.profile[0][0]) / (o.uLen ?? width));
    }
    if (run >= 0) {
      const prev = base - cols;
      for (let c = 0; c < cols - 1; c++) {
        const a = prev + c, b = prev + c + 1, d = base + c, e = base + c + 1;
        // 위에서 볼 때 반시계 = 위를 보는 면
        idx.push(a, d, b, b, d, e);
      }
    }
    run = base;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // 법선이 아래를 보면(감김 방향이 반대면) 뒤집는다
  const ny = g.attributes.normal.getY(0);
  if (ny < 0) {
    for (let t = 0; t < idx.length; t += 3) [idx[t + 1], idx[t + 2]] = [idx[t + 2], idx[t + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function noise(g: CanvasRenderingContext2D, w: number, h: number, base: [number, number, number], amp: number) {
  const img = g.createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * amp;
    img.data[i] = base[0] + n;
    img.data[i + 1] = base[1] + n;
    img.data[i + 2] = base[2] + n;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
  const o = new THREE.Mesh(g, m);
  o.receiveShadow = true;
  o.userData.noShadow = true;
  return o;
};

/** 바닥 전부를 root 에 붙인다 */
export function buildTrackSurface(root: THREE.Object3D) {
  const H = TRACK_HALF;
  const corner = (i: number) => Math.abs(SMOOTH_K[i]) > 1 / 70;
  // 코너 바깥쪽: 왼쪽으로 돌면 오른쪽(+)
  const outerSign = (i: number) => (SMOOTH_K[i] > 0 ? 1 : -1);

  // ── 잔디: 서킷 구역 전체 (줄무늬 깎은 잔디) ──
  const Z = CIRCUIT_ZONE;
  const gw = Z.maxX - Z.minX + 60, gd = Z.maxZ - Z.minZ + 60;
  const grassTex = canvasTex(256, 256, (g) => {
    noise(g, 256, 256, [30, 66, 38], 22);
    g.fillStyle = 'rgba(255,255,255,0.035)';
    for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 32, 256);
  });
  grassTex.repeat.set(gw / 12, gd / 12);
  const grass = mesh(new THREE.PlaneGeometry(gw, gd).rotateX(-Math.PI / 2), layered(new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }), LAYER.grass.po));
  grass.position.set((Z.minX + Z.maxX) / 2 + 10, LAYER.grass.y, (Z.minZ + Z.maxZ) / 2 - 10);
  root.add(grass);

  // ── 자갈 런오프: 코너 바깥쪽 ──
  const gravelTex = canvasTex(128, 128, (g) => noise(g, 128, 128, [150, 128, 96], 60));
  const gravelMat = layered(new THREE.MeshStandardMaterial({ map: gravelTex, roughness: 1 }), LAYER.gravel.po);
  for (const side of [1, -1]) {
    const keep = (i: number) => corner(i) && outerSign(i) === side;
    const prof: [number, number][] = side > 0 ? [[H, LAYER.gravel.y], [H + 9, LAYER.gravel.y]] : [[-H - 9, LAYER.gravel.y], [-H, LAYER.gravel.y]];
    root.add(mesh(ribbon({ profile: prof, keep, uLen: 6 }), gravelMat));
  }
  // 직선 옆 좁은 포장 갓길 (코너는 자갈이 있으니 직선만, 같은 층끼리 겹치지 않게)
  const shoulderMat = layered(new THREE.MeshStandardMaterial({ color: '#3a3a40', roughness: 0.9 }), LAYER.gravel.po);
  root.add(mesh(ribbon({ profile: [[-H - 1.6, LAYER.gravel.y], [H + 1.6, LAYER.gravel.y]], keep: (i) => !corner(i), uLen: 8 }), shoulderMat));

  // ── 아스팔트 ──
  const asphaltTex = canvasTex(256, 256, (g) => {
    noise(g, 256, 256, [40, 40, 46], 26);
    // 타이어 자국 두 줄 (레코드 라인)
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(70, 0, 30, 256);
    g.fillRect(156, 0, 30, 256);
  });
  const asphalt = layered(new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.62, metalness: 0.08 }), LAYER.asphalt.po);
  root.add(mesh(ribbon({ profile: [[-H, LAYER.asphalt.y], [H, LAYER.asphalt.y]], uLen: H * 2 }), asphalt));

  // ── 흰 가장자리 선 + 가운데 점선 ──
  const paint = layered(new THREE.MeshStandardMaterial({ color: '#bdbdb6', roughness: 0.7 }), LAYER.paint.po);
  for (const s of [1, -1]) {
    const a = s * (H - 0.45), b = s * (H - 0.2);
    root.add(mesh(ribbon({ profile: [[Math.min(a, b), LAYER.paint.y], [Math.max(a, b), LAYER.paint.y]] }), paint));
  }
  const dashTex = canvasTex(64, 8, (g) => {
    g.clearRect(0, 0, 64, 8);
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 30, 8);
  });
  const dash = layered(new THREE.MeshStandardMaterial({ map: dashTex, color: '#b5b5ae', transparent: true, alphaTest: 0.5, roughness: 0.7 }), LAYER.paint.po);
  root.add(mesh(ribbon({ profile: [[-0.1, LAYER.paint.y], [0.1, LAYER.paint.y]], uLen: 6 }), dash));

  // ── 연석: 코너 양쪽 가장자리, 가운데가 살짝 솟은 빨강·하양 ──
  const kerbTex = canvasTex(64, 8, (g) => {
    g.fillStyle = '#d0142c';
    g.fillRect(0, 0, 32, 8);
    g.fillStyle = '#cfcfc8'; // 순백이면 조명·빛 번짐에 눈부시다
    g.fillRect(32, 0, 32, 8);
  });
  const kerb = layered(new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.55 }), LAYER.kerb.po);
  const ky = LAYER.kerb.y;
  for (const s of [1, -1]) {
    const prof: [number, number][] = s > 0 ? [[H - 0.15, ky], [H + 0.45, ky + 0.06], [H + 1.1, ky]] : [[-H - 1.1, ky], [-H - 0.45, ky + 0.06], [-H + 0.15, ky]];
    root.add(mesh(ribbon({ profile: prof, keep: corner, uLen: 2.4 }), kerb));
  }

  // ── 출발선 (체크 무늬) + 그리드 칸 ──
  const s0 = trackAt(0);
  const checker = canvasTex(16 * 14, 16 * 2, (g) => {
    for (let i = 0; i < 14; i++) for (let j = 0; j < 2; j++) {
      g.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4';
      g.fillRect(i * 16, j * 16, 16, 16);
    }
  }, false);
  checker.magFilter = THREE.NearestFilter;
  const startMat = layered(new THREE.MeshBasicMaterial({ map: checker }), LAYER.start.po);
  const line = mesh(new THREE.PlaneGeometry(H * 2, 1.4).rotateX(-Math.PI / 2), startMat);
  line.position.set(s0.x, LAYER.start.y, s0.z);
  line.rotation.y = headingOf(s0);
  root.add(line);
  const gridMat = layered(new THREE.MeshBasicMaterial({ color: '#e8e8e2' }), LAYER.start.po);
  for (let i = 0; i < RACE_MAX; i++) {
    const g = gridSlot(i);
    // 칸 앞쪽 가로선
    const bar = mesh(new THREE.PlaneGeometry(2.4, 0.22).rotateX(-Math.PI / 2), gridMat);
    bar.rotation.y = g.rotY;
    bar.position.set(g.x - Math.sin(g.rotY) * 2.4, LAYER.start.y, g.z - Math.cos(g.rotY) * 2.4);
    root.add(bar);
  }
}
