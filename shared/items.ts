// 상점 아이템(꾸미기·자랑템). 사면 인벤토리에 들어가고, 장착하면 다른 사람에게도 보인다.
// 자랑템(trophy)은 몸에 걸치지 않고 이름표 옆에 아이콘으로 뜬다.

import type { Slot } from './look';

export interface ItemDef {
  id: string;
  name: string;
  slot: Slot;
  price: number;
  emoji: string;
  desc: string;
  rarity: 'common' | 'rare' | 'epic' | 'legendary';
  /** 상점에서 팔지 않는 보상 전용 아이템 */
  hidden?: boolean;
}

export const SLOT_LABEL: Record<Slot, string> = {
  outfit: '옷', hat: '모자', glasses: '안경', neck: '목걸이', watch: '시계', back: '등', trophy: '자랑템', car: '차',
};
export const SLOTS: Slot[] = ['outfit', 'hat', 'glasses', 'neck', 'watch', 'back', 'trophy', 'car'];

const c = 'common' as const, r = 'rare' as const, e = 'epic' as const, l = 'legendary' as const;

export const ITEMS: ItemDef[] = [
  // 옷
  { id: 'hoodie', name: '오버핏 후드티', slot: 'outfit', price: 2_000, emoji: '🧥', desc: '편한데 멋있다', rarity: c },
  { id: 'denim', name: '워싱 데님 재킷', slot: 'outfit', price: 6_000, emoji: '👖', desc: '흰 티에 데님은 진리', rarity: c },
  { id: 'track', name: '트랙 수트', slot: 'outfit', price: 9_000, emoji: '🏃', desc: '양옆 세 줄 라인', rarity: c },
  { id: 'suit', name: '네이비 정장', slot: 'outfit', price: 15_000, emoji: '🤵', desc: '하이롤러의 기본', rarity: r },
  { id: 'varsity', name: '바시티 재킷', slot: 'outfit', price: 18_000, emoji: '🧢', desc: '가죽 소매, 와펜 하나', rarity: r },
  { id: 'leather', name: '라이더 가죽 재킷', slot: 'outfit', price: 28_000, emoji: '🏍️', desc: '은색 지퍼가 포인트', rarity: r },
  { id: 'trench', name: '카멜 트렌치코트', slot: 'outfit', price: 60_000, emoji: '🕵️', desc: '비 오는 날의 승부사', rarity: e },
  { id: 'tux', name: '블랙 턱시도', slot: 'outfit', price: 80_000, emoji: '🎩', desc: 'VIP 룸 출입용', rarity: e },
  { id: 'white_suit', name: '아이보리 슈트', slot: 'outfit', price: 150_000, emoji: '🤍', desc: '여름 밤 요트 파티', rarity: e },
  { id: 'velvet', name: '버건디 벨벳 재킷', slot: 'outfit', price: 300_000, emoji: '🍷', desc: '조명 아래서 은은하게', rarity: e },
  { id: 'gold_suit', name: '골드 슈트', slot: 'outfit', price: 1_000_000, emoji: '✨', desc: '번쩍번쩍', rarity: l },
  // 모자
  { id: 'bandana', name: '페이즐리 반다나', slot: 'hat', price: 400, emoji: '🎀', desc: '머리에 질끈', rarity: c },
  { id: 'beanie', name: '니트 비니', slot: 'hat', price: 600, emoji: '🧶', desc: '접어 올린 골지', rarity: c },
  { id: 'cap', name: '볼캡', slot: 'hat', price: 800, emoji: '🧢', desc: '거꾸로 써도 멋있다', rarity: c },
  { id: 'bucket', name: '버킷햇', slot: 'hat', price: 1_200, emoji: '🪣', desc: '힙한 페스티벌 감성', rarity: c },
  { id: 'beret', name: '울 베레모', slot: 'hat', price: 3_500, emoji: '🎨', desc: '살짝 비스듬히', rarity: r },
  { id: 'fedora', name: '페도라', slot: 'hat', price: 5_000, emoji: '🕴️', desc: '갱스터 감성', rarity: r },
  { id: 'headphones', name: '스튜디오 헤드폰', slot: 'hat', price: 12_000, emoji: '🎧', desc: '딜러 말은 안 들림', rarity: r },
  { id: 'panama', name: '파나마햇', slot: 'hat', price: 20_000, emoji: '👒', desc: '리조트 카지노 단골', rarity: e },
  { id: 'top_hat', name: '실크 톱햇', slot: 'hat', price: 60_000, emoji: '🎩', desc: '19세기 신사', rarity: e },
  { id: 'crown', name: '황금 왕관', slot: 'hat', price: 250_000, emoji: '👑', desc: '이 카지노의 왕', rarity: l },
  // 안경
  { id: 'clear', name: '투명 뿔테', slot: 'glasses', price: 900, emoji: '👓', desc: '지적인 척', rarity: c },
  { id: 'shades', name: '선글라스', slot: 'glasses', price: 1_500, emoji: '🕶️', desc: '포커페이스 필수템', rarity: c },
  { id: 'round', name: '금테 동그리', slot: 'glasses', price: 3_000, emoji: '🤓', desc: '빈티지 라운드', rarity: r },
  { id: 'visor', name: '사이버 바이저', slot: 'glasses', price: 15_000, emoji: '🥽', desc: '한 줄로 빛나는 렌즈', rarity: e },
  { id: 'aviator', name: '골드 에비에이터', slot: 'glasses', price: 30_000, emoji: '😎', desc: '금테 보잉', rarity: e },
  { id: 'monocle', name: '금 외알 안경', slot: 'glasses', price: 90_000, emoji: '🧐', desc: '체인까지 달린 정통', rarity: e },
  // 목걸이
  { id: 'dogtag', name: '군번줄', slot: 'neck', price: 1_000, emoji: '🏷️', desc: '은빛 태그 두 장', rarity: c },
  { id: 'scarf', name: '캐시미어 머플러', slot: 'neck', price: 4_000, emoji: '🧣', desc: '목에 한 번 감기', rarity: r },
  { id: 'chain', name: '금목걸이', slot: 'neck', price: 20_000, emoji: '⛓️', desc: '굵을수록 좋다', rarity: r },
  { id: 'pearl', name: '진주 목걸이', slot: 'neck', price: 50_000, emoji: '🦪', desc: '알이 고르다', rarity: e },
  { id: 'cuban', name: '쿠반 체인', slot: 'neck', price: 180_000, emoji: '🔗', desc: '두껍고 무겁다', rarity: e },
  { id: 'diamond', name: '다이아 목걸이', slot: 'neck', price: 400_000, emoji: '💎', desc: '빛이 난다', rarity: l },
  // 시계
  { id: 'sport_watch', name: '스포츠 시계', slot: 'watch', price: 3_000, emoji: '⌚', desc: '방수 200m', rarity: c },
  { id: 'smart_watch', name: '스마트워치', slot: 'watch', price: 9_000, emoji: '📟', desc: '심박수 체크 중', rarity: r },
  { id: 'silver_watch', name: '스틸 다이버', slot: 'watch', price: 30_000, emoji: '🌊', desc: '회전 베젤', rarity: r },
  { id: 'gold_watch', name: '금시계', slot: 'watch', price: 60_000, emoji: '🕰️', desc: '시간도 돈이다', rarity: e },
  { id: 'diamond_watch', name: '다이아 베젤 시계', slot: 'watch', price: 800_000, emoji: '💠', desc: '손목이 무겁다', rarity: l },
  // 등
  { id: 'backpack', name: '가죽 백팩', slot: 'back', price: 5_000, emoji: '🎒', desc: '칩 넣기 좋은 크기', rarity: c },
  { id: 'guitar', name: '어쿠스틱 기타', slot: 'back', price: 35_000, emoji: '🎸', desc: '이긴 날엔 한 곡', rarity: r },
  { id: 'cape', name: '벨벳 망토', slot: 'back', price: 200_000, emoji: '🦸', desc: '안감은 금색', rarity: e },
  { id: 'wings', name: '천사의 날개', slot: 'back', price: 3_000_000, emoji: '🪽', desc: '모두가 쳐다본다', rarity: l },
  // 자랑템: 장착하면 이름표 옆에 뜬다
  { id: 'rose', name: '장미 한 송이', slot: 'trophy', price: 500, emoji: '🌹', desc: '이름표 옆에 꽂아요', rarity: c },
  { id: 'lucky_cat', name: '복고양이', slot: 'trophy', price: 2_000, emoji: '🐱', desc: '손을 흔들면 칩이 온다', rarity: c },
  { id: 'gold_dice', name: '황금 주사위', slot: 'trophy', price: 8_000, emoji: '🎲', desc: '늘 6만 나올 것 같다', rarity: r },
  { id: 'champagne', name: '빈티지 샴페인', slot: 'trophy', price: 15_000, emoji: '🍾', desc: '큰 판 이기면 터뜨리기', rarity: r },
  { id: 'sportscar', name: '슈퍼카 미니어처', slot: 'trophy', price: 120_000, emoji: '🏎️', desc: '책상 위의 이탈리아 · 진짜 차는 차 칸에서', rarity: e },
  { id: 'yacht', name: '모나코 요트', slot: 'trophy', price: 2_000_000, emoji: '🛥️', desc: '선상 카지노 가능', rarity: e },
  { id: 'jet', name: '전용기', slot: 'trophy', price: 8_000_000, emoji: '🛩️', desc: '라스베이거스 당일치기', rarity: l },
  { id: 'penthouse', name: '펜트하우스', slot: 'trophy', price: 12_000_000, emoji: '🏙️', desc: '야경이 다 내 것', rarity: l },
  { id: 'island', name: '개인 섬', slot: 'trophy', price: 30_000_000, emoji: '🏝️', desc: '지도에 내 이름', rarity: l },
  { id: 'collector', name: '수집왕 배지', slot: 'trophy', price: 0, emoji: '📜', desc: '랜덤 박스 도감을 다 채웠다', rarity: l, hidden: true },
  { id: 'season_champ', name: '시즌 챔피언 메달', slot: 'trophy', price: 0, emoji: '🥇', desc: '주간 시즌 1위', rarity: l, hidden: true },
  // 차 (장착하면 노바 서킷 방에서 탄다. 성능은 shared/cars.ts)
  { id: 'car_sedan', name: '블랙 오프로더', slot: 'car', price: 15_000, emoji: '🚙', desc: '최고 61km/h · 각진 정통 SUV, 스페어타이어', rarity: c },
  { id: 'car_suv', name: '사이버 픽업', slot: 'car', price: 45_000, emoji: '🛻', desc: '최고 70km/h · 스테인리스 쐐기 픽업, 전기 토크', rarity: c },
  { id: 'car_sport', name: '웨지 클래식', slot: 'car', price: 150_000, emoji: '🏎️', desc: '최고 86km/h · 80년대 쐐기 모양 스포츠카', rarity: r },
  { id: 'car_gt', name: 'GT 쿠페', slot: 'car', price: 320_000, emoji: '🏎️', desc: '최고 95km/h · 사륜구동 그랜드 투어러', rarity: r },
  { id: 'car_rs', name: '레전드 V8', slot: 'car', price: 500_000, emoji: '🏁', desc: '최고 101km/h · 큰 리어 윙의 전설', rarity: e },
  { id: 'car_super', name: 'V10 슈퍼카', slot: 'car', price: 800_000, emoji: '🚘', desc: '최고 108km/h · 날카로운 미드십 V10', rarity: e },
  { id: 'car_hyper', name: '콘셉트 하이퍼카', slot: 'car', price: 5_000_000, emoji: '🛸', desc: '최고 133km/h · 미래에서 온 콘셉트카', rarity: l },
  { id: 'nova_trophy', name: '로열 노바 트로피', slot: 'trophy', price: 100_000_000, emoji: '🏆', desc: '진짜 끝판왕만', rarity: l },
];

export const ITEM_BY_ID = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<string, ItemDef>;

export const RARITY_COLOR: Record<ItemDef['rarity'], string> = {
  common: '#9aa3ad',
  rare: '#4c9be8',
  epic: '#a66be0',
  legendary: '#e8b84c',
};
