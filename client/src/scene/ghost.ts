// 고스트 레이스: 혼자 서킷을 돌 때 내 최고 랩을 반투명 차로 다시 달리게 한다.
// 기록은 이 기기(localStorage)에 차마다 하나씩 남는다. 0.1초마다 위치·방향을 찍어 두고 사이를 보간한다.

import * as THREE from 'three';
import { carOf } from '../../../shared/cars.ts';
import { carModel, onCarSwap } from './car3d.ts';

const KEY = 'casino.ghost.v1';
const STEP = 100; // ms
/** 차 id → 최고 랩 */
interface GhostRec { ms: number; at: number; pts: number[] } // pts: [x, z, rot] × n, 0.1초 간격

function loadAll(): Record<string, GhostRec> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, GhostRec>;
  } catch {
    return {};
  }
}
export function ghostBest(car: string): GhostRec | null {
  return loadAll()[car] ?? null;
}
export function ghostList(): { car: string; ms: number; at: number }[] {
  return Object.entries(loadAll()).map(([car, r]) => ({ car, ms: r.ms, at: r.at })).sort((a, b) => a.ms - b.ms);
}
export function clearGhost(car?: string) {
  if (!car) return localStorage.removeItem(KEY);
  const all = loadAll();
  delete all[car];
  localStorage.setItem(KEY, JSON.stringify(all));
}

export class Ghost {
  private rec: number[] = [];
  private recAt = 0;
  private start = 0;
  private car = '';
  private play: GhostRec | null = null;
  private model: THREE.Group | null = null;
  private modelCar = '';

  constructor(private scene: THREE.Scene) {}

  /** 고스트가 달리고 있으면 그 기록(ms) */
  get target() {
    return this.play?.ms ?? 0;
  }

  /** 출발선을 지나 새 바퀴가 시작될 때 */
  begin(now: number, car: string) {
    this.car = car;
    this.start = now;
    this.rec = [];
    this.recAt = now - STEP;
    this.play = ghostBest(car);
    if (this.play) this.ensureModel(car);
    if (this.model) this.model.visible = !!this.play;
  }

  /** 한 바퀴를 다 돌았을 때: 내 최고면 고스트로 저장하고 true */
  lapDone(ms: number): boolean {
    if (!this.car || this.rec.length < 30) return false;
    const best = ghostBest(this.car);
    if (best && best.ms <= ms) return false;
    const all = loadAll();
    all[this.car] = { ms, at: Date.now(), pts: this.rec };
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      return false;
    }
    return true;
  }

  stop() {
    this.car = '';
    this.play = null;
    this.rec = [];
    if (this.model) this.model.visible = false;
  }

  /** 매 프레임 (운전 중) */
  update(now: number, x: number, z: number, rot: number) {
    if (!this.car) return;
    // 기록: 0.1초 간격 (프레임이 느리면 같은 값으로 채운다)
    while (now - this.recAt >= STEP && this.rec.length < 3 * 3000) {
      this.recAt += STEP;
      this.rec.push(+x.toFixed(2), +z.toFixed(2), +rot.toFixed(3));
    }
    // 재생
    if (!this.play || !this.model) return;
    const pts = this.play.pts;
    const n = pts.length / 3;
    const f = (now - this.start) / STEP;
    if (f >= n - 1) {
      this.model.visible = false;
      return;
    }
    const i = Math.floor(f), k = f - i;
    const a = i * 3, b = a + 3;
    this.model.visible = true;
    this.model.position.set(pts[a] + (pts[b] - pts[a]) * k, 0, pts[a + 1] + (pts[b + 1] - pts[a + 1]) * k);
    let dr = pts[b + 2] - pts[a + 2];
    dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    this.model.rotation.y = pts[a + 2] + dr * k;
  }

  /** 로딩 때 미리 만들어 둔다 (처음 고스트가 나올 때 끊기지 않게) */
  prepare(car: string): THREE.Object3D {
    this.ensureModel(car);
    return this.model!;
  }

  private ensureModel(car: string) {
    if (this.model && this.modelCar === car) return;
    if (this.model) this.scene.remove(this.model);
    // 푸르스름한 반투명 유령 차
    const m = carModel(carOf(car), '#8fd3ff');
    // glb 를 나중에 받으면 모양이 바뀌니 그때 다시 유령 재질로
    onCarSwap(m, () => m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      const mat = (mesh.material as THREE.Material).clone() as THREE.MeshStandardMaterial;
      mat.transparent = true;
      mat.opacity = 0.32;
      mat.depthWrite = false;
      mesh.material = mat;
    }));
    m.visible = false;
    this.scene.add(m);
    this.model = m;
    this.modelCar = car;
  }
}
