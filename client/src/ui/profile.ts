// 내 계정 정보(칩·외형·인벤토리·사업)를 들고 있다가 바뀌면 화면들에 알린다.

import type { AccountInfo, RaceStatRow, ServerMsg } from '../../../shared/protocol.ts';
import type { ProgressEvent, ProgressInfo } from '../../../shared/progress.ts';
import type { Listing } from '../../../shared/boxes.ts';

type Listener = (a: AccountInfo) => void;

class ProfileStore {
  account: AccountInfo | null = null;
  /** 다음 수익까지 남은 시간을 계산하는 기준 */
  private incomeAt = 0;
  private listeners = new Set<Listener>();
  private incomeListeners = new Set<(amount: number, offline: boolean) => void>();
  private errorListeners = new Set<(msg: string) => void>();
  private progressListeners = new Set<(p: ProgressInfo, events: ProgressEvent[]) => void>();
  /** 온라인 장터 목록 (장터 앱을 열면 받아 온다) */
  listings: Listing[] = [];
  private boxListeners = new Set<(goods: string[]) => void>();
  private marketListeners = new Set<(notice?: string) => void>();
  onBox(fn: (goods: string[]) => void) {
    this.boxListeners.add(fn);
  }
  onMarket(fn: (notice?: string) => void) {
    this.marketListeners.add(fn);
  }
  /** 레이스 전적 (차고 앱을 열면 받아 온다) */
  raceStats: { me: RaceStatRow; top: RaceStatRow[]; room: RaceStatRow[] } | null = null;
  private raceStatListeners = new Set<() => void>();
  onRaceStats(fn: () => void) {
    this.raceStatListeners.add(fn);
  }
  /** 전체 서버 잭팟 판돈 */
  jackpot = 0;
  private jackpotListeners = new Set<() => void>();
  onJackpot(fn: () => void) {
    this.jackpotListeners.add(fn);
    return () => this.jackpotListeners.delete(fn);
  }
  private jackpotWinListeners = new Set<(name: string, amount: number, you: boolean) => void>();
  onJackpotWin(fn: (name: string, amount: number, you: boolean) => void) {
    this.jackpotWinListeners.add(fn);
    return () => this.jackpotWinListeners.delete(fn);
  }
  private spinListeners = new Set<(index: number, goods: string[]) => void>();
  onSpin(fn: (index: number, goods: string[]) => void) {
    this.spinListeners.add(fn);
  }
  /** 시즌 보상처럼 서버가 남겨 둔 알림. 화면이 하나라도 받으면 된다 */
  private noticeListeners = new Set<(text: string) => void>();
  private noticeBacklog: string[] = [];
  onNotice(fn: (text: string) => void) {
    this.noticeListeners.add(fn);
    for (const t of this.noticeBacklog.splice(0)) fn(t);
    return () => this.noticeListeners.delete(fn);
  }

  set(a: AccountInfo) {
    this.account = a;
    this.incomeAt = performance.now() + a.nextIncomeIn;
    this.emit();
  }

  /** 0~1: 다음 수익까지 얼마나 찼는지 */
  incomeProgress(tickMs = 10_000): number {
    const left = this.incomeAt - performance.now();
    if (left <= 0) return 1;
    return 1 - left / tickMs;
  }

  secondsLeft(): number {
    return Math.max(0, Math.ceil((this.incomeAt - performance.now()) / 1000));
  }

  on(fn: Listener) {
    this.listeners.add(fn);
    if (this.account) fn(this.account);
    return () => this.listeners.delete(fn);
  }
  onIncome(fn: (amount: number, offline: boolean) => void) {
    this.incomeListeners.add(fn);
  }
  onError(fn: (msg: string) => void) {
    this.errorListeners.add(fn);
  }
  /** 레벨·출석·미션이 바뀌었을 때 (events: 레벨업·미션 완료 등) */
  onProgress(fn: (p: ProgressInfo, events: ProgressEvent[]) => void) {
    this.progressListeners.add(fn);
    if (this.account) fn(this.account.progress, []);
    return () => this.progressListeners.delete(fn);
  }

  private emit() {
    if (this.account) for (const fn of this.listeners) fn(this.account);
  }

  /** 프로필 관련 서버 메시지를 처리했으면 true */
  handle(msg: ServerMsg): boolean {
    switch (msg.t) {
      case 'auth:ok':
      case 'profile':
        this.set(msg.account);
        for (const fn of this.progressListeners) fn(msg.account.progress, []);
        return msg.t === 'profile';
      case 'progress':
        if (this.account) this.account.progress = msg.p;
        for (const fn of this.progressListeners) fn(msg.p, msg.events ?? []);
        return true;
      case 'profile:error':
        for (const fn of this.errorListeners) fn(msg.message);
        return true;
      case 'income':
        if (this.account) {
          this.account.chips = msg.chips;
          this.incomeAt = performance.now() + msg.nextIncomeIn;
          this.emit();
        }
        for (const fn of this.incomeListeners) fn(msg.amount, !!msg.offline);
        return true;
      case 'chips':
        return false;
      case 'box:result':
        for (const fn of this.boxListeners) fn(msg.goods);
        return true;
      case 'spin:result':
        for (const fn of this.spinListeners) fn(msg.index, msg.goods);
        return true;
      case 'notice':
        if (this.noticeListeners.size) for (const fn of this.noticeListeners) fn(msg.text);
        else this.noticeBacklog.push(msg.text);
        return true;
      case 'jackpot':
        this.jackpot = msg.pool;
        for (const fn of this.jackpotListeners) fn();
        return true;
      case 'jackpot:win':
        for (const fn of this.jackpotWinListeners) fn(msg.name, msg.amount, msg.you);
        return true;
      case 'raceStats':
        this.raceStats = { me: msg.me, top: msg.top, room: msg.room };
        for (const fn of this.raceStatListeners) fn();
        return true;
      case 'market':
        this.listings = msg.listings;
        for (const fn of this.marketListeners) fn(msg.notice);
        return true;
    }
    return false;
  }

  /** 방 안에서 칩이 바뀌었을 때 (베팅·선물) */
  setChips(chips: number) {
    if (!this.account || this.account.chips === chips) return;
    this.account.chips = chips;
    this.emit();
  }
}

export const profile = new ProfileStore();
