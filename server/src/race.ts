// 노바 서킷 친구 레이스: 누군가 참가비를 정해 열면 20초 동안 같은 방 사람들이 참가하고,
// 5초 카운트다운 뒤 3바퀴. 들어온 순서대로 상금 (참가비 합의 95%). 2명이 안 모이면 취소하고 돌려준다.
// 바퀴 수와 완주 시간은 클라이언트가 알려 주고, 서버는 차 성능으로 불가능한 기록을 버린다.
// 드리프트 배틀 모드: 60초 동안 드리프트 점수 합 순위. 점수는 클라이언트가 보내고, 서버는 경과 시간으로 상한을 둔다.
// 술래잡기 모드: 90초. 서버가 차 위치(move)로 술래가 다른 차에 닿았는지 판정하고, 술래였던 시간이 짧은 순서로 등수.

import type { ServerMsg } from '../../shared/protocol.ts';
import {
  DRIFT_BATTLE_MS, DRIFT_MAX_PPS, RACE_MODES, TAG_BATTLE_MS, TAG_HIT_R, TAG_IMMUNE_MS, TAG_MAX_SPEED, TAG_START_MS, RACE_BET_AMOUNTS, RACE_COUNTDOWN_MS, RACE_FEES, RACE_JOIN_MS, RACE_LAPS, RACE_MAX, RACE_MAX_MS,
  betPot, gridSlot, minLapMs, racePrizes, type CarDef, type RaceBet, type RaceMode, type RaceResult, type RaceView,
} from '../../shared/cars.ts';

export interface RaceHost {
  spend(pid: string, amount: number): boolean;
  credit(pid: string, amount: number): void;
  refund(pid: string, amount: number): void;
  broadcast(msg: ServerMsg): void;
  sendTo(pid: string, msg: ServerMsg): void;
  system(text: string): void;
  nameOf(pid: string): string;
  carOf(pid: string): CarDef;
  betCap(pid: string): number;
  /** 레이스가 끝났을 때 참가자마다 (place 0 = 기권·미완주): 전적·시즌 점수·업적 */
  onResult(pid: string, prize: number, fee: number, place: number, ms: number): void;
}

interface Racer { id: string; name: string; lap: number; ms?: number; place?: number; car: CarDef; score: number }

export class Race {
  private phase: RaceView['phase'] | null = null;
  private mode: RaceMode = 'race';
  private bets: RaceBet[] = [];
  private hostName = '';
  private fee = 0;
  private racers: Racer[] = [];
  private until = 0;
  private startAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private finished = 0;
  /** 술래잡기 */
  private it: string | null = null;
  private itSince = 0;
  private safeUntil = 0;
  private pos = new Map<string, { x: number; z: number; t: number }>();

  constructor(private h: RaceHost) {}

  view(): RaceView | null {
    if (!this.phase) return null;
    return {
      mode: this.mode, bets: this.bets.map((b) => ({ ...b })), phase: this.phase, host: this.hostName, fee: this.fee, laps: RACE_LAPS, left: Math.max(0, this.until - Date.now()),
      racers: this.racers.map(({ id, name, lap, ms, place, score }) => ({ id, name, lap, ms, place, score })),
      ...(this.mode === 'tag' && this.it ? { it: this.it, itFor: Date.now() - this.itSince, safe: Math.max(0, this.safeUntil - Date.now()) } : {}),
    };
  }
  private publish() {
    this.h.broadcast({ t: 'race', race: this.view() });
  }
  private schedule(ms: number, fn: () => void) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(fn, ms);
  }

  open(pid: string, fee: number, mode: RaceMode = 'race'): string | null {
    if (this.phase) return '이미 레이스가 열려 있어요';
    this.mode = mode;
    if (!RACE_FEES.includes(fee)) return '참가비가 잘못됐어요';
    if (fee > this.h.betCap(pid)) return `지금 레벨에서는 참가비 ${this.h.betCap(pid).toLocaleString()}칩까지예요`;
    this.phase = 'lobby';
    this.fee = fee;
    this.hostName = this.h.nameOf(pid);
    this.racers = [];
    this.finished = 0;
    const err = this.join(pid, true);
    if (err) {
      this.phase = null;
      return err;
    }
    this.until = Date.now() + RACE_JOIN_MS;
    this.h.system(`${RACE_MODES[mode].icon} ${this.hostName}님이 ${mode === 'race' ? '노바 서킷 레이스' : RACE_MODES[mode].name}를 열었어요! 참가비 ${fee ? `${fee.toLocaleString()}칩` : '없음'} · 20초 안에 참가하세요`);
    this.schedule(RACE_JOIN_MS, () => this.countdown());
    this.publish();
    return null;
  }

  join(pid: string, silent = false): string | null {
    if (this.phase !== 'lobby') return '지금은 참가할 수 있는 레이스가 없어요';
    if (this.racers.some((r) => r.id === pid)) return null;
    if (this.bets.some((b) => b.id === pid)) return '배팅한 사람은 직접 달릴 수 없어요';
    if (this.racers.length >= RACE_MAX) return `레이스는 ${RACE_MAX}명까지예요`;
    if (this.fee > this.h.betCap(pid)) return `지금 레벨에서는 참가비 ${this.h.betCap(pid).toLocaleString()}칩까지 낼 수 있어요`;
    if (this.fee && !this.h.spend(pid, this.fee)) return '참가비가 부족해요';
    this.racers.push({ id: pid, name: this.h.nameOf(pid), lap: 0, car: this.h.carOf(pid), score: 0 });
    if (!silent) this.publish();
    return null;
  }

  /** 구경꾼 배팅: 모집·카운트다운 중에만, 참가자는 못 건다. 한 사람은 한 선수에게만 (더 걸면 쌓인다) */
  bet(pid: string, on: string, amount: number): string | null {
    if (this.phase !== 'lobby' && this.phase !== 'countdown') return '출발 전에만 걸 수 있어요';
    if (this.racers.some((r) => r.id === pid)) return '직접 달리는 사람은 걸 수 없어요';
    const target = this.racers.find((r) => r.id === on);
    if (!target) return '그 선수는 없어요';
    if (!RACE_BET_AMOUNTS.includes(amount)) return '금액이 잘못됐어요';
    const mine = this.bets.find((b) => b.id === pid);
    if (mine && mine.on !== on) return `이미 ${this.racers.find((r) => r.id === mine.on)?.name ?? '다른 선수'}님에게 걸었어요`;
    if ((mine?.amount ?? 0) + amount > this.h.betCap(pid)) return `지금 레벨에서는 ${this.h.betCap(pid).toLocaleString()}칩까지 걸 수 있어요`;
    if (!this.h.spend(pid, amount)) return '칩이 부족해요';
    if (mine) mine.amount += amount;
    else this.bets.push({ id: pid, name: this.h.nameOf(pid), on, amount });
    this.h.system(`💸 ${this.h.nameOf(pid)}님이 ${target.name}님 우승에 ${amount.toLocaleString()}칩!`);
    this.publish();
    return null;
  }
  /** 배팅을 모두 돌려준다 (취소·무효) */
  private refundBets(only?: string) {
    this.bets = this.bets.filter((b) => {
      if (only && b.on !== only) return true;
      this.h.refund(b.id, b.amount);
      this.h.sendTo(b.id, { t: 'race:betResult', bet: b.amount, won: b.amount, refund: true });
      return false;
    });
  }
  /** 우승자에게 건 사람끼리 건 만큼 나눈다. 아무도 못 맞혔으면 전부 돌려준다 */
  private settleBets(winner: string) {
    if (!this.bets.length) return;
    const total = this.bets.reduce((t, b) => t + b.amount, 0);
    const right = this.bets.filter((b) => b.on === winner);
    const rightSum = right.reduce((t, b) => t + b.amount, 0);
    if (!rightSum) return this.refundBets();
    const pot = betPot(total, rightSum);
    const hits: string[] = [];
    for (const b of this.bets) {
      const won = b.on === winner ? Math.floor((pot * b.amount) / rightSum) : 0;
      if (won) {
        this.h.credit(b.id, won);
        hits.push(`${b.name} +${won.toLocaleString()}`);
      }
      this.h.sendTo(b.id, { t: 'race:betResult', bet: b.amount, won });
    }
    this.bets = [];
    this.h.system(`🎯 배팅 적중: ${hits.join(', ')}칩`);
  }

  /** 레이스에서 빠지기 (모집 중이면 참가비를 돌려준다, 달리는 중이면 기권) */
  leave(pid: string) {
    const i = this.racers.findIndex((r) => r.id === pid);
    if (i < 0) return;
    if (this.phase === 'lobby') {
      if (this.fee) this.h.refund(pid, this.fee);
      this.racers.splice(i, 1);
      this.refundBets(pid); // 빠진 선수에게 건 돈은 돌려준다
      if (!this.racers.length) return this.cancel('참가자가 없어 레이스가 취소됐어요');
    } else if (this.racers[i].place === undefined) {
      this.racers[i].lap = -1; // 기권
      // 술래가 나가면 남은 사람 중 무작위로 술래
      if (this.mode === 'tag' && this.it === pid) {
        this.addItTime();
        const left = this.racers.filter((q) => q.lap >= 0);
        if (left.length) {
          this.it = left[Math.floor(Math.random() * left.length)].id;
          this.safeUntil = Date.now() + TAG_IMMUNE_MS;
        }
      }
      this.checkDone();
    }
    this.publish();
  }

  private cancel(text: string) {
    for (const r of this.racers) if (this.fee) this.h.refund(r.id, this.fee);
    this.refundBets();
    this.reset();
    this.h.system(`🏁 ${text}`);
    this.publish();
  }
  private reset() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = null;
    this.racers = [];
    this.bets = [];
    this.it = null;
    this.pos.clear();
  }

  private countdown() {
    if (this.racers.length < 2) return this.cancel('2명이 모이지 않아 레이스가 취소됐어요 (참가비는 돌려드렸어요)');
    this.phase = 'countdown';
    this.until = Date.now() + RACE_COUNTDOWN_MS;
    // 차 성능은 출발할 때 탄 차로 정한다
    this.racers.forEach((r, i) => {
      r.car = this.h.carOf(r.id);
      this.h.sendTo(r.id, { t: 'race:grid', ...gridSlot(i) });
    });
    this.publish();
    this.schedule(RACE_COUNTDOWN_MS, () => this.go());
  }

  private go() {
    this.phase = 'racing';
    this.startAt = Date.now();
    const len = this.mode === 'drift' ? DRIFT_BATTLE_MS : this.mode === 'tag' ? TAG_BATTLE_MS : RACE_MAX_MS;
    this.until = this.startAt + len;
    if (this.mode === 'tag') {
      // 처음 술래는 무작위, 처음 몇 초는 도망갈 시간
      const first = this.racers[Math.floor(Math.random() * this.racers.length)];
      this.it = first.id;
      this.itSince = this.startAt;
      this.safeUntil = this.startAt + TAG_START_MS;
      this.h.system(`🚓 첫 술래는 ${first.name}님! ${TAG_START_MS / 1000}초 뒤부터 잡을 수 있어요`);
    }
    this.publish();
    this.schedule(len, () => this.end());
  }

  /** 술래잡기: 차가 움직일 때마다. 술래와 다른 차가 닿으면 술래가 넘어간다 */
  moved(pid: string, x: number, z: number) {
    if (this.mode !== 'tag' || this.phase !== 'racing') return;
    const r = this.racers.find((q) => q.id === pid);
    if (!r || r.lap < 0) return;
    const now = Date.now();
    const prev = this.pos.get(pid);
    // 너무 멀리 뛰었으면(순간 이동) 위치만 새로 잡고 이번엔 판정하지 않는다
    const jumped = prev && Math.hypot(x - prev.x, z - prev.z) > 6 + ((now - prev.t) / 1000) * TAG_MAX_SPEED;
    this.pos.set(pid, { x, z, t: now });
    if (jumped || !this.it || now < this.safeUntil) return;
    const itPos = this.pos.get(this.it);
    if (!itPos || now - itPos.t > 1500) return;
    // 술래가 움직였으면 모든 차와, 다른 차가 움직였으면 술래와만 비교
    const others = pid === this.it ? this.racers.filter((q) => q.id !== this.it && q.lap >= 0) : [r];
    for (const o of others) {
      const p = this.pos.get(o.id);
      if (!p || now - p.t > 1500) continue;
      if (Math.hypot(p.x - itPos.x, p.z - itPos.z) < TAG_HIT_R) return this.tag(o);
    }
  }
  /** 술래였던 시간을 쌓는다 */
  private addItTime() {
    const cur = this.racers.find((q) => q.id === this.it);
    if (cur) cur.score += Date.now() - this.itSince;
    this.itSince = Date.now();
  }
  private tag(to: Racer) {
    this.addItTime();
    this.it = to.id;
    this.safeUntil = Date.now() + TAG_IMMUNE_MS;
    this.publish();
  }

  /** 드리프트 배틀: 드리프트 하나 끝날 때마다 점수 추가 (경과 시간 기준 상한) */
  drift(pid: string, pts: number) {
    const r = this.racers.find((x) => x.id === pid);
    if (this.mode !== 'drift' || this.phase !== 'racing' || !r || r.lap < 0) return;
    if (!Number.isFinite(pts) || pts <= 0) return;
    const cap = Math.floor(((Date.now() - this.startAt) / 1000) * DRIFT_MAX_PPS);
    r.score = Math.min(cap, r.score + Math.floor(pts));
    this.publish();
  }

  lap(pid: string, lap: number) {
    const r = this.racers.find((x) => x.id === pid);
    if (this.mode !== 'race' || this.phase !== 'racing' || !r || r.place !== undefined || r.lap < 0) return;
    if (!Number.isInteger(lap) || lap !== r.lap + 1 || lap >= RACE_LAPS) return;
    // 한 바퀴를 이보다 빨리 돌 수는 없다
    if (Date.now() - this.startAt < minLapMs(r.car) * lap) return;
    r.lap = lap;
    this.publish();
  }

  finish(pid: string, ms: number): string | null {
    const r = this.racers.find((x) => x.id === pid);
    if (this.mode !== 'race' || this.phase !== 'racing' || !r || r.place !== undefined || r.lap < 0) return null;
    const real = Date.now() - this.startAt;
    // 클라이언트 시간은 서버 경과 시간보다 조금 짧을 수 있지만 크게 짧으면 안 된다
    if (!Number.isFinite(ms) || ms < minLapMs(r.car) * RACE_LAPS || ms > real + 1500 || r.lap !== RACE_LAPS - 1) return '완주 기록이 이상해요';
    r.lap = RACE_LAPS;
    r.ms = Math.floor(ms);
    r.place = ++this.finished;
    this.h.system(`🏁 ${r.name}님 ${r.place}위로 골인! (${(r.ms / 1000).toFixed(2)}초)`);
    this.publish();
    this.checkDone();
    return null;
  }

  private checkDone() {
    if (this.mode === 'drift') {
      if (this.racers.every((r) => r.lap < 0)) this.schedule(500, () => this.end());
      return;
    }
    if (this.mode === 'tag') {
      // 둘 이상 남아야 술래잡기가 된다
      if (this.racers.filter((r) => r.lap >= 0).length < 2) this.schedule(500, () => this.end());
      return;
    }
    if (this.racers.every((r) => r.place !== undefined || r.lap < 0)) this.schedule(1500, () => this.end());
  }

  private end() {
    const prizes = racePrizes(this.fee, this.racers.length);
    if (this.mode === 'drift') {
      // 점수 순서로 등수 (0점·기권은 등수 없음)
      this.racers
        .filter((r) => r.score > 0 && r.lap >= 0)
        .sort((a, b) => b.score - a.score)
        .forEach((r, i) => {
          r.place = i + 1;
          r.ms = 0;
        });
    }
    if (this.mode === 'tag') {
      this.addItTime();
      // 술래였던 시간이 짧은 순서로 (기권은 등수 없음)
      this.racers
        .filter((r) => r.lap >= 0)
        .sort((a, b) => a.score - b.score)
        .forEach((r, i) => {
          r.place = i + 1;
          r.ms = 0;
        });
    }
    const results: RaceResult[] = this.racers
      .filter((r) => r.place !== undefined)
      .sort((a, b) => a.place! - b.place!)
      .map((r) => ({ id: r.id, name: r.name, place: r.place!, ms: r.ms!, prize: prizes[r.place! - 1] ?? 0, ...(this.mode === 'drift' ? { score: r.score } : this.mode === 'tag' ? { it: r.score } : {}) }));
    // 완주자가 없으면 참가비를 돌려준다
    if (!results.length) return this.cancel(this.mode === 'drift' ? '드리프트 점수를 낸 사람이 없어 무효예요 (참가비는 돌려드렸어요)' : '완주한 사람이 없어 레이스가 무효예요 (참가비는 돌려드렸어요)');
    // 2등 상금인데 2등이 없으면 1등이 가져간다
    const unpaid = prizes.slice(results.length).reduce((t, p) => t + p, 0);
    results[0].prize += unpaid;
    for (const x of results) if (x.prize > 0) this.h.credit(x.id, x.prize);
    this.settleBets(results[0].id);
    for (const r of this.racers) {
      const x = results.find((y) => y.id === r.id);
      this.h.onResult(r.id, x?.prize ?? 0, this.fee, x?.place ?? 0, x?.ms ?? 0);
    }
    const fee = this.fee;
    const mode = this.mode;
    this.reset();
    this.h.broadcast({ t: 'race:result', results, fee });
    this.publish();
    const w = results[0];
    const rec = mode === 'drift' ? `${w.score!.toLocaleString()}점` : mode === 'tag' ? `술래 ${(w.it! / 1000).toFixed(1)}초` : `${(w.ms / 1000).toFixed(2)}초`;
    this.h.system(`🏆 ${RACE_MODES[mode].name} 우승: ${w.name}님 (${rec})${w.prize ? ` · 상금 +${w.prize.toLocaleString()}칩` : ''}`);
  }

  /** 방이 닫힐 때 */
  dispose() {
    if (this.phase === 'lobby' || this.phase === 'countdown' || this.phase === 'racing') {
      for (const r of this.racers) if (this.fee) this.h.refund(r.id, this.fee);
      this.refundBets();
    }
    this.reset();
  }
}
