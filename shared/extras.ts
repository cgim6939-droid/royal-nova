// 재미 요소: 일일 무료 뽑기, 칩 내기 대결, 주간 시즌 랭킹, 업적.
// 숫자는 여기 한 곳에 두고 서버(server/src/extras.ts)와 화면이 같이 쓴다.

// ───────── 일일 무료 뽑기 ─────────

export interface SpinPrize {
  label: string;
  kind: 'chips' | 'box' | 'xp';
  amount: number;
  /** 1만 번 중 몇 번 */
  weight: number;
  color: string;
}

/** 대부분 소소하다. 큰 건 정말 가끔 */
export const SPIN_PRIZES: SpinPrize[] = [
  { label: '20칩', kind: 'chips', amount: 20, weight: 3000, color: '#3a3f52' },
  { label: '박스 1', kind: 'box', amount: 1, weight: 1200, color: '#6d28d9' },
  { label: '50칩', kind: 'chips', amount: 50, weight: 2500, color: '#2f5d50' },
  { label: 'XP 50', kind: 'xp', amount: 50, weight: 500, color: '#1f6f8b' },
  { label: '100칩', kind: 'chips', amount: 100, weight: 1800, color: '#7a3b2e' },
  { label: '박스 10', kind: 'box', amount: 10, weight: 20, color: '#a21caf' },
  { label: '200칩', kind: 'chips', amount: 200, weight: 800, color: '#8a6d1f' },
  { label: '500칩', kind: 'chips', amount: 500, weight: 180, color: '#b8860b' },
];
const SPIN_TOTAL = SPIN_PRIZES.reduce((t, p) => t + p.weight, 0);

/** u: 0 이상 1 미만 → 칸 번호 */
export function rollSpin(u: number): number {
  let x = Math.floor(u * SPIN_TOTAL);
  for (let i = 0; i < SPIN_PRIZES.length; i++) {
    if (x < SPIN_PRIZES[i].weight) return i;
    x -= SPIN_PRIZES[i].weight;
  }
  return 0;
}
export const spinChance = (p: SpinPrize) => {
  const v = (p.weight / SPIN_TOTAL) * 100;
  return `${v >= 1 ? +v.toFixed(1) : +v.toFixed(2)}%`;
};

// ───────── 칩 내기 대결 ─────────

/** 둘이 같은 칩을 걸고 1~100 주사위를 굴려 높은 쪽이 판돈을 가져간다 (수수료 5%) */
export const DUEL_FEE = 0.05;
export const DUEL_MIN = 10;
export const DUEL_TIMEOUT_MS = 20_000;
export const duelPot = (amount: number) => Math.floor(amount * 2 * (1 - DUEL_FEE));

// ───────── 주간 시즌 ─────────

const DAY = 86_400_000;
const KST = 9 * 3_600_000;
/** 월요일 0시(KST)에 시작하는 주 번호 (1970-01-01 은 목요일) */
const weekIndex = (now: number) => Math.floor((Math.floor((now + KST) / DAY) + 3) / 7);
const FIRST_WEEK = weekIndex(Date.UTC(2026, 10, 30, 12)); // 2026-11-30(월) 주가 시즌 1

/** 시즌 번호 (1부터) */
export const seasonOf = (now = Date.now()) => weekIndex(now) - FIRST_WEEK + 1;
export const seasonEndsIn = (now = Date.now()) => {
  const w = weekIndex(now);
  const endUtc = ((w + 1) * 7 - 3) * DAY - KST;
  return Math.max(0, endUtc - now);
};

/** 시즌 점수 = 그 주에 게임·대결로 번 순이익 (홀덤 제외). 시즌이 끝나면 순위대로 보상 */
export const SEASON_REWARDS = [25_000, 10_000, 5_000, 3_000, 3_000, 2_000, 2_000, 1_000, 1_000, 1_000];
/** 1위에게 주는 비매품 자랑템 */
export const SEASON_TROPHY = 'season_champ';

// ───────── 업적 ─────────

export type StatKey = 'bets' | 'wins' | 'bigwin' | 'games' | 'boxes' | 'blackdia' | 'level' | 'duelwins' | 'sales' | 'streak' | 'spins' | 'laps' | 'racewins';
export type Stats = Partial<Record<StatKey, number>> & { gameList?: string[] };

export interface AchvDef {
  id: string;
  name: string;
  icon: string;
  desc: string;
  stat: StatKey;
  target: number;
  reward: number;
}

export const ACHIEVEMENTS: AchvDef[] = [
  { id: 'first_bet', name: '첫 발걸음', icon: '👣', desc: '처음으로 칩을 걸기', stat: 'bets', target: 1, reward: 50 },
  { id: 'bets100', name: '단골손님', icon: '🪑', desc: '100번 베팅하기', stat: 'bets', target: 100, reward: 250 },
  { id: 'bets1000', name: '카지노 주민', icon: '🏠', desc: '1,000번 베팅하기', stat: 'bets', target: 1000, reward: 1500 },
  { id: 'wins50', name: '감 잡았다', icon: '🍀', desc: '50번 당첨되기', stat: 'wins', target: 50, reward: 250 },
  { id: 'big1k', name: '쏠쏠하다', icon: '💵', desc: '한 번에 1,000칩 받기', stat: 'bigwin', target: 1000, reward: 250 },
  { id: 'big10k', name: '잭팟 냄새', icon: '💰', desc: '한 번에 1만 칩 받기', stat: 'bigwin', target: 10_000, reward: 1000 },
  { id: 'big100k', name: '전설의 한 방', icon: '🌋', desc: '한 번에 10만 칩 받기', stat: 'bigwin', target: 100_000, reward: 5000 },
  { id: 'games5', name: '탐험가', icon: '🧭', desc: '서로 다른 게임 5가지 해 보기', stat: 'games', target: 5, reward: 250 },
  { id: 'games17', name: '올라운더', icon: '🎯', desc: '17가지 게임을 모두 해 보기', stat: 'games', target: 17, reward: 2500 },
  { id: 'box10', name: '언박싱', icon: '📦', desc: '랜덤 박스 10개 열기', stat: 'boxes', target: 10, reward: 150 },
  { id: 'box100', name: '박스 중독', icon: '🎁', desc: '랜덤 박스 100개 열기', stat: 'boxes', target: 100, reward: 750 },
  { id: 'blackdia', name: '2,000분의 1', icon: '🖤', desc: '블랙 다이아 뽑기', stat: 'blackdia', target: 1, reward: 2500 },
  { id: 'lv10', name: '하이롤러', icon: '🎩', desc: 'Lv.10 달성', stat: 'level', target: 10, reward: 500 },
  { id: 'lv30', name: '큰손', icon: '🐋', desc: 'Lv.30 달성', stat: 'level', target: 30, reward: 5000 },
  { id: 'duel1', name: '결투의 맛', icon: '⚔️', desc: '대결에서 처음 이기기', stat: 'duelwins', target: 1, reward: 150 },
  { id: 'duel10', name: '결투왕', icon: '🗡️', desc: '대결 10번 이기기', stat: 'duelwins', target: 10, reward: 1000 },
  { id: 'sale1', name: '장사꾼', icon: '🏪', desc: '장터에서 처음 팔기', stat: 'sales', target: 1, reward: 150 },
  { id: 'sale20', name: '큰손 상인', icon: '🧾', desc: '장터에서 20번 팔기', stat: 'sales', target: 20, reward: 1000 },
  { id: 'streak7', name: '개근상', icon: '📅', desc: '7일 연속 출석', stat: 'streak', target: 7, reward: 750 },
  { id: 'spin7', name: '뽑기 습관', icon: '🎡', desc: '무료 뽑기 7번 돌리기', stat: 'spins', target: 7, reward: 150 },
  { id: 'lap1', name: '첫 드라이브', icon: '🏁', desc: '노바 서킷 한 바퀴 돌기', stat: 'laps', target: 1, reward: 150 },
  { id: 'race1', name: '체커기', icon: '🏆', desc: '친구 레이스 첫 우승', stat: 'racewins', target: 1, reward: 300 },
  { id: 'race10', name: '서킷의 제왕', icon: '👑', desc: '친구 레이스 10번 우승', stat: 'racewins', target: 10, reward: 2000 },
  { id: 'lap50', name: '서킷 단골', icon: '🏎️', desc: '노바 서킷 50바퀴', stat: 'laps', target: 50, reward: 1500 },
];
export const ACHV_BY_ID: Record<string, AchvDef> = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));
