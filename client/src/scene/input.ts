// 입력: PC는 WASD + 마우스 드래그 + 휠, 모바일은 왼쪽 가상 조이스틱 + 오른쪽 드래그 + 핀치 줌.

export interface InputHandlers {
  look(dx: number, dy: number): void;
  zoom(delta: number): void;
  interact(): void;
  escape(): void;
}

export class Input {
  /** -1~1 이동 입력 (x: 오른쪽, y: 앞) */
  move = { x: 0, y: 0 };
  run = false;
  enabled = true;
  private keys = new Set<string>();
  private joyId: number | null = null;
  private joyOrigin = { x: 0, y: 0 };
  private lookPointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private joystick: HTMLElement,
    private h: InputHandlers,
  ) {
    addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      this.keys.add(e.code);
      if (e.code === 'KeyE') h.interact();
      if (e.code === 'Escape') h.escape();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('pointerdown', (e) => this.down(e));
    addEventListener('pointermove', (e) => this.moveP(e));
    addEventListener('pointerup', (e) => this.up(e));
    addEventListener('pointercancel', (e) => this.up(e));
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); h.zoom(e.deltaY); }, { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private down(e: PointerEvent) {
    if (e.pointerType === 'touch' && e.clientX < innerWidth * 0.45 && this.joyId === null && this.enabled) {
      // 왼쪽 화면 터치: 그 자리에 조이스틱 생성
      this.joyId = e.pointerId;
      this.joyOrigin = { x: e.clientX, y: e.clientY };
      this.joystick.style.left = `${e.clientX}px`;
      this.joystick.style.top = `${e.clientY}px`;
      this.joystick.classList.remove('hidden');
      this.setKnob(0, 0);
      return;
    }
    this.lookPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.lookPointers.size === 2) this.pinchDist = this.pinchSpan();
  }

  private moveP(e: PointerEvent) {
    if (e.pointerId === this.joyId) {
      const max = 50;
      let dx = e.clientX - this.joyOrigin.x;
      let dy = e.clientY - this.joyOrigin.y;
      const len = Math.hypot(dx, dy);
      if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
      this.setKnob(dx, dy);
      this.move = { x: dx / max, y: -dy / max };
      this.run = len > max * 0.95;
      return;
    }
    const p = this.lookPointers.get(e.pointerId);
    if (!p) return;
    if (this.lookPointers.size === 2) {
      p.x = e.clientX; p.y = e.clientY;
      const span = this.pinchSpan();
      this.h.zoom((this.pinchDist - span) * 4);
      this.pinchDist = span;
      return;
    }
    const sens = e.pointerType === 'touch' ? 1.3 : 1;
    this.h.look((e.clientX - p.x) * sens, (e.clientY - p.y) * sens);
    p.x = e.clientX; p.y = e.clientY;
  }

  private up(e: PointerEvent) {
    if (e.pointerId === this.joyId) {
      this.joyId = null;
      this.move = { x: 0, y: 0 };
      this.run = false;
      this.joystick.classList.add('hidden');
    }
    this.lookPointers.delete(e.pointerId);
  }

  private pinchSpan() {
    const [a, b] = [...this.lookPointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  private setKnob(dx: number, dy: number) {
    (this.joystick.firstElementChild as HTMLElement).style.transform = `translate(${dx}px, ${dy}px)`;
  }

  /** 매 프레임 키보드 상태를 이동 입력으로 */
  poll(): { x: number; y: number; run: boolean } {
    if (!this.enabled) return { x: 0, y: 0, run: false };
    if (this.joyId !== null) return { ...this.move, run: this.run };
    const k = this.keys;
    const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const len = Math.hypot(x, y) || 1;
    return { x: x / len, y: y / len, run: k.has('ShiftLeft') || k.has('ShiftRight') };
  }

  releaseAll() {
    this.keys.clear();
    this.move = { x: 0, y: 0 };
  }
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA';
}
