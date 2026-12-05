// 캔버스로 그리는 텍스처들 (대리석, 카펫, 벽 패널, 네온 글씨)

import * as THREE from 'three';

function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function finish(c: HTMLCanvasElement, rx: number, ry: number, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 검은 대리석 + 금색 줄눈 */
export function marbleTexture(rx: number, ry: number, base = '#0c0c10', vein = 'rgba(230,220,200,', grid = '#8a6d32') {
  const { c, g } = canvas(1024);
  g.fillStyle = base;
  g.fillRect(0, 0, 1024, 1024);
  // 은은한 얼룩
  for (let i = 0; i < 60; i++) {
    const x = Math.random() * 1024, y = Math.random() * 1024, r = 60 + Math.random() * 200;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(60,60,72,0.18)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 대리석 결
  for (let i = 0; i < 26; i++) {
    g.strokeStyle = `${vein}${0.05 + Math.random() * 0.22})`;
    g.lineWidth = 0.6 + Math.random() * 2.2;
    g.beginPath();
    let x = Math.random() * 1024, y = Math.random() * 1024;
    g.moveTo(x, y);
    for (let k = 0; k < 8; k++) {
      const nx = x + (Math.random() - 0.3) * 260, ny = y + (Math.random() - 0.5) * 260;
      g.quadraticCurveTo(x + (Math.random() - 0.5) * 200, y + (Math.random() - 0.5) * 200, nx, ny);
      x = nx; y = ny;
    }
    g.stroke();
  }
  // 타일 줄눈 (2x2 타일)
  g.strokeStyle = grid;
  g.lineWidth = 5;
  g.strokeRect(0, 0, 1024, 1024);
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(512, 0); g.lineTo(512, 1024); g.moveTo(0, 512); g.lineTo(1024, 512);
  g.stroke();
  // 가운데 금색 마름모 장식
  g.strokeStyle = '#b8913f';
  g.lineWidth = 2;
  for (const [cx, cy] of [[0, 0], [1024, 0], [0, 1024], [1024, 1024], [512, 512]]) {
    g.beginPath();
    g.moveTo(cx, cy - 46); g.lineTo(cx + 46, cy); g.lineTo(cx, cy + 46); g.lineTo(cx - 46, cy); g.closePath();
    g.stroke();
  }
  return finish(c, rx, ry);
}

/** 와인색 카펫 + 금색 다이아몬드 무늬 */
export function carpetTexture(rx: number, ry: number) {
  const { c, g } = canvas(256);
  g.fillStyle = '#4a0c16';
  g.fillRect(0, 0, 256, 256);
  // 보풀 노이즈
  const img = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 18;
    img.data[i] += n; img.data[i + 1] += n * 0.3; img.data[i + 2] += n * 0.4;
  }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(214,170,80,0.75)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(128, 18); g.lineTo(238, 128); g.lineTo(128, 238); g.lineTo(18, 128); g.closePath();
  g.stroke();
  g.strokeStyle = 'rgba(214,170,80,0.4)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(128, 58); g.lineTo(198, 128); g.lineTo(128, 198); g.lineTo(58, 128); g.closePath();
  g.stroke();
  g.fillStyle = 'rgba(214,170,80,0.85)';
  g.beginPath();
  g.arc(128, 128, 9, 0, Math.PI * 2);
  g.fill();
  for (const [x, y] of [[0, 0], [256, 0], [0, 256], [256, 256]]) {
    g.beginPath();
    g.arc(x, y, 6, 0, Math.PI * 2);
    g.fill();
  }
  return finish(c, rx, ry);
}

/** 어두운 원목 벽 패널 */
export function panelTexture(rx: number, ry: number) {
  const { c, g } = canvas(512);
  const grad = g.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#24150e');
  grad.addColorStop(0.5, '#301c12');
  grad.addColorStop(1, '#24150e');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 140; i++) {
    g.strokeStyle = `rgba(${10 + Math.random() * 30},${5 + Math.random() * 15},0,${0.15 + Math.random() * 0.3})`;
    g.lineWidth = Math.random() * 2;
    const x = Math.random() * 512;
    g.beginPath();
    g.moveTo(x, 0);
    g.bezierCurveTo(x + (Math.random() - 0.5) * 30, 170, x + (Math.random() - 0.5) * 30, 340, x + (Math.random() - 0.5) * 20, 512);
    g.stroke();
  }
  // 패널 몰딩
  g.strokeStyle = '#120a06';
  g.lineWidth = 10;
  g.strokeRect(24, 24, 464, 464);
  g.strokeStyle = 'rgba(200,160,80,0.55)';
  g.lineWidth = 2;
  g.strokeRect(34, 34, 444, 444);
  return finish(c, rx, ry);
}

/** 아스팔트 / 보도블럭 */
export function pavingTexture(rx: number, ry: number) {
  const { c, g } = canvas(512);
  g.fillStyle = '#1c1c22';
  g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const s = 26 + Math.random() * 14;
      g.fillStyle = `rgb(${s},${s},${s + 6})`;
      g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60);
    }
  }
  return finish(c, rx, ry);
}

export function asphaltTexture(rx: number, ry: number) {
  const { c, g } = canvas(256);
  g.fillStyle = '#111114';
  g.fillRect(0, 0, 256, 256);
  const img = g.getImageData(0, 0, 256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = Math.random() * 16;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return finish(c, rx, ry);
}

/** 네온 글씨 (투명 배경, 빛 번짐용) */
export function neonText(text: string, color: string, opts: { font?: string; w?: number; h?: number } = {}) {
  const w = opts.w ?? 1024, h = opts.h ?? 256;
  const { c, g } = canvas(w, h);
  g.font = opts.font ?? `900 ${Math.floor(h * 0.62)}px "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = color;
  for (const blur of [40, 20, 8]) {
    g.shadowBlur = blur;
    g.fillStyle = color;
    g.fillText(text, w / 2, h / 2);
  }
  g.shadowBlur = 0;
  g.fillStyle = '#ffffff';
  g.globalAlpha = 0.85;
  g.fillText(text, w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** 빛 번짐 점 (스프라이트용) */
let glowTex: THREE.Texture | null = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const { c, g } = canvas(128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

/** 밤하늘 도시 창문 */
export function windowsTexture(cols: number, rows: number) {
  const { c, g } = canvas(256, 512);
  g.fillStyle = '#07070d';
  g.fillRect(0, 0, 256, 512);
  const cw = 256 / cols, rh = 512 / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (Math.random() < 0.42) continue;
      const warm = Math.random() < 0.7;
      g.fillStyle = warm ? `rgba(255,${190 + Math.random() * 50},${110 + Math.random() * 60},${0.5 + Math.random() * 0.5})` : `rgba(150,200,255,${0.4 + Math.random() * 0.5})`;
      g.fillRect(x * cw + cw * 0.2, y * rh + rh * 0.25, cw * 0.6, rh * 0.5);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
