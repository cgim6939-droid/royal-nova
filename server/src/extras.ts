// 재미 요소 서버 쪽: 업적 집계, 일일 무료 뽑기, 주간 시즌 점수와 보상.
// 칩 내기 대결 자체는 방 안에서 일어나므로 room.ts 가 처리하고, 결과만 여기로 알려 준다.

import { randomInt } from 'node:crypto';
import type { GameId } from '../../shared/world.ts';
import { kstDate, type ProgressEvent } from '../../shared/progress.ts';
import {
  ACHIEVEMENTS, SEASON_REWARDS, SEASON_TROPHY, SPIN_PRIZES, rollSpin, seasonOf,
  type StatKey, type Stats,
} from '../../shared/extras.ts';
import { GOOD_BY_ID } from '../../shared/boxes.ts';
import type { AccountStore } from './db.ts';
import type { Progress } from './progress.ts';

export type ExtrasListener = (accountId: number, events: ProgressEvent[], chipsChanged: boolean) => void;

export interface ExtrasInfo {
  stats: Partial<Record<StatKey, number>>;
  achv: string[];
  freeSpin: boolean;
}

export class Extras {
  constructor(
    private store: AccountStore,
    private progress: Progress,
    private notify: ExtrasListener,
    private announce: (text: string) => void,
  ) {}

  private value(s: Stats, key: StatKey): number {
    return key === 'games' ? (s.gameList?.length ?? 0) : (s[key] ?? 0);
  }

  /** 기록을 바꾸고, 새로 달성한 업적이 있으면 보상을 바로 준다 */
  private update(accountId: number, fn: (s: Stats) => void) {
    const x = this.store.getExtras(accountId);
    const s = x.stats as Stats;
    const achv = x.achv;
    fn(s);
    const events: ProgressEvent[] = [];
    let paid = false;
    for (const a of ACHIEVEMENTS) {
      if (achv.includes(a.id) || this.value(s, a.stat) < a.target) continue;
      achv.push(a.id);
      this.store.credit(accountId, a.reward);
      paid = true;
      events.push({ kind: 'achv', name: a.name, icon: a.icon, reward: a.reward });
    }
    this.store.setStats(accountId, s, achv);
    if (events.length) this.notify(accountId, events, paid);
  }

  info(accountId: number): ExtrasInfo {
    const x = this.store.getExtras(accountId);
    const s = x.stats as Stats;
    const stats: Partial<Record<StatKey, number>> = {};
    for (const a of ACHIEVEMENTS) stats[a.stat] = this.value(s, a.stat);
    return { stats, achv: x.achv, freeSpin: x.freespin !== kstDate() };
  }

  onBet(accountId: number, game: GameId, amount: number) {
    this.update(accountId, (s) => {
      s.bets = (s.bets ?? 0) + 1;
      const list = (s.gameList ??= []);
      if (!list.includes(game)) list.push(game);
    });
    // 홀덤 바이인은 칩을 테이블로 옮기는 것뿐이라 시즌 점수에서 뺀다
    if (game !== 'holdem') this.store.addSeasonScore(accountId, seasonOf(), -amount);
  }

  onWin(accountId: number, game: GameId, amount: number) {
    if (game === 'holdem') return;
    this.update(accountId, (s) => {
      s.wins = (s.wins ?? 0) + 1;
      s.bigwin = Math.max(s.bigwin ?? 0, amount);
    });
    this.store.addSeasonScore(accountId, seasonOf(), amount);
  }

  onBox(accountId: number, goods: string[]) {
    this.update(accountId, (s) => {
      s.boxes = (s.boxes ?? 0) + goods.length;
      s.blackdia = (s.blackdia ?? 0) + goods.filter((g) => g === 'blackdia').length;
    });
  }

  onSale(sellerId: number) {
    this.update(sellerId, (s) => {
      s.sales = (s.sales ?? 0) + 1;
    });
  }

  onLevel(accountId: number, level: number) {
    this.update(accountId, (s) => {
      s.level = Math.max(s.level ?? 0, level);
    });
  }

  onDaily(accountId: number, streak: number) {
    this.update(accountId, (s) => {
      s.streak = Math.max(s.streak ?? 0, streak);
    });
  }

  /** 레이스 완주: 순이익을 시즌 점수에, 1등이면 우승 기록 */
  onRace(accountId: number, prize: number, fee: number, place: number) {
    if (prize - fee) this.store.addSeasonScore(accountId, seasonOf(), prize - fee);
    if (place === 1) this.update(accountId, (s) => {
      s.racewins = (s.racewins ?? 0) + 1;
    });
  }

  onLap(accountId: number) {
    this.update(accountId, (s) => {
      s.laps = (s.laps ?? 0) + 1;
    });
  }

  /** 대결이 끝났을 때: 이긴 사람은 순이익, 진 사람은 건 칩만큼 시즌 점수 */
  onDuel(winnerId: number, loserId: number, amount: number, pot: number) {
    const season = seasonOf();
    this.store.addSeasonScore(winnerId, season, pot - amount);
    this.store.addSeasonScore(loserId, season, -amount);
    this.update(winnerId, (s) => {
      s.duelwins = (s.duelwins ?? 0) + 1;
    });
  }

  /** 하루 한 번 무료 뽑기. 성공하면 칸 번호와 (박스면) 나온 수집품 */
  freeSpin(accountId: number): string | { index: number; goods: string[] } {
    if (!this.store.markFreeSpin(accountId, kstDate())) return '오늘 무료 뽑기는 이미 했어요 · 내일 0시에 다시 돌릴 수 있어요';
    const index = rollSpin(randomInt(1_000_000) / 1_000_000);
    const p = SPIN_PRIZES[index];
    let goods: string[] = [];
    if (p.kind === 'chips') this.store.credit(accountId, p.amount);
    else if (p.kind === 'box') {
      goods = this.store.grantBoxes(accountId, p.amount);
      this.onBox(accountId, goods);
    } else this.progress.grantXp(accountId, p.amount);
    this.update(accountId, (s) => {
      s.spins = (s.spins ?? 0) + 1;
    });
    const best = goods.map((g) => GOOD_BY_ID[g]).sort((a, b) => b.value - a.value)[0];
    if (best && best.value >= 500) this.announce(`🎡 무료 뽑기에서 ${best.emoji} ${best.name}이(가) 나왔어요!`);
    return { index, goods };
  }

  /** 끝난 시즌 보상을 준다. 보상을 받은 계정 id 목록 */
  paySeasons(now = Date.now()): number[] {
    const touched: number[] = [];
    for (const season of this.store.unpaidSeasons(seasonOf(now))) {
      if (!this.store.markSeasonPaid(season)) continue;
      const top = this.store.seasonTop(season, SEASON_REWARDS.length);
      top.forEach((row, i) => {
        const reward = SEASON_REWARDS[i];
        this.store.credit(row.id, reward);
        if (i === 0) this.store.grantItem(row.id, SEASON_TROPHY);
        this.store.pushNotice(row.id, `🏆 시즌 ${season} 최종 ${i + 1}위! 보상 +${reward.toLocaleString()}칩${i === 0 ? ' · 🥇 시즌 챔피언 메달' : ''}`);
        touched.push(row.id);
      });
      if (top[0]) this.announce(`🏆 시즌 ${season}이 끝났어요! 1위는 ${top[0].nickname}님 (+${top[0].score.toLocaleString()}칩)`);
    }
    return touched;
  }
}
