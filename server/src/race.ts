// 노바 서킷 친구 레이스: 누군가 참가비를 정해 열면 20초 동안 같은 방 사람들이 참가하고,
// 5초 카운트다운 뒤 3바퀴. 들어온 순서대로 상금 (참가비 합의 95%). 2명이 안 모이면 취소하고 돌려준다.
// 바퀴 수와 완주 시간은 클라이언트가 알려 주고, 서버는 차 성능으로 불가능한 기록을 버린다.

import type { ServerMsg } from '../../shared/protocol.ts';
import {
  RACE_COUNTDOWN_MS, RACE_FEES, RACE_JOIN_MS, RACE_LAPS, RACE_MAX, RACE_MAX_MS,
  gridSlot, minLapMs, racePrizes, type CarDef, type RaceResult, type RaceView,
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

interface Racer { id: string; name: string; lap: number; ms?: number; place?: number; car: CarDef }

export class Race {
  private phase: RaceView['phase'] | null = null;
  private hostName = '';
  private fee = 0;
  private racers: Racer[] = [];
  private until = 0;
  private startAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private finished = 0;

  constructor(private h: RaceHost) {}

  view(): RaceView | null {
    if (!this.phase) return null;
    return {
      phase: this.phase, host: this.hostName, fee: this.fee, laps: RACE_LAPS, left: Math.max(0, this.until - Date.now()),
      racers: this.racers.map(({ id, name, lap, ms, place }) => ({ id, name, lap, ms, place })),
    };
  }
  private publish() {
    this.h.broadcast({ t: 'race', race: this.view() });
  }
  private schedule(ms: number, fn: () => void) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(fn, ms);
  }

  open(pid: string, fee: number): string | null {
    if (this.phase) return '이미 레이스가 열려 있어요';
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
    this.h.system(`🏁 ${this.hostName}님이 노바 서킷 레이스를 열었어요! 참가비 ${fee ? `${fee.toLocaleString()}칩` : '없음'} · 20초 안에 참가하세요`);
    this.schedule(RACE_JOIN_MS, () => this.countdown());
    this.publish();
    return null;
  }

  join(pid: string, silent = false): string | null {
    if (this.phase !== 'lobby') return '지금은 참가할 수 있는 레이스가 없어요';
    if (this.racers.some((r) => r.id === pid)) return null;
    if (this.racers.length >= RACE_MAX) return `레이스는 ${RACE_MAX}명까지예요`;
    if (this.fee > this.h.betCap(pid)) return `지금 레벨에서는 참가비 ${this.h.betCap(pid).toLocaleString()}칩까지 낼 수 있어요`;
    if (this.fee && !this.h.spend(pid, this.fee)) return '참가비가 부족해요';
    this.racers.push({ id: pid, name: this.h.nameOf(pid), lap: 0, car: this.h.carOf(pid) });
    if (!silent) this.publish();
    return null;
  }

  /** 레이스에서 빠지기 (모집 중이면 참가비를 돌려준다, 달리는 중이면 기권) */
  leave(pid: string) {
    const i = this.racers.findIndex((r) => r.id === pid);
    if (i < 0) return;
    if (this.phase === 'lobby') {
      if (this.fee) this.h.refund(pid, this.fee);
      this.racers.splice(i, 1);
      if (!this.racers.length) return this.cancel('참가자가 없어 레이스가 취소됐어요');
    } else if (this.racers[i].place === undefined) {
      this.racers[i].lap = -1; // 기권
      this.checkDone();
    }
    this.publish();
  }

  private cancel(text: string) {
    for (const r of this.racers) if (this.fee) this.h.refund(r.id, this.fee);
    this.reset();
    this.h.system(`🏁 ${text}`);
    this.publish();
  }
  private reset() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = null;
    this.racers = [];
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
    this.until = this.startAt + RACE_MAX_MS;
    this.publish();
    this.schedule(RACE_MAX_MS, () => this.end());
  }

  lap(pid: string, lap: number) {
    const r = this.racers.find((x) => x.id === pid);
    if (this.phase !== 'racing' || !r || r.place !== undefined || r.lap < 0) return;
    if (!Number.isInteger(lap) || lap !== r.lap + 1 || lap >= RACE_LAPS) return;
    // 한 바퀴를 이보다 빨리 돌 수는 없다
    if (Date.now() - this.startAt < minLapMs(r.car) * lap) return;
    r.lap = lap;
    this.publish();
  }

  finish(pid: string, ms: number): string | null {
    const r = this.racers.find((x) => x.id === pid);
    if (this.phase !== 'racing' || !r || r.place !== undefined || r.lap < 0) return null;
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
    if (this.racers.every((r) => r.place !== undefined || r.lap < 0)) this.schedule(1500, () => this.end());
  }

  private end() {
    const prizes = racePrizes(this.fee, this.racers.length);
    const results: RaceResult[] = this.racers
      .filter((r) => r.place !== undefined)
      .sort((a, b) => a.place! - b.place!)
      .map((r) => ({ id: r.id, name: r.name, place: r.place!, ms: r.ms!, prize: prizes[r.place! - 1] ?? 0 }));
    // 완주자가 없으면 참가비를 돌려준다
    if (!results.length) return this.cancel('완주한 사람이 없어 레이스가 무효예요 (참가비는 돌려드렸어요)');
    // 2등 상금인데 2등이 없으면 1등이 가져간다
    const unpaid = prizes.slice(results.length).reduce((t, p) => t + p, 0);
    results[0].prize += unpaid;
    for (const x of results) if (x.prize > 0) this.h.credit(x.id, x.prize);
    for (const r of this.racers) {
      const x = results.find((y) => y.id === r.id);
      this.h.onResult(r.id, x?.prize ?? 0, this.fee, x?.place ?? 0, x?.ms ?? 0);
    }
    const fee = this.fee;
    this.reset();
    this.h.broadcast({ t: 'race:result', results, fee });
    this.publish();
    const w = results[0];
    this.h.system(`🏆 레이스 우승: ${w.name}님 (${(w.ms / 1000).toFixed(2)}초)${w.prize ? ` · 상금 +${w.prize.toLocaleString()}칩` : ''}`);
  }

  /** 방이 닫힐 때 */
  dispose() {
    if (this.phase === 'lobby' || this.phase === 'countdown' || this.phase === 'racing') {
      for (const r of this.racers) if (this.fee) this.h.refund(r.id, this.fee);
    }
    this.reset();
  }
}
