// 메뉴의 노바 서킷 카드: 내 차(칠한 색)를 어두운 쇼룸 턴테이블 위에서 천천히 돌린다. 끌어서 돌려볼 수 있다.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { CarDef } from '../../../shared/cars.ts';
import { carModel } from '../scene/car3d.ts';

class Showroom {
  readonly canvas = document.createElement('canvas');
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26, 2, 0.1, 60);
  private turn = new THREE.Group();
  private car: THREE.Group | null = null;
  private key = '';
  private yaw = 2.3;
  private drag: number | null = null;
  private size = '';
  private ring: THREE.Mesh | null = null;

  constructor() {
    this.canvas.className = 'showroom-canvas';
    this.canvas.addEventListener('pointerdown', (e) => {
      this.drag = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
      e.stopPropagation();
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.drag === null) return;
      this.yaw += (e.clientX - this.drag) * 0.012;
      this.drag = e.clientX;
    });
    const up = () => (this.drag = null);
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
  }

  private init() {
    if (this.renderer) return;
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    this.renderer = r;
    const s = this.scene;
    s.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    s.environmentIntensity = 0.55;
    s.add(new THREE.HemisphereLight('#c8d4ff', '#1a0f18', 0.6));
    // 위에서 떨어지는 쇼룸 스포트라이트 + 뒤에서 붉은 림
    const spot = new THREE.SpotLight('#fff3e0', 34, 14, 0.5, 0.7, 1.6);
    spot.position.set(0, 7, 1.5);
    spot.target.position.set(0, 0, 0);
    spot.castShadow = true;
    spot.shadow.mapSize.setScalar(1024);
    s.add(spot, spot.target);
    const rim = new THREE.DirectionalLight('#ff4b5c', 2.4);
    rim.position.set(-4, 2, -5);
    s.add(rim);
    const rim2 = new THREE.DirectionalLight('#5fa8ff', 1.6);
    rim2.position.set(5, 1.5, -3);
    s.add(rim2);
    // 턴테이블: 짙은 광택 원판 + 금색 테 + 바닥에 번지는 빛
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.2, 0.12, 64), new THREE.MeshPhysicalMaterial({ color: '#08080b', roughness: 0.28, metalness: 0.3, clearcoat: 1, envMapIntensity: 0.25 }));
    disc.position.y = -0.06;
    disc.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.15, 0.035, 8, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 0.6), toneMapped: false }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.005;
    this.ring = ring;
    const glowCv = document.createElement('canvas');
    glowCv.width = glowCv.height = 128;
    const gx = glowCv.getContext('2d')!;
    const gr = gx.createRadialGradient(64, 64, 20, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,190,90,.0)');
    gr.addColorStop(0.75, 'rgba(255,190,90,.35)');
    gr.addColorStop(1, 'rgba(255,190,90,0)');
    gx.fillStyle = gr;
    gx.fillRect(0, 0, 128, 128);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 8.6), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(glowCv), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -0.11;
    s.add(glow, disc, ring, this.turn);
    this.camera.position.set(0, 2.2, 8.6);
    this.camera.lookAt(0, 0.45, 0);
    let prev = performance.now();
    r.setAnimationLoop((now) => {
      const dt = Math.min((now - prev) / 1000, 0.1);
      prev = now;
      if (!this.canvas.isConnected || this.canvas.offsetParent === null || document.hidden) return; // 안 보이면 쉼
      this.resize();
      if (this.drag === null) this.yaw += 0.32 * dt;
      this.turn.rotation.y = this.yaw;
      const m = this.ring!.material as THREE.MeshBasicMaterial;
      const p = 0.75 + 0.25 * Math.sin(now / 500);
      m.color.setRGB(2.2 * p, 1.6 * p, 0.6 * p);
      r.render(this.scene, this.camera);
    });
  }

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || `${w}x${h}` === this.size) return;
    this.size = `${w}x${h}`;
    this.renderer!.setSize(w, h, false);
    this.camera.aspect = w / h;
    // 좁은 화면에서도 차가 다 보이게 뒤로 물러난다
    const dist = Math.max(7.2, 12 / this.camera.aspect + 1.6);
    this.camera.position.set(0, 1.9 * (dist / 7.2), dist);
    this.camera.lookAt(0, 0.45, 0);
    this.camera.updateProjectionMatrix();
  }

  /** container 안에 캔버스를 두고 차를 맞춘다 */
  mount(container: HTMLElement, def: CarDef, color: string) {
    this.init();
    if (this.canvas.parentElement !== container) container.appendChild(this.canvas);
    const key = `${def.id}|${color}`;
    if (key === this.key) return;
    this.key = key;
    if (this.car) {
      this.turn.remove(this.car);
      this.car.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    }
    this.car = carModel(def, color);
    this.car.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !o.userData.noShadow) o.castShadow = true;
    });
    this.turn.add(this.car);
  }
}

export const showroom = new Showroom();
