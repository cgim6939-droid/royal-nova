// 화질: 높음/보통/낮음 + 자동(프레임을 보고 알아서 바꿈). 고른 값은 브라우저에 저장된다.

export type QualityPref = 'auto' | 'high' | 'medium' | 'low';
/** 0 = 높음, 1 = 보통, 2 = 낮음 */
export type QualityLevel = 0 | 1 | 2;

export interface QualitySettings {
  pixelRatio: number;
  bloom: boolean;
  shadows: boolean;
  /** 그림자를 몇 프레임마다 다시 그릴지 */
  shadowEvery: number;
  /** 계단 현상 없애기 */
  fxaa: boolean;
}

export function settingsFor(level: QualityLevel, mobile: boolean): QualitySettings {
  const dpr = devicePixelRatio || 1;
  // 그림자는 내 주변만 그리고 2~3프레임에 한 번 (움직임 차이는 눈에 안 띈다). 높은 해상도 대신 FXAA 로 매끈하게
  if (level === 0) return { pixelRatio: Math.min(dpr, mobile ? 1.5 : 1.5), bloom: true, shadows: true, shadowEvery: 2, fxaa: true };
  if (level === 1) return { pixelRatio: Math.min(dpr, mobile ? 1.1 : 1.25), bloom: true, shadows: true, shadowEvery: 3, fxaa: true };
  return { pixelRatio: Math.min(dpr, 1) * 0.85, bloom: false, shadows: false, shadowEvery: 4, fxaa: false };
}

const KEY = 'casino.gfx';

export function loadPref(): QualityPref {
  const v = localStorage.getItem(KEY);
  return v === 'high' || v === 'medium' || v === 'low' ? v : 'auto';
}

export function savePref(p: QualityPref) {
  localStorage.setItem(KEY, p);
}

/**
 * 자동 화질: 3초씩 평균 FPS를 보고, 느리면 한 단계 낮추고 꽤 오래 넉넉하면 한 단계 올린다.
 * 올렸다가 다시 느려지면 그 단계는 더 시도하지 않는다 (왔다 갔다 방지).
 */
export class AutoQuality {
  private acc = 0;
  private frames = 0;
  private goodWindows = 0;
  private ceiling: QualityLevel = 0;
  private cooldown = 2;

  constructor(
    public level: QualityLevel,
    private apply: (l: QualityLevel) => void,
  ) {}

  /** 매 프레임 실제 경과 시간(초) */
  tick(dt: number) {
    // 탭이 숨겨졌다 돌아온 프레임 등은 무시
    if (!(dt > 0) || dt > 0.25) return;
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return;
    }
    this.acc += dt;
    this.frames++;
    if (this.acc < 3) return;
    const fps = this.frames / this.acc;
    this.acc = 0;
    this.frames = 0;
    if (fps < 42 && this.level < 2) {
      // 방금 올린 단계에서 느려졌다면 다시는 그 단계로 안 올린다
      if (this.goodWindows === -1) this.ceiling = (this.level + 1) as QualityLevel;
      this.set((this.level + 1) as QualityLevel);
      this.goodWindows = 0;
    } else if (fps > 56 && this.level > this.ceiling) {
      if (++this.goodWindows >= 4) {
        this.set((this.level - 1) as QualityLevel);
        this.goodWindows = -1; // 다음 창에서 느려지면 '올려서 느려짐'으로 본다
      }
    } else if (this.goodWindows === -1) {
      this.goodWindows = 0; // 올린 뒤에도 괜찮았음
    } else {
      this.goodWindows = 0;
    }
  }

  private set(l: QualityLevel) {
    this.level = l;
    this.cooldown = 2; // 바뀐 직후의 셰이더 컴파일 끊김은 재지 않는다
    this.apply(l);
  }
}
