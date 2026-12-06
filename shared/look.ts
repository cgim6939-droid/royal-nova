// 캐릭터 외형(꾸미기)과 장착 아이템. 서버가 검증하고, 클라이언트가 피규어로 그린다.

export type Slot = 'hat' | 'glasses' | 'neck' | 'watch' | 'outfit' | 'back' | 'trophy' | 'car';

export interface Appearance {
  body: 'm' | 'f';
  skin: number; // SKIN_TONES 인덱스
  hair: HairStyle;
  hairColor: number; // HAIR_COLORS 인덱스
  top: number; // CLOTH_COLORS 인덱스 (캐주얼 옷 색)
  bottom: number; // CLOTH_COLORS 인덱스
}

export type HairStyle = 'short' | 'slick' | 'buzz' | 'long' | 'ponytail' | 'curly';
export const HAIR_STYLES: { id: HairStyle; name: string }[] = [
  { id: 'short', name: '숏컷' },
  { id: 'slick', name: '올백' },
  { id: 'buzz', name: '버즈컷' },
  { id: 'long', name: '긴 머리' },
  { id: 'ponytail', name: '포니테일' },
  { id: 'curly', name: '곱슬' },
];

export const SKIN_TONES = ['#f6d7c3', '#eec1a0', '#d9a37c', '#b97f57', '#8d5a3b', '#5e3a26'];
export const HAIR_COLORS = ['#1b1b1d', '#3b2a20', '#6b4426', '#b07a3c', '#e3c27a', '#c0c4cc', '#a8323a', '#3f63b8'];
export const CLOTH_COLORS = ['#f4f1ea', '#1d1d22', '#2c3e66', '#7a1f2b', '#2f6b4f', '#c98b2e', '#6b4c9a', '#d65a7a', '#8a8f98', '#3a7fbf'];

export type Equipped = Partial<Record<Slot, string>>;

export interface Look {
  appearance: Appearance;
  equipped: Equipped;
  /** 차 id → CAR_PAINTS 번호 (shared/cars.ts) */
  paint?: Record<string, number>;
}

export const DEFAULT_APPEARANCE: Appearance = { body: 'm', skin: 1, hair: 'short', hairColor: 0, top: 0, bottom: 2 };

export function randomAppearance(): Appearance {
  const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
  const body = Math.random() < 0.5 ? 'm' : 'f';
  return {
    body,
    skin: Math.floor(Math.random() * SKIN_TONES.length),
    hair: body === 'f' ? pick(['long', 'ponytail', 'short', 'curly'] as const) : pick(['short', 'slick', 'buzz', 'curly'] as const),
    hairColor: Math.floor(Math.random() * 5),
    top: Math.floor(Math.random() * CLOTH_COLORS.length),
    bottom: Math.floor(Math.random() * CLOTH_COLORS.length),
  };
}

/** 클라이언트가 보낸 값을 안전한 외형으로 */
export function sanitizeAppearance(a: unknown): Appearance | null {
  if (typeof a !== 'object' || a === null) return null;
  const o = a as Record<string, unknown>;
  const int = (v: unknown, n: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < n ? (v as number) : null);
  const body = o.body === 'm' || o.body === 'f' ? o.body : null;
  const hair = HAIR_STYLES.some((h) => h.id === o.hair) ? (o.hair as HairStyle) : null;
  const skin = int(o.skin, SKIN_TONES.length);
  const hairColor = int(o.hairColor, HAIR_COLORS.length);
  const top = int(o.top, CLOTH_COLORS.length);
  const bottom = int(o.bottom, CLOTH_COLORS.length);
  if (!body || !hair || skin === null || hairColor === null || top === null || bottom === null) return null;
  return { body, skin, hair, hairColor, top, bottom };
}
