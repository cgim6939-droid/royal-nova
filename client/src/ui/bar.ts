// 🍸 로열 바 주문 창: 음료 목록, 내 한 잔 / 모두에게 한 잔씩 쏘기. 콤프(무료 음료) 안내.

import { BAR_RULES, DRINKS, drinkOf, eulReul } from '../../../shared/drinks.ts';
import type { ServerMsg } from '../../../shared/protocol.ts';
import type { Net } from '../net.ts';
import { sfx } from './sound.ts';

const GREET = ['어서 오세요! 무엇으로 드릴까요? 🍸', '오늘 운이 좋아 보이시네요. 한 잔 하실래요?', '큰 판 전에 한 잔 어떠세요? 🥃', '축하할 일 있으면 샴페인이죠 🥂'];

export class BarMenu {
  private el = document.createElement('div');

  constructor(
    private net: Net,
    private online: () => number,
    private toast: (text: string, kind?: 'big' | 'bad') => void,
    /** 주문 직전에 내 위치를 서버에 보낸다 (방금 도착했으면 서버가 아직 모를 수 있다) */
    private flushPos: () => void = () => {},
  ) {
    this.el.className = 'screen bar-menu hidden';
    this.el.addEventListener('pointerdown', (e) => e.target === this.el && this.close());
    addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.isOpen) this.close();
    });
    document.body.appendChild(this.el);
  }

  get isOpen() {
    return !this.el.classList.contains('hidden');
  }

  open() {
    const n = this.online();
    const rows = DRINKS.map(
      (d) => `<li><span class="bm-icon">${d.icon}</span><div class="bm-name"><b>${d.name}</b><small>${d.desc}</small></div>
        <div class="bm-btns"><button class="small" data-id="${d.id}">${d.price.toLocaleString()}칩</button>${
          n > 1 ? `<button class="small ghost" data-id="${d.id}" data-round="1" title="방 사람 ${n}명 모두에게">🎉 ${n}명 ${(d.price * n).toLocaleString()}</button>` : ''
        }</div></li>`,
    ).join('');
    this.el.innerHTML = `<div class="card modal"><h3>🍸 로열 바</h3><p class="sub">바텐더: ${GREET[Math.floor(Math.random() * GREET.length)]}</p>
      <ul class="bm-list">${rows}</ul>
      <p class="bm-hint">🎫 콤프: 최근 10분 동안 테이블에서 ${BAR_RULES.compWager}칩 이상 걸었으면 ${BAR_RULES.compMax}칩 이하 한 잔은 무료예요 (10분에 한 번). 음료는 3분 동안 들고 다녀요.</p>
      <div class="row"><button class="ghost" data-close>닫기</button></div></div>`;
    this.el.querySelectorAll<HTMLButtonElement>('button[data-id]').forEach((b) => {
      b.onclick = () => {
        this.flushPos();
        this.net.send({ t: 'drink:order', drink: b.dataset.id!, round: !!b.dataset.round });
      };
    });
    (this.el.querySelector('[data-close]') as HTMLButtonElement).onclick = () => this.close();
    this.el.classList.remove('hidden');
  }

  close() {
    this.el.classList.add('hidden');
  }

  /** 내 주문 결과 */
  handle(msg: ServerMsg): boolean {
    if (msg.t !== 'drink:ok') return false;
    const d = drinkOf(msg.drink);
    if (!d) return true;
    sfx.clink(0.07);
    if (msg.comp) this.toast(`🎫 콤프예요! 바텐더가 ${eulReul(d.name)} 서비스로 드렸어요 ${d.icon}`, 'big');
    else if (msg.round) this.toast(`🎉 ${msg.round}명에게 ${eulReul(d.name)} 한 잔씩 쐈어요 (-${msg.paid.toLocaleString()}칩)`, 'big');
    else this.toast(`${d.icon} ${d.name} 한 잔 (-${msg.paid.toLocaleString()}칩) · 3분 동안 들고 다녀요`);
    this.close();
    return true;
  }
}
