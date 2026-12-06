// 윷놀이: 2~4명이 참가비를 내고 겨룬다. 말 두 개를 먼저 다 내보낸 사람이 판돈(참가비 합의 95%)을 가져간다.
// 사람이 모자라면 봇을 앉힐 수 있다. 봇 몫의 상금은 봇 수익 하루 한도(host.botWin) 안에서만 받는다.
// 윷·모가 나오거나 상대 말을 잡으면 한 번 더 던진다. 결과는 원하는 순서로 원하는 말에 쓴다.

import { DONE, HOME, SPECIAL_NODES, YUT, bonusThrow, dest, distLeft, movePath, throwSticks, THROW_NAME, type Throw, type YutView } from '../../../shared/yut.ts';
import type { GameHost } from '../room.ts';
import { rand, type GameModule } from './base.ts';

const BOT_NAMES = ['봇 순이', '봇 돌쇠', '봇 복남'];

interface Seat {
  pid: string | null; // 봇이면 null
  name: string;
  pieces: number[];
  out: boolean; // 기권
}

export class Yut implements GameModule {
  readonly id = 'yut' as const;
  private phase: YutView['phase'] = 'idle';
  private fee = 0;
  private hostPid: string | null = null;
  private seats: Seat[] = [];
  private turn = 0;
  private pending: Throw[] = [];
  private canThrow = false;
  private turnEnds = 0;
  private lobbyEnds = 0;
  private winner: number | null = null;
  private prize = 0;
  private log: string[] = [];
  private gold = -2;
  private trap = -2;
  private timer: NodeJS.Timeout | null = null;

  constructor(private host: GameHost) {}

  state(): YutView {
    return {
      phase: this.phase, fee: this.fee, host: this.hostPid,
      seats: this.seats.map((s) => ({ pid: s.pid, name: s.name, pieces: [...s.pieces], out: s.out })),
      turn: this.turn, pending: [...this.pending], canThrow: this.canThrow,
      turnLeft: this.phase === 'playing' && this.seats[this.turn]?.pid ? Math.max(0, this.turnEnds - Date.now()) : null,
      startsIn: this.phase === 'lobby' ? Math.max(0, this.lobbyEnds - Date.now()) : null,
      winner: this.winner, prize: this.prize, log: this.log.slice(-6),
      gold: this.gold, trap: this.trap,
    };
  }
  private publish(event?: unknown) {
    const s = this.state();
    for (const pid of this.host.onlineIds()) this.host.sendTo(pid, { t: 'game', game: this.id, s, e: event });
  }
  private say(text: string) {
    this.log.push(text);
    if (this.log.length > 20) this.log.shift();
  }

  action(pid: string, a: string, d: Record<string, unknown>): string | null {
    switch (a) {
      case 'open': return this.open(pid, Number(d.fee));
      case 'join': return this.join(pid);
      case 'bot': return this.addBot(pid);
      case 'start': return this.start(pid);
      case 'leave': return this.quit(pid);
      case 'throw': {
        const i = this.mine(pid);
        if (i === null) return null;
        return this.doThrow(i);
      }
      case 'move': {
        const i = this.mine(pid);
        if (i === null) return null;
        return this.doMove(i, Number(d.piece), Number(d.k));
      }
    }
    return null;
  }
  /** 지금 내 차례인 자리 (아니면 null) */
  private mine(pid: string): number | null {
    if (this.phase !== 'playing') return null;
    return this.seats[this.turn]?.pid === pid ? this.turn : null;
  }

  // ───────── 모집 ─────────

  private open(pid: string, fee: number): string | null {
    if (this.phase === 'lobby' || this.phase === 'playing') return '이미 판이 열려 있어요';
    if (!(YUT.fees as readonly number[]).includes(fee)) return '참가비를 골라 주세요';
    if (fee > this.host.betCap(pid)) return `지금 레벨에서는 참가비 ${this.host.betCap(pid).toLocaleString()}칩까지예요`;
    if (fee > 0 && !this.host.spend(pid, fee)) return '칩이 부족해요';
    this.clearTimer();
    this.phase = 'lobby';
    this.fee = fee;
    this.hostPid = pid;
    this.seats = [this.newSeat(pid, this.host.nameOf(pid))];
    this.winner = null;
    this.prize = 0;
    this.log = [];
    this.lobbyEnds = Date.now() + YUT.lobbyMs;
    this.timer = setTimeout(() => this.lobbyTimeout(), YUT.lobbyMs);
    this.host.system(`🎴 ${this.host.nameOf(pid)}님이 윷놀이 판을 열었어요 (참가비 ${fee ? `${fee.toLocaleString()}칩` : '무료'}) · 윷놀이 테이블에서 참가!`);
    this.publish();
    return null;
  }
  private newSeat(pid: string | null, name: string): Seat {
    return { pid, name, pieces: new Array(YUT.pieces).fill(HOME), out: false };
  }
  private join(pid: string): string | null {
    if (this.phase !== 'lobby') return '모집 중인 판이 없어요';
    if (this.seats.some((s) => s.pid === pid)) return '이미 참가했어요';
    if (this.seats.length >= YUT.seats) {
      // 봇 하나를 내보내고 그 자리에
      const b = this.seats.findIndex((s) => !s.pid);
      if (b < 0) return '자리가 꽉 찼어요';
      this.seats.splice(b, 1);
    }
    if (this.fee > this.host.betCap(pid)) return `지금 레벨에서는 참가비 ${this.host.betCap(pid).toLocaleString()}칩까지예요`;
    if (this.fee > 0 && !this.host.spend(pid, this.fee)) return '칩이 부족해요';
    this.seats.push(this.newSeat(pid, this.host.nameOf(pid)));
    if (this.seats.length >= YUT.seats && this.seats.every((s) => s.pid)) return this.begin();
    this.publish();
    return null;
  }
  private addBot(pid: string): string | null {
    if (this.phase !== 'lobby') return '모집 중일 때만 봇을 앉힐 수 있어요';
    if (!this.seats.some((s) => s.pid === pid)) return '먼저 참가하세요';
    if (this.seats.length >= YUT.seats) return '자리가 꽉 찼어요';
    const used = new Set(this.seats.map((s) => s.name));
    this.seats.push(this.newSeat(null, BOT_NAMES.find((n) => !used.has(n)) ?? '봇'));
    this.publish();
    return null;
  }
  private start(pid: string): string | null {
    if (this.phase !== 'lobby') return null;
    if (pid !== this.hostPid) return '판을 연 사람이 시작할 수 있어요';
    if (this.seats.length < 2) return '2명 이상 있어야 해요 (봇도 괜찮아요)';
    return this.begin();
  }
  private lobbyTimeout() {
    if (this.phase !== 'lobby') return;
    if (this.seats.length >= 2) this.begin();
    else {
      this.refundAll();
      this.host.system('🎴 윷놀이 참가자가 모이지 않아 판이 취소됐어요 (참가비 환불)');
      this.reset();
    }
  }
  private refundAll() {
    for (const s of this.seats) if (s.pid && this.fee > 0) this.host.refund(s.pid, this.fee);
  }
  private reset() {
    this.clearTimer();
    this.phase = 'idle';
    this.seats = [];
    this.hostPid = null;
    this.gold = this.trap = -2;
    this.pending = [];
    this.canThrow = false;
    this.publish();
  }

  private quit(pid: string): string | null {
    const i = this.seats.findIndex((s) => s.pid === pid);
    if (i < 0) return null;
    if (this.phase === 'lobby') {
      if (this.fee > 0) this.host.refund(pid, this.fee);
      this.seats.splice(i, 1);
      if (!this.seats.some((s) => s.pid)) {
        this.reset();
        return null;
      }
      if (pid === this.hostPid) this.hostPid = this.seats.find((s) => s.pid)!.pid;
      this.publish();
      return null;
    }
    if (this.phase === 'playing') {
      // 기권: 참가비는 판돈에 남고 말은 판에서 빠진다
      const s = this.seats[i];
      s.out = true;
      s.pieces = s.pieces.map(() => HOME);
      this.say(`🏳️ ${s.name} 기권`);
      const alive = this.alive();
      if (alive.length === 1) return this.finish(alive[0]), null;
      if (!alive.some((k) => this.seats[k].pid)) {
        // 사람이 아무도 안 남으면 판을 접는다 (봇끼리 계속할 이유가 없다)
        this.say('사람이 모두 나가서 판을 접어요');
        this.reset();
        return null;
      }
      if (i === this.turn) this.nextTurn();
      else this.publish();
    }
    return null;
  }
  leave(pid: string) {
    this.quit(pid);
  }

  // ───────── 진행 ─────────

  private alive() {
    return this.seats.map((s, i) => (s.out ? -1 : i)).filter((i) => i >= 0);
  }
  private begin(): null {
    this.clearTimer();
    this.phase = 'playing';
    this.turn = Math.floor(rand() * this.seats.length);
    // 특수 칸 두 개를 뽑는다 (서로 다른 칸)
    const pool = [...SPECIAL_NODES];
    this.gold = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    this.trap = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    this.say(`판 시작! ${this.seats[this.turn].name}부터`);
    this.host.system(`🎴 윷놀이 시작! ${this.seats.map((s) => s.name).join(' · ')}`);
    this.startTurn();
    return null;
  }
  private startTurn() {
    this.pending = [];
    this.canThrow = true;
    this.turnEnds = Date.now() + YUT.turnMs;
    this.schedule();
    this.publish({ kind: 'turn', seat: this.turn });
  }
  private nextTurn() {
    const n = this.seats.length;
    for (let k = 1; k <= n; k++) {
      const i = (this.turn + k) % n;
      if (!this.seats[i].out) {
        this.turn = i;
        break;
      }
    }
    this.startTurn();
  }

  /** 차례마다 시계: 봇은 잠깐 생각하고, 사람은 시간이 다 되면 대신 둔다 */
  private schedule() {
    this.clearTimer();
    if (this.phase !== 'playing') return;
    const bot = !this.seats[this.turn].pid;
    const wait = bot ? 1100 : Math.max(0, this.turnEnds - Date.now());
    this.timer = setTimeout(() => this.auto(), wait);
  }
  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private auto() {
    if (this.phase !== 'playing') return;
    const i = this.turn;
    if (this.canThrow) this.doThrow(i);
    else {
      const best = this.bestMove(i);
      if (best) this.doMove(i, best.piece, best.k);
      else this.nextTurn();
    }
  }

  private doThrow(i: number): string | null {
    if (!this.canThrow) return '이제 말을 옮기세요';
    const { sticks, result } = throwSticks(rand);
    this.turnEnds = Date.now() + YUT.turnMs;
    if (rand() < YUT.nak) {
      // 낙: 윷가락이 멍석 밖으로! 이 던지기는 무효 (앞서 나온 결과는 그대로 쓴다)
      this.canThrow = false;
      this.say(`😵 ${this.seats[i].name}: 낙! 윷이 멍석 밖으로`);
      const ev = { kind: 'throw', seat: i, sticks, result: 0 };
      if (!this.anyUsable(i)) {
        this.pending = [];
        this.publish(ev);
        this.clearTimer();
        this.timer = setTimeout(() => this.nextTurn(), 1800);
        return null;
      }
      this.schedule();
      this.publish(ev);
      return null;
    }
    this.pending.push(result);
    this.canThrow = bonusThrow(result);
    this.say(`${this.seats[i].name}: ${THROW_NAME[result]}${this.canThrow ? '! 한 번 더' : ''}`);
    const ev = { kind: 'throw', seat: i, sticks, result };
    if (!this.canThrow && !this.anyUsable(i)) {
      // 쓸 수 있는 결과가 없다 (말이 다 집에 있는데 빽도 등)
      this.say('움직일 말이 없어요');
      this.pending = [];
      this.publish(ev);
      this.clearTimer();
      this.timer = setTimeout(() => this.nextTurn(), 1600);
      return null;
    }
    this.schedule();
    this.publish(ev);
    return null;
  }

  private canMove(i: number, piece: number, t: Throw) {
    const pos = this.seats[i].pieces[piece];
    return pos !== undefined && movePath(pos, t) !== null;
  }
  private anyUsable(i: number) {
    return this.pending.some((t) => this.seats[i].pieces.some((_, p) => this.canMove(i, p, t)));
  }

  private doMove(i: number, piece: number, k: number): string | null {
    if (this.canThrow) return '먼저 윷을 던지세요';
    const t = this.pending[k];
    const seat = this.seats[i];
    if (t === undefined || !Number.isInteger(piece) || piece < 0 || piece >= seat.pieces.length) return '잘못된 이동이에요';
    const from = seat.pieces[piece];
    const to = dest(from, t);
    if (to === null) return '그 말은 그만큼 못 가요';
    // 업힌 말은 같이 움직인다 (집에 있는 말은 하나씩)
    const group = from === HOME ? [piece] : seat.pieces.map((p, j) => (p === from ? j : -1)).filter((j) => j >= 0);
    for (const j of group) seat.pieces[j] = to;
    this.pending.splice(k, 1);
    let caught = 0;
    if (to !== DONE) {
      for (const [oi, o] of this.seats.entries()) {
        if (oi === i || o.out) continue;
        for (let j = 0; j < o.pieces.length; j++) if (o.pieces[j] === to) {
          o.pieces[j] = HOME;
          caught++;
        }
      }
    }
    let special: 'gold' | 'trap' | null = null;
    if (to === this.trap) {
      // 함정칸: 잡을 건 잡고, 내 말(업힌 말까지)은 처음으로
      for (const j of group) seat.pieces[j] = HOME;
      special = 'trap';
      this.say(`💣 ${seat.name}: 함정칸! 말이 처음으로${caught ? ' (잡기는 성공)' : ''}`);
    }
    if (caught) {
      this.canThrow = true;
      this.say(`💥 ${seat.name}님이 말을 잡았어요! 한 번 더`);
    } else if (to === this.gold) {
      this.canThrow = true;
      special = 'gold';
      this.say(`🌟 ${seat.name}: 황금칸! 한 번 더`);
    } else if (special) {
      // 함정 메시지는 위에서
    } else if (to === DONE) this.say(`🏁 ${seat.name}: 말이 났어요${group.length > 1 ? ` (${group.length}개 함께)` : ''}`);
    else if (group.length > 1) this.say(`${seat.name}: 업어서 ${group.length}개 함께`);
    const ev = { kind: 'move', seat: i, piece, from, to, caught, group, special };
    if (seat.pieces.every((p) => p === DONE)) {
      this.finish(i, ev);
      return null;
    }
    this.turnEnds = Date.now() + YUT.turnMs;
    if (!this.canThrow && (this.pending.length === 0 || !this.anyUsable(i))) {
      this.pending = [];
      this.publish(ev);
      this.clearTimer();
      this.timer = setTimeout(() => this.nextTurn(), 900);
      return null;
    }
    this.schedule();
    this.publish(ev);
    return null;
  }

  /** 봇·시간 초과용 수: 잡기 > 나기 > 많이 가기 > 업기, 잡힐 자리는 피한다 */
  private bestMove(i: number): { piece: number; k: number } | null {
    const seat = this.seats[i];
    let best: { piece: number; k: number; score: number } | null = null;
    for (let k = 0; k < this.pending.length; k++) {
      const t = this.pending[k];
      let homeTried = false;
      for (let p = 0; p < seat.pieces.length; p++) {
        const from = seat.pieces[p];
        if (from === HOME) {
          if (homeTried) continue;
          homeTried = true;
        }
        const to = dest(from, t);
        if (to === null) continue;
        const group = from === HOME ? 1 : seat.pieces.filter((x) => x === from).length;
        let score = (distLeft(from === HOME ? HOME : from) - distLeft(to)) * 3 * group;
        if (to === DONE) score += 40 * group;
        // 함정칸: 지금까지 간 거리를 다 잃는다
        else if (to === this.trap) score = (distLeft(from === HOME ? HOME : from) - distLeft(HOME)) * 3 * group - 10;
        else {
          if (to === this.gold) score += 22;
          for (const [oi, o] of this.seats.entries()) {
            if (oi === i || o.out) continue;
            const hits = o.pieces.filter((x) => x === to).length;
            score += hits * 60;
            // 다음 차례에 잡힐 수 있는 자리면 감점
            if (o.pieces.some((x) => x !== DONE && ([1, 2, 3, 4, 5, -1] as Throw[]).some((tt) => dest(x, tt) === to))) score -= 14 * group;
          }
          if (seat.pieces.some((x, j) => j !== p && x === to && x !== HOME)) score += 8;
        }
        score += rand() * 2;
        if (!best || score > best.score) best = { piece: p, k, score };
      }
    }
    return best;
  }

  private finish(i: number, ev?: unknown) {
    this.clearTimer();
    const w = this.seats[i];
    const humans = this.seats.filter((s) => s.pid).length;
    const bots = this.seats.length - humans;
    const keep = 1 - YUT.cut;
    let prize = 0;
    if (w.pid && this.fee > 0) {
      prize = Math.floor(this.fee * humans * keep);
      // 봇이 낸 셈 치는 몫은 봇 수익 한도 안에서만
      const fromBots = Math.floor(this.fee * bots * keep);
      if (fromBots > 0) {
        const allowed = this.host.botWin(w.pid, fromBots);
        prize += allowed;
        if (allowed < fromBots) this.host.sendTo(w.pid, { t: 'system', text: `오늘 봇에게서 받을 수 있는 칩을 다 써서 봇 몫 상금은 ${allowed.toLocaleString()}칩만 받았어요` });
      }
      this.host.credit(w.pid, prize);
    }
    this.phase = 'over';
    this.winner = i;
    this.prize = prize;
    this.pending = [];
    this.canThrow = false;
    this.say(`🏆 ${w.name} 승리!${prize ? ` +${prize.toLocaleString()}칩` : ''}`);
    this.host.system(`🎴 윷놀이 ${w.name} 승리!${prize ? ` 상금 ${prize.toLocaleString()}칩` : ''}`);
    this.publish(ev ?? { kind: 'over' });
    this.publish({ kind: 'win', seat: i, prize });
    this.timer = setTimeout(() => this.reset(), 9000);
  }

  busy() {
    return this.phase === 'lobby' || (this.phase === 'playing' && this.seats.some((s) => s.pid && !s.out));
  }
  dispose() {
    this.clearTimer();
    // 끝나지 않은 판은 참가비를 돌려준다
    if (this.phase === 'lobby' || this.phase === 'playing') this.refundAll();
    this.seats = [];
    this.phase = 'idle';
  }
}
