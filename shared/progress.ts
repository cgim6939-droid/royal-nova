// 성장: 레벨(경험치), 7일 출석 보상, 일일 미션 3개 + 모두 완료 보너스.
// 서버가 계산하고, 클라이언트는 받은 ProgressInfo를 그대로 보여 준다.

import type { GameId } from './world.ts';
import { GAME_UNLOCK } from './limits.ts';

// ───────── 레벨 ─────────

/** L → L+1 에 필요한 경험치 */
export const xpToNext = (level: number) => Math.floor(60 * Math.pow(level, 1.5)) + 40;

export function levelFromXp(xp: number): { level: number; cur: number; need: number } {
  let level = 1;
  let left = Math.max(0, Math.floor(xp));
  while (left >= xpToNext(level) && level < 999) {
    left -= xpToNext(level);
    level++;
  }
  return { level, cur: left, need: xpToNext(level) };
}

/** 베팅으로 얻는 경험치: 크게 걸수록 조금 더 (제곱근) */
export const xpForBet = (amount: number) => Math.max(1, Math.floor(Math.sqrt(amount) / 2));
/** 당첨금으로 얻는 경험치 */
export const xpForWin = (amount: number) => Math.floor(Math.sqrt(amount) / 4);
/** 홀덤은 바이인·캐시아웃이 베팅이 아니므로 앉을 때마다 고정 경험치 */
export const HOLDEM_SIT_XP = 8;

/** 레벨에 도달했을 때 받는 칩 (5레벨마다 큰 보너스) */
export const levelReward = (level: number) => 30 * level + (level % 5 === 0 ? 150 * level : 0);

export const TITLES: { level: number; name: string; color: string }[] = [
  { level: 1, name: '새내기', color: '#b9b2a6' },
  { level: 3, name: '구경꾼', color: '#9fd3a8' },
  { level: 5, name: '단골손님', color: '#7fc8ff' },
  { level: 10, name: '하이롤러', color: '#c9a2ff' },
  { level: 15, name: '승부사', color: '#ff9fd0' },
  { level: 20, name: 'VIP', color: '#ffd166' },
  { level: 30, name: '큰손', color: '#ff8a5c' },
  { level: 40, name: '카지노의 별', color: '#7fe3ff' },
  { level: 50, name: '전설', color: '#ff5c8a' },
  { level: 75, name: '로열 노바의 왕', color: '#ffe27a' },
];

export function titleOf(level: number) {
  let t = TITLES[0];
  for (const x of TITLES) if (level >= x.level) t = x;
  return t;
}

export function nextTitle(level: number) {
  return TITLES.find((x) => x.level > level) ?? null;
}

// ───────── 출석 ─────────

export const DAILY_BASE = [150, 200, 300, 400, 450, 600, 1500];
const round10 = (n: number) => Math.round(n / 10) * 10;
/** 레벨이 높을수록 출석 보상도 커진다 */
export const dailyRewards = (level: number) => DAILY_BASE.map((b) => round10(b * (1 + (level - 1) * 0.04)));

/** 한국 시간 기준 날짜 (YYYY-MM-DD) */
export function kstDate(now = Date.now()): string {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
}

/** 다음 한국 자정까지 남은 ms */
export function msToKstMidnight(now = Date.now()): number {
  const day = 86_400_000;
  const k = now + 9 * 3600_000;
  return day - (k % day);
}

export function prevDate(d: string): string {
  return new Date(Date.parse(d + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
}

// ───────── 미션 ─────────

export type MissionKind = 'wager' | 'play' | 'win' | 'variety' | 'bigwin' | 'biz';

export interface Mission {
  k: MissionKind;
  /** play 미션의 게임 */
  g?: GameId;
  target: number;
  prog: number;
  reward: number;
  xp: number;
  claimed: boolean;
}

export const GAME_LABEL: Record<GameId, string> = {
  roulette: '룰렛', craps: '크랩스', crash: '크래시', baccarat: '바카라', holdem: '텍사스 홀덤', blackjack: '블랙잭',
  hilo: '하이로우', sicbo: '식보', keno: '키노', mines: '마인스', slots: '슬롯머신', plinko: '플링코', horse: '경마', wheel: '머니 휠',
  dragon: '드래곤 타이거', vpoker: '비디오 포커', tower: '타워', yut: '윷놀이',
} as Record<GameId, string>;

/** 한 판이 빨리 끝나는 게임은 목표 판 수를 늘린다 */
const FAST: GameId[] = ['slots', 'plinko', 'mines', 'hilo', 'keno', 'blackjack', 'vpoker', 'tower'];
const PLAYABLE: GameId[] = ['slots', 'plinko', 'mines', 'hilo', 'keno', 'blackjack', 'roulette', 'baccarat', 'craps', 'crash', 'horse', 'sicbo', 'holdem', 'wheel', 'dragon', 'vpoker', 'tower'];

export function missionText(m: Pick<Mission, 'k' | 'g' | 'target'>): string {
  const n = m.target.toLocaleString();
  switch (m.k) {
    case 'wager': return `아무 게임에나 총 ${n}칩 베팅하기`;
    case 'play': return m.g === 'holdem' ? `텍사스 홀덤 테이블에 ${n}번 앉기` : `${GAME_LABEL[m.g!]} ${n}판 하기`;
    case 'win': return `당첨금 총 ${n}칩 받기`;
    case 'variety': return `서로 다른 게임 ${n}개 해 보기`;
    case 'bigwin': return `한 번에 당첨금 ${n}칩 이상 받기`;
    case 'biz': return `폰에서 사업 ${n}번 사거나 레벨 올리기`;
  }
}

export const missionIcon: Record<MissionKind, string> = { wager: '🪙', play: '🎯', win: '💰', variety: '🧭', bigwin: '💥', biz: '📈' };

/** 오늘의 미션 3개 뽑기 (종류가 겹치지 않게) */
export function rollMissions(level: number, rnd = Math.random): Mission[] {
  const s = 1 + (level - 1) * 0.1;
  const nice = (n: number) => {
    const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(n)) - 1));
    return Math.max(100, Math.round(n / p) * p);
  };
  const xp = 40 + 6 * level;
  const make: Record<MissionKind, () => Mission> = {
    wager: () => ({ k: 'wager', target: nice(6000 * s), prog: 0, reward: nice(240 * s), xp, claimed: false }),
    play: () => {
      // 아직 안 열린 게임은 미션으로 내지 않는다
      const open = PLAYABLE.filter((x) => GAME_UNLOCK[x] <= level);
      const g = open[Math.floor(rnd() * open.length)];
      const target = g === 'holdem' ? 2 : FAST.includes(g) ? 15 : 5;
      return { k: 'play', g, target, prog: 0, reward: nice(180 * s), xp, claimed: false };
    },
    win: () => ({ k: 'win', target: nice(5000 * s), prog: 0, reward: nice(240 * s), xp, claimed: false }),
    variety: () => ({ k: 'variety', target: Math.min(PLAYABLE.filter((x) => GAME_UNLOCK[x] <= level).length, rnd() < 0.5 ? 4 : 5), prog: 0, reward: nice(180 * s), xp, claimed: false }),
    bigwin: () => ({ k: 'bigwin', target: nice(1500 * s), prog: 0, reward: nice(330 * s), xp: xp + 15, claimed: false }),
    biz: () => ({ k: 'biz', target: 2, prog: 0, reward: nice(180 * s), xp, claimed: false }),
  };
  const kinds = Object.keys(make) as MissionKind[];
  const out: Mission[] = [];
  while (out.length < 3) {
    const k = kinds.splice(Math.floor(rnd() * kinds.length), 1)[0];
    out.push(make[k]());
  }
  return out;
}

export const allClearBonus = (level: number) => ({ reward: round10(400 * (1 + (level - 1) * 0.1)), xp: 100 + 10 * level });

// ───────── 클라이언트에 보내는 요약 ─────────

export interface ProgressInfo {
  level: number;
  xp: number;
  cur: number;
  need: number;
  title: { name: string; color: string };
  next: { level: number; name: string } | null;
  levelReward: number;
  daily: { streak: number; canClaim: boolean; day: number; rewards: number[] };
  missions: { list: (Mission & { text: string; icon: string })[]; bonus: { reward: number; xp: number; claimed: boolean; ready: boolean }; resetIn: number };
}

export type ProgressEvent =
  | { kind: 'levelup'; level: number; reward: number; title?: string }
  | { kind: 'mission'; text: string }
  | { kind: 'claimed'; amount: number; xp: number; what: string }
  | { kind: 'achv'; name: string; icon: string; reward: number };
