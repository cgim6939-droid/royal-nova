// 효과음: 파일 없이 WebAudio로 합성. 첫 사용자 입력 뒤에 오디오가 켜진다(브라우저 정책).

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = localStorage.getItem('casino.muted') === '1';

function audio(): AudioContext | null {
  if (muted) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** 배경음·엔진음처럼 계속 나는 소리용: 오디오가 켜져 있으면 컨텍스트와 마스터 출력 */
export function audioBus(): { a: AudioContext; out: GainNode } | null {
  const a = audio();
  return a && master ? { a, out: master } : null;
}

function noiseBurst(duration: number, freq: number, q: number, gain: number, when = 0) {
  const a = audio();
  if (!a || !master) return;
  const len = Math.floor(a.sampleRate * duration);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = a.createBufferSource();
  src.buffer = buf;
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(master);
  src.start(a.currentTime + when);
}

function tone(freq: number, duration: number, gain: number, when = 0, type: OscillatorType = 'sine') {
  const a = audio();
  if (!a || !master) return;
  const o = a.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = a.createGain();
  const t = a.currentTime + when;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + duration + 0.05);
}

export const sfx = {
  /** 주사위가 바닥/벽에 부딪힘 */
  dice(strength: number) {
    noiseBurst(0.05, 2600 + Math.random() * 1500, 3, 0.25 + strength * 0.6);
  },
  /** 손 안에서 주사위 흔들기 */
  shake() {
    for (let i = 0; i < 5; i++) noiseBurst(0.04, 3000 + Math.random() * 1200, 4, 0.12, i * 0.045);
  },
  chip() {
    noiseBurst(0.035, 5200, 6, 0.35);
    noiseBurst(0.03, 4200, 6, 0.2, 0.03);
  },
  tick() {
    tone(1200, 0.05, 0.08, 0, 'triangle');
  },
  win(multiple: number) {
    const notes = multiple >= 10 ? [523, 659, 784, 1047, 1319] : [523, 659, 784, 1047];
    notes.forEach((f, i) => tone(f, 0.25, 0.14, i * 0.08, 'triangle'));
    for (let i = 0; i < Math.min(12, 3 + multiple); i++) noiseBurst(0.035, 5000, 6, 0.2, 0.3 + i * 0.05);
  },
  lose() {
    tone(330, 0.25, 0.1, 0, 'sine');
    tone(247, 0.35, 0.1, 0.15, 'sine');
  },
  /** 카드 한 장 내려놓기 */
  card() {
    noiseBurst(0.06, 1800, 1.2, 0.3);
  },
  /** 버튼 눌림 */
  pop() {
    tone(880, 0.06, 0.08, 0, 'sine');
  },
  /** 폭발 (지뢰·크래시) */
  boom() {
    noiseBurst(0.5, 160, 0.7, 0.9);
    tone(70, 0.5, 0.25, 0, 'sine');
  },
  /** 회전 소리 (룰렛·슬롯) */
  spin(seconds: number) {
    const n = Math.floor(seconds * 9);
    for (let i = 0; i < n; i++) noiseBurst(0.02, 3800, 8, 0.1 * (1 - i / n), i * (0.08 + (i / n) * 0.12));
  },
  /** 사업 수익 (동전 짤랑) */
  coin() {
    tone(1568, 0.09, 0.07, 0, 'square');
    tone(2093, 0.18, 0.06, 0.07, 'square');
  },
  message() {
    tone(880, 0.08, 0.05, 0, 'sine');
  },
  /** 발소리: 안(카펫)은 둔하게, 밖(돌바닥)은 또렷하게 */
  step(indoor: boolean) {
    noiseBurst(0.06, indoor ? 260 + Math.random() * 80 : 1300 + Math.random() * 500, indoor ? 1.2 : 2.2, indoor ? 0.16 : 0.1);
  },
  /** 멀리서 칩 쌓는 소리 */
  clink(gain = 0.04) {
    const f = 3800 + Math.random() * 1600;
    tone(f, 0.05, gain, 0, 'triangle');
    tone(f * 1.33, 0.04, gain * 0.7, 0.045, 'triangle');
  },
  /** 멀리 슬롯머신 당첨 멜로디 */
  slotChime(gain = 0.03) {
    const base = [523, 659, 784, 1047];
    base.forEach((f, i) => tone(f, 0.12, gain, i * 0.07, 'square'));
  },
  /** 멀리서 들리는 경적 */
  horn(gain = 0.025) {
    tone(392, 0.32, gain, 0, 'sawtooth');
    tone(494, 0.32, gain * 0.8, 0, 'sawtooth');
  },
  get muted() {
    return muted;
  },
  setMuted(m: boolean) {
    muted = m;
    localStorage.setItem('casino.muted', m ? '1' : '0');
  },
};
