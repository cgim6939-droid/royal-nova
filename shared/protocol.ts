// 클라이언트 ↔ 서버 메시지 형식 (JSON over WebSocket)
import type { GoldCoin } from './goldrush.ts';
import type { LottoView } from './lotto.ts';

import type { DiceFrame } from './dice';
import type { ProgressEvent, ProgressInfo } from './progress.ts';
import type { SicBoBet } from './sicbo';
import type { Appearance, Look, Slot } from './look';
import type { GameId } from './world';
import type { Listing } from './boxes.ts';

export const MAX_PLAYERS = 8;
export const START_CHIPS = 1000;
export const REFILL_CHIPS = 300;
/** 리필은 이 시간에 한 번 */
export const REFILL_COOLDOWN_MS = 20 * 60 * 1000;

import type { RaceResult, RaceView } from './cars.ts';

export interface PlayerInfo {
  id: string;
  nickname: string;
  chips: number;
  color: string;
  x: number;
  z: number;
  rotY: number;
  look: Look;
  phone: boolean;
  level: number;
  /** 차를 타고 있으면 true (어떤 차인지는 look.equipped.car) */
  drive?: boolean;
}

/** 노바 서킷 최고 랩 */
export interface LapRow { nickname: string; ms: number; car: string; me: boolean }
/** 친구 레이스 전적 */
export interface RaceStatRow { nickname: string; races: number; wins: number; podiums: number; best: number; me?: boolean; here?: boolean }

export interface AccountInfo {
  username: string;
  nickname: string;
  chips: number;
  look: Look;
  inventory: string[];
  /** 사업 id → 레벨 */
  businesses: Record<string, number>;
  /** 10초마다 들어오는 수익 */
  income: number;
  /** 다음 수익까지 남은 ms */
  nextIncomeIn: number;
  /** 레벨·출석·미션 */
  progress: ProgressInfo;
  /** 랜덤 박스 수집품 id → 개수 */
  goods: Record<string, number>;
  /** 도감 완성 여부 */
  collected: boolean;
  /** 업적 기록 · 받은 업적 · 오늘 무료 뽑기 가능 */
  extras: { stats: Partial<Record<string, number>>; achv: string[]; freeSpin: boolean };
}

/** 대결 결과 (방 전체에 보낸다) */
export interface DuelResult {
  a: { id: string; nickname: string; roll: number };
  b: { id: string; nickname: string; roll: number };
  winner: string;
  amount: number;
  pot: number;
}

/** 랭킹 한 줄 */
export interface RankRow {
  rank: number;
  nickname: string;
  value: number;
  online: boolean;
  me: boolean;
}

export interface Ranking {
  chips: RankRow[];
  income: RankRow[];
  /** 내 순위 (전체 중) */
  myChipRank: number;
  myIncomeRank: number;
  /** 이번 주 시즌 (게임·대결 순이익) */
  season: RankRow[];
  seasonNo: number;
  seasonEndsIn: number;
  mySeasonRank: number;
  mySeasonScore: number;
  total: number;
  online: number;
}

/** 칩으로 정하는 등급 */
export const TIERS = [
  { name: '브론즈', min: 0, color: '#c8875a', icon: '🥉' },
  { name: '실버', min: 5_000, color: '#c9d2dc', icon: '🥈' },
  { name: '골드', min: 20_000, color: '#f2c94c', icon: '🥇' },
  { name: '플래티넘', min: 100_000, color: '#7fe3d6', icon: '💠' },
  { name: '다이아', min: 500_000, color: '#8fc7ff', icon: '💎' },
  { name: '로열', min: 2_000_000, color: '#ff7ad1', icon: '👑' },
] as const;

export function tierOf(chips: number) {
  let t: (typeof TIERS)[number] = TIERS[0];
  for (const x of TIERS) if (chips >= x.min) t = x;
  return t;
}

/** 로비 방 목록에 보이는 정보 (비밀번호는 절대 보내지 않음) */
/** casino: 도박장(게임만), circuit: 노바 서킷(차·레이스만) */
export type RoomKind = 'casino' | 'circuit';
export interface RoomSummary {
  kind: RoomKind;
  code: string;
  name: string;
  host: string;
  players: number;
  maxPlayers: number;
  locked: boolean;
}

export interface CreateRoomOptions {
  name: string;
  maxPlayers: number;
  /** 비워두면 공개 방 */
  password: string;
}

export interface SicBoState {
  phase: 'betting' | 'rolling' | 'result';
  /** 베팅 단계에서 자동으로 던지기까지 남은 ms (베팅이 있을 때만) */
  autoThrowAt: number | null;
  bets: { playerId: string; bet: SicBoBet }[];
  lastDice: number[] | null;
  history: number[][];
}

export type ClientMsg =
  // 계정
  | { t: 'auth:register'; username: string; password: string; nickname: string }
  | { t: 'auth:login'; username: string; password: string }
  | { t: 'auth:resume'; token: string }
  | { t: 'auth:logout' }
  | { t: 'daily:claim' }
  | { t: 'mission:claim'; i: number }
  // 로비
  | { t: 'lobby:create'; options: CreateRoomOptions }
  /** rejoin: 끊겼다가 다시 들어올 때. 서버 재시작으로 방이 없어졌으면 같은 코드로 다시 만든다 */
  | { t: 'lobby:join'; code: string; password?: string; rejoin?: { name: string; maxPlayers: number; kind?: RoomKind } }
  | { t: 'lobby:quick' }
  /** 메뉴의 노바 서킷: 열린 서킷 방에 들어가거나 새로 연다 */
  | { t: 'lobby:circuit' }
  | { t: 'lobby:ranking' }
  // 프로필·경제 (로비와 방 어디서나)
  | { t: 'profile:appearance'; appearance: Appearance }
  | { t: 'shop:buy'; item: string }
  | { t: 'inv:equip'; slot: Slot; item: string | null }
  | { t: 'biz:buy'; id: string }
  | { t: 'box:open'; n: number }
  | { t: 'goods:sell'; good: string; qty: number }
  | { t: 'market:fetch' }
  | { t: 'market:list'; good: string; price: number }
  | { t: 'market:cancel'; id: number }
  | { t: 'market:buy'; id: number }
  | { t: 'collection:claim' }
  | { t: 'spin:free' }
  | { t: 'phone'; open: boolean }
  // 방 안
  | { t: 'room:leave' }
  | { t: 'move'; x: number; z: number; rotY: number; moving: boolean; drive?: boolean }
  | { t: 'lap'; ms: number }
  | { t: 'race:open'; fee: number; mode?: 'race' | 'drift' | 'tag' }
  | { t: 'race:stats' }
  | { t: 'car:paint'; car: string; paint: number }
  | { t: 'race:join' }
  | { t: 'race:leave' }
  | { t: 'race:lap'; lap: number }
  | { t: 'race:finish'; ms: number }
  /** 드리프트 배틀 중 드리프트 하나가 끝날 때마다 (콤보 배율 포함 점수) */
  | { t: 'race:drift'; pts: number }
  /** 구경꾼: 참가자 on 의 우승에 건다 */
  | { t: 'race:bet'; on: string; amount: number }
  | { t: 'lap:top' }
  | { t: 'chat'; text: string }
  | { t: 'gift'; to: string; amount: number }
  | { t: 'refill' }
  /** 🎟️ 행운 추첨권 한 장 사기 */
  | { t: 'lotto:buy' }
  /** 🍸 바에서 음료 주문 (round: 방 사람 모두에게 한 잔씩) */
  | { t: 'drink:order'; drink: string; round?: boolean }
  | { t: 'react'; emoji: string }
  | { t: 'duel:ask'; to: string; amount: number }
  | { t: 'duel:answer'; id: string; accept: boolean }
  | { t: 'sicbo:bet'; bet: SicBoBet }
  | { t: 'sicbo:clear' }
  | { t: 'sicbo:throw'; power: number; aim: number }
  // 나머지 게임: game 이름 + 행동 이름 + 데이터
  | { t: 'game'; game: GameId; a: string; d?: Record<string, unknown> };

export type ServerMsg =
  | { t: 'auth:ok'; token: string; account: AccountInfo }
  | { t: 'auth:error'; message: string }
  | { t: 'auth:loggedOut' }
  | { t: 'lobby:rooms'; rooms: RoomSummary[] }
  | { t: 'ranking'; ranking: Ranking }
  | { t: 'lobby:error'; message: string; needPassword?: boolean }
  | { t: 'profile'; account: AccountInfo }
  | { t: 'profile:error'; message: string }
  | { t: 'box:result'; goods: string[] }
  | { t: 'market'; listings: Listing[]; notice?: string }
  | { t: 'spin:result'; index: number; goods: string[] }
  | { t: 'notice'; text: string }
  /** 누가 슬롯을 돌렸는지 방 전체에 (홀의 3D 기계가 같이 돈다) */
  | { t: 'slot:spin'; id: string; grid: number[][]; won: number }
  | { t: 'duel:invite'; id: string; from: string; fromName: string; amount: number; expiresIn: number }
  | { t: 'duel:pending'; id: string; toName: string; amount: number; expiresIn: number }
  | { t: 'duel:closed'; id: string; reason: string }
  | { t: 'duel:result'; result: DuelResult }
  | { t: 'income'; amount: number; chips: number; nextIncomeIn: number; offline?: boolean }
  | { t: 'look'; id: string; look: Look }
  | { t: 'phone'; id: string; open: boolean }
  | { t: 'welcome'; you: string; room: RoomSummary; players: PlayerInfo[]; sicbo: SicBoState; games: Partial<Record<GameId, unknown>> }
  /** s: 새 상태(있으면), e: 연출용 이벤트(있으면) */
  | { t: 'game'; game: GameId; s?: unknown; e?: unknown }
  | { t: 'room:left' }
  | { t: 'kicked'; message: string }
  | { t: 'error'; message: string }
  | { t: 'playerJoined'; player: PlayerInfo }
  | { t: 'playerLeft'; id: string }
  | { t: 'moved'; id: string; x: number; z: number; rotY: number; moving: boolean; drive?: boolean }
  | { t: 'laps'; top: LapRow[]; best: number; last?: number; record?: boolean }
  | { t: 'race'; race: RaceView | null }
  /** 잭팟 판돈이 바뀌었을 때 (몇 초에 한 번) */
  | { t: 'jackpot'; pool: number }
  | { t: 'jackpot:win'; name: string; amount: number; you: boolean }
  /** 황금 칩 러시: warn = 곧 쏟아짐, live = 칩이 깔려 있음, end = 끝 (board = 이번 러시에서 주운 칩 순위). left 는 남은 ms */
  | { t: 'gold'; phase: 'warn' | 'live' | 'end'; coins: GoldCoin[]; left: number; board?: { name: string; amount: number }[] }
  | { t: 'gold:take'; coin: number; id: string; name: string; amount: number; big: boolean }
  /** 🔥 피버 타임: game 이 지금 뜨거운 테이블 (없으면 null), left 는 남은 ms */
  | { t: 'fever'; game: GameId | null; left: number }
  /** 피버 테이블에서 따서 받은 보너스 (본인에게만) */
  | { t: 'fever:bonus'; game: GameId; amount: number }
  /** 🎟️ 행운 추첨 상태 (사람마다 내 장수가 달라서 한 사람씩 보낸다) */
  | { t: 'lotto'; v: LottoView }
  /** 테이블 위 칩: id 가 game 테이블에 amount 를 걸었다(bet) / 받았다(win) */
  | { t: 'tchip'; id: string; game: GameId; amount: number; win: boolean }
  /** ids 가 음료 drink 를 ms 동안 손에 든다 */
  | { t: 'drink'; ids: string[]; drink: string; ms: number }
  /** 내 주문 결과 (comp: 콤프로 무료) */
  | { t: 'drink:ok'; drink: string; paid: number; comp: boolean; round: number }
  /** 뽑기 연출: names 를 돌리다가 ms 뒤에 winner 에서 멈춘다 */
  | { t: 'lotto:draw'; names: string[]; winner: string; amount: number; you: boolean; ms: number }
  | { t: 'race:grid'; x: number; z: number; rotY: number }
  | { t: 'race:result'; results: RaceResult[]; fee: number }
  /** 내 배팅 결과 (돌려받으면 refund) */
  | { t: 'race:betResult'; bet: number; won: number; refund?: boolean }
  | { t: 'raceStats'; me: RaceStatRow; top: RaceStatRow[]; room: RaceStatRow[] }
  | { t: 'chips'; id: string; chips: number }
  | { t: 'progress'; p: ProgressInfo; events?: ProgressEvent[] }
  | { t: 'level'; id: string; level: number }
  | { t: 'chat'; id: string; nickname: string; text: string }
  | { t: 'system'; text: string }
  | { t: 'react'; id: string; emoji: string }
  | { t: 'sicbo:state'; state: SicBoState }
  | {
      t: 'sicbo:roll';
      throwerId: string;
      frames: DiceFrame[];
      hz: number;
      dice: number[];
      /** 플레이어별 돌려받은 금액 */
      payouts: Record<string, number>;
    };
