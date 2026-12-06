// 클라이언트 물리: 내 아바타 이동(캐릭터 컨트롤러)과 카메라 충돌.
// 주사위 같은 게임 물리는 서버가 계산하고 여기서는 재생만 한다.

import RAPIER from '@dimforge/rapier3d-compat';
import { ENTRANCE, FACADE_DEPTH, HALL, OBSTACLES, TABLES, WORLD } from '../../../shared/world.ts';
import { CIRCUIT_GATE, CIRCUIT_ZONE, PARKING } from '../../../shared/cars.ts';

export const AVATAR_RADIUS = 0.32;
export const AVATAR_HALF_HEIGHT = 0.5; // 캡슐 가운데 원통 절반 → 전체 키 약 1.64m

export class ClientPhysics {
  world!: RAPIER.World;
  private controller!: RAPIER.KinematicCharacterController;
  private body!: RAPIER.RigidBody;
  playerCollider!: RAPIER.Collider;
  private vy = 0;

  async init(spawnX: number, spawnZ: number) {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });

    // 바닥
    this.fixed(RAPIER.ColliderDesc.cuboid(200, 0.5, 200).setTranslation(0, -0.5, 0));
    // 실내 벽 3면 (앞면은 정문이 뚫려 있어 따로)
    const { minX, maxX, minZ, maxZ, height } = HALL;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const hw = (maxX - minX) / 2, hd = (maxZ - minZ) / 2, hh = height / 2;
    this.fixed(RAPIER.ColliderDesc.cuboid(0.5, hh, hd).setTranslation(minX - 0.5, hh, cz));
    this.fixed(RAPIER.ColliderDesc.cuboid(0.5, hh, hd).setTranslation(maxX + 0.5, hh, cz));
    this.fixed(RAPIER.ColliderDesc.cuboid(hw + 1, hh, 0.5).setTranslation(cx, hh, minZ - 0.5));
    // 천장 (카메라가 뚫고 나가지 않게)
    this.fixed(RAPIER.ColliderDesc.cuboid(hw + 1, 0.5, hd).setTranslation(cx, height + 0.5, cz));

    // 건물 앞면: 정문 양옆 벽(광장 끝까지 이어지는 담장 포함) + 문 위 상인방
    const fz = maxZ + FACADE_DEPTH / 2, fh = 7;
    const doorL = ENTRANCE.x - ENTRANCE.width / 2, doorR = ENTRANCE.x + ENTRANCE.width / 2;
    const leftW = (doorL - WORLD.minX) / 2, rightW = (WORLD.maxX - doorR) / 2;
    this.fixed(RAPIER.ColliderDesc.cuboid(leftW, fh, FACADE_DEPTH / 2).setTranslation(WORLD.minX + leftW, fh, fz));
    this.fixed(RAPIER.ColliderDesc.cuboid(rightW, fh, FACADE_DEPTH / 2).setTranslation(doorR + rightW, fh, fz));
    const lintel = (fh * 2 - ENTRANCE.height) / 2;
    this.fixed(RAPIER.ColliderDesc.cuboid(ENTRANCE.width / 2, lintel, FACADE_DEPTH / 2).setTranslation(ENTRANCE.x, ENTRANCE.height + lintel, fz));

    // 광장 경계 (양옆, 길 쪽)
    const pz0 = maxZ + FACADE_DEPTH, pzH = (WORLD.maxZ - pz0) / 2;
    this.fixed(RAPIER.ColliderDesc.cuboid(0.5, 3, pzH + 1).setTranslation(WORLD.minX - 0.5, 3, pz0 + pzH));
    // 동쪽 담장은 서킷 입구만큼 뚫려 있다
    const wallZ = (z0: number, z1: number, x: number) => this.fixed(RAPIER.ColliderDesc.cuboid(0.5, 3, (z1 - z0) / 2).setTranslation(x, 3, (z0 + z1) / 2));
    wallZ(pz0 - 1, CIRCUIT_GATE.z0, WORLD.maxX + 0.5);
    wallZ(CIRCUIT_GATE.z1, WORLD.maxZ + 1, WORLD.maxX + 0.5);
    // 길 쪽은 서킷 끝까지
    const roadW = (CIRCUIT_ZONE.maxX - WORLD.minX) / 2 + 1;
    this.fixed(RAPIER.ColliderDesc.cuboid(roadW, 3, 0.5).setTranslation((CIRCUIT_ZONE.maxX + WORLD.minX) / 2, 3, WORLD.maxZ + 0.5));
    // 서킷 구역 벽 (건물 옆, 뒤, 동쪽 끝)
    const Z = CIRCUIT_ZONE;
    wallZ(Z.minZ - 1, pz0, Z.minX - 0.5 + 0.5);
    wallZ(Z.minZ - 1, Z.maxZ + 1, Z.maxX + 0.5);
    this.fixed(RAPIER.ColliderDesc.cuboid((Z.maxX - Z.minX) / 2 + 1, 3, 0.5).setTranslation((Z.maxX + Z.minX) / 2, 3, Z.minZ - 0.5));
    // 주차장에 서 있는 차 두 대
    for (const dx of [-4.5, 1.5]) this.fixed(RAPIER.ColliderDesc.cuboid(1, 0.8, 2.3).setTranslation(PARKING.x + dx, 0.8, PARKING.z + 1));

    // 장식 장애물
    for (const o of OBSTACLES) {
      this.fixed(RAPIER.ColliderDesc.cuboid(o.w / 2, o.h / 2, o.d / 2).setTranslation(o.x, o.h / 2, o.z));
    }

    // 테이블
    for (const t of TABLES) {
      const h = t.game === 'crash' || t.game === 'horse' ? 1.2 : 0.95;
      this.fixed(
        RAPIER.ColliderDesc.cuboid(t.w / 2, h / 2, t.d / 2)
          .setTranslation(t.x, h / 2, t.z)
          .setRotation(yawQuat(t.rotY)),
      );
    }

    // 내 아바타: 키네마틱 캡슐 + 캐릭터 컨트롤러
    this.body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(spawnX, AVATAR_HALF_HEIGHT + AVATAR_RADIUS, spawnZ),
    );
    this.playerCollider = this.world.createCollider(
      RAPIER.ColliderDesc.capsule(AVATAR_HALF_HEIGHT, AVATAR_RADIUS),
      this.body,
    );
    this.controller = this.world.createCharacterController(0.02);
    this.controller.enableSnapToGround(0.3);
    this.controller.setSlideEnabled(true); // 벽에 비스듬히 부딪히면 미끄러지듯 따라감
    this.controller.enableAutostep(0.25, 0.2, true);
  }

  private fixed(desc: RAPIER.ColliderDesc) {
    this.world.createCollider(desc);
  }

  /** 순간 이동 (레이스 출발 그리드) */
  teleport(x: number, z: number) {
    const p = { x, y: AVATAR_HALF_HEIGHT + AVATAR_RADIUS, z };
    this.body.setTranslation(p, true);
    this.body.setNextKinematicTranslation(p);
    this.vy = 0;
  }

  /** 원하는 수평 이동량으로 아바타를 움직이고 실제 위치를 돌려준다 */
  move(dx: number, dz: number, dt: number): { x: number; y: number; z: number } {
    this.vy = this.controller.computedGrounded() ? -0.5 : this.vy - 9.81 * dt;
    this.controller.computeColliderMovement(this.playerCollider, { x: dx, y: this.vy * dt, z: dz });
    const m = this.controller.computedMovement();
    const p = this.body.translation();
    const next = { x: p.x + m.x, y: p.y + m.y, z: p.z + m.z };
    this.body.setNextKinematicTranslation(next);
    this.world.step();
    return { x: next.x, y: next.y - (AVATAR_HALF_HEIGHT + AVATAR_RADIUS), z: next.z };
  }

  /** from → to 방향으로 벽/테이블에 막히는 거리 (없으면 전체 거리) */
  castCamera(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): number {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return len;
    const ray = new RAPIER.Ray(from, { x: dx / len, y: dy / len, z: dz / len });
    const hit = this.world.castRay(ray, len, true, undefined, undefined, this.playerCollider);
    return hit ? hit.timeOfImpact : len;
  }
}

function yawQuat(y: number) {
  return { x: 0, y: Math.sin(y / 2), z: 0, w: Math.cos(y / 2) };
}
