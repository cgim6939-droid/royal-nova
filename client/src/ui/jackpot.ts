// 전체 서버 잭팟 화면: 게임 안 위쪽의 판돈 전광판(숫자가 굴러 올라간다)과, 누가 터뜨렸을 때 모두에게 뜨는 축하 화면.

import { profile } from './profile.ts';
import { sfx } from './sound.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** 게임 안 판돈 전광판 (도박장 방에서만) */
export class JackpotTicker {
  private el = document.createElement('div');
  private shown = 0;
  private raf = 0;
  private off: () => void;

  constructor() {
    this.el.className = 'jackpot-ticker';
    this.el.innerHTML = '<small>💎 PROGRESSIVE JACKPOT</small><b>0</b><i>슬롯을 돌리면 누구나 터뜨릴 수 있어요</i>';
    document.body.appendChild(this.el);
    this.shown = profile.jackpot;
    this.paint();
    this.off = profile.onJackpot(() => this.roll());
  }
  private paint() {
    this.el.querySelector('b')!.textContent = Math.floor(this.shown).toLocaleString();
  }
  /** 새 값까지 1초 동안 숫자를 굴린다 */
  private roll() {
    cancelAnimationFrame(this.raf);
    const from = this.shown, to = profile.jackpot, t0 = performance.now();
    if (to < from) this.el.classList.add('reset');
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 1000);
      this.shown = from + (to - from) * (1 - (1 - k) ** 3);
      this.paint();
      if (k < 1) this.raf = requestAnimationFrame(step);
      else this.el.classList.remove('reset');
    };
    this.raf = requestAnimationFrame(step);
  }
  dispose() {
    this.off();
    cancelAnimationFrame(this.raf);
    this.el.remove();
  }
}

/** 누가 잭팟을 터뜨렸을 때 (메뉴·게임 어디서나) */
export function showJackpotWin(name: string, amount: number, you: boolean) {
  const el = document.createElement('div');
  el.className = 'jackpot-win' + (you ? ' you' : '');
  el.innerHTML = `<div class="jw-burst"></div><small>💎 PROGRESSIVE JACKPOT 💎</small><b>${amount.toLocaleString()}</b><span>${you ? '축하해요! 전체 잭팟을 터뜨렸어요!' : `${esc(name)}님이 전체 잭팟을 터뜨렸어요!`}</span>`;
  el.addEventListener('pointerdown', () => el.remove());
  document.body.appendChild(el);
  sfx.win(you ? 3 : 2);
  setTimeout(() => el.classList.add('out'), you ? 6000 : 4200);
  setTimeout(() => el.remove(), you ? 6600 : 4800);
}
