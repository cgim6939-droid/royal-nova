// 게임 연출: 이겼을 때 코인 샤워 + WIN/BIG WIN/MEGA WIN/JACKPOT 배너(금액 카운트업), 졌을 때 붉은 비네트, 버튼 물결.

import { sfx } from './sound.ts';

type Tier = 0 | 1 | 2 | 3;
const TIER_NAME = ['WIN', 'BIG WIN', 'MEGA WIN', 'JACKPOT'];
const TIER_COLOR = ['#f6dc8a', '#ffcf3a', '#ff7ad1', '#7fe3ff'];

let layer: HTMLDivElement | null = null;
let winListener: ((amount: number, tier: Tier) => void) | null = null;
/** 3D 연출 등 승리 때 같이 실행할 것 */
export function onWin(fn: (amount: number, tier: Tier) => void) {
  winListener = fn;
}
let busyUntil = 0;
export type { Tier };

function ensureLayer() {
  if (layer) return layer;
  layer = document.createElement('div');
  layer.id = 'fx-layer';
  document.body.appendChild(layer);
  return layer;
}

/** 토스트 문구에서 금액·배수를 읽어 연출 강도를 정한다 */
export function reactToToast(text: string, kind?: 'big' | 'bad') {
  if (kind === 'big') {
    const amount = Number((text.match(/\+([\d,]+)\s*칩/)?.[1] ?? '0').replace(/,/g, ''));
    if (!amount) return;
    const mult = Number(text.match(/([\d.]+)\s*(?:배|×)/)?.[1] ?? 0);
    let tier: Tier = amount >= 200_000 ? 3 : amount >= 20_000 ? 2 : amount >= 2_000 ? 1 : 0;
    if (mult >= 100) tier = Math.max(tier, 3) as Tier;
    else if (mult >= 30) tier = Math.max(tier, 2) as Tier;
    else if (mult >= 8) tier = Math.max(tier, 1) as Tier;
    if (/잭팟|블랙잭|대박/.test(text)) tier = Math.max(tier, 1) as Tier;
    celebrate(amount, tier);
  } else if (kind === 'bad' && /아쉬워요|터졌/.test(text)) {
    loseFlash();
  }
}

let lastKey = '';
let lastAt = 0;

/** 배수로 연출 강도를 정해 축하 (혼자 하는 게임용) */
export function celebrateWin(amount: number, mult: number) {
  if (amount <= 0) return;
  const tier: Tier = mult >= 100 || amount >= 200_000 ? 3 : mult >= 30 || amount >= 20_000 ? 2 : mult >= 8 || amount >= 2_000 ? 1 : 0;
  celebrate(amount, tier);
}

/** title: 배너 제목을 바꾸고 싶을 때 (예: 보상 받기) */
export function celebrate(amount: number, tier: Tier, title?: string) {
  const now = performance.now();
  // 같은 승리가 토스트와 직접 호출로 두 번 들어오면 한 번만
  const key = String(amount);
  if (key === lastKey && now - lastAt < 600) return;
  lastKey = key;
  lastAt = now;
  if (now < busyUntil && tier === 0) return; // 작은 승리는 큰 연출을 덮지 않는다
  const root = ensureLayer();
  root.querySelectorAll('.fx-win').forEach((e) => e.remove());
  const dur = [1900, 2900, 3800, 5200][tier];
  busyUntil = now + dur;
  if (!title) winListener?.(amount, tier);

  const wrap = document.createElement('div');
  wrap.className = `fx-win t${tier}`;
  wrap.style.setProperty('--fc', TIER_COLOR[tier]);
  const cv = document.createElement('canvas');
  wrap.appendChild(cv);
  const banner = document.createElement('div');
  banner.className = 'fx-banner';
  banner.innerHTML = `${tier >= 1 ? '<div class="fx-rays"></div>' : ''}<div class="fx-title">${title ?? TIER_NAME[tier]}</div><div class="fx-amount">+<b>0</b></div>`;
  wrap.appendChild(banner);
  root.appendChild(wrap);
  wrap.addEventListener('pointerdown', () => finish());

  // 효과음
  // 작은 승리는 게임이 이미 효과음을 낸다
  if (tier >= 1) setTimeout(() => sfx.win(tier >= 2 ? 15 : 6), 350);
  if (tier >= 2) fanfare();
  // 화면 흔들기
  if (tier >= 1) {
    const app = document.getElementById('app');
    app?.classList.remove('fx-shake');
    void app?.offsetWidth;
    app?.classList.add('fx-shake');
    setTimeout(() => app?.classList.remove('fx-shake'), 700);
  }

  // 코인·색종이
  const dpr = Math.min(devicePixelRatio, 2);
  const W = innerWidth, H = innerHeight;
  cv.width = W * dpr;
  cv.height = H * dpr;
  const ctx = cv.getContext('2d')!;
  ctx.scale(dpr, dpr);
  type Pt = { x: number; y: number; vx: number; vy: number; r: number; rot: number; vr: number; coin: boolean; color: string };
  const pts: Pt[] = [];
  const nCoins = [26, 70, 140, 220][tier];
  const confettiColors = ['#ff4f7a', '#47d7ff', '#ffd34f', '#9b6bff', '#39d98a', '#ffffff'];
  for (let i = 0; i < nCoins; i++) {
    const fromCenter = tier === 0 || i % 3 === 0;
    pts.push({
      x: fromCenter ? W / 2 + (Math.random() - 0.5) * 60 : Math.random() * W,
      y: fromCenter ? H * 0.45 : -20 - Math.random() * H * 0.6,
      vx: fromCenter ? (Math.random() - 0.5) * 900 : (Math.random() - 0.5) * 80,
      vy: fromCenter ? -300 - Math.random() * 700 : 100 + Math.random() * 200,
      r: 7 + Math.random() * 9,
      rot: Math.random() * 6,
      vr: (Math.random() - 0.5) * 12,
      coin: i % 4 !== 3,
      color: confettiColors[i % confettiColors.length],
    });
  }
  let last = now;
  let alive = true;
  const frame = (t: number) => {
    if (!alive) return;
    const dt = Math.min(0.04, (t - last) / 1000);
    last = t;
    ctx.clearRect(0, 0, W, H);
    for (const p of pts) {
      p.vy += 1100 * dt;
      p.vx *= 1 - 0.6 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.y > H + 30) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      if (p.coin) {
        const sx = Math.abs(Math.cos(p.rot));
        ctx.scale(Math.max(0.12, sx), 1);
        const g = ctx.createLinearGradient(-p.r, -p.r, p.r, p.r);
        g.addColorStop(0, '#fff3b0');
        g.addColorStop(0.45, '#f2c94c');
        g.addColorStop(1, '#a8761a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(120,80,10,.7)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, p.r * 0.7, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.r * 0.5, -p.r * 0.25, p.r, p.r * 0.5);
      }
      ctx.restore();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // 금액 카운트업
  const amtEl = banner.querySelector('.fx-amount b') as HTMLElement;
  const countMs = [500, 1100, 1700, 2400][tier];
  const t0 = performance.now();
  let lastTick = 0;
  const count = (t: number) => {
    if (!alive) return;
    const k = Math.min(1, (t - t0) / countMs);
    const e = 1 - Math.pow(1 - k, 3);
    amtEl.textContent = Math.round(amount * e).toLocaleString();
    if (k < 1) {
      if (t - lastTick > 70) {
        sfx.tick();
        lastTick = t;
      }
      requestAnimationFrame(count);
    } else {
      banner.classList.add('done');
      sfx.coin();
    }
  };
  requestAnimationFrame(count);

  const finish = () => {
    if (!alive) return;
    wrap.classList.add('out');
    setTimeout(() => {
      alive = false;
      wrap.remove();
    }, 400);
  };
  setTimeout(finish, dur);
}

export function loseFlash() {
  const root = ensureLayer();
  if (performance.now() < busyUntil) return;
  const v = document.createElement('div');
  v.className = 'fx-lose';
  root.appendChild(v);
  setTimeout(() => v.remove(), 900);
}

function fanfare() {
  // 짧은 팡파레: 기존 효과음을 시간차로 겹친다
  [0, 160, 320, 640].forEach((d, i) => setTimeout(() => (i === 3 ? sfx.win(20) : sfx.chip()), d));
}

/** 패널 버튼 누를 때 물결 */
export function installRipples() {
  document.addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest?.('.panel button, .menu button, .big-btn') as HTMLElement | null;
    if (!b || (b as HTMLButtonElement).disabled) return;
    const r = b.getBoundingClientRect();
    const s = document.createElement('span');
    s.className = 'ripple';
    const size = Math.max(r.width, r.height) * 2;
    s.style.width = s.style.height = `${size}px`;
    s.style.left = `${e.clientX - r.left - size / 2}px`;
    s.style.top = `${e.clientY - r.top - size / 2}px`;
    if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
    // 버튼 밖으로 나가는 배지(베팅 금액 등)는 자르지 않도록 물결만 담는 상자를 따로 둔다
    const box = document.createElement('span');
    box.className = 'ripple-box';
    box.appendChild(s);
    b.appendChild(box);
    setTimeout(() => box.remove(), 600);
  });
}
