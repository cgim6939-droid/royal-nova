// 클라이언트 물리: 내 아바타 이동(캐릭터 컨트롤러)과 카메라 충돌.
// 주사위 같은 게임 물리는 서버가 계산하고 여기서는 재생만 한다.

import RAPIER from '@dimforge/rapier3d-compat';
import { ENTRANCE, FACADE_DEPTH, HALL, OBSTACLES, TABLES, WORLD } from '../../../shared/world.ts';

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
    this.fixed(RAPIER.ColliderDesc.cuboid(100, 0.5, 100).setTranslation(0, -0.5, 0));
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
    this.fixed(RAPIER.ColliderDesc.cuboid(0.5, 3, pzH + 1).setTranslation(WORLD.maxX + 0.5, 3, pz0 + pzH));
    this.fixed(RAPIER.ColliderDesc.cuboid(WORLD.maxX - WORLD.minX, 3, 0.5).setTranslation(0, 3, WORLD.maxZ + 0.5));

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
