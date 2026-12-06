// 타이어 연기와 스키드 마크: 차가 옆으로 미끄러지면(드리프트) 뒷바퀴에서 연기가 나고 바닥에 검은 자국이 남는다.
// 모든 차(내 차·남의 차)가 avatar.ts 에서 emit 을 부른다. 자국은 오래된 것부터 덮어쓴다.

import * as THREE from 'three';

const SMOKE = 90;
const MARKS = 700;

class TireFx {
  private scene: THREE.Scene | null = null;
  private smoke: { s: THREE.Sprite; life: number; vx: number; vz: number }[] = [];
  private nextSmoke = 0;
  private marks: THREE.InstancedMesh | null = null;
  private nextMark = 0;
  private tmp = new THREE.Object3D();

  attach(scene: THREE.Scene) {
    this.scene = scene;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(235,235,240,.9)');
    gr.addColorStop(0.6, 'rgba(200,200,210,.35)');
    gr.addColorStop(1, 'rgba(200,200,210,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    for (let i = 0; i < SMOKE; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false;
      scene.add(s);
      this.smoke.push({ s, life: 0, vx: 0, vz: 0 });
    }
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24, 0.42).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#050505', transparent: true, opacity: 0.55, depthWrite: false }), MARKS);
    m.count = 0;
    m.frustumCulled = false;
    m.renderOrder = 1;
    scene.add(m);
    this.marks = m;
  }

  /** 미끄러지는 차의 뒷바퀴 두 곳 (rotY: 차가 보는 방향) */
  emit(x: number, z: number, rotY: number, halfW: number, rear: number, strength: number) {
    if (!this.scene || !this.marks) return;
    const sin = Math.sin(rotY), cos = Math.cos(rotY);
    for (const side of [-1, 1]) {
      // 차 기준 (side*halfW, rear) → 월드
      const lx = side * halfW, lz = rear;
      const wx = x + lx * cos + lz * sin, wz = z - lx * sin + lz * cos;
      // 스키드 마크
      this.tmp.position.set(wx, 0.02 + (this.nextMark % 7) * 0.0006, wz);
      this.tmp.rotation.set(0, rotY, 0);
      this.tmp.updateMatrix();
      this.marks.setMatrixAt(this.nextMark, this.tmp.matrix);
      this.nextMark = (this.nextMark + 1) % MARKS;
      this.marks.count = Math.min(MARKS, this.marks.count + 1);
      this.marks.instanceMatrix.needsUpdate = true;
      // 연기
      if (Math.random() < 0.9 * strength) {
        const p = this.smoke[this.nextSmoke];
        this.nextSmoke = (this.nextSmoke + 1) % SMOKE;
        p.s.position.set(wx, 0.3, wz);
        p.s.scale.setScalar(0.5);
        p.s.visible = true;
        p.life = 1;
        p.vx = (Math.random() - 0.5) * 0.8;
        p.vz = (Math.random() - 0.5) * 0.8;
      }
    }
  }

  update(dt: number) {
    for (const p of this.smoke) {
      if (p.life <= 0) continue;
      p.life -= dt / 1.3;
      if (p.life <= 0) {
        p.s.visible = false;
        continue;
      }
      p.s.position.x += p.vx * dt;
      p.s.position.z += p.vz * dt;
      p.s.position.y += 0.6 * dt;
      p.s.scale.setScalar(0.7 + (1 - p.life) * 3);
      (p.s.material as THREE.SpriteMaterial).opacity = p.life * 0.8;
    }
  }
}

export const tireFx = new TireFx();
