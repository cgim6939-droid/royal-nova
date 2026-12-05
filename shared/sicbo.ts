// 식보(Sic Bo) 규칙과 배당. 클라이언트(UI 표시)와 서버(정산)가 함께 쓴다.

export type SicBoBetType =
  | 'small' // 합 4~10, 트리플이면 패
  | 'big' // 합 11~17, 트리플이면 패
  | 'odd'
  | 'even'
  | 'total' // value = 4~17
  | 'single' // value = 1~6, 나온 개수만큼 1:1 / 2:1 / 3:1
  | 'double' // value = 1~6, 같은 눈 2개 이상
  | 'triple' // value = 1~6, 특정 트리플
  | 'anyTriple';

export interface SicBoBet {
  type: SicBoBetType;
  value?: number;
  amount: number;
}

/** 합계 베팅 배당 (x:1) */
export const TOTAL_PAYOUT: Record<number, number> = {
  4: 50, 5: 18, 6: 14, 7: 12, 8: 8, 9: 6, 10: 6,
  11: 6, 12: 6, 13: 8, 14: 12, 15: 14, 16: 18, 17: 50,
};

export const PAYOUT_LABEL: Record<SicBoBetType, string> = {
  small: '1:1', big: '1:1', odd: '1:1', even: '1:1',
  total: '합계별', single: '1~3:1', double: '10:1', triple: '180:1', anyTriple: '30:1',
};

export function isValidBet(b: SicBoBet): boolean {
  if (!Number.isInteger(b.amount) || b.amount <= 0) return false;
  switch (b.type) {
    case 'small': case 'big': case 'odd': case 'even': case 'anyTriple':
      return b.value === undefined;
    case 'total':
      return Number.isInteger(b.value) && b.value! >= 4 && b.value! <= 17;
    case 'single': case 'double': case 'triple':
      return Number.isInteger(b.value) && b.value! >= 1 && b.value! <= 6;
    default:
      return false;
  }
}

/** 이 베팅으로 돌려받는 총액(원금 포함). 지면 0. */
export function payout(b: SicBoBet, dice: number[]): number {
  const sum = dice[0] + dice[1] + dice[2];
  const isTriple = dice[0] === dice[1] && dice[1] === dice[2];
  const count = (n: number) => dice.filter((d) => d === n).length;
  const win = (mult: number) => b.amount * (mult + 1);

  switch (b.type) {
    case 'small': return !isTriple && sum >= 4 && sum <= 10 ? win(1) : 0;
    case 'big': return !isTriple && sum >= 11 && sum <= 17 ? win(1) : 0;
    case 'odd': return !isTriple && sum % 2 === 1 ? win(1) : 0;
    case 'even': return !isTriple && sum % 2 === 0 ? win(1) : 0;
    case 'total': return sum === b.value ? win(TOTAL_PAYOUT[sum]) : 0;
    case 'single': {
      const c = count(b.value!);
      return c > 0 ? win(c) : 0;
    }
    case 'double': return count(b.value!) >= 2 ? win(10) : 0;
    case 'triple': return isTriple && dice[0] === b.value ? win(180) : 0;
    case 'anyTriple': return isTriple ? win(30) : 0;
  }
}

export function betLabel(b: Pick<SicBoBet, 'type' | 'value'>): string {
  switch (b.type) {
    case 'small': return '스몰';
    case 'big': return '빅';
    case 'odd': return '홀';
    case 'even': return '짝';
    case 'total': return `합 ${b.value}`;
    case 'single': return `${b.value} 단일`;
    case 'double': return `${b.value} 더블`;
    case 'triple': return `${b.value} 트리플`;
    case 'anyTriple': return '아무 트리플';
  }
}
