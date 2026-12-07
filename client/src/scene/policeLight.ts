// 술래잡기 술래 표시: 술래 차 위에 빨강·파랑 경광등이 번갈아 번쩍이고, 바닥에 빨간 고리가 돈다.
// 하나만 만들어 두고 술래가 바뀌면 그 사람을 따라간다 (렉 없게 빛은 쓰지 않고 발광 재질만).

import * as THREE from 'three';

export class PoliceLight {
  private g = new THREE.Group();
  private red: THREE.MeshBasicMaterial;
  private blue: THREE.MeshBasicMaterial;
  private ring: THREE.Mesh;
  private t = 0;

  constructor(scene: THREE.Scene) {
    this.red = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.1, 0.1), toneMapped: false });
    this.blue = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.3, 1.6), toneMapped: false });
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.9, 4, 10), new THREE.MeshStandardMaterial({ color: '#1a1a1e', roughness: 0.4 }));
    bar.rotation.z = Math.PI / 2;
    this.g.add(bar);
    for (const [s, m] of [[-1, this.red], [1, this.blue]] as const) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), m);
      lamp.position.set(s * 0.42, 0.06, 0);
      lamp.scale.set(1.3, 0.8, 1);
      this.g.add(lamp);
    }
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 0.15, 0.2), toneMapped: false, transparent: true, opacity: 0.7, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.0, 40), ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    scene.add(this.g, this.ring);
    this.g.visible = this.ring.visible = false;
  }

  /** target: 술래 위치 (없으면 숨긴다), top: 경광등 높이 */
  update(dt: number, target: THREE.Object3D | null, top = 1.75) {
    const on = !!target;
    this.g.visible = this.ring.visible = on;
    if (!target) return;
    this.t += dt;
    const p = target.position;
    this.g.position.set(p.x, p.y + top, p.z);
    this.g.rotation.y = target.rotation.y;
    this.ring.position.set(p.x, 0.06, p.z);
    this.ring.rotation.z += dt * 2;
    // 0.25초마다 빨강·파랑 번갈아
    const phase = Math.floor(this.t * 4) % 2;
    this.red.color.setRGB(phase ? 1.8 : 0.25, 0.08, 0.08);
    this.blue.color.setRGB(0.06, 0.2, phase ? 0.3 : 1.8);
    (this.ring.material as THREE.MeshBasicMaterial).color.setRGB(phase ? 1.4 : 0.15, 0.15, phase ? 0.2 : 1.4);
  }
}
