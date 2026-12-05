// 3D 승리 연출: 테이블 위로 튀어 오르는 금화, 빛기둥, 바닥 충격파 링, 반짝이, 섬광, (큰 승리) 불꽃놀이.

import * as THREE from 'three';
import { glowTexture } from './textures.ts';

const MAX_COINS = 260;
const MAX_SPARKS = 600;

interface Coin { p: THREE.Vector3; o: THREE.Vector3; v: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; life: number; max: number; top: number }
interface Spark { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; color: THREE.Color; drag: number; grav: number }
interface Timed { obj: THREE.Object3D; t: number; dur: number; step: (k: number) => void }

export class WinFx3D {
  private coins: Coin[] = [];
  private sparks: Spark[] = [];
  private timed: Timed[] = [];
  private coinMesh: THREE.InstancedMesh;
  private sparkPts: THREE.Points;
  private sparkPos = new Float32Array(MAX_SPARKS * 3);
  private sparkCol = new Float32Array(MAX_SPARKS * 3);
  private pending: { at: number; fn: () => void }[] = [];
  private clock = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  /** 조명 수가 바뀌면 셰이더를 다시 컴파일해서 멈칫하므로, 섬광 조명은 미리 만들어 돌려 쓴다 */
  private lights: { l: THREE.PointLight; t: number; dur: number; peak: number }[] = [];
  private nextLight = 0;

  constructor(private scene: THREE.Scene) {
    const coinGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.008, 18);
    const coinMat = new THREE.MeshPhysicalMaterial({ color: '#f2c94c', metalness: 1, roughness: 0.22, clearcoat: 1, emissive: '#6a4400', emissiveIntensity: 0.5 });
    this.coinMesh = new THREE.InstancedMesh(coinGeo, coinMat, MAX_COINS);
    this.coinMesh.count = 0;
    this.coinMesh.frustumCulled = false;
    this.coinMesh.castShadow = true;
    scene.add(this.coinMesh);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3));
    g.setDrawRange(0, 0);
    this.sparkPts = new THREE.Points(
      g,
      new THREE.PointsMaterial({ size: 0.09, map: glowTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    );
    this.sparkPts.frustumCulled = false;
    scene.add(this.sparkPts);
    for (let i = 0; i < 1; i++) {
      const l = new THREE.PointLight('#ffffff', 0, 10, 1.6);
      scene.add(l);
      this.lights.push({ l, t: 1, dur: 1, peak: 0 });
    }
  }

  private flash(p: THREE.Vector3, color: THREE.Color, peak: number, dur: number, range: number) {
    const s = this.lights[this.nextLight++ % this.lights.length];
    s.l.position.copy(p);
    s.l.color.copy(color);
    s.l.distance = range;
    s.t = 0;
    s.dur = dur;
    s.peak = peak;
  }

  /** 승리 연출. at: 테이블 위 지점(테이블 높이 포함), tier: 0~3 */
  burst(at: THREE.Vector3, tier: 0 | 1 | 2 | 3) {
    const color = new THREE.Color(['#ffd76a', '#ffcf3a', '#ff7ad1', '#7fe3ff'][tier]);
    // 금화
    const n = [18, 50, 110, 200][tier];
    for (let i = 0; i < n; i++) this.addCoin(at, 1 + tier * 0.35);
    // 반짝이 분수
    for (let i = 0; i < [40, 90, 160, 240][tier]; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 0.6 + Math.random() * (1.5 + tier);
      this.addSpark(at.clone().add(new THREE.Vector3(0, 0.05, 0)), new THREE.Vector3(Math.cos(a) * sp * 0.5, 1.5 + Math.random() * (2 + tier), Math.sin(a) * sp * 0.5), color.clone().lerp(new THREE.Color('#ffffff'), Math.random() * 0.5), 1 + Math.random(), 1.2, 3);
    }
    // 충격파 링
    this.ring(at, color, 0.2, 1.4 + tier * 0.9, 0.9);
    if (tier >= 1) setTimeout(() => this.ring(at, color, 0.1, 2.2 + tier, 1.1), 180);
    // 섬광
    this.flash(at.clone().add(new THREE.Vector3(0, 0.8, 0)), color, 2.5 + tier * 2.5, 1 + tier * 0.3, 5 + tier * 2);
    // 빛기둥
    if (tier >= 1) this.pillar(at, color, 1.6 + tier * 0.6, 1.8 + tier * 0.5);
    // 큰 승리: 머리 위 불꽃놀이
    if (tier >= 2) {
      const shots = tier === 3 ? 7 : 4;
      for (let i = 0; i < shots; i++) {
        this.later(0.25 + i * 0.32, () => {
          const c = new THREE.Color().setHSL(Math.random(), 0.9, 0.6);
          const p = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 2.6 + Math.random() * 1.6, (Math.random() - 0.5) * 3));
          this.firework(p, c);
        });
      }
    }
  }

  private later(sec: number, fn: () => void) {
    this.pending.push({ at: this.clock + sec, fn });
  }

  private addCoin(at: THREE.Vector3, power: number) {
    if (this.coins.length >= MAX_COINS) this.coins.shift();
    const a = Math.random() * Math.PI * 2;
    const out = (0.6 + Math.random() * 1.6) * power;
    this.coins.push({
      p: at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.05, (Math.random() - 0.5) * 0.3)),
      o: at.clone(),
      top: at.y,
      v: new THREE.Vector3(Math.cos(a) * out, (2.6 + Math.random() * 2.4) * power, Math.sin(a) * out),
      rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      spin: new THREE.Vector3((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 20),
      life: 0,
      max: 2.4 + Math.random() * 1.2,
    });
  }

  private addSpark(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, max: number, drag: number, grav: number) {
    if (this.sparks.length >= MAX_SPARKS) this.sparks.shift();
    this.sparks.push({ p, v, life: 0, max, color, drag, grav });
  }

  private firework(p: THREE.Vector3, c: THREE.Color) {
    for (let i = 0; i < 70; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(1.6 + Math.random() * 0.8);
      this.addSpark(p.clone(), v, c.clone().lerp(new THREE.Color('#fff'), Math.random() * 0.3), 1.1 + Math.random() * 0.5, 2.2, 1.2);
    }
    this.flash(p, c, 3, 0.45, 8);
  }

  private ring(at: THREE.Vector3, color: THREE.Color, r0: number, r1: number, dur: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64), mat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(at).add(new THREE.Vector3(0, 0.02, 0));
    this.scene.add(ring);
    this.timed.push({
      obj: ring,
      t: 0,
      dur,
      step: (k) => {
        const e = 1 - Math.pow(1 - k, 3);
        ring.scale.setScalar(r0 + (r1 - r0) * e);
        mat.opacity = 0.5 * (1 - k);
      },
    });
  }

  private pillar(at: THREE.Vector3, color: THREE.Color, height: number, dur: number) {
    const geo = new THREE.CylinderGeometry(0.18, 0.32, height, 32, 1, true);
    geo.translate(0, height / 2, 0);
    // 위로 갈수록 투명해지게 정점 색으로
    const cols = new Float32Array(geo.attributes.position.count * 3);
    for (let i = 0; i < geo.attributes.position.count; i++) {
      const f = 1 - geo.attributes.position.getY(i) / height;
      cols.set([color.r * f, color.g * f, color.b * f], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(at);
    this.scene.add(mesh);
    this.timed.push({
      obj: mesh,
      t: 0,
      dur,
      step: (k) => {
        mesh.scale.set(1 - k * 0.5, Math.min(1, k * 6), 1 - k * 0.5);
        mesh.rotation.y += 0.05;
        mat.opacity = 0.2 * (1 - k);
      },
    });
  }

  update(dt: number) {
    this.clock += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      if (this.pending[i].at <= this.clock) {
        this.pending[i].fn();
        this.pending.splice(i, 1);
      }
    }
    // 금화
    let n = 0;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      c.life += dt;
      if (c.life > c.max) {
        this.coins.splice(i, 1);
        continue;
      }
      c.v.y -= 9.8 * dt;
      c.p.addScaledVector(c.v, dt);
      // 테이블 위(가운데 1.1m 안)면 테이블 면이 바닥, 밖이면 홀 바닥
      const floor = Math.hypot(c.p.x - c.o.x, c.p.z - c.o.z) < 1.1 && c.p.y > c.top - 0.15 ? c.top + 0.006 : 0.006;
      if (c.p.y < floor) {
        c.p.y = floor;
        if (Math.abs(c.v.y) > 0.6) {
          c.v.y *= -0.35;
          c.v.x *= 0.6;
          c.v.z *= 0.6;
          c.spin.multiplyScalar(0.5);
        } else {
          c.v.set(0, 0, 0);
          c.spin.multiplyScalar(0.9);
          c.rot.x += (0 - c.rot.x) * 0.2;
          c.rot.z += (0 - c.rot.z) * 0.2;
        }
      }
      c.rot.x += c.spin.x * dt;
      c.rot.y += c.spin.y * dt;
      c.rot.z += c.spin.z * dt;
      const fade = Math.min(1, (c.max - c.life) / 0.5);
      this.q.setFromEuler(c.rot);
      this.s.setScalar(fade);
      this.m.compose(c.p, this.q, this.s);
      this.coinMesh.setMatrixAt(n++, this.m);
    }
    this.coinMesh.count = n;
    this.coinMesh.instanceMatrix.needsUpdate = true;
    // 반짝이
    let k = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      if (s.life > s.max) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.v.multiplyScalar(1 - s.drag * dt);
      s.v.y -= s.grav * dt;
      s.p.addScaledVector(s.v, dt);
      const f = 1 - s.life / s.max;
      this.sparkPos.set([s.p.x, s.p.y, s.p.z], k * 3);
      this.sparkCol.set([s.color.r * f * 1.1, s.color.g * f * 1.1, s.color.b * f * 1.1], k * 3);
      k++;
    }
    const g = this.sparkPts.geometry;
    g.setDrawRange(0, k);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    for (const L of this.lights) {
      L.t += dt;
      L.l.intensity = L.t < L.dur ? (1 - L.t / L.dur) * L.peak : 0;
    }
    // 시간 지정 오브젝트
    for (let i = this.timed.length - 1; i >= 0; i--) {
      const t = this.timed[i];
      t.t += dt;
      const kk = Math.min(1, t.t / t.dur);
      t.step(kk);
      if (kk >= 1) {
        this.scene.remove(t.obj);
        const m = t.obj as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose?.();
        this.timed.splice(i, 1);
      }
    }
  }
}
