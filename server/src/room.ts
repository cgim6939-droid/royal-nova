// 방 하나 = 카지노 하나. 만든 사람이 이름·인원(2~8명)·비밀번호를 정한다.

import type { WebSocket } from 'ws';
import { randomBytes } from 'node:crypto';
import { SPAWN, WORLD } from '../../shared/world.ts';
import type { Look } from '../../shared/look.ts';
import { REFILL_CHIPS, type ClientMsg, type PlayerInfo, type RoomSummary, type ServerMsg } from '../../shared/protocol.ts';
import type { AccountStore } from './db.ts';
import { SicBoTable } from './games/sicbo.ts';
import type { GameModule } from './games/base.ts';
import { Blackjack, Hilo, Keno, Mines, Plinko, Slots } from './games/solo.ts';
import { Baccarat, Crash, Craps, HorseRace, Roulette } from './games/rounds.ts';
import { Holdem } from './games/holdem.ts';
import type { GameId } from '../../shared/world.ts';

const COLORS = ['#e8604c', '#4c9be8', '#5cc98a', '#e8b84c', '#a66be0', '#e86bb4', '#4cd0d0', '#9aa3ad'];
const REACTIONS = ['🎉', '😭', '😎', '🤑', '😱', '👏', '🔥', '💀'];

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
}

/** 게임 테이블이 방에 요청할 수 있는 것들 */
export interface GameHost {
  broadcast(msg: ServerMsg): void;
  system(text: string): void;
  /** 칩을 쓴다. 부족하면 false */
  spend(playerId: string, amount: number): boolean;
  /** 칩을 준다. 방을 나간 플레이어에게도 저장된다 */
  credit(playerId: string, amount: number): void;
  /** 한 사람에게만 보낸다 (개인 게임 상태) */
  sendTo(playerId: string, msg: ServerMsg): void;
  nameOf(playerId: string): string;
  onlineIds(): string[];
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
  ) {
    this.sicbo = new SicBoTable(this);
    for (const g of [
      new Slots(this), new Plinko(this), new Mines(this), new Keno(this), new Hilo(this), new Blackjack(this),
      new Roulette(this), new Baccarat(this), new Craps(this), new Crash(this), new HorseRace(this), new Holdem(this),
    ]) this.games.set(g.id, g);
  }

  private gameStates(playerId: string) {
    const out: Partial<Record<GameId, unknown>> = {};
    for (const [id, g] of this.games) out[id] = g.state(playerId);
    return out;
  }

  summary(): RoomSummary {
    return { code: this.code, name: this.name, host: this.host, players: this.size, maxPlayers: this.maxPlayers, locked: !!this.password };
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
    return { id: m.id, nickname: m.nickname, chips: m.chips, color: m.color, x: m.x, z: m.z, rotY: m.rotY, look: m.look, phone: m.phone };
  }

  join(ws: WebSocket, accountId: number, nickname: string, look: Look): Member | string {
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
        x: SPAWN.x + (Math.random() - 0.5) * 3,
        z: SPAWN.z + (Math.random() - 0.5) * 2,
        rotY: 0, // 홀 안쪽(-z)을 보고 시작
        ws: null,
        lastChat: 0,
        look,
        phone: false,
      };
      this.members.set(member.id, member);
    }
    // 다시 들어온 사람도 같은 id를 유지해서, 진행 중이던 베팅 정산을 그대로 받는다
    member.ws = ws;
    member.nickname = nickname;
    member.look = look;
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
    this.system(`${nickname}님이 들어왔어요`);
    return member;
  }

  /** ws를 주면 그 연결일 때만 나간 것으로 처리한다 (재접속한 새 연결을 끊지 않도록) */
  leave(id: string, ws?: WebSocket) {
    const m = this.members.get(id);
    if (!m || !m.ws || (ws && m.ws !== ws)) return;
    m.ws = null;
    for (const g of this.games.values()) g.leave?.(id);
    this.broadcast({ t: 'playerLeft', id });
    this.system(`${m.nickname}님이 나갔어요`);
  }

  handle(id: string, msg: ClientMsg): void {
    const m = this.members.get(id);
    if (!m?.ws) return;
    const fail = (err: string | null) => err && this.send(m, { t: 'error', message: err });

    switch (msg.t) {
      case 'move': {
        if (![msg.x, msg.z, msg.rotY].every(Number.isFinite)) return;
        m.x = clamp(msg.x, WORLD.minX, WORLD.maxX);
        m.z = clamp(msg.z, WORLD.minZ, WORLD.maxZ);
        m.rotY = msg.rotY;
        this.broadcast({ t: 'moved', id, x: m.x, z: m.z, rotY: m.rotY, moving: !!msg.moving }, id);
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
        if (!this.spend(id, amount)) return fail('칩이 부족해요') || undefined;
        this.credit(to.id, amount);
        this.system(`🎁 ${m.nickname}님이 ${to.nickname}님에게 ${amount.toLocaleString()}칩을 선물했어요`);
        return;
      }
      case 'refill': {
        if (m.chips >= 10) return fail('칩이 10개 미만일 때만 리필할 수 있어요') || undefined;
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
    return this.size === 0 && !this.sicbo.busy() && ![...this.games.values()].some((g) => g.busy());
  }

  dispose() {
    this.sicbo.dispose();
    for (const g of this.games.values()) g.dispose();
  }
}

function clamp(v: number, a: number, b: number) {
  return Math.min(b, Math.max(a, v));
}
