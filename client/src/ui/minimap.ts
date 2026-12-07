// 노바 서킷 미니맵: 트랙 모양 위에 내 위치(금색 화살표)와 다른 사람(흰 점), 출발선, 황금 칩 러시 칩(금색 점).
// 트랙 그림은 한 번만 그려 두고, 점만 초당 10번 다시 그린다 (렉 없게).

import { TRACK, TRACK_BOUNDS, TRACK_HALF } from '../../../shared/track.ts';

export class Minimap {
  private cv: HTMLCanvasElement;
  private base: HTMLCanvasElement;
  private wait = 0;
  private scale: number;
  private ox: number;
  private oz: number;

  constructor(mobile: boolean) {
    const w = mobile ? 120 : 170;
    const b = TRACK_BOUNDS, pad = 10;
    const bw = b.maxX - b.minX, bd = b.maxZ - b.minZ;
    this.scale = (w - pad * 2) / bw;
    const h = Math.round(bd * this.scale + pad * 2);
    this.ox = pad - b.minX * this.scale;
    this.oz = pad - b.minZ * this.scale;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = w * dpr;
      c.height = h * dpr;
      c.getContext('2d')!.scale(dpr, dpr);
      return c;
    };
    this.base = mk();
    this.cv = mk();
    this.cv.className = 'minimap';
    this.cv.style.width = `${w}px`;
    this.cv.style.height = `${h}px`;
    this.cv.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(this.cv);
    // 트랙: 굵은 회색 띠 + 가는 가운뎃선 + 출발선
    const g = this.base.getContext('2d')!;
    const path = () => {
      g.beginPath();
      TRACK.forEach((p, i) => (i ? g.lineTo(this.px(p.x), this.pz(p.z)) : g.moveTo(this.px(p.x), this.pz(p.z))));
      g.closePath();
    };
    g.lineJoin = 'round';
    path();
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = Math.max(4, TRACK_HALF * 2 * this.scale + 3);
    g.stroke();
    path();
    g.strokeStyle = '#3b3b44';
    g.lineWidth = Math.max(3, TRACK_HALF * 2 * this.scale);
    g.stroke();
    const s0 = TRACK[0];
    g.fillStyle = '#fff';
    g.fillRect(this.px(s0.x) - 1.5, this.pz(s0.z) - 5, 3, 10);
  }

  private px(x: number) {
    return this.ox + x * this.scale;
  }
  private pz(z: number) {
    return this.oz + z * this.scale;
  }

  show(on: boolean) {
    this.cv.classList.toggle('hidden', !on);
  }

  /** me: 내 위치와 방향(rotY), others: 다른 사람 위치 */
  /** others.racing: 술래잡기 술래 (빨간 점) */
  update(dt: number, me: { x: number; z: number; rot: number }, others: { x: number; z: number; racing?: boolean }[], coins: { x: number; z: number; big: boolean }[] = []) {
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 0.1;
    const g = this.cv.getContext('2d')!;
    const w = this.cv.width, h = this.cv.height;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.drawImage(this.base, 0, 0);
    g.restore();
    // 황금 칩 러시 칩: 금색 점 (대왕 칩은 크게)
    for (const c of coins) {
      g.beginPath();
      g.arc(this.px(c.x), this.pz(c.z), c.big ? 3.6 : 2.4, 0, Math.PI * 2);
      g.fillStyle = c.big ? '#ff9a3c' : '#ffd257';
      g.fill();
    }
    for (const o of others) {
      g.beginPath();
      g.arc(this.px(o.x), this.pz(o.z), 3, 0, Math.PI * 2);
      g.fillStyle = o.racing ? '#ff3b4a' : '#f2f2f2'; // 술래잡기 술래는 빨강
      g.fill();
    }
    // 내 화살표: rotY=0 이면 -z(화면 위)를 본다
    g.save();
    g.translate(this.px(me.x), this.pz(me.z));
    g.rotate(-me.rot);
    g.beginPath();
    g.moveTo(0, -6);
    g.lineTo(4.5, 4.5);
    g.lineTo(0, 2.5);
    g.lineTo(-4.5, 4.5);
    g.closePath();
    g.fillStyle = '#ffcf3a';
    g.strokeStyle = '#1a1206';
    g.lineWidth = 1.2;
    g.fill();
    g.stroke();
    g.restore();
  }
}
