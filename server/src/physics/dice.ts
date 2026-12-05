// 서버 권위 주사위 물리.
// 플레이어 입력(세기·조준)에 서버 랜덤 흔들림을 더해 Rapier로 시뮬레이션하고,
// 궤적을 녹화해서 모든 클라이언트가 똑같은 장면을 재생하게 한다.

import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { randomInt } from 'node:crypto';
import { DIE_SIZE, RECORD_HZ, TRAY, topFace, type DiceFrame } from '../../../shared/dice.ts';

let ready: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

const STEP_HZ = 120;
const MAX_SECONDS = 8;
const FLAT_ENOUGH = 0.95; // 윗면이 이 이상 수평이어야 인정 (기울어진 주사위는 다시 던짐)
const CEILING = TRAY.wallHeight; // 유리 돔 뚜껑

/** 0~1 균등 난수 (암호학적 난수로 예측 불가) */
function rand(): number {
  return randomInt(0, 1_000_000) / 1_000_000;
}
function randRange(a: number, b: number): number {
  return a + (b - a) * rand();
}

export interface ThrowInput {
  /** 0~1: 던지는 세기 */
  power: number;
  /** -1~1: 좌우 조준 */
  aim: number;
}

export interface RollResult {
  frames: DiceFrame[];
  dice: number[];
  rethrows: number;
}

function buildTray(world: RAPIER.World) {
  const { width, depth, wallThickness: t } = TRAY;
  // 펠트 바닥
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(width / 2 + t, 0.05, depth / 2 + t)
      .setTranslation(0, -0.05, 0)
      .setFriction(0.5)
      .setRestitution(0.5),
  );

  // 유리 돔 벽 (클라이언트가 같은 크기로 그린다)
  const wallH = CEILING / 2;
  const walls: [number, number, number, number, number, number][] = [
    // hx, hy, hz, x, y, z
    [t / 2, wallH, depth / 2 + t, width / 2 + t / 2, wallH, 0],
    [t / 2, wallH, depth / 2 + t, -width / 2 - t / 2, wallH, 0],
    [width / 2 + t, wallH, t / 2, 0, wallH, depth / 2 + t / 2],
    [width / 2 + t, wallH, t / 2, 0, wallH, -depth / 2 - t / 2],
  ];
  for (const [hx, hy, hz, x, y, z] of walls) {
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.3).setRestitution(0.55),
    );
  }
  // 유리 뚜껑: 세게 던져도 트레이 밖으로 못 나가게
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(width / 2 + t, 0.05, depth / 2 + t).setTranslation(0, CEILING + 0.05, 0),
  );
}

function randomQuat() {
  // 균등 분포 랜덤 회전 (Shoemake)
  const u1 = rand(), u2 = rand() * Math.PI * 2, u3 = rand() * Math.PI * 2;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return { x: a * Math.sin(u2), y: a * Math.cos(u2), z: b * Math.sin(u3), w: b * Math.cos(u3) };
}

function simulateOnce(count: number, input: ThrowInput): RollResult & { ok: boolean } {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = 1 / STEP_HZ;
  buildTray(world);

  const power = Math.min(1, Math.max(0, input.power));
  const aim = Math.min(1, Math.max(-1, input.aim));
  const half = DIE_SIZE / 2;

  const bodies: RAPIER.RigidBody[] = [];
  for (let i = 0; i < count; i++) {
    // 손에서 던지는 위치: 트레이 앞쪽(-x), 주사위끼리 살짝 떨어뜨려 둠
    const startX = -TRAY.width / 2 + 0.12 + randRange(-0.02, 0.02);
    const startZ = (i - (count - 1) / 2) * (DIE_SIZE * 1.6) + randRange(-0.015, 0.015);
    const startY = 0.22 + i * 0.01 + randRange(0, 0.03);

    // 세기 → 속도. 조준 → 옆 방향. 서버 랜덤이 조금씩 섞인다.
    const speed = 1.6 + power * 3.4 + randRange(-0.25, 0.25);
    const angle = aim * 0.45 + randRange(-0.08, 0.08);
    const vx = Math.cos(angle) * speed;
    const vz = Math.sin(angle) * speed;
    const vy = 0.6 + power * 0.8 + randRange(-0.2, 0.3);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(startX, startY, startZ)
        .setRotation(randomQuat())
        .setLinvel(vx, vy, vz)
        .setAngvel({ x: randRange(-25, 25), y: randRange(-25, 25), z: randRange(-25, 25) })
        .setCcdEnabled(true)
        .setLinearDamping(0.02)
        .setAngularDamping(0.06),
    );
    // 모서리를 살짝 둥글린 주사위
    const r = DIE_SIZE * 0.08;
    world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(half - r, half - r, half - r, r)
        .setDensity(1300)
        .setFriction(0.35)
        .setRestitution(0.5),
      body,
    );
    bodies.push(body);
  }

  const frames: DiceFrame[] = [];
  const recordEvery = STEP_HZ / RECORD_HZ;
  const maxSteps = MAX_SECONDS * STEP_HZ;
  let settledSteps = 0;

  const snapshot = () =>
    bodies.map((b) => {
      const p = b.translation();
      const q = b.rotation();
      return [p.x, p.y, p.z, q.x, q.y, q.z, q.w].map((n) => Math.round(n * 10000) / 10000);
    });

  frames.push(snapshot());
  for (let step = 1; step <= maxSteps; step++) {
    world.step();
    if (step % recordEvery === 0) frames.push(snapshot());

    const still = bodies.every((b) => {
      const v = b.linvel();
      const w = b.angvel();
      return b.isSleeping() || (Math.hypot(v.x, v.y, v.z) < 0.01 && Math.hypot(w.x, w.y, w.z) < 0.05);
    });
    settledSteps = still ? settledSteps + 1 : 0;
    if (settledSteps > STEP_HZ * 0.4) break;
  }
  frames.push(snapshot()); // 최종 정지 자세

  const faces = bodies.map((b) => topFace(b.rotation()));
  world.free();

  return {
    frames,
    dice: faces.map((f) => f.value),
    ok: settledSteps > 0 && faces.every((f) => f.flatness >= FLAT_ENOUGH),
    rethrows: 0,
  };
}

/** 주사위를 굴린다. 기울어지게 멈추면(벽에 기대는 등) 실제 카지노처럼 다시 던진다. */
export async function rollDice(count: number, input: ThrowInput): Promise<RollResult> {
  await initPhysics();
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = simulateOnce(count, input);
    if (r.ok) return { frames: r.frames, dice: r.dice, rethrows: attempt };
  }
  // 극히 드문 경우: 마지막 시도의 윗면을 그대로 쓴다
  const r = simulateOnce(count, input);
  return { frames: r.frames, dice: r.dice, rethrows: 6 };
}
