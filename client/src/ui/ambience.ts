// 배경 소리: 파일 없이 합성한다. 홀 안은 사람들 웅성거림·칩 소리·멀리 슬롯 멜로디,
// 밖은 도시 웅웅거림·분수 물소리·가끔 경적, 서킷은 바람·관중. 차를 타면 엔진음(속도에 따라 높아짐)과 드리프트 타이어 소리.
// 위치에 따라 소리가 서서히 바뀐다. 음소거면 조용해진다.

import { FOUNTAINS, HALL, FACADE_DEPTH } from '../../../shared/world.ts';
import { audioBus, sfx } from './sound.ts';

type Place = 'hall' | 'plaza' | 'circuit';

export interface AmbienceInput {
  x: number;
  z: number;
  /** 차를 타고 있으면 속도 (m/s), 아니면 null */
  car: { speed: number; slip: number; boost: boolean } | null;
}

function noiseBuffer(a: AudioContext, seconds: number, kind: 'white' | 'brown'): AudioBuffer {
  const len = Math.floor(a.sampleRate * seconds);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === 'white') d[i] = w;
    else {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
  }
  return buf;
}

export class Ambience {
  private ready = false;
  private a!: AudioContext;
  private out!: GainNode;
  private layers = {} as Record<'crowd' | 'city' | 'fountain' | 'wind' | 'engine' | 'tire', GainNode>;
  private voices: { g: GainNode; f: BiquadFilterNode; next: number }[] = [];
  private engine: { o1: OscillatorNode; o2: OscillatorNode; lp: BiquadFilterNode } | null = null;
  private tireF: BiquadFilterNode | null = null;
  private eventIn = 3;
  private place: Place = 'plaza';

  constructor(private kind: 'casino' | 'circuit') {}

  private init(): boolean {
    const bus = audioBus();
    if (!bus) return false;
    const a = (this.a = bus.a);
    this.out = a.createGain();
    this.out.gain.value = 0;
    this.out.connect(bus.out);
    const brown = noiseBuffer(a, 4, 'brown');
    const white = noiseBuffer(a, 3, 'white');
    const loop = (buf: AudioBuffer) => {
      const s = a.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.loopStart = Math.random();
      s.start(0, Math.random() * buf.duration);
      return s;
    };
    const layer = (name: keyof Ambience['layers']) => {
      const g = a.createGain();
      g.gain.value = 0;
      g.connect(this.out);
      this.layers[name] = g;
      return g;
    };

    // 웅성거림: 여러 '목소리'(대역 잡음)의 크기를 말소리처럼 빠르게 오르내리게 한다
    const crowd = layer('crowd');
    for (let i = 0; i < 6; i++) {
      const f = a.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 380 + Math.random() * 900;
      f.Q.value = 2.5;
      const g = a.createGain();
      g.gain.value = 0;
      loop(white).connect(f).connect(g).connect(crowd);
      this.voices.push({ g, f, next: 0 });
    }
    // 홀 안의 낮은 울림
    const room = a.createBiquadFilter();
    room.type = 'lowpass';
    room.frequency.value = 220;
    const roomG = a.createGain();
    roomG.gain.value = 0.35;
    loop(brown).connect(room).connect(roomG).connect(crowd);

    // 도시: 아주 낮은 웅웅거림
    const city = layer('city');
    const cityF = a.createBiquadFilter();
    cityF.type = 'lowpass';
    cityF.frequency.value = 140;
    loop(brown).connect(cityF).connect(city);

    // 분수: 높은 쏴아 소리
    const fountain = layer('fountain');
    const fF = a.createBiquadFilter();
    fF.type = 'highpass';
    fF.frequency.value = 1800;
    loop(white).connect(fF).connect(fountain);

    // 바람 (서킷): 천천히 흔들리는 대역 잡음
    const wind = layer('wind');
    const wF = a.createBiquadFilter();
    wF.type = 'bandpass';
    wF.frequency.value = 500;
    wF.Q.value = 0.6;
    loop(brown).connect(wF).connect(wind);

    // 엔진: 톱니파 두 개(살짝 어긋나게) → 저역 통과. 속도에 따라 음높이·밝기가 오른다
    const engine = layer('engine');
    const o1 = a.createOscillator();
    o1.type = 'sawtooth';
    const o2 = a.createOscillator();
    o2.type = 'square';
    const lp = a.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    lp.Q.value = 3;
    const og2 = a.createGain();
    og2.gain.value = 0.5;
    o1.connect(lp);
    o2.connect(og2).connect(lp);
    lp.connect(engine);
    o1.start();
    o2.start();
    this.engine = { o1, o2, lp };

    // 타이어 끽 소리 (드리프트)
    const tire = layer('tire');
    const tF = a.createBiquadFilter();
    tF.type = 'bandpass';
    tF.frequency.value = 2400;
    tF.Q.value = 6;
    loop(white).connect(tF).connect(tire);
    this.tireF = tF;

    this.ready = true;
    return true;
  }

  update(dt: number, s: AmbienceInput) {
    if (!this.ready && !this.init()) return;
    const t = this.a.currentTime;
    const set = (g: GainNode, v: number, k = 0.4) => g.gain.setTargetAtTime(v, t, k);
    set(this.out, sfx.muted ? 0 : 1, 0.3);
    if (sfx.muted) return;

    const facade = HALL.maxZ + FACADE_DEPTH;
    this.place = this.kind === 'circuit' ? 'circuit' : s.z < facade ? 'hall' : 'plaza';
    // 정문 가까이에서는 안팎 소리가 섞인다
    const doorMix = this.kind === 'circuit' ? 0 : Math.max(0, Math.min(1, (facade + 4 - s.z) / 8));
    const indoor = this.place === 'hall' ? 1 : doorMix * 0.6;
    set(this.layers.crowd, (this.place === 'circuit' ? 0.25 : 0.55 * indoor));
    set(this.layers.city, this.place === 'hall' ? 0.05 : 0.35);
    const fd = Math.min(...FOUNTAINS.map(([fx, fz]) => Math.hypot(fx - s.x, fz - s.z)));
    set(this.layers.fountain, this.place === 'plaza' ? Math.max(0, 0.22 * (1 - fd / 14)) : 0);
    set(this.layers.wind, this.place === 'circuit' ? 0.3 : this.place === 'plaza' ? 0.06 : 0);

    // 목소리마다 크기·음색을 0.1~0.3초마다 바꾼다 (말하는 것처럼)
    for (const v of this.voices) {
      if (t < v.next) continue;
      v.next = t + 0.09 + Math.random() * 0.22;
      const talk = Math.random() < 0.6;
      v.g.gain.setTargetAtTime(talk ? 0.06 + Math.random() * 0.1 : 0, t, 0.05);
      v.f.frequency.setTargetAtTime(350 + Math.random() * 1000, t, 0.1);
    }

    // 엔진·타이어
    if (this.engine && this.tireF) {
      const car = s.car;
      const sp = car ? Math.abs(car.speed) : 0;
      // 기어 느낌: 속도 구간마다 회전수가 올라갔다 떨어진다
      const gear = Math.min(4, Math.floor(sp / 9));
      const rpm = 0.25 + ((sp - gear * 9) / 9) * 0.6 + gear * 0.08;
      const f = 38 + rpm * 120 + (car?.boost ? 25 : 0);
      this.engine.o1.frequency.setTargetAtTime(f, t, 0.06);
      this.engine.o2.frequency.setTargetAtTime(f * 0.5 + 1.3, t, 0.06);
      this.engine.lp.frequency.setTargetAtTime(260 + rpm * 900 + (car?.boost ? 600 : 0), t, 0.08);
      set(this.layers.engine, car ? 0.07 + Math.min(0.08, sp * 0.003) : 0, car ? 0.15 : 0.3);
      set(this.layers.tire, car && car.slip > 0.15 && sp > 6 ? Math.min(0.12, car.slip * 0.25) : 0, 0.06);
      this.tireF.frequency.setTargetAtTime(2000 + sp * 30, t, 0.1);
    }

    // 가끔 나는 소리
    this.eventIn -= dt;
    if (this.eventIn <= 0) {
      this.eventIn = 0.8 + Math.random() * 2.5;
      if (this.place === 'hall') {
        const r = Math.random();
        if (r < 0.55) sfx.clink(0.02 + Math.random() * 0.02);
        else if (r < 0.75) {
          // 슬롯 줄 가까이면 더 크게
          const near = Math.max(0, 1 - Math.hypot(s.x + 15, s.z - 10) / 25);
          sfx.slotChime(0.008 + near * 0.025);
        }
      } else if (this.place === 'plaza' && Math.random() < 0.12) sfx.horn(0.012);
    }
  }
}
