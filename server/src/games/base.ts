// 게임 모듈 공통: 서버 권위 난수, 카드 덱, 모듈 인터페이스

import { randomInt } from 'node:crypto';
import type { Card } from '../../../shared/cards.ts';
import type { GameId } from '../../../shared/world.ts';
import type { GameHost } from '../room.ts';

/** 0 이상 n 미만 정수 (암호학적 난수) */
export const rint = (n: number) => randomInt(0, n);
/** 0~1 균등 난수 */
export const rand = () => randomInt(0, 2 ** 31) / 2 ** 31;

export function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = rint(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** decks 벌을 섞은 슈 */
export function shoe(decks = 1): Card[] {
  const out: Card[] = [];
  for (let d = 0; d < decks; d++) for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) out.push({ r, s });
  return shuffle(out);
}

/** 슈에서 한 장씩 뽑는다. 다 쓰면 새로 섞는다. */
export class Shoe {
  private cards: Card[] = [];
  constructor(private decks = 1, private cut = 0) {}
  draw(): Card {
    if (this.cards.length <= this.cut) this.cards = shoe(this.decks);
    return this.cards.pop()!;
  }
  reset() {
    this.cards = shoe(this.decks);
  }
}

export interface GameModule {
  readonly id: GameId;
  /** 이 플레이어에게 보여줄 지금 상태 */
  state(playerId: string): unknown;
  /** 플레이어 행동. 오류 문구 또는 null */
  action(playerId: string, a: string, d: Record<string, unknown>): string | null | Promise<string | null>;
  /** 진행 중이라 방을 닫으면 안 되면 true */
  busy(): boolean;
  /** 방이 닫힐 때: 걸린 칩 돌려주기 */
  dispose(): void;
  /** 플레이어가 방을 나갈 때 */
  leave?(playerId: string): void;
}

/** 나 혼자 하는 하우스 게임: 플레이어마다 상태가 따로 있고, 그 사람에게만 보낸다 */
export abstract class SoloGame<S> implements GameModule {
  abstract readonly id: GameId;
  protected states = new Map<string, S>();
  constructor(protected host: GameHost) {}

  protected abstract initial(): S;
  protected abstract view(s: S): unknown;

  protected get(playerId: string): S {
    let s = this.states.get(playerId);
    if (!s) this.states.set(playerId, (s = this.initial()));
    return s;
  }
  state(playerId: string) {
    return this.view(this.get(playerId));
  }
  protected push(playerId: string, event?: unknown) {
    this.host.sendTo(playerId, { t: 'game', game: this.id, s: this.view(this.get(playerId)), e: event });
  }
  abstract action(playerId: string, a: string, d: Record<string, unknown>): string | null;
  busy() {
    return false;
  }
  dispose() {}
}

/** 베팅 금액 읽기 */
export const amountOf = (d: Record<string, unknown>) => Number(d.amount);
