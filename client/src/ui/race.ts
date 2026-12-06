// 친구 레이스 화면: 레이스 열기(참가비), 참가 알림, 순위판, 3·2·1·GO, 결과 시상대.

import type { Net } from '../net.ts';
import { RACE_FEES, RACE_LAPS, type RaceResult, type RaceView } from '../../../shared/cars.ts';
import { won } from '../../../shared/format.ts';
import { sfx } from './sound.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export class RaceUi {
  view: RaceView | null = null;
  /** 내가 레이스 중이고 출발 신호가 났을 때의 시각 */
  goAt = 0;
  private btn: HTMLButtonElement;
  private panel: HTMLElement;
  private big: HTMLElement;
  private modal: HTMLElement | null = null;
  private lastCount = -1;
  private near = false;

  constructor(private net: Net, private meId: string, private toast: (t: string, k?: 'big' | 'bad') => void) {
    this.btn = document.createElement('button');
    this.btn.className = 'race-btn hidden';
    this.btn.innerHTML = '🏁 레이스 열기';
    this.btn.onclick = () => (this.view?.phase === 'lobby' && !this.inRace ? this.net.send({ t: 'race:join' }) : this.openModal());
    this.panel = document.createElement('div');
    this.panel.className = 'race-panel hidden';
    this.big = document.createElement('div');
    this.big.className = 'race-big hidden';
    for (const el of [this.btn, this.panel, this.big]) {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      document.body.appendChild(el);
    }
  }

  get inRace() {
    return !!this.view?.racers.some((r) => r.id === this.meId);
  }
  get racing() {
    return this.view?.phase === 'racing' && this.inRace;
  }
  get locked() {
    return this.view?.phase === 'countdown' && this.inRace;
  }
  get myLap() {
    return this.view?.racers.find((r) => r.id === this.meId)?.lap ?? 0;
  }

  /** 서킷에 있으면 레이스 버튼을 보여 준다 */
  setNear(near: boolean) {
    if (near === this.near) return;
    this.near = near;
    this.paintBtn();
  }
  private paintBtn() {
    const v = this.view;
    let show = false;
    if (!v) {
      show = this.near;
      this.btn.innerHTML = '🏁 레이스 열기';
    } else if (v.phase === 'lobby' && !this.inRace) {
      show = true;
      this.btn.innerHTML = `🏁 레이스 참가 · ${v.fee ? `${won(v.fee)}칩` : '무료'}`;
    }
    this.btn.classList.toggle('hidden', !show);
  }

  private openModal() {
    this.modal?.remove();
    const el = document.createElement('div');
    el.className = 'screen';
    el.innerHTML = `<div class="card race-card">
      <h3>🏁 노바 서킷 레이스 열기</h3>
      <p class="hint">같은 방 사람들이 20초 동안 참가할 수 있어요. ${RACE_LAPS}바퀴, 먼저 들어온 순서대로 상금 (참가비 합의 95% · 3명 이상이면 1등 70% · 2등 30%).</p>
      <div class="race-fees">${RACE_FEES.map((f, i) => `<button class="${i === 1 ? 'on' : ''}" data-fee="${f}">${f ? `${won(f)}칩` : '무료'}</button>`).join('')}</div>
      <div class="row"><button class="ghost" data-x>취소</button><button class="primary" data-go>열기</button></div></div>`;
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(el);
    this.modal = el;
    let fee = RACE_FEES[1];
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-fee]')) {
      b.onclick = () => {
        fee = Number(b.dataset.fee);
        for (const x of el.querySelectorAll('[data-fee]')) x.classList.toggle('on', x === b);
      };
    }
    el.querySelector<HTMLButtonElement>('[data-x]')!.onclick = () => el.remove();
    el.querySelector<HTMLButtonElement>('[data-go]')!.onclick = () => {
      this.net.send({ t: 'race:open', fee });
      el.remove();
    };
  }

  setView(v: RaceView | null) {
    const was = this.view;
    this.view = v;
    if (v && !was && !v.racers.some((r) => r.id === this.meId)) {
      this.toast(`🏁 ${v.host}님이 레이스를 열었어요! 서킷에서 참가 버튼을 누르세요`, 'big');
      sfx.coin();
    }
    if (v?.phase === 'racing' && was?.phase !== 'racing' && this.inRace) {
      this.goAt = performance.now();
      this.flash('GO!', true);
      sfx.win(2);
    }
    this.paintBtn();
    this.paintPanel();
  }

  private paintPanel() {
    const v = this.view;
    if (!v || !this.inRace) {
      this.panel.classList.add('hidden');
      return;
    }
    this.panel.classList.remove('hidden');
    const order = [...v.racers].sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || b.lap - a.lap);
    const title = v.phase === 'lobby' ? '참가자 모집 중' : v.phase === 'countdown' ? '곧 출발!' : `레이스 · ${Math.min(RACE_LAPS, this.myLap + 1)}/${RACE_LAPS}바퀴`;
    this.panel.innerHTML = `<b>🏁 ${title}</b><small>${v.fee ? `참가비 ${won(v.fee)}칩` : '명예 레이스'}</small>
      <ol>${order.map((r) => `<li class="${r.id === this.meId ? 'me' : ''} ${r.lap < 0 ? 'dnf' : ''}"><span>${esc(r.name)}</span><em>${r.place ? `${r.place}위 · ${(r.ms! / 1000).toFixed(1)}초` : r.lap < 0 ? '기권' : `${Math.max(0, r.lap)}/${RACE_LAPS}`}</em></li>`).join('')}</ol>
      ${v.phase === 'lobby' ? '<button class="ghost small" data-leave>빠지기</button>' : ''}`;
    this.panel.querySelector<HTMLButtonElement>('[data-leave]')?.addEventListener('click', () => this.net.send({ t: 'race:leave' }));
  }

  /** 매 프레임: 카운트다운 숫자 */
  update() {
    const v = this.view;
    if (!v || !this.inRace || v.phase !== 'countdown') {
      this.lastCount = -1;
      return;
    }
    // left 는 메시지를 받은 순간 기준이라 대략적인 값이면 충분하다
    const n = Math.ceil((v.left - (performance.now() - this.recv)) / 1000);
    if (n !== this.lastCount && n > 0 && n <= 3) {
      this.lastCount = n;
      this.flash(String(n));
      sfx.tick();
    }
  }
  private recv = performance.now();
  stamp() {
    this.recv = performance.now();
  }

  private flash(text: string, go = false) {
    this.big.textContent = text;
    this.big.classList.remove('hidden', 'pop', 'go');
    void this.big.offsetWidth;
    this.big.classList.add('pop');
    if (go) this.big.classList.add('go');
    clearTimeout((this.big as unknown as { t?: number }).t);
    (this.big as unknown as { t?: number }).t = window.setTimeout(() => this.big.classList.add('hidden'), 900);
  }

  showResult(results: RaceResult[], fee: number) {
    const el = document.createElement('div');
    el.className = 'race-result';
    const medal = ['🥇', '🥈', '🥉'];
    el.innerHTML = `<h3>🏆 레이스 결과</h3>${results.map((r) => `<div class="${r.id === this.meId ? 'me' : ''}"><span>${medal[r.place - 1] ?? `${r.place}위`}</span><b>${esc(r.name)}</b><em>${(r.ms / 1000).toFixed(2)}초</em><i>${r.prize ? `+${won(r.prize)}칩` : fee ? '' : '명예'}</i></div>`).join('')}`;
    document.body.appendChild(el);
    const mine = results.find((r) => r.id === this.meId);
    if (mine?.place === 1) sfx.win(3);
    setTimeout(() => el.remove(), 6500);
  }
}
