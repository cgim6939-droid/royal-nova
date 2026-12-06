// 3인칭 카메라.
//
// 걷기 모드
//  - 아바타 머리 높이를 중심으로 공전. 살짝 오른쪽 어깨 너머로 보여서 앞이 가리지 않는다.
//  - 벽·테이블에 끼면 Rapier 레이캐스트로 즉시 당겨오고, 풀리면 천천히 원래 거리로 돌아간다(덜컹거림 방지).
//  - 세로 화면(모바일)에서는 가로 시야각이 좁아지지 않도록 세로 시야각과 거리를 자동으로 키운다.
// 테이블 모드
//  - 플레이어가 선 쪽에서 테이블을 내려다보는 시점으로 부드럽게 전환.
//  - 주사위가 굴러갈 때는 트레이로 더 다가간다.
//  - 게임 패널이 화면을 가리는 만큼 화면 중심을 옮겨서(view offset) 테이블이 패널에 가리지 않게 한다.

import * as THREE from 'three';
import type { ClientPhysics } from './physics.ts';

const PIVOT_HEIGHT = 1.45;
const SHOULDER = 0.35;
const MIN_PITCH = THREE.MathUtils.degToRad(-5);
const MAX_PITCH = THREE.MathUtils.degToRad(65);
const MIN_DIST = 2.2;
const MAX_DIST = 9;
const LANDSCAPE_VFOV = 55;
const TARGET_HFOV = 70; // 세로 화면에서 확보할 가로 시야각

export interface TableView {
  /** 테이블 중심 월드 좌표 */
  center: THREE.Vector3;
  /** 카메라가 설 방향 (테이블 중심 → 카메라, 수평 단위벡터) */
  side: THREE.Vector3;
  /** 주사위처럼 따라가며 볼 지점. 있으면 그 위에서 내려다본다 */
  focus: THREE.Vector3 | null;
  /** 테이블에서 떨어지는 거리 배수 (기본 1) */
  dist?: number;
  /** 보는 높이를 올린다 (큰 화면·세워진 기계) */
  lift?: number;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  yaw = 0; // 0이면 카메라가 아바타의 +z 쪽(뒤)에 있음
  pitch = THREE.MathUtils.degToRad(18);
  private distGoal = 5;
  private dist = 5;
  private pivot = new THREE.Vector3();
  private table: TableView | null = null;
  private look = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private portraitBoost = 1;
  /** 시야각 배율 (차 부스트 때 넓힌다) */
  fovKick = 1;
  private baseFov = LANDSCAPE_VFOV;
  private safe = { right: 0, bottom: 0 };
  private first = true;
  private returning = 0;
  /** 카메라가 아바타에 아주 가까우면 0에 가까워진다 (아바타를 반투명하게) */
  avatarOpacity = 1;

  constructor(private physics: ClientPhysics) {
    this.camera = new THREE.PerspectiveCamera(LANDSCAPE_VFOV, 1, 0.2, 700) // near 를 너무 작게 두면 먼 바닥끼리 깜빡인다;
  }

  resize(w: number, h: number) {
    const aspect = w / h;
    this.camera.aspect = aspect;
    if (aspect < 1) {
      // 세로 화면: 가로 시야각을 TARGET_HFOV로 맞추는 세로 시야각 (너무 왜곡되지 않게 상한)
      const v = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(TARGET_HFOV) / 2) / aspect);
      this.baseFov = Math.min(THREE.MathUtils.radToDeg(v), 88);
      this.camera.fov = this.baseFov * this.fovKick;
      this.portraitBoost = 1.15;
    } else {
      this.baseFov = LANDSCAPE_VFOV;
      this.camera.fov = this.baseFov * this.fovKick;
      this.portraitBoost = 1;
    }
    this.applyViewOffset(w, h);
  }

  /** UI가 가리는 영역 (px). 테이블 모드에서 화면 중심을 보이는 영역 가운데로 옮긴다 */
  setSafeArea(right: number, bottom: number) {
    this.safe = { right, bottom };
    this.applyViewOffset(innerWidth, innerHeight);
  }

  private applyViewOffset(w: number, h: number) {
    if (this.table && (this.safe.right || this.safe.bottom)) {
      // 보이는 영역의 중심이 화면 중심이 되도록 이미지를 민다
      this.camera.setViewOffset(w, h, this.safe.right / 2, this.safe.bottom / 2, w, h);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  rotate(dx: number, dy: number) {
    if (this.table) return;
    this.yaw -= dx * 0.005;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.004, MIN_PITCH, MAX_PITCH);
  }

  zoom(delta: number) {
    if (this.table) return;
    this.distGoal = THREE.MathUtils.clamp(this.distGoal * Math.exp(delta * 0.001), MIN_DIST, MAX_DIST);
  }

  setTable(view: TableView | null) {
    const leaving = this.table !== null && view === null;
    this.table = view;
    this.applyViewOffset(innerWidth, innerHeight);
    if (leaving) {
      // 테이블에서 나오면 지금 카메라가 있는 쪽을 그대로 이어받아 튀지 않게 한다
      this.yaw = Math.atan2(this.pos.x - this.pivot.x, this.pos.z - this.pivot.z);
      this.pitch = THREE.MathUtils.clamp(this.pitch, MIN_PITCH, MAX_PITCH);
      this.returning = 0.8;
    }
  }

  /** 운전 중: 차 뒤로 멀리 물러나 차가 보는 쪽을 따라 돈다 */
  private walkDist = 5;
  setDriving(on: boolean) {
    if (on) {
      this.walkDist = this.distGoal;
      this.distGoal = Math.min(MAX_DIST, 9);
    } else this.distGoal = this.walkDist;
  }
  chase(heading: number, dt: number) {
    let d = heading - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-3.5 * dt));
  }

  /** 테이블 모드에서 따라갈 지점 (null이면 테이블 전체 보기) */
  setFocus(p: THREE.Vector3 | null) {
    if (this.table) this.table.focus = p ? p.clone() : null;
  }

  /** 걷기 이동 방향 기준 (카메라가 보는 수평 방향) */
  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  update(dt: number, avatar: THREE.Vector3) {
    const fov = this.baseFov * this.fovKick;
    if (Math.abs(this.camera.fov - fov) > 0.02) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const k = (rate: number) => (this.first ? 1 : 1 - Math.exp(-rate * dt));

    if (this.table) {
      const { center, side, focus } = this.table;
      const far = this.table.dist ?? 1;
      const lift = this.table.lift ?? 0;
      let goalPos: THREE.Vector3, goalLook: THREE.Vector3;
      if (focus) {
        // 주사위 추적: 약 58도로 내려다보며 따라간다
        goalLook = focus;
        goalPos = focus.clone().addScaledVector(side, 0.55 * this.portraitBoost).add(new THREE.Vector3(0, 0.88 * this.portraitBoost, 0));
      } else {
        // 테이블 전체: 약 42도로 내려다봄
        goalLook = center.clone().add(new THREE.Vector3(0, 0.9 + lift, 0)).addScaledVector(side, 0.15);
        goalPos = center.clone().addScaledVector(side, 1.7 * far * this.portraitBoost).add(new THREE.Vector3(0, 0.9 + 1.4 * far + lift * 0.6, 0));
      }
      this.pos.lerp(goalPos, k(focus ? 3 : 4));
      this.look.lerp(goalLook, k(focus ? 4 : 5));
      this.avatarOpacity = 1;
    } else {
      this.pivot.lerp(avatar.clone().setY(avatar.y + PIVOT_HEIGHT), k(14));

      const cp = Math.cos(this.pitch);
      const dir = new THREE.Vector3(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
      // 어깨 너머: 카메라 오른쪽으로 살짝 비켜서 아바타가 화면 중앙을 가리지 않게
      const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const origin = this.pivot.clone().addScaledVector(right, SHOULDER);

      // 벽에 막히면 바로 당기고, 풀리면 천천히 뒤로
      const want = this.distGoal * this.portraitBoost;
      const desired = origin.clone().addScaledVector(dir, want);
      const free = Math.max(0.5, this.physics.castCamera(origin, desired) - 0.25);
      const target = Math.min(want, free);
      this.dist = target < this.dist ? target : this.dist + (target - this.dist) * k(3);

      const goalPos = origin.clone().addScaledVector(dir, this.dist);
      // 테이블에서 돌아올 때는 부드럽게, 평소에는 빠르게 따라간다
      this.pos.lerp(goalPos, k(this.returning > 0 ? 5 : 25));
      this.look.lerp(origin, k(this.returning > 0 ? 6 : 25));
      this.returning = Math.max(0, this.returning - dt);
      this.avatarOpacity = THREE.MathUtils.clamp((this.dist - 0.6) / 1.2, 0.15, 1);
    }

    this.first = false;
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }
}
