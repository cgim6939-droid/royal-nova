// 화면 UI: 칩, 순위표(선물 버튼), 채팅, 리액션, 알림

import type { Net } from '../net.ts';
import type { RoomSummary } from '../../../shared/protocol.ts';
import { sfx } from './sound.ts';

export interface HudPlayer {
  id: string;
  nickname: string;
  chips: number;
  color: string;
}

const REACTIONS = ['🎉', '😭', '😎', '🤑', '😱', '👏', '🔥', '💀'];

export class Hud {
  private els = {
    hud: $('hud'), name: $('me-name'), chips: $('me-chips'), chipsBox: $('me-chips').parentElement!, refill: $('refill'),
    room: $('room-code'), roomName: $('room-name'), invite: $('invite'), leave: $('leave-room'), ranking: $('ranking'), log: $('chat-log'),
    input: $('chat-input') as HTMLInputElement, toasts: $('toasts'), prompt: $('prompt'),
    reactToggle: $('react-toggle'), reactions: $('reactions'),
    giftModal: $('gift-modal'), giftTitle: $('gift-title'), giftAmount: $('gift-amount') as HTMLInputElement,
    giftSend: $('gift-send'), giftCancel: $('gift-cancel'),
  };
  private lastChips: number | null = null;
  private giftTo: string | null = null;
  /** 순위표의 ⚔️ 대결 버튼 */
  onDuel: ((p: HudPlayer) => void) | null = null;
  onPrompt: (() => void) | null = null;
  onLeave: (() => void) | null = null;

  constructor(private net: Net, private meId: string, room: RoomSummary) {
    const e = this.els;
    e.hud.classList.remove('hidden');
    e.room.textContent = room.code;
    e.roomName.textContent = `${room.locked ? '🔒 ' : ''}${room.name}`;
    e.leave.onclick = () => this.onLeave?.();
    e.invite.onclick = async () => {
      const url = `${location.origin}${location.pathname}?room=${room.code}`;
      try {
        await navigator.clipboard.writeText(url);
        this.toast('초대 링크를 복사했어요');
      } catch {
        this.toast(url);
      }
    };
    e.refill.onclick = () => net.send({ t: 'refill' });

    // 채팅: Enter로 열고 보내기
    addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && document.activeElement !== e.input && !document.querySelector('.panel:not(.hidden) input:focus')) {
        ev.preventDefault();
        e.input.focus();
      }
    });
    e.input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        const text = e.input.value.trim();
        if (text) net.send({ t: 'chat', text });
        e.input.value = '';
        e.input.blur();
      }
      if (ev.key === 'Escape') e.input.blur();
    });

    e.reactions.innerHTML = '';
    for (const r of REACTIONS) {
      const b = document.createElement('button');
      b.textContent = r;
      b.onclick = () => { net.send({ t: 'react', emoji: r }); e.reactions.classList.add('hidden'); };
      e.reactions.appendChild(b);
    }
    e.reactToggle.onclick = () => e.reactions.classList.toggle('hidden');

    e.prompt.onclick = () => this.onPrompt?.();

    e.giftCancel.onclick = () => this.closeGift();
    e.giftSend.onclick = () => {
      const amount = Math.floor(Number(e.giftAmount.value));
      if (this.giftTo && amount > 0) net.send({ t: 'gift', to: this.giftTo, amount });
      this.closeGift();
    };
    e.giftAmount.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') e.giftSend.click();
    });
  }

  setPlayers(players: HudPlayer[]) {
    const me = players.find((p) => p.id === this.meId);
    if (me) {
      this.els.name.textContent = me.nickname;
      this.els.chips.textContent = me.chips.toLocaleString();
      if (this.lastChips !== null && me.chips !== this.lastChips) {
        const box = this.els.chipsBox;
        box.classList.remove('bump', 'win', 'lose');
        void box.offsetWidth;
        box.classList.add('bump', me.chips > this.lastChips ? 'win' : 'lose');
        setTimeout(() => box.classList.remove('win', 'lose'), 900);
      }
      this.lastChips = me.chips;
      this.els.refill.classList.toggle('hidden', me.chips >= 10);
    }

    const sorted = [...players].sort((a, b) => b.chips - a.chips);
    this.els.ranking.innerHTML = '';
    sorted.forEach((p, i) => {
      const li = document.createElement('li');
      if (p.id === this.meId) li.className = 'me-row';
      li.innerHTML = `<span>${i === 0 ? '👑' : i + 1}</span><span class="dot" style="background:${p.color}"></span><span class="name"></span><span class="amt">${p.chips.toLocaleString()}</span>`;
      (li.querySelector('.name') as HTMLElement).textContent = p.nickname;
      if (p.id !== this.meId) {
        const g = document.createElement('button');
        g.textContent = '🎁';
        g.title = `${p.nickname}에게 칩 선물`;
        g.onclick = () => this.openGift(p);
        const d = document.createElement('button');
        d.textContent = '⚔️';
        d.title = `${p.nickname}에게 칩 내기 대결 신청`;
        d.onclick = () => this.onDuel?.(p);
        li.append(g, d);
      }
      this.els.ranking.appendChild(li);
    });
  }

  private openGift(p: HudPlayer) {
    this.giftTo = p.id;
    this.els.giftTitle.textContent = `${p.nickname}에게 칩 선물`;
    this.els.giftAmount.value = '';
    this.els.giftModal.classList.remove('hidden');
    this.els.giftAmount.focus();
  }

  private closeGift() {
    this.giftTo = null;
    this.els.giftModal.classList.add('hidden');
  }

  chat(nickname: string, color: string, text: string) {
    const line = document.createElement('div');
    line.className = 'line';
    const who = document.createElement('span');
    who.className = 'who';
    who.style.color = color;
    who.textContent = nickname;
    line.append(who, document.createTextNode(text));
    this.addLine(line);
    sfx.message();
  }

  system(text: string) {
    const line = document.createElement('div');
    line.className = 'line sys';
    line.textContent = text;
    this.addLine(line);
  }

  private addLine(line: HTMLElement) {
    this.els.log.appendChild(line);
    while (this.els.log.children.length > 30) this.els.log.firstElementChild!.remove();
    setTimeout(() => line.classList.add('faded'), 12000);
  }

  toast(text: string, kind?: 'big' | 'bad') {
    const t = document.createElement('div');
    t.className = 'toast' + (kind ? ` ${kind}` : '');
    t.textContent = text;
    this.els.toasts.appendChild(t);
    setTimeout(() => t.remove(), 2700);
  }

  setPrompt(text: string | null, closed = false) {
    const p = this.els.prompt;
    if (!text) {
      p.classList.add('hidden');
      return;
    }
    p.textContent = text;
    p.classList.toggle('closed', closed);
    p.classList.remove('hidden');
  }

  /** 채팅창 열고 닫을 때 키보드 이동이 멈추도록 */
  get typing() {
    return document.activeElement === this.els.input || document.activeElement === this.els.giftAmount;
  }
}

function $(id: string) {
  return document.getElementById(id)!;
}
