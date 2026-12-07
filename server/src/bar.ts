// 🍸 바 주문: 바 앞에서만, 칩을 내고 (또는 콤프로 무료) 음료를 받는다. 한 턴 쏘기는 방 사람 수만큼 낸다.

import { BAR_RULES, drinkOf, eulReul, nearBar } from '../../shared/drinks.ts';
import type { ServerMsg } from '../../shared/protocol.ts';

export interface BarHost {
  broadcast(msg: ServerMsg): void;
  sendTo(pid: string, msg: ServerMsg): void;
  system(text: string): void;
  spend(pid: string, amount: number): boolean;
  nameOf(pid: string): string;
  onlineIds(): string[];
  posOf(pid: string): { x: number; z: number } | null;
  /** 도박장 방인지 (서킷에는 바가 없다) */
  open(): boolean;
  /** 계정 단위 기록 (같은 사람이 방을 옮겨도 콤프를 또 받지 않게) */
  key(pid: string): string;
}

/** 계정마다: 최근 베팅 기록, 마지막 콤프 시각. 방을 옮겨도 이어진다 */
const bets = new Map<string, { t: number; amount: number }[]>();
const lastComp = new Map<string, number>();

export class Bar {
  private holding = new Map<string, { drink: string; until: number }>();
  private lastOrder = new Map<string, number>();

  constructor(private host: BarHost) {}

  /** 테이블에서 칩을 걸 때마다 (콤프 계산용) */
  bet(pid: string, amount: number) {
    const k = this.host.key(pid);
    const now = Date.now();
    const list = (bets.get(k) ?? []).filter((b) => now - b.t < BAR_RULES.windowMs);
    list.push({ t: now, amount });
    bets.set(k, list.slice(-200));
  }

  /** 지금 콤프를 받을 수 있나 */
  compReady(pid: string): boolean {
    const k = this.host.key(pid);
    const now = Date.now();
    const sum = (bets.get(k) ?? []).filter((b) => now - b.t < BAR_RULES.windowMs).reduce((a, b) => a + b.amount, 0);
    const last = lastComp.get(k);
    return sum >= BAR_RULES.compWager && (last === undefined || now - last >= BAR_RULES.compEveryMs);
  }

  /** 주문. 오류 문구 또는 null */
  order(pid: string, id: string, round: boolean): string | null {
    const d = drinkOf(id);
    if (!d) return '없는 음료예요';
    if (!this.host.open()) return '바는 카지노 안에 있어요';
    const p = this.host.posOf(pid);
    if (!p || !nearBar(p.x, p.z)) return '바 앞에서 주문할 수 있어요';
    const now = Date.now();
    const last = this.lastOrder.get(pid);
    if (last !== undefined && now - last < BAR_RULES.cooldownMs) return '바텐더가 만드는 중이에요. 잠깐만요';
    const ids = round ? this.host.onlineIds() : [pid];
    if (round && ids.length < 2) return '같이 마실 사람이 아직 없어요';
    // 콤프는 내 한 잔에만 (한 턴 쏘기는 다 낸다)
    const comp = !round && d.price <= BAR_RULES.compMax && this.compReady(pid);
    const cost = comp ? 0 : d.price * ids.length;
    if (cost > 0 && !this.host.spend(pid, cost)) return '칩이 부족해요';
    this.lastOrder.set(pid, now);
    if (comp) lastComp.set(this.host.key(pid), now);
    for (const id2 of ids) this.holding.set(id2, { drink: d.id, until: now + BAR_RULES.holdMs });
    this.host.broadcast({ t: 'drink', ids, drink: d.id, ms: BAR_RULES.holdMs });
    this.host.sendTo(pid, { t: 'drink:ok', drink: d.id, paid: cost, comp, round: round ? ids.length : 0 });
    if (round) this.host.system(`${d.icon} ${this.host.nameOf(pid)}님이 모두에게 ${eulReul(d.name)} 한 잔씩 쐈어요! (${ids.length}명 · ${cost.toLocaleString()}칩) 🎉`);
    else if (d.id === 'champagne') this.host.system(`🥂 ${this.host.nameOf(pid)}님이 샴페인을 땄어요!`);
    return null;
  }

  /** 들어온 사람에게: 지금 음료를 든 사람들 */
  sendState(pid: string) {
    const now = Date.now();
    for (const [id, h] of this.holding) {
      if (h.until <= now) this.holding.delete(id);
      else this.host.sendTo(pid, { t: 'drink', ids: [id], drink: h.drink, ms: h.until - now });
    }
  }

  leave(pid: string) {
    this.holding.delete(pid);
    this.lastOrder.delete(pid);
  }
}

/** 테스트용: 계정 기록 지우기 */
export function resetBarMemory() {
  bets.clear();
  lastComp.clear();
}
