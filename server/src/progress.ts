// 성장 처리: 베팅·당첨으로 경험치와 미션 진행, 레벨업 보상, 출석, 미션 보상 받기.

import type { GameId } from '../../shared/world.ts';
import {
  HOLDEM_SIT_XP, allClearBonus, dailyRewards, kstDate, levelFromXp, levelReward, missionIcon, missionText, msToKstMidnight,
  nextTitle, prevDate, rollMissions, titleOf, xpForBet, xpForWin,
  type Mission, type ProgressEvent, type ProgressInfo,
} from '../../shared/progress.ts';
import type { AccountStore } from './db.ts';

interface Daily { last?: string; streak?: number }
interface Missions { date?: string; list?: Mission[]; games?: string[]; bonus?: boolean }

interface State { xp: number; daily: Daily; missions: Missions }

/** 성장 상태가 바뀌었을 때: 이벤트(레벨업 등)와 칩이 바뀌었는지 */
export type ProgressListener = (accountId: number, events: ProgressEvent[], chipsChanged: boolean) => void;

export class Progress {
  constructor(
    private store: AccountStore,
    private notify: ProgressListener,
  ) {}

  private load(accountId: number): State {
    const raw = this.store.getProgress(accountId);
    const daily = (raw.daily && typeof raw.daily === 'object' ? raw.daily : {}) as Daily;
    let missions = (raw.missions && typeof raw.missions === 'object' ? raw.missions : {}) as Missions;
    const today = kstDate();
    // 날짜가 바뀌면 새 미션
    if (missions.date !== today || !Array.isArray(missions.list) || missions.list.length !== 3) {
      missions = { date: today, list: rollMissions(levelFromXp(raw.xp).level), games: [], bonus: false };
      this.store.setProgress(accountId, { xp: raw.xp, daily, missions });
    }
    return { xp: raw.xp, daily, missions };
  }

  private save(accountId: number, s: State) {
    this.store.setProgress(accountId, s);
  }

  info(accountId: number): ProgressInfo {
    const s = this.load(accountId);
    const lv = levelFromXp(s.xp);
    const t = titleOf(lv.level);
    const today = kstDate();
    const canClaim = s.daily.last !== today;
    const continuing = s.daily.last === prevDate(today);
    const streak = s.daily.last === today || continuing ? (s.daily.streak ?? 0) : 0;
    const day = canClaim ? (streak % 7) + 1 : ((streak - 1) % 7) + 1;
    const list = s.missions.list!;
    const bonus = allClearBonus(lv.level);
    return {
      level: lv.level,
      xp: s.xp,
      cur: lv.cur,
      need: lv.need,
      title: { name: t.name, color: t.color },
      next: nextTitle(lv.level),
      levelReward: levelReward(lv.level + 1),
      daily: { streak, canClaim, day, rewards: dailyRewards(lv.level) },
      missions: {
        list: list.map((m) => ({ ...m, text: missionText(m), icon: missionIcon[m.k] })),
        bonus: { ...bonus, claimed: !!s.missions.bonus, ready: list.every((m) => m.claimed) },
        resetIn: msToKstMidnight(),
      },
    };
  }

  level(accountId: number): number {
    return levelFromXp(this.store.getProgress(accountId).xp).level;
  }

  /** 경험치를 더하고, 레벨이 오르면 보상 칩을 준다 */
  private addXp(accountId: number, s: State, amount: number, events: ProgressEvent[]): boolean {
    if (amount <= 0) return false;
    const before = levelFromXp(s.xp).level;
    s.xp += amount;
    const after = levelFromXp(s.xp).level;
    let paid = false;
    for (let l = before + 1; l <= after; l++) {
      const reward = levelReward(l);
      this.store.credit(accountId, reward);
      paid = true;
      const t = titleOf(l);
      events.push({ kind: 'levelup', level: l, reward, title: t.level === l ? t.name : undefined });
    }
    return paid;
  }

  private bump(s: State, events: ProgressEvent[], match: (m: Mission) => number | null) {
    for (const m of s.missions.list!) {
      if (m.claimed || m.prog >= m.target) continue;
      const v = match(m);
      if (v === null) continue;
      m.prog = Math.min(m.target, v);
      if (m.prog >= m.target) events.push({ kind: 'mission', text: missionText(m) });
    }
  }

  /** 게임에서 칩을 걸었을 때 */
  onBet(accountId: number, game: GameId, amount: number) {
    const s = this.load(accountId);
    const events: ProgressEvent[] = [];
    const games = (s.missions.games ??= []);
    if (!games.includes(game)) games.push(game);
    const holdem = game === 'holdem';
    this.bump(s, events, (m) => {
      if (m.k === 'wager' && !holdem) return m.prog + amount;
      if (m.k === 'play' && m.g === game) return m.prog + 1;
      if (m.k === 'variety') return games.length;
      return null;
    });
    const paid = this.addXp(accountId, s, holdem ? HOLDEM_SIT_XP : xpForBet(amount), events);
    this.save(accountId, s);
    this.notify(accountId, events, paid);
  }

  /** 게임에서 칩을 받았을 때 (홀덤 캐시아웃은 제외) */
  onWin(accountId: number, game: GameId, amount: number) {
    if (game === 'holdem') return;
    const s = this.load(accountId);
    const events: ProgressEvent[] = [];
    this.bump(s, events, (m) => {
      if (m.k === 'win') return m.prog + amount;
      if (m.k === 'bigwin' && amount >= m.target) return m.target;
      return null;
    });
    const paid = this.addXp(accountId, s, xpForWin(amount), events);
    this.save(accountId, s);
    this.notify(accountId, events, paid);
  }

  /** 무료 뽑기 등으로 경험치만 줄 때 */
  grantXp(accountId: number, amount: number) {
    const s = this.load(accountId);
    const events: ProgressEvent[] = [{ kind: 'claimed', amount: 0, xp: amount, what: `경험치 +${amount}` }];
    const paid = this.addXp(accountId, s, amount, events);
    this.save(accountId, s);
    this.notify(accountId, events, paid);
  }

  /** 폰에서 사업을 사거나 올렸을 때 */
  onBusiness(accountId: number) {
    const s = this.load(accountId);
    const events: ProgressEvent[] = [];
    this.bump(s, events, (m) => (m.k === 'biz' ? m.prog + 1 : null));
    const paid = this.addXp(accountId, s, 15, events);
    this.save(accountId, s);
    this.notify(accountId, events, paid);
  }

  claimDaily(accountId: number): string | null {
    const s = this.load(accountId);
    const today = kstDate();
    if (s.daily.last === today) return '오늘 출석 보상은 이미 받았어요';
    const streak = s.daily.last === prevDate(today) ? (s.daily.streak ?? 0) + 1 : 1;
    const day = ((streak - 1) % 7) + 1;
    const lv = levelFromXp(s.xp).level;
    const amount = dailyRewards(lv)[day - 1];
    s.daily = { last: today, streak };
    this.store.credit(accountId, amount);
    const events: ProgressEvent[] = [{ kind: 'claimed', amount, xp: 40, what: `출석 ${day}일차` }];
    this.addXp(accountId, s, 40, events);
    this.save(accountId, s);
    this.notify(accountId, events, true);
    return null;
  }

  /** i: 0~2 미션, 3 = 모두 완료 보너스 */
  claimMission(accountId: number, i: number): string | null {
    const s = this.load(accountId);
    const list = s.missions.list!;
    const lv = levelFromXp(s.xp).level;
    let amount: number, xp: number, what: string;
    if (i === 3) {
      if (s.missions.bonus) return '이미 받았어요';
      if (!list.every((m) => m.claimed)) return '미션 3개를 먼저 끝내 주세요';
      ({ reward: amount, xp } = allClearBonus(lv));
      s.missions.bonus = true;
      what = '오늘의 미션 올클리어';
    } else {
      const m = list[i];
      if (!m) return '없는 미션이에요';
      if (m.claimed) return '이미 받았어요';
      if (m.prog < m.target) return '아직 다 못 했어요';
      m.claimed = true;
      amount = m.reward;
      xp = m.xp;
      what = '미션 완료';
    }
    this.store.credit(accountId, amount);
    const events: ProgressEvent[] = [{ kind: 'claimed', amount, xp, what }];
    this.addXp(accountId, s, xp, events);
    this.save(accountId, s);
    this.notify(accountId, events, true);
    return null;
  }
}
