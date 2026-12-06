// 칩 내기 대결 화면: 신청 창, 받은 신청(수락/거절, 20초), 결과 연출(1~100 숫자가 굴러가다 멈춤).

import type { Net } from '../net.ts';
import type { ServerMsg } from '../../../shared/protocol.ts';
import { DUEL_FEE, DUEL_MIN, duelPot } from '../../../shared/extras.ts';
import { myBetCap } from '../games/kit.ts';
import { profile } from './profile.ts';
import { sfx } from './sound.ts';

const fmt = (n: number) => n.toLocaleString();
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

type Toast = (text: string, kind?: 'big' | 'bad') => void;

export class DuelUi {
  private modal: HTMLElement | null = null;
  private inviteId: string | null = null;

  constructor(private net: Net, private meId: string, private toast: Toast) {}

  private close() {
    this.modal?.remove();
    this.modal = null;
    this.inviteId = null;
  }

  private open(html: string) {
    this.close();
    const el = document.createElement('div');
    el.className = 'screen';
    el.innerHTML = `<div class="card duel-card">${html}</div>`;
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('keydown', (e) => e.stopPropagation());
    document.body.appendChild(el);
    this.modal = el;
    return el;
  }

  /** 순위표의 ⚔️ 버튼 */
  ask(p: { id: string; nickname: string }) {
    const cap = myBetCap();
    const def = Math.min(100, cap, profile.account?.chips ?? 100);
    const el = this.open(`
      <h3>⚔️ ${esc(p.nickname)}님에게 대결 신청</h3>
      <p class="hint">둘이 같은 칩을 걸고 1~100 숫자를 굴려요. 높은 쪽이 판돈을 가져가요 (수수료 ${DUEL_FEE * 100}%).</p>
      <input type="number" min="${DUEL_MIN}" max="${cap}" step="10" value="${def}" />
      <p class="hint duel-pot"></p>
      <div class="row"><button class="ghost" data-x>취소</button><button class="primary" data-go>신청하기</button></div>`);
    const input = el.querySelector('input')!;
    const pot = el.querySelector<HTMLElement>('.duel-pot')!;
    const paint = () => {
      const v = Math.floor(Number(input.value)) || 0;
      pot.textContent = `이기면 +${fmt(duelPot(v))}칩 · 한도 ${fmt(cap)}칩`;
    };
    input.oninput = paint;
    paint();
    input.focus();
    input.select();
    el.querySelector<HTMLButtonElement>('[data-x]')!.onclick = () => this.close();
    const go = () => {
      const amount = Math.floor(Number(input.value));
      if (!(amount >= DUEL_MIN)) return this.toast(`대결은 ${DUEL_MIN}칩부터예요`, 'bad');
      this.net.send({ t: 'duel:ask', to: p.id, amount });
      this.close();
    };
    el.querySelector<HTMLButtonElement>('[data-go]')!.onclick = go;
    input.addEventListener('keydown', (e) => e.key === 'Enter' && go());
  }

  /** 대결 관련 메시지면 처리하고 true */
  handle(msg: ServerMsg): boolean {
    switch (msg.t) {
      case 'duel:invite': {
        const el = this.open(`
          <h3>⚔️ 대결 신청!</h3>
          <p><b>${esc(msg.fromName)}</b>님이 대결을 걸어왔어요</p>
          <div class="duel-amt">${fmt(msg.amount)}칩</div>
          <p class="hint">이기면 +${fmt(duelPot(msg.amount))}칩 · 지면 -${fmt(msg.amount)}칩</p>
          <div class="duel-timer"><i style="width:100%"></i></div>
          <div class="row"><button class="ghost" data-no>거절</button><button class="primary" data-yes>받아들이기</button></div>`);
        this.inviteId = msg.id;
        const bar = el.querySelector<HTMLElement>('.duel-timer i')!;
        requestAnimationFrame(() => {
          bar.style.transitionDuration = `${msg.expiresIn}ms`;
          bar.style.width = '0%';
        });
        const answer = (accept: boolean) => {
          this.net.send({ t: 'duel:answer', id: msg.id, accept });
          this.close();
        };
        el.querySelector<HTMLButtonElement>('[data-no]')!.onclick = () => answer(false);
        el.querySelector<HTMLButtonElement>('[data-yes]')!.onclick = () => answer(true);
        sfx.coin();
        return true;
      }
      case 'duel:pending':
        this.toast(`⚔️ ${msg.toName}님에게 ${fmt(msg.amount)}칩 대결을 신청했어요. 대답을 기다리는 중…`);
        return true;
      case 'duel:closed':
        if (this.inviteId === msg.id) this.close();
        this.toast(msg.reason, 'bad');
        return true;
      case 'duel:result':
        this.show(msg.result);
        return true;
    }
    return false;
  }

  /** 두 숫자가 빠르게 바뀌다가 멈춘다. 방에 있는 모두가 본다 */
  private show(r: Extract<ServerMsg, { t: 'duel:result' }>['result']) {
    document.querySelector('.duel-show')?.remove();
    const el = document.createElement('div');
    el.className = 'duel-show';
    el.innerHTML = `
      <div class="side" data-s="a"><b>${esc(r.a.nickname)}</b><span class="roll">?</span></div>
      <div class="vs">VS</div>
      <div class="side" data-s="b"><b>${esc(r.b.nickname)}</b><span class="roll">?</span></div>
      <div class="res"></div>`;
    document.body.appendChild(el);
    const ra = el.querySelector<HTMLElement>('[data-s="a"] .roll')!;
    const rb = el.querySelector<HTMLElement>('[data-s="b"] .roll')!;
    const start = performance.now();
    sfx.spin(1.8);
    const tick = () => {
      const t = performance.now() - start;
      if (t < 1800) {
        ra.textContent = String(1 + Math.floor(Math.random() * 100));
        rb.textContent = String(1 + Math.floor(Math.random() * 100));
        requestAnimationFrame(tick);
        return;
      }
      ra.textContent = String(r.a.roll);
      rb.textContent = String(r.b.roll);
      const aWin = r.winner === r.a.id;
      el.querySelector('[data-s="a"]')!.classList.add(aWin ? 'win' : 'lose');
      el.querySelector('[data-s="b"]')!.classList.add(aWin ? 'lose' : 'win');
      const winner = aWin ? r.a : r.b;
      el.querySelector('.res')!.textContent = `🏆 ${winner.nickname} +${fmt(r.pot)}칩`;
      const mine = r.a.id === this.meId || r.b.id === this.meId;
      if (mine) {
        if (r.winner === this.meId) sfx.win(2);
        else sfx.lose();
      } else sfx.tick();
      setTimeout(() => el.remove(), 2600);
    };
    tick();
  }
}
