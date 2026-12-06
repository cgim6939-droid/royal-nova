// 메뉴 화면 꾸미기: 떠다니는 칩·카드 무늬 배경, 게임 소개 띠, 등급, 랭킹 카드.

import { TIERS, tierOf, type AccountInfo, type Ranking, type RankRow } from '../../../shared/protocol.ts';
import { SEASON_REWARDS } from '../../../shared/extras.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ───────── 배경 ─────────

export function startMenuBackground() {
  const cv = $<HTMLCanvasElement>('menu-bg');
  const ctx = cv.getContext('2d')!;
  const SYMS = ['♠', '♥', '♦', '♣', '♛', '7'];
  type P = { x: number; y: number; vy: number; vx: number; r: number; rot: number; vr: number; kind: 'chip' | 'sym'; sym: string; color: string; a: number };
  const ps: P[] = [];
  const colors = ['#d4af37', '#c9152e', '#1d4ed8', '#14804a', '#f4f4f4', '#9b6bff'];
  let w = 0, h = 0;
  const resize = () => {
    const dpr = Math.min(devicePixelRatio, 2);
    w = cv.clientWidth;
    h = cv.clientHeight;
    cv.width = w * dpr;
    cv.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  const spawn = (anywhere: boolean): P => ({
    x: Math.random() * w,
    y: anywhere ? Math.random() * h : h + 40,
    vy: -(8 + Math.random() * 22),
    vx: (Math.random() - 0.5) * 8,
    r: 8 + Math.random() * 16,
    rot: Math.random() * 6,
    vr: (Math.random() - 0.5) * 0.8,
    kind: Math.random() < 0.55 ? 'chip' : 'sym',
    sym: SYMS[Math.floor(Math.random() * SYMS.length)],
    color: colors[Math.floor(Math.random() * colors.length)],
    a: 0.12 + Math.random() * 0.25,
  });
  resize();
  addEventListener('resize', resize);
  for (let i = 0; i < 42; i++) ps.push(spawn(true));

  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if ($('menu').classList.contains('hidden')) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (cv.clientWidth !== w || cv.clientHeight !== h) resize();
    ctx.clearRect(0, 0, w, h);
    // 천천히 도는 빛줄기
    const t = now / 1000;
    for (let i = 0; i < 3; i++) {
      const ang = t * 0.08 + i * 2.1;
      const g = ctx.createRadialGradient(w / 2, -h * 0.2, 0, w / 2, -h * 0.2, h * 1.3);
      g.addColorStop(0, ['rgba(255,201,74,.10)', 'rgba(255,79,163,.07)', 'rgba(71,215,255,.06)'][i]);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate(w / 2, -h * 0.2);
      ctx.rotate(Math.sin(ang) * 0.5);
      ctx.translate(-w / 2, h * 0.2);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(w / 2 - 20, -h * 0.2);
      ctx.lineTo(w / 2 - w * 0.25, h * 1.2);
      ctx.lineTo(w / 2 + w * 0.25, h * 1.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.y += p.vy * dt;
      p.x += p.vx * dt + Math.sin(t + i) * 0.15;
      p.rot += p.vr * dt;
      if (p.y < -40) ps[i] = spawn(false);
      ctx.save();
      ctx.globalAlpha = p.a;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.kind === 'chip') {
        ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.rot * 1.7)));
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = p.r * 0.22;
        ctx.setLineDash([p.r * 0.5, p.r * 0.5]);
        ctx.beginPath();
        ctx.arc(0, 0, p.r * 0.82, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.fillStyle = p.sym === '♥' || p.sym === '♦' ? '#ff4f7a' : p.sym === '♛' || p.sym === '7' ? '#f6dc8a' : '#e9e2ff';
        ctx.font = `900 ${p.r * 2}px Georgia, serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.sym, 0, 0);
      }
      ctx.restore();
    }
  };
  requestAnimationFrame(frame);
}

// ───────── 게임 소개 띠 ─────────

const GAMES: [string, string][] = [
  ['🎰', '슬롯'], ['🃏', '블랙잭'], ['🎡', '룰렛'], ['♠️', '홀덤'], ['🀄', '바카라'], ['🎲', '크랩스'], ['🎲', '식보'],
  ['🔼', '하이로우'], ['🚀', '크래시'], ['🔻', '플링코'], ['🔢', '키노'], ['🏇', '경마'], ['💣', '마인스'], ['🎡', '머니 휠'], ['🐉', '드래곤 타이거'], ['🂡', '비디오 포커'], ['🗼', '타워'],
];

export function renderGamesStrip() {
  const el = $('games-strip');
  const items = GAMES.map(([i, n]) => `<span class="g-chip"><i>${i}</i>${n}</span>`).join('');
  el.innerHTML = `<div class="g-head"><b>${GAMES.length}</b> GAMES</div><div class="g-track"><div class="g-row">${items}${items}</div></div>`;
}

// ───────── 등급 ─────────

export function renderTier(account: AccountInfo) {
  const t = tierOf(account.chips);
  const i = TIERS.findIndex((x) => x.name === t.name);
  const next = TIERS[i + 1];
  const badge = $('menu-tier');
  badge.textContent = `${t.icon} ${t.name}`;
  badge.style.setProperty('--tc', t.color);
  const fill = $('menu-tier-fill');
  fill.style.background = t.color;
  if (next) {
    const p = Math.max(0, Math.min(1, (account.chips - t.min) / (next.min - t.min)));
    fill.style.width = `${(p * 100).toFixed(1)}%`;
    $('menu-tier-next').textContent = `${next.icon} ${next.name}까지 ${(next.min - account.chips).toLocaleString()}칩`;
  } else {
    fill.style.width = '100%';
    $('menu-tier-next').textContent = '최고 등급이에요 👑';
  }
  $('menu-income-v').textContent = account.income > 0 ? `+${short(account.income)}` : '0';
  $('menu-items').textContent = String(account.inventory.length);
  const legend = $('tier-legend');
  legend.innerHTML = TIERS.map((x) => `<span style="--tc:${x.color}" class="${x.name === t.name ? 'on' : ''}">${x.icon} ${x.name}<small>${x.min ? short(x.min) : '0'}</small></span>`).join('');
}

// ───────── 랭킹 ─────────

let rankKey: 'chips' | 'income' | 'season' = 'chips';
let lastRanking: Ranking | null = null;

export function setupRanking(request: () => void) {
  for (const b of $('rank-tabs').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      rankKey = b.dataset.k as typeof rankKey;
      for (const x of $('rank-tabs').querySelectorAll('button')) x.classList.toggle('on', x === b);
      if (lastRanking) renderRanking(lastRanking);
    });
  }
  // 메뉴가 보이는 동안 20초마다 새로고침
  setInterval(() => {
    if (!$('menu').classList.contains('hidden') && document.visibilityState === 'visible') request();
  }, 20_000);
}

export function renderRanking(r: Ranking) {
  lastRanking = r;
  $('menu-online').querySelector('b')!.textContent = String(r.online);
  $('menu-rank').textContent = r.myChipRank ? `${r.myChipRank}위` : '-';
  const rows = rankKey === 'chips' ? r.chips : rankKey === 'income' ? r.income : r.season;
  const unit = rankKey === 'income' ? '/10초' : '칩';
  // 시즌: 이번 주 게임·대결 순이익 순위, 일요일 밤 12시에 마감하고 상위 10명에게 보상
  const bar = $('season-bar');
  bar.classList.toggle('hidden', rankKey !== 'season');
  if (rankKey === 'season') {
    const h = Math.floor(r.seasonEndsIn / 3_600_000);
    const left = h >= 24 ? `${Math.floor(h / 24)}일 ${h % 24}시간` : `${h}시간 ${Math.floor((r.seasonEndsIn % 3_600_000) / 60_000)}분`;
    bar.innerHTML = `<b>시즌 ${r.seasonNo}</b> · 마감까지 ${left}<small>이번 주 순이익 순위 · 1위 ${short(SEASON_REWARDS[0])}칩 + 🥇 메달 · 10위까지 보상</small>`;
  }
  const podium = $('rank-podium');
  const list = $('rank-list');
  if (rows.length === 0) {
    podium.innerHTML = '';
    list.innerHTML = `<li class="empty-rank">${rankKey === 'income' ? '아직 사업을 하는 사람이 없어요.<br>폰에서 첫 사업을 시작해 보세요!' : rankKey === 'season' ? '이번 주에 칩을 번 사람이 아직 없어요.<br>먼저 1위를 차지해 보세요!' : '아직 아무도 없어요'}</li>`;
  } else {
    const order = [1, 0, 2].filter((i) => rows[i]);
    podium.innerHTML = order
      .map((i) => {
        const x = rows[i];
        return `<div class="pod p${i + 1}${x.me ? ' me' : ''}">
          <div class="medal">${['🥇', '🥈', '🥉'][i]}</div>
          <div class="pname">${esc(x.nickname)}${x.online ? '<i class="dot"></i>' : ''}</div>
          <div class="pval">${short(x.value)}<small>${unit}</small></div>
          <div class="block"><span>${i + 1}</span></div>
        </div>`;
      })
      .join('');
    list.innerHTML = rows.slice(3).map((x) => rowHtml(x, unit)).join('');
  }
  const myRank = rankKey === 'chips' ? r.myChipRank : rankKey === 'income' ? r.myIncomeRank : r.mySeasonRank;
  $('rank-me').innerHTML = rankKey === 'season'
    ? myRank ? `이번 주 내 순위 <b>${myRank}위</b> <span>· ${r.mySeasonScore >= 0 ? '+' : ''}${r.mySeasonScore.toLocaleString()}칩</span>` : `이번 주 내 순이익 <b>${r.mySeasonScore.toLocaleString()}칩</b> <span>· 플러스가 되면 순위에 올라가요</span>`
    : myRank
      ? `내 순위 <b>${myRank}위</b> <span>/ ${r.total.toLocaleString()}명</span>`
      : rankKey === 'income'
        ? '사업을 시작하면 순위에 올라가요'
        : '';
}

function rowHtml(x: RankRow, unit: string) {
  return `<li class="${x.me ? 'me' : ''}"><span class="rk">${x.rank}</span><span class="nm">${esc(x.nickname)}${x.online ? '<i class="dot"></i>' : ''}</span><span class="vl">${short(x.value)}<small>${unit}</small></span></li>`;
}

function short(n: number) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K`;
  return n.toLocaleString();
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
