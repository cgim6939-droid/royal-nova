// 성장 화면: 레벨·경험치, 7일 출석, 오늘의 미션. 메뉴 카드와 게임 안 패널이 같이 쓴다.
// 레벨업·보상 연출과 알림도 여기서.

import type { ClientMsg } from '../../../shared/protocol.ts';
import type { ProgressEvent, ProgressInfo } from '../../../shared/progress.ts';
import { celebrate } from './fx.ts';
import { sfx } from './sound.ts';

const fmt = (n: number) => n.toLocaleString();
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : fmt(n));
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function timeLeft(ms: number) {
  const m = Math.max(1, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m}분`;
}

/** 받을 수 있는 보상 개수 (알림 점) */
export function claimable(p: ProgressInfo): number {
  return (p.daily.canClaim ? 1 : 0) + p.missions.list.filter((m) => !m.claimed && m.prog >= m.target).length + (p.missions.bonus.ready && !p.missions.bonus.claimed ? 1 : 0);
}

export function progressHtml(p: ProgressInfo): string {
  const pct = Math.min(100, (p.cur / p.need) * 100);
  const toNext = p.next ? p.next.level - p.level : 0;
  const daily = p.daily.rewards
    .map((r, i) => {
      const day = i + 1;
      // 오늘 받을 차례 / 이미 받은 날 / 앞으로
      const doneCount = p.daily.canClaim ? p.daily.day - 1 : p.daily.day;
      const cls = day <= doneCount ? 'done' : p.daily.canClaim && day === p.daily.day ? 'today' : '';
      return `<div class="d-tile ${cls}${day === 7 ? ' big' : ''}"><small>${day}일</small><i>${day === 7 ? '🎁' : day <= doneCount ? '✅' : '🪙'}</i><b>${short(r)}</b></div>`;
    })
    .join('');
  const missions = p.missions.list
    .map((m, i) => {
      const done = m.prog >= m.target;
      const w = Math.min(100, (m.prog / m.target) * 100);
      const btn = m.claimed
        ? '<span class="m-done">완료 ✓</span>'
        : done
          ? `<button class="small primary" data-mission="${i}">받기</button>`
          : `<span class="m-count">${short(m.prog)} / ${short(m.target)}</span>`;
      return `<li class="${m.claimed ? 'claimed' : done ? 'ready' : ''}">
        <i class="m-ic">${m.icon}</i>
        <div class="m-body"><div class="m-text">${esc(m.text)}</div>
          <div class="m-bar"><i style="width:${w}%"></i></div>
          <div class="m-reward">+${fmt(m.reward)}칩 · +${m.xp} XP</div></div>
        <div class="m-btn">${btn}</div></li>`;
    })
    .join('');
  const b = p.missions.bonus;
  return `
  <div class="prog-lv">
    <div class="lv-badge" style="--tc:${p.title.color}"><small>Lv.</small><b>${p.level}</b></div>
    <div class="lv-info">
      <div class="lv-title" style="color:${p.title.color}">${esc(p.title.name)}</div>
      <div class="xpbar"><i style="width:${pct}%"></i></div>
      <div class="lv-sub">${fmt(p.cur)} / ${fmt(p.need)} XP · 다음 레벨 보상 <b>+${fmt(p.levelReward)}칩</b></div>
      ${p.next ? `<div class="lv-next">🏅 Lv.${p.next.level} '${esc(p.next.name)}' 칭호까지 ${toNext}레벨</div>` : ''}
    </div>
  </div>

  <div class="prog-sec"><h4>📅 출석 보상</h4><small>${p.daily.streak > 0 ? `${p.daily.streak}일 연속 출석 중` : '매일 들어와서 받으세요'} · 하루라도 빠지면 1일차부터</small></div>
  <div class="daily">${daily}</div>
  ${
    p.daily.canClaim
      ? `<button class="primary claim-daily shine" data-claim="daily">🎁 오늘 출석 보상 받기 · +${fmt(p.daily.rewards[p.daily.day - 1])}칩</button>`
      : `<div class="claim-wait">✅ 오늘은 받았어요 · 내일 ${p.daily.day < 7 ? `${p.daily.day + 1}일차` : '1일차'} 보상 <b>+${fmt(p.daily.rewards[p.daily.day % 7])}칩</b> (${timeLeft(p.missions.resetIn)} 뒤)</div>`
  }

  <div class="prog-sec"><h4>🎯 오늘의 미션</h4><small>${timeLeft(p.missions.resetIn)} 뒤 새 미션</small></div>
  <ul class="missions">${missions}</ul>
  <div class="m-bonus ${b.claimed ? 'claimed' : b.ready ? 'ready' : ''}">
    <i>🏆</i><div><b>3개 모두 완료 보너스</b><small>+${fmt(b.reward)}칩 · +${b.xp} XP</small></div>
    ${b.claimed ? '<span class="m-done">완료 ✓</span>' : b.ready ? '<button class="small primary" data-mission="3">받기</button>' : `<span class="m-count">${p.missions.list.filter((m) => m.claimed).length} / 3</span>`}
  </div>
  <p class="prog-tip">💡 경험치는 게임에서 <b>칩을 걸 때</b>와 <b>당첨될 때</b> 쌓여요 (크게 걸수록 조금 더). 레벨이 오르면 <b>칩 보상</b>과 <b>칭호</b>를 받고, 출석·미션 보상도 같이 커져요. 5레벨마다 보너스가 커요!</p>`;
}

/** 보상 받기 버튼 연결 (한 번만) */
export function bindProgress(root: HTMLElement, send: (m: ClientMsg) => void) {
  root.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null;
    if (!t || t.disabled) return;
    if (t.dataset.claim === 'daily') {
      t.disabled = true;
      send({ t: 'daily:claim' });
    } else if (t.dataset.mission !== undefined) {
      t.disabled = true;
      send({ t: 'mission:claim', i: Number(t.dataset.mission) });
    }
  });
}

/** 레벨업·미션 완료·보상 받기 연출 */
export function playProgressEvents(events: ProgressEvent[], toast: (text: string, kind?: 'big' | 'bad') => void, onLevelUp?: (level: number) => void) {
  for (const e of events) {
    if (e.kind === 'mission') {
      toast(`✅ 미션 완료! "${e.text}" · 📋 미션에서 보상 받기`, 'big');
      sfx.coin();
    } else if (e.kind === 'claimed') {
      if (e.amount > 0) celebrate(e.amount, e.amount >= 5000 ? 2 : 1, e.what);
      else toast(`✨ ${e.what}`);
    } else if (e.kind === 'achv') {
      toast(`🏅 업적 달성! ${e.icon} ${e.name} · +${fmt(e.reward)}칩`, 'big');
      celebrate(e.reward, e.reward >= 5000 ? 2 : 1, `업적 「${e.name}」`);
    }
  }
  const ups = events.filter((e): e is Extract<ProgressEvent, { kind: 'levelup' }> => e.kind === 'levelup');
  if (ups.length) {
    const top = ups[ups.length - 1];
    const reward = ups.reduce((s, e) => s + e.reward, 0);
    const title = [...ups].reverse().find((e) => e.title)?.title;
    levelUpBanner(top.level, reward, title);
    onLevelUp?.(top.level);
  }
}

function levelUpBanner(level: number, reward: number, title?: string) {
  const layer = document.getElementById('fx-layer') ?? Object.assign(document.body.appendChild(document.createElement('div')), { id: 'fx-layer' });
  layer.querySelector('.lvup')?.remove();
  const el = document.createElement('div');
  el.className = 'lvup';
  el.innerHTML = `<div class="lvup-rays"></div>
    <div class="lvup-k">LEVEL UP</div>
    <div class="lvup-n"><small>Lv.</small>${level}</div>
    ${title ? `<div class="lvup-title">🏅 새 칭호 「${esc(title)}」</div>` : ''}
    <div class="lvup-r">레벨 보상 <b>+${fmt(reward)}칩</b></div>`;
  layer.appendChild(el);
  el.addEventListener('pointerdown', () => el.classList.add('out'));
  sfx.win(20);
  [0, 140, 280].forEach((d) => setTimeout(() => sfx.chip(), d));
  setTimeout(() => el.classList.add('out'), 3200);
  setTimeout(() => el.remove(), 3700);
}
