// 🍸 바: 실내 왼쪽 바에서 음료를 주문하면 몇 분 동안 손에 들고 다닌다 (가끔 한 모금).
// 방 사람 모두에게 한 잔씩 쏠 수도 있다. 진짜 카지노처럼, 최근에 테이블에서 칩을 건 사람은
// 콤프(무료 음료)를 받는다. 음료는 꾸밈용이라 게임에 영향은 없다.

import { BAR } from './world.ts';

export interface Drink { id: string; name: string; icon: string; price: number; desc: string }

export const DRINKS: Drink[] = [
  { id: 'beer', name: '생맥주', icon: '🍺', price: 40, desc: '시원한 한 잔' },
  { id: 'highball', name: '하이볼', icon: '🥃', price: 80, desc: '위스키와 탄산수, 얼음 가득' },
  { id: 'mojito', name: '모히토', icon: '🍹', price: 120, desc: '라임과 민트' },
  { id: 'martini', name: '마티니', icon: '🍸', price: 200, desc: '올리브 하나, 젓지 말고 흔들어서' },
  { id: 'champagne', name: '샴페인', icon: '🥂', price: 500, desc: '축하할 일이 있을 때' },
];

/** 받침에 맞는 목적격 조사: 생맥주를, 샴페인을 */
export function eulReul(word: string): string {
  const c = word.charCodeAt(word.length - 1);
  const batchim = c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
  return word + (batchim ? '을' : '를');
}

export const drinkOf = (id: string | undefined) => DRINKS.find((d) => d.id === id);

export const BAR_RULES = {
  /** 손에 들고 있는 시간 */
  holdMs: 180_000,
  /** 주문 사이 최소 간격 */
  cooldownMs: 3_000,
  /** 콤프: 최근 windowMs 동안 테이블에서 이만큼 걸었으면 한 잔 무료 (compEveryMs 에 한 번) */
  compWager: 300,
  windowMs: 10 * 60_000,
  compEveryMs: 10 * 60_000,
  /** 콤프로 받을 수 있는 가장 비싼 음료 */
  compMax: 200,
} as const;

/** 바 카운터 앞면까지 거리 (m) */
export const barDistance = (x: number) => Math.max(0, x - (BAR.x + BAR.w / 2));

/** 바 앞 (주문할 수 있는 자리): 바 카운터 앞 3.5m, 카운터 길이 + 양쪽 1m */
export function nearBar(x: number, z: number): boolean {
  return x > BAR.x && x < BAR.x + BAR.w / 2 + 3.5 && Math.abs(z - BAR.z) < BAR.d / 2 + 1;
}
