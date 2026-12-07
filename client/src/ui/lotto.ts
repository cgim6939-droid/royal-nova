// 🎟️ 행운 추첨 화면: 판매 중이면 순위표 아래에 카드(당첨금·남은 시간·사기 버튼),
// 뽑을 때는 가운데에서 이름이 돌다가 당첨자에서 멈추는 연출.

import { LOTTO, type LottoView } from '../../../shared/lotto.ts';
import type { ServerMsg } from '../../../shared/protocol.ts';
import type { Net } from '../net.ts';
import { sfx } from './sound.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export class LottoUi {
  private card = document.createElement('div');
  private v: LottoView = { phase: 'idle', left: 0, prize: 0, buyers: 0, tickets: 0, mine: 0 };
  private endsAt = 0;
  private lastSec = -1;
  private timers: number[] = [];

  constructor(private net: Net, private toast: (text: string, kind?: 'big' | 'bad') => void) {
    this.card.className = 'lotto-card hidden';
    this.card.innerHTML = '<div class="lt-head">🎟️ 행운 추첨 <span></span></div><div class="lt-prize"></div><div class="lt-info"></div><button class="small"></button>';
    this.card.querySelector('button')!.onclick = () => net.send({ t: 'lotto:buy' });
    (document.getElementById('board') ?? document.body).appendChild(this.card);
  }

  handle(msg: ServerMsg): boolean {
    if (msg.t === 'lotto') {
      const was = this.v.phase;
      if (msg.v.mine > this.v.mine) sfx.chip();
      this.v = msg.v;
      this.endsAt = performance.now() + msg.v.left;
      this.lastSec = -1;
      if (msg.v.phase === 'sell' && was !== 'sell') {
        sfx.tick();
        this.toast(`🎟️ 행운 추첨이 열렸어요! 1분 안에 순위표 아래에서 추첨권을 사세요 (한 장 ${LOTTO.price}칩)`, 'big');
      }
      this.paint();
      return true;
    }
    if (msg.t === 'lotto:draw') {
      this.reel(msg.names, msg.winner, msg.amount, msg.you, msg.ms);
      return true;
    }
    return false;
  }

  private paint() {
    const v = this.v;
    this.card.classList.toggle('hidden', v.phase === 'idle');
    if (v.phase === 'idle') return;
    const sec = Math.max(0, Math.ceil((this.endsAt - performance.now()) / 1000));
    this.lastSec = sec;
    const sell = v.phase === 'sell';
    this.card.querySelector('.lt-head span')!.textContent = sell ? `${sec}초` : '추첨 중…';
    this.card.querySelector('.lt-head span')!.className = sell && sec <= 10 ? 'hurry' : '';
    this.card.querySelector('.lt-prize')!.innerHTML = v.tickets ? `당첨금 <b>${v.prize.toLocaleString()}</b>칩` : `한 장 <b>${LOTTO.price}</b>칩 · 첫 장을 사 보세요`;
    const chance = v.tickets ? Math.round((v.mine / v.tickets) * 100) : 0;
    this.card.querySelector('.lt-info')!.textContent =
      `${v.buyers}명 · ${v.tickets}장${v.mine ? ` · 내 ${v.mine}장 (${chance}%)` : ''}${sell && v.buyers < 2 ? ' · 2명부터 보너스' : ''}`;
    const b = this.card.querySelector('button')!;
    b.classList.toggle('hidden', !sell);
    b.disabled = v.mine >= LOTTO.maxPer;
    b.innerHTML = v.mine >= LOTTO.maxPer ? `🎟️ ${LOTTO.maxPer}장 다 샀어요` : `🎟️ <span class="lt-long">한 장 사기 · </span>${LOTTO.price}칩`;
  }

  /** 가운데 연출: 이름을 빠르게 돌리다가 점점 느려져 당첨자에서 멈춘다 */
  private reel(names: string[], winner: string, amount: number, you: boolean, ms: number) {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    document.querySelector('.lotto-draw')?.remove();
    const el = document.createElement('div');
    el.className = 'lotto-draw';
    el.innerHTML = `<small>🎟️ 행운 추첨</small><b></b><span>당첨금 ${amount.toLocaleString()}칩</span>`;
    document.body.appendChild(el);
    const box = el.querySelector('b')!;
    const spin = ms - 900;
    let t = 0, i = Math.floor(Math.random() * names.length);
    // 간격을 점점 늘린다 (60ms → 360ms)
    while (t < spin) {
      const k = t / spin;
      const name = names[i++ % names.length];
      this.timers.push(window.setTimeout(() => {
        box.textContent = name;
        sfx.tick();
      }, t));
      t += 60 + 300 * k * k;
    }
    this.timers.push(window.setTimeout(() => {
      box.textContent = winner;
      el.classList.add('done');
      el.querySelector('span')!.innerHTML = you ? `🎉 축하해요! <em>+${amount.toLocaleString()}칩</em>` : `${esc(winner)}님 <em>+${amount.toLocaleString()}칩</em>`;
      sfx.win(you ? 3 : 1);
      if (you) this.toast(`🎟️ 행운 추첨 당첨! +${amount.toLocaleString()}칩`, 'big');
    }, spin));
    this.timers.push(window.setTimeout(() => el.classList.add('out'), ms + 2600));
    this.timers.push(window.setTimeout(() => el.remove(), ms + 3200));
    el.addEventListener('pointerdown', () => el.remove());
  }

  /** 매 프레임: 남은 초가 바뀌면 다시 그린다 */
  update() {
    if (this.v.phase === 'idle') return;
    const sec = Math.max(0, Math.ceil((this.endsAt - performance.now()) / 1000));
    if (sec !== this.lastSec) this.paint();
  }

  dispose() {
    for (const t of this.timers) clearTimeout(t);
    this.card.remove();
    document.querySelector('.lotto-draw')?.remove();
  }
}
