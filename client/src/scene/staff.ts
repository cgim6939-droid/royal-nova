// 걸어 다니지 않는 직원 NPC: 정문 양옆 경비원 둘 (검은 정장·선글라스, 광장 쪽을 본다).
// 딜러와 바텐더는 interior.ts 에 있다. 걸어 다니는 손님·서버는 두지 않는다 (사용자 요청).

import * as THREE from 'three';
import { GUARDS } from '../../../shared/world.ts';
import { randomAppearance } from '../../../shared/look.ts';
import { Figure } from './figure.ts';

export class Staff {
  private guards: Figure[] = [];

  constructor(scene: THREE.Scene) {
    for (const [x, z] of GUARDS) {
      const f = new Figure({ appearance: randomAppearance(), equipped: { outfit: 'suit', glasses: 'shades' } }, 0.5);
      f.root.traverse((o) => ((o as THREE.Mesh).castShadow = false));
      f.root.position.set(x, 0, z);
      f.root.rotation.y = Math.PI;
      scene.add(f.root);
      this.guards.push(f);
    }
  }

  /** 가까울 때만 숨쉬기·시선 애니메이션 */
  update(dt: number, me: THREE.Vector3) {
    for (const f of this.guards) if (f.root.position.distanceTo(me) < 30) f.update(dt, 0);
  }
}
