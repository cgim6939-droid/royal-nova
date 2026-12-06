// 캐릭터 미리보기: 작은 3D 무대에 피규어를 세워 천천히 돌린다. 끌어서 돌려볼 수 있다.
// 메뉴 카드와 폰의 꾸미기 앱이 같은 캔버스를 번갈아 쓴다.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Look } from '../../../shared/look.ts';
import { Figure, type Emote } from '../scene/figure.ts';

class Preview {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  private figure: Figure | null = null;
  private stage = new THREE.Group();
  private yaw = -0.5;
  private spin = 0.35;
  private drag: number | null = null;
  private size = '';
  private lookKey = '';

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'preview-canvas';
    this.canvas.addEventListener('pointerdown', (e) => {
      this.drag = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.drag === null) return;
      this.yaw += (e.clientX - this.drag) * 0.012;
      this.drag = e.clientX;
    });
    const up = () => (this.drag = null);
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
    this.canvas.addEventListener('dblclick', () => this.figure?.playEmote('celebrate'));
  }

  private init() {
    if (this.renderer) return;
    const r = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    this.renderer = r;
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.5;
    this.scene.add(new THREE.HemisphereLight('#fff1dc', '#2a1a30', 1.2));
    const key = new THREE.DirectionalLight('#ffe6c4', 2.2);
    key.position.set(2, 4, -3);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(1024);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight('#8fb0ff', 1.6);
    rim.position.set(-3, 2, 3);
    this.scene.add(rim);
    // 금색 받침대
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.08, 48), new THREE.MeshPhysicalMaterial({ color: '#d4af37', metalness: 1, roughness: 0.25, clearcoat: 1 }));
    base.position.y = -0.04;
    base.receiveShadow = true;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.01, 48), new THREE.MeshPhysicalMaterial({ color: '#141016', roughness: 0.2, clearcoat: 1 }));
    top.position.y = 0.002;
    top.receiveShadow = true;
    this.scene.add(base, top, this.stage);
    this.camera.position.set(0, 1.15, -4.4);
    this.camera.lookAt(0, 0.92, 0);
    let prev = performance.now();
    const loop = (now: number) => {
      const dt = Math.min((now - prev) / 1000, 0.1);
      prev = now;
      this.resize();
      if (this.drag === null) this.yaw += this.spin * dt;
      this.stage.rotation.y = this.yaw;
      this.figure?.update(dt, 0);
      r.render(this.scene, this.camera);
    };
    // 화면에 보일 때만 돌린다 (게임 중에 숨은 미리보기가 매 프레임 레이아웃을 읽어 렉을 만들던 문제)
    new IntersectionObserver(([e]) => {
      prev = performance.now();
      r.setAnimationLoop(e.isIntersecting ? loop : null);
    }).observe(this.canvas);
  }

  private resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h || `${w}x${h}` === this.size) return;
    this.size = `${w}x${h}`;
    this.renderer!.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** container 안으로 캔버스를 옮기고 외형을 맞춘다 */
  mount(container: HTMLElement, look: Look) {
    this.init();
    if (this.canvas.parentElement !== container) container.appendChild(this.canvas);
    this.setLook(look);
  }

  setLook(look: Look) {
    const key = JSON.stringify(look);
    if (key === this.lookKey) return;
    this.lookKey = key;
    if (!this.figure) {
      this.figure = new Figure(look);
      this.figure.root.traverse((o) => (o.castShadow = true));
      this.stage.add(this.figure.root);
    } else {
      this.figure.setLook(look);
    }
  }

  emote(kind: Emote) {
    this.figure?.playEmote(kind);
  }
}

export const preview = new Preview();
