// 방 하나 = 카지노 하나. 만든 사람이 이름·인원(2~8명)·비밀번호를 정한다.

import { Yut } from './games/yut.ts';
import type { WebSocket } from 'ws';
import { randomBytes, randomInt } from 'node:crypto';
import { DUEL_MIN, DUEL_TIMEOUT_MS, duelPot } from '../../shared/extras.ts';
import { SPAWN, TABLES, WORLD } from '../../shared/world.ts';
import { CIRCUIT_ZONE, PARKING, carOf } from '../../shared/cars.ts';
import type { RoomKind } from '../../shared/protocol.ts';
import { Race } from './race.ts';
import { GoldRush } from './goldrush.ts';
import { Fever } from './fever.ts';
import { Lotto } from './lotto.ts';
import { Bar } from './bar.ts';
import { CHIP_TABLES } from '../../shared/tableChips.ts';
import type { Look } from '../../shared/look.ts';
import { REFILL_CHIPS, REFILL_COOLDOWN_MS, type ClientMsg, type PlayerInfo, type RoomSummary, type ServerMsg } from '../../shared/protocol.ts';
import type { AccountStore } from './db.ts';
import { SicBoTable } from './games/sicbo.ts';
import type { GameModule } from './games/base.ts';
import { Blackjack, Hilo, Keno, Mines, Plinko, Slots, Tower, VideoPoker } from './games/solo.ts';
import { Baccarat, Crash, Craps, DragonTiger, HorseRace, MoneyWheel, Roulette } from './games/rounds.ts';
import { Holdem } from './games/holdem.ts';
import type { GameId } from '../../shared/world.ts';
import { GAME_UNLOCK, GIFT_FEE, botDailyCap, giftDailyCap, lockedMsg, maxBet } from '../../shared/limits.ts';
import { kstDate } from '../../shared/progress.ts';

const COLORS = ['#e8604c', '#4c9be8', '#5cc98a', '#e8b84c', '#a66be0', '#e86bb4', '#4cd0d0', '#9aa3ad'];
const REACTIONS = ['🎉', '😭', '😎', '🤑', '😱', '👏', '🔥', '💀'];

/** 계정별 마지막 리필 시각 (방을 옮겨 다녀도 같이 센다) */
const lastRefill = new Map<number, number>();

interface Member {
  id: string;
  accountId: number;
  nickname: string;
  chips: number;
  color: string;
  x: number;
  z: number;
  rotY: number;
  ws: WebSocket | null;
  lastChat: number;
  look: Look;
  phone: boolean;
  level: number;
  drive?: boolean;
}

/** 게임 테이블이 방에 요청할 수 있는 것들 */
export interface GameHost {
  broadcast(msg: ServerMsg): void;
  system(text: string): void;
  /** 칩을 쓴다. 부족하면 false */
  spend(playerId: string, amount: number): boolean;
  /** 칩을 준다(당첨금). 방을 나간 플레이어에게도 저장된다 */
  credit(playerId: string, amount: number): void;
  /** 건 칩을 그대로 돌려준다 (취소·방 닫힘). 당첨으로 치지 않는다 */
  refund(playerId: string, amount: number): void;
  /** 한 사람에게만 보낸다 (개인 게임 상태) */
  sendTo(playerId: string, msg: ServerMsg): void;
  nameOf(playerId: string): string;
  onlineIds(): string[];
  /** 이 사람이 한 판에 걸 수 있는 최대 칩 (레벨 제한) */
  betCap(playerId: string): number;
  /** 봇에게서 딴 칩을 하루 한도 안에서 허락받는다. 허락된 만큼 돌려준다 */
  botWin(playerId: string, amount: number): number;
  /** 슬롯 한 판마다 잭팟 추첨: 터지면 받을 칩 (지급은 게임이 한다), 아니면 0 */
  jackpot(playerId: string, bet: number): number;
}

export class Room implements GameHost {
  /** 지금 접속 중인 사람 + 이 방에서 정산을 기다리는 나간 사람 */
  private members = new Map<string, Member>();
  readonly sicbo: SicBoTable;
  readonly games = new Map<GameId, GameModule>();

  constructor(
    readonly code: string,
    readonly name: string,
    readonly maxPlayers: number,
    private readonly password: string,
    readonly host: string,
    private store: AccountStore,
    /** 게임에서 칩을 걸거나 받았을 때 (성장·미션 집계) */
    private onActivity: (accountId: number, kind: 'bet' | 'win', game: GameId, amount: number) => void = () => {},
  ) {
    this.sicbo = new SicBoTable(this.hostFor('sicbo'));
    const make: [GameId, (h: GameHost) => GameModule][] = [
      ['slots', (h) => new Slots(h)], ['plinko', (h) => new Plinko(h)], ['mines', (h) => new Mines(h)], ['keno', (h) => new Keno(h)],
      ['hilo', (h) => new Hilo(h)], ['blackjack', (h) => new Blackjack(h)], ['roulette', (h) => new Roulette(h)], ['baccarat', (h) => new Baccarat(h)],
      ['craps', (h) => new Craps(h)], ['crash', (h) => new Crash(h)], ['horse', (h) => new HorseRace(h)], ['holdem', (h) => new Holdem(h)],
      ['wheel', (h) => new MoneyWheel(h)], ['dragon', (h) => new DragonTiger(h)], ['vpoker', (h) => new VideoPoker(h)], ['tower', (h) => new Tower(h)],
      ['yut', (h) => new Yut(h)],
    ];
    for (const [id, f] of make) {
      const g = f(this.hostFor(id));
      this.games.set(g.id, g);
    }
    this.race = new Race({
      spend: (pid, n) => this.spend(pid, n),
      credit: (pid, n) => this.credit(pid, n),
      refund: (pid, n) => this.refund(pid, n),
      broadcast: (msg) => this.broadcast(msg),
      sendTo: (pid, msg) => this.sendTo(pid, msg),
      system: (text) => this.system(text),
      nameOf: (pid) => this.nameOf(pid),
      carOf: (pid) => carOf(this.members.get(pid)?.look.equipped.car),
      betCap: (pid) => this.betCap(pid),
      onResult: (pid, prize, fee, place, ms) => {
        const m = this.members.get(pid);
        if (m) this.onRace(m.accountId, prize, fee, place, ms);
      },
    });
  }

  readonly race: Race;
  /** 황금 칩 러시 (도박장은 홀·광장, 서킷은 트랙 위). 테스트·확인용으로 GOLD_FIRST_MS / GOLD_EVERY_MS 환경변수로 간격을 바꿀 수 있다 */
  readonly gold = new GoldRush(
    {
      broadcast: (msg) => this.broadcast(msg),
      sendTo: (pid, msg) => this.sendTo(pid, msg),
      system: (text) => this.system(text),
      credit: (pid, n) => this.credit(pid, n),
      nameOf: (pid) => this.nameOf(pid),
      onlineCount: () => this.size,
      mode: () => this.kind,
      busy: () => this.kind === 'circuit' && this.race.view() !== null,
    },
    { firstMs: Number(process.env.GOLD_FIRST_MS) || undefined, everyMs: Number(process.env.GOLD_EVERY_MS) || undefined },
  );
  /** 🔥 피버 타임 (도박장만): 테이블 하나가 1분 동안 당첨금 보너스. FEVER_FIRST_MS / FEVER_EVERY_MS 로 간격을 바꿀 수 있다 */
  readonly fever = new Fever(
    {
      broadcast: (msg) => this.broadcast(msg),
      sendTo: (pid, msg) => this.sendTo(pid, msg),
      system: (text) => this.system(text),
      credit: (pid, n) => this.credit(pid, n),
      betCap: (pid) => this.betCap(pid),
      playable: () => {
        if (this.kind !== 'casino') return [];
        const top = Math.max(0, ...this.online().map((m) => m.level));
        return TABLES.filter((t) => t.open && GAME_UNLOCK[t.game] <= top).map((t) => t.game);
      },
      tableName: (g) => TABLES.find((t) => t.game === g)?.name ?? g,
    },
    { firstMs: Number(process.env.FEVER_FIRST_MS) || undefined, everyMs: Number(process.env.FEVER_EVERY_MS) || undefined },
  );
  /** 🎟️ 행운 추첨 (도박장만). LOTTO_FIRST_MS / LOTTO_EVERY_MS 로 간격을 바꿀 수 있다 */
  readonly lotto = new Lotto(
    {
      sendTo: (pid, msg) => this.sendTo(pid, msg),
      onlineIds: () => this.onlineIds(),
      system: (text) => this.system(text),
      spend: (pid, n) => this.spend(pid, n),
      credit: (pid, n) => this.credit(pid, n),
      nameOf: (pid) => this.nameOf(pid),
      enabled: () => this.kind === 'casino',
    },
    { firstMs: Number(process.env.LOTTO_FIRST_MS) || undefined, everyMs: Number(process.env.LOTTO_EVERY_MS) || undefined },
  );
  /** 🍸 바 (도박장만): 음료 주문·한 턴 쏘기·콤프 */
  readonly bar = new Bar({
    broadcast: (msg) => this.broadcast(msg),
    sendTo: (pid, msg) => this.sendTo(pid, msg),
    system: (text) => this.system(text),
    spend: (pid, n) => this.spend(pid, n),
    nameOf: (pid) => this.nameOf(pid),
    onlineIds: () => this.onlineIds(),
    posOf: (pid) => {
      const m = this.members.get(pid);
      return m?.ws ? { x: m.x, z: m.z } : null;
    },
    open: () => this.kind === 'casino',
    key: (pid) => String(this.members.get(pid)?.accountId ?? pid),
  });
  /** 슬롯 잭팟 추첨 (server.ts 가 판돈을 관리한다) */
  onJackpot: (accountId: number, nickname: string, bet: number) => number = () => 0;
  kind: RoomKind = 'casino';
  /** 레이스가 끝났을 때 참가자마다 (전적·시즌 점수·업적) */
  onRace: (accountId: number, prize: number, fee: number, place: number, ms: number) => void = () => {};
  /** 지금 이 방에 있는 사람들의 계정 id */
  accountIds(): number[] {
    return this.online().map((m) => m.accountId);
  }

  /** 게임마다 따로 주는 창구: 칩을 걸고 받을 때 어느 게임인지 기록한다 */
  private hostFor(game: GameId): GameHost {
    // 테이블 위 칩 연출 (방 모두에게: 누가 얼마를 걸고 받았는지)
    const chips = CHIP_TABLES.includes(game);
    const showChips = (pid: string, amount: number, win: boolean) => chips && this.broadcast({ t: 'tchip', id: pid, game, amount, win });
    const activity = (pid: string, kind: 'bet' | 'win', amount: number) => {
      const m = this.members.get(pid);
      if (m) this.onActivity(m.accountId, kind, game, amount);
    };
    return {
      broadcast: (msg) => this.broadcast(msg),
      system: (text) => this.system(text),
      botWin: (pid, amount) => this.botWin(pid, amount),
      jackpot: (pid, bet) => this.jackpot(pid, bet),
      spend: (pid, amount) => {
        // 레벨 제한: 안 열린 게임, 한도를 넘는 베팅은 거절하고 이유를 남긴다 (홀덤 바이인은 한도 제외)
        const lv = this.members.get(pid)?.level ?? 1;
        if (lv < GAME_UNLOCK[game]) {
          this.deny = lockedMsg(GAME_UNLOCK[game]);
          return false;
        }
        if (game !== 'holdem' && amount > maxBet(lv)) {
          this.deny = `지금 레벨(Lv.${lv})에서는 한 번에 ${maxBet(lv).toLocaleString()}칩까지 걸 수 있어요`;
          return false;
        }
        const ok = this.spend(pid, amount);
        if (ok) {
          activity(pid, 'bet', amount);
          this.bar.bet(pid, amount);
          showChips(pid, amount, false);
        }
        return ok;
      },
      credit: (pid, amount) => {
        if (amount <= 0) return;
        this.credit(pid, amount);
        activity(pid, 'win', amount);
        this.fever.won(pid, game, amount);
        showChips(pid, amount, true);
      },
      refund: (pid, amount) => {
        this.credit(pid, amount);
        showChips(pid, amount, true);
      },
      sendTo: (pid, msg) => this.sendTo(pid, msg),
      nameOf: (pid) => this.nameOf(pid),
      onlineIds: () => this.onlineIds(),
      betCap: (pid) => this.betCap(pid),
    };
  }

  private gameStates(playerId: string) {
    const out: Partial<Record<GameId, unknown>> = {};
    for (const [id, g] of this.games) out[id] = g.state(playerId);
    return out;
  }

  summary(): RoomSummary {
    return { kind: this.kind, code: this.code, name: this.name, host: this.host, players: this.size, maxPlayers: this.maxPlayers, locked: !!this.password };
  }

  /** 비밀번호가 맞는지 (공개 방이면 항상 true) */
  checkPassword(pw: string | undefined): boolean {
    return !this.password || pw === this.password;
  }

  /** 이 계정이 지금 이 방에 접속해 있는지 */
  isOnline(accountId: number): boolean {
    return this.online().some((m) => m.accountId === accountId);
  }

  private online(): Member[] {
    return [...this.members.values()].filter((m) => m.ws);
  }

  get size(): number {
    return this.online().length;
  }

  private byAccount(accountId: number): Member | undefined {
    return [...this.members.values()].find((m) => m.accountId === accountId);
  }

  private info(m: Member): PlayerInfo {
    return { id: m.id, nickname: m.nickname, chips: m.chips, color: m.color, x: m.x, z: m.z, rotY: m.rotY, look: m.look, phone: m.phone, level: m.level, drive: m.drive };
  }

  join(ws: WebSocket, accountId: number, nickname: string, look: Look, level = 1): Member | string {
    let member = this.byAccount(accountId);
    if (member?.ws) this.leave(member.id, member.ws);
    if (this.size >= this.maxPlayers) return `방이 가득 찼어요 (최대 ${this.maxPlayers}명)`;

    const used = new Set(this.online().map((m) => m.color));
    if (!member) {
      member = {
        id: randomBytes(6).toString('hex'),
        accountId,
        nickname,
        chips: 0,
        color: '',
        // 도박장은 입구 앞, 서킷은 주차장에서 (트랙 쪽 동쪽을 보고) 시작
        // 서킷은 차끼리 겹치지 않게 칸을 나눠 세운다
        x: this.kind === 'circuit' ? PARKING.x + (used.size % 4) * 3.2 - 1 : SPAWN.x + (Math.random() - 0.5) * 3,
        z: this.kind === 'circuit' ? PARKING.z - 4 - Math.floor(used.size / 4) * 5.5 : SPAWN.z + (Math.random() - 0.5) * 2,
        rotY: this.kind === 'circuit' ? -Math.PI / 2 : 0,
        ws: null,
        lastChat: 0,
        look,
        phone: false,
        level,
      };
      this.members.set(member.id, member);
    }
    // 다시 들어온 사람도 같은 id를 유지해서, 진행 중이던 베팅 정산을 그대로 받는다
    member.ws = ws;
    member.nickname = nickname;
    member.look = look;
    member.level = level;
    member.phone = false;
    member.chips = this.store.getChips(accountId);
    member.color = COLORS.find((c) => !used.has(c)) ?? COLORS[0];

    this.send(member, {
      t: 'welcome',
      you: member.id,
      room: this.summary(),
      players: this.online().map((m) => this.info(m)),
      sicbo: this.sicbo.state(),
      games: this.gameStates(member.id),
    });
    this.broadcast({ t: 'playerJoined', player: this.info(member) }, member.id);
    if (this.race.view()) this.send(member, { t: 'race', race: this.race.view() });
    this.gold.sendState(member.id);
    this.fever.sendState(member.id);
    this.lotto.sendState(member.id);
    this.bar.sendState(member.id);
    this.system(`${nickname}님이 들어왔어요`);
    return member;
  }

  /** ws를 주면 그 연결일 때만 나간 것으로 처리한다 (재접속한 새 연결을 끊지 않도록) */
  leave(id: string, ws?: WebSocket) {
    const m = this.members.get(id);
    if (!m || !m.ws || (ws && m.ws !== ws)) return;
    m.ws = null;
    for (const g of this.games.values()) g.leave?.(id);
    this.race.leave(id);
    this.gold.leave(id);
    this.bar.leave(id);
    this.broadcast({ t: 'playerLeft', id });
    this.system(`${m.nickname}님이 나갔어요`);
  }

  handle(id: string, msg: ClientMsg): void {
    const m = this.members.get(id);
    if (!m?.ws) return;
    // 레벨 제한으로 거절됐으면 '칩이 부족해요' 대신 진짜 이유를 보낸다
    const fail = (err: string | null) => {
      const why = this.deny ?? err;
      this.deny = null;
      return why && this.send(m, { t: 'error', message: why });
    };
    this.deny = null;

    switch (msg.t) {
      case 'move': {
        if (![msg.x, msg.z, msg.rotY].every(Number.isFinite)) return;
        // 도박장 사람은 서킷에, 서킷 사람은 도박장에 갈 수 없다
        if (this.kind === 'circuit') {
          m.x = clamp(msg.x, CIRCUIT_ZONE.minX, CIRCUIT_ZONE.maxX);
          m.z = clamp(msg.z, CIRCUIT_ZONE.minZ, CIRCUIT_ZONE.maxZ);
        } else {
          m.x = clamp(msg.x, WORLD.minX, CIRCUIT_ZONE.minX);
          m.z = clamp(msg.z, WORLD.minZ, WORLD.maxZ);
        }
        m.rotY = msg.rotY;
        m.drive = !!msg.drive;
        this.broadcast({ t: 'moved', id, x: m.x, z: m.z, rotY: m.rotY, moving: !!msg.moving, drive: m.drive }, id);
        this.gold.moved(id, m.x, m.z);
        if (this.kind === 'circuit') this.race.moved(id, m.x, m.z);
        return;
      }
      case 'chat': {
        const text = String(msg.text ?? '').trim().slice(0, 200);
        if (!text) return;
        const now = Date.now();
        if (now - m.lastChat < 500) return fail('너무 빨라요') || undefined;
        m.lastChat = now;
        this.broadcast({ t: 'chat', id, nickname: m.nickname, text });
        return;
      }
      case 'phone': {
        m.phone = !!msg.open;
        this.broadcast({ t: 'phone', id, open: m.phone }, id);
        return;
      }
      case 'race:open':
        if (this.kind !== 'circuit') return void fail('레이스는 메뉴의 노바 서킷에서 열 수 있어요');
        fail(this.race.open(id, Number(msg.fee), msg.mode === 'drift' || msg.mode === 'tag' ? msg.mode : 'race'));
        return;
      case 'race:join':
        fail(this.race.join(id));
        return;
      case 'race:leave':
        this.race.leave(id);
        return;
      case 'race:lap':
        this.race.lap(id, Number(msg.lap));
        return;
      case 'race:finish':
        fail(this.race.finish(id, Number(msg.ms)));
        return;
      case 'race:bet':
        fail(this.race.bet(id, String(msg.on), Number(msg.amount)));
        return;
      case 'race:drift':
        this.race.drift(id, Number(msg.pts));
        return;
      case 'duel:ask':
        fail(this.askDuel(m, String(msg.to), msg.amount));
        return;
      case 'duel:answer':
        fail(this.answerDuel(m, String(msg.id), !!msg.accept));
        return;
      case 'react': {
        if (!REACTIONS.includes(msg.emoji)) return;
        this.broadcast({ t: 'react', id, emoji: msg.emoji });
        return;
      }
      case 'gift': {
        const to = this.members.get(msg.to);
        const amount = msg.amount;
        if (!to?.ws || to.id === id) return fail('받을 사람이 없어요') || undefined;
        if (!Number.isInteger(amount) || amount <= 0) return fail('금액이 잘못됐어요') || undefined;
        // 수수료 10%, 하루에 보낼 수 있는 양에 한도 (다른 계정으로 칩을 몰아주지 못하게)
        if (m.chips < amount) return fail('칩이 부족해요') || undefined;
        const cap = giftDailyCap(m.level);
        const left = cap - this.store.dayCapUsed(m.accountId, 'gift', kstDate());
        if (amount > left) return fail(`선물은 하루 ${cap.toLocaleString()}칩까지예요 · 오늘 ${Math.max(0, left).toLocaleString()}칩 남았어요`) || undefined;
        if (!this.spend(id, amount)) return fail('칩이 부족해요') || undefined;
        this.store.useDayCap(m.accountId, 'gift', amount, cap, kstDate());
        const got = Math.floor(amount * (1 - GIFT_FEE));
        this.credit(to.id, got);
        this.system(`🎁 ${m.nickname}님이 ${to.nickname}님에게 ${got.toLocaleString()}칩을 선물했어요`);
        return;
      }
      case 'drink:order':
        fail(this.bar.order(id, String(msg.drink), !!msg.round));
        return;
      case 'lotto:buy':
        fail(this.lotto.buy(id));
        return;
      case 'refill': {
        if (m.chips >= 10) return fail('칩이 10개 미만일 때만 리필할 수 있어요') || undefined;
        const wait = (lastRefill.get(m.accountId) ?? 0) + REFILL_COOLDOWN_MS - Date.now();
        if (wait > 0) return fail(`리필은 ${REFILL_COOLDOWN_MS / 60_000}분에 한 번이에요 · ${Math.ceil(wait / 60000)}분 뒤에 다시 받을 수 있어요`) || undefined;
        lastRefill.set(m.accountId, Date.now());
        this.credit(id, REFILL_CHIPS - m.chips);
        this.system(`${m.nickname}님이 칩을 리필했어요`);
        return;
      }
      case 'game': {
        const g = this.games.get(msg.game);
        if (!g || typeof msg.a !== 'string') return;
        const d = msg.d && typeof msg.d === 'object' ? (msg.d as Record<string, unknown>) : {};
        try {
          const r = g.action(id, msg.a, d);
          if (r instanceof Promise) r.then(fail, (e) => console.error(e));
          else fail(r);
        } catch (e) {
          console.error('게임 오류', msg.game, e);
          fail('오류가 났어요');
        }
        return;
      }
      case 'sicbo:bet':
        fail(this.sicbo.bet(id, msg.bet));
        return;
      case 'sicbo:clear':
        fail(this.sicbo.clear(id));
        return;
      case 'sicbo:throw':
        this.sicbo.throwDice(id, { power: Number(msg.power), aim: Number(msg.aim) }).then(fail);
        return;
    }
  }

  private deny: string | null = null;

  // ───── 칩 내기 대결: 같은 칩을 걸고 1~100 주사위, 높은 쪽이 판돈(수수료 5% 뗌) ─────
  private duels = new Map<string, { id: string; from: string; to: string; amount: number; timer: ReturnType<typeof setTimeout> }>();
  /** 대결이 끝났을 때 (업적·시즌 집계) */
  onDuel: (winnerAccount: number, loserAccount: number, amount: number, pot: number) => void = () => {};

  private closeDuel(id: string, reason: string) {
    const d = this.duels.get(id);
    if (!d) return;
    clearTimeout(d.timer);
    this.duels.delete(id);
    for (const pid of [d.from, d.to]) this.sendTo(pid, { t: 'duel:closed', id, reason });
  }

  private askDuel(m: Member, toId: string, raw: number): string | null {
    const to = this.members.get(toId);
    const amount = Math.floor(Number(raw));
    if (!to?.ws || to.id === m.id) return '대결할 상대가 없어요';
    if (!Number.isFinite(amount) || amount < DUEL_MIN) return `대결은 ${DUEL_MIN}칩부터예요`;
    const cap = Math.min(maxBet(m.level), maxBet(to.level));
    if (amount > cap) return `두 사람 레벨로는 ${cap.toLocaleString()}칩까지 걸 수 있어요`;
    const busy = (pid: string) => [...this.duels.values()].some((d) => d.from === pid || d.to === pid);
    if (busy(m.id)) return '이미 진행 중인 대결이 있어요';
    if (busy(to.id)) return `${to.nickname}님은 다른 대결 중이에요`;
    if (m.chips < amount) return '칩이 부족해요';
    const id = randomBytes(4).toString('hex');
    const timer = setTimeout(() => this.closeDuel(id, '시간이 지나 대결이 취소됐어요'), DUEL_TIMEOUT_MS);
    this.duels.set(id, { id, from: m.id, to: to.id, amount, timer });
    this.sendTo(to.id, { t: 'duel:invite', id, from: m.id, fromName: m.nickname, amount, expiresIn: DUEL_TIMEOUT_MS });
    this.send(m, { t: 'duel:pending', id, toName: to.nickname, amount, expiresIn: DUEL_TIMEOUT_MS });
    return null;
  }

  private answerDuel(m: Member, id: string, accept: boolean): string | null {
    const d = this.duels.get(String(id));
    if (!d || d.to !== m.id) return '이미 끝난 대결이에요';
    if (!accept) {
      this.closeDuel(d.id, `${m.nickname}님이 대결을 거절했어요`);
      return null;
    }
    const a = this.members.get(d.from);
    if (!a?.ws) {
      this.closeDuel(d.id, '도전한 사람이 나갔어요');
      return null;
    }
    clearTimeout(d.timer);
    this.duels.delete(d.id);
    if (!this.spend(a.id, d.amount)) {
      for (const pid of [a.id, m.id]) this.sendTo(pid, { t: 'duel:closed', id: d.id, reason: `${a.nickname}님의 칩이 부족해요` });
      return null;
    }
    if (!this.spend(m.id, d.amount)) {
      this.credit(a.id, d.amount);
      for (const pid of [a.id, m.id]) this.sendTo(pid, { t: 'duel:closed', id: d.id, reason: `${m.nickname}님의 칩이 부족해요` });
      return null;
    }
    let ra: number, rb: number;
    do {
      ra = randomInt(1, 101);
      rb = randomInt(1, 101);
    } while (ra === rb);
    const winner = ra > rb ? a : m;
    const loser = winner === a ? m : a;
    const pot = duelPot(d.amount);
    // 나가 있어도 받도록 계정에 바로 넣는다
    this.showChips(winner, this.store.credit(winner.accountId, pot));
    this.broadcast({
      t: 'duel:result',
      result: { a: { id: a.id, nickname: a.nickname, roll: ra }, b: { id: m.id, nickname: m.nickname, roll: rb }, winner: winner.id, amount: d.amount, pot },
    });
    setTimeout(() => this.system(`⚔️ ${winner.nickname}님이 ${loser.nickname}님과의 대결에서 이겼어요! (${Math.max(ra, rb)} vs ${Math.min(ra, rb)}) +${pot.toLocaleString()}칩`), 2600);
    this.onDuel(winner.accountId, loser.accountId, d.amount, pot);
    return null;
  }

  betCap(playerId: string): number {
    return maxBet(this.members.get(playerId)?.level ?? 1);
  }

  jackpot(playerId: string, bet: number): number {
    const m = this.members.get(playerId);
    return m ? this.onJackpot(m.accountId, m.nickname, bet) : 0;
  }

  botWin(playerId: string, amount: number): number {
    const m = this.members.get(playerId);
    if (!m || amount <= 0) return Math.max(0, amount);
    return this.store.useDayCap(m.accountId, 'bot', amount, botDailyCap(m.level), kstDate());
  }

  // 칩은 항상 DB에서 원자적으로 바꾼다. 같은 계정이 다른 방에 있어도 잔액이 꼬이지 않는다.
  spend(playerId: string, amount: number): boolean {
    const m = this.members.get(playerId);
    if (!m || !Number.isInteger(amount) || amount <= 0) return false;
    const left = this.store.spend(m.accountId, amount);
    if (left === null) return false;
    this.showChips(m, left);
    return true;
  }

  credit(playerId: string, amount: number): void {
    const m = this.members.get(playerId);
    if (!m || amount <= 0) return;
    this.showChips(m, this.store.credit(m.accountId, amount));
  }

  /** 방 밖(상점·사업 수익)에서 칩이 바뀌었을 때 방 사람들에게 알린다 */
  syncChips(accountId: number, chips: number) {
    const m = this.byAccount(accountId);
    if (m) this.showChips(m, chips);
  }

  refund(playerId: string, amount: number): void {
    this.credit(playerId, amount);
  }

  /** 레벨이 올랐을 때 이름표에 보이도록 */
  setLevel(accountId: number, level: number) {
    const m = this.byAccount(accountId);
    if (!m || m.level === level) return;
    m.level = level;
    if (m.ws) this.broadcast({ t: 'level', id: m.id, level });
  }

  /** 꾸미기·장착이 바뀌었을 때 */
  setLook(accountId: number, look: Look) {
    const m = this.byAccount(accountId);
    if (!m?.ws) return;
    m.look = look;
    this.broadcast({ t: 'look', id: m.id, look });
  }

  private showChips(m: Member, chips: number) {
    m.chips = chips;
    if (m.ws) this.broadcast({ t: 'chips', id: m.id, chips });
  }

  sendTo(playerId: string, msg: ServerMsg) {
    const m = this.members.get(playerId);
    if (m) this.send(m, msg);
  }

  nameOf(playerId: string): string {
    return this.members.get(playerId)?.nickname ?? '누군가';
  }

  onlineIds(): string[] {
    return this.online().map((m) => m.id);
  }

  system(text: string) {
    this.broadcast({ t: 'system', text });
  }

  broadcast(msg: ServerMsg, exceptId?: string) {
    const data = JSON.stringify(msg);
    for (const m of this.online()) if (m.id !== exceptId) m.ws!.send(data);
  }

  private send(m: Member, msg: ServerMsg) {
    m.ws?.send(JSON.stringify(msg));
  }

  /** 아무도 없고 진행 중인 게임도 없으면 닫아도 된다 */
  canClose(): boolean {
    return this.size === 0 && !this.lotto.busy() && !this.sicbo.busy() && ![...this.games.values()].some((g) => g.busy());
  }

  dispose() {
    this.race.dispose();
    this.gold.dispose();
    this.fever.dispose();
    this.lotto.dispose();
    this.sicbo.dispose();
    for (const g of this.games.values()) g.dispose();
  }
}

function clamp(v: number, a: number, b: number) {
  return Math.min(b, Math.max(a, v));
}
