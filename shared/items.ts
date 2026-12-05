// 상점 아이템(꾸미기). 사면 인벤토리에 들어가고, 장착하면 다른 사람에게도 보인다.

import type { Slot } from './look';

export interface ItemDef {
  id: string;
  name: string;
  slot: Slot;
  price: number;
  emoji: string;
  desc: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
}

export const SLOT_LABEL: Record<Slot, string> = { hat: '모자', glasses: '안경', neck: '목걸이', watch: '시계', outfit: '옷' };
export const SLOTS: Slot[] = ['outfit', 'hat', 'glasses', 'neck', 'watch'];

export const ITEMS: ItemDef[] = [
  // 옷
  { id: 'hoodie', name: '오버핏 후드티', slot: 'outfit', price: 2_000, emoji: '🧥', desc: '편한데 멋있다', rarity: 'common' },
  { id: 'suit', name: '네이비 정장', slot: 'outfit', price: 15_000, emoji: '🤵', desc: '하이롤러의 기본', rarity: 'rare' },
  { id: 'tux', name: '블랙 턱시도', slot: 'outfit', price: 80_000, emoji: '🎩', desc: 'VIP 룸 출입용', rarity: 'epic' },
  { id: 'gold_suit', name: '골드 슈트', slot: 'outfit', price: 1_000_000, emoji: '✨', desc: '번쩍번쩍', rarity: 'legendary' },
  // 모자
  { id: 'cap', name: '볼캡', slot: 'hat', price: 800, emoji: '🧢', desc: '거꾸로 써도 멋있다', rarity: 'common' },
  { id: 'fedora', name: '페도라', slot: 'hat', price: 5_000, emoji: '👒', desc: '갱스터 감성', rarity: 'rare' },
  { id: 'crown', name: '황금 왕관', slot: 'hat', price: 250_000, emoji: '👑', desc: '이 카지노의 왕', rarity: 'legendary' },
  // 안경
  { id: 'shades', name: '선글라스', slot: 'glasses', price: 1_500, emoji: '🕶️', desc: '포커페이스 필수템', rarity: 'common' },
  { id: 'aviator', name: '골드 에비에이터', slot: 'glasses', price: 30_000, emoji: '😎', desc: '금테 보잉', rarity: 'epic' },
  // 목걸이
  { id: 'chain', name: '금목걸이', slot: 'neck', price: 20_000, emoji: '⛓️', desc: '굵을수록 좋다', rarity: 'rare' },
  { id: 'diamond', name: '다이아 목걸이', slot: 'neck', price: 400_000, emoji: '💎', desc: '빛이 난다', rarity: 'legendary' },
  // 시계
  { id: 'sport_watch', name: '스포츠 시계', slot: 'watch', price: 3_000, emoji: '⌚', desc: '방수 200m', rarity: 'common' },
  { id: 'gold_watch', name: '금시계', slot: 'watch', price: 60_000, emoji: '🕰️', desc: '시간도 돈이다', rarity: 'epic' },
];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<string, ItemDef>;

export const RARITY_COLOR: Record<ItemDef['rarity'], string> = {
  common: '#9aa3ad',
  rare: '#4c9be8',
  epic: '#a66be0',
  legendary: '#e8b84c',
};
