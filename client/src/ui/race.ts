// 친구 레이스 화면: 대결 열기(레이스·드리프트 배틀·술래잡기, 참가비), 참가 알림, 순위판, 3·2·1·GO, 결과 시상대.
// 문구는 raceText.ts.

import type { Net } from '../net.ts';
import { DRIFT_BATTLE_MS, RACE_BET_AMOUNTS, RACE_FEES, TAG_BATTLE_MS, betOdds, RACE_LAPS, type RaceMode, type RaceResult, type RaceView, RACE_MODES } from '../../../shared/cars.ts';
import { modeTitle, order, resultRec, resultTitle, stateOf, timed } from './raceText.ts';
import { won } from '../../../shared/format.ts';
import { maxBet } from '../../../shared/limits.ts';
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
  private betAmt = RACE_BET_AMOUNTS[0];

  constructor(private net: Net, private meId: string, private toast: (t: string, k?: 'big' | 'bad') => void, private level: () => number = () => 1) {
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
  /** 드리프트 배틀이 진행 중이고 내가 참가자 */
  get driftBattle() {
    return this.racing && this.view?.mode === 'drift';
  }
  /** 술래잡기가 진행 중이고 내가 참가자 */
  get tagBattle() {
    return this.racing && this.view?.mode === 'tag';
  }
  /** 지금 술래 (술래잡기 아니면 null) */
  get itId() {
    return this.view?.phase === 'racing' && this.view.mode === 'tag' ? this.view.it ?? null : null;
  }
  /** 남은 시간 (ms, 대략) */
  get leftMs() {
    return this.view ? Math.max(0, this.view.left - (performance.now() - this.recv)) : 0;
  }
  get myScore() {
    return this.view?.racers.find((r) => r.id === this.meId)?.score ?? 0;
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
      this.btn.innerHTML = '🏁 레이스 · 💨 배틀 · 🚓 술래잡기';
    } else if (v.phase === 'lobby' && !this.inRace) {
      show = true;
      this.btn.innerHTML = `${modeTitle(v.mode)} 참가 · ${v.fee ? `${won(v.fee)}칩` : '무료'}`;
    }
    this.btn.classList.toggle('hidden', !show);
  }

  private openModal() {
    this.modal?.remove();
    const el = document.createElement('div');
    el.className = 'screen';
    el.innerHTML = `<div class="card race-card">
      <h3>🏁 노바 서킷 대결 열기</h3>
      <div class="race-modes"><button class="on" data-mode="race"><b>🏁 레이스</b><small>${RACE_LAPS}바퀴 먼저 골인</small></button><button data-mode="drift"><b>💨 드리프트</b><small>${DRIFT_BATTLE_MS / 1000}초 점수 합</small></button><button data-mode="tag"><b>🚓 술래잡기</b><small>${TAG_BATTLE_MS / 1000}초, 술래 시간 짧으면 승</small></button></div>
      <p class="hint">같은 방 사람들이 20초 동안 참가할 수 있어요. 상금은 참가비 합의 95% (3명 이상이면 1등 70% · 2등 30%). 드리프트는 이어 가면 콤보 ×5, 술래잡기는 술래 차에 닿으면 술래가 넘어가요!</p>
      <div class="race-fees">${RACE_FEES.map((f, i) => `<button class="${i === 1 ? 'on' : ''}" data-fee="${f}">${f ? `${won(f)}칩` : '무료'}</button>`).join('')}</div>
      <div class="row"><button class="ghost" data-x>취소</button><button class="primary" data-go>열기</button></div></div>`;
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(el);
    this.modal = el;
    let fee = RACE_FEES[1];
    let mode: RaceMode = 'race';
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
      b.onclick = () => {
        mode = b.dataset.mode as RaceMode;
        for (const x of el.querySelectorAll('[data-mode]')) x.classList.toggle('on', x === b);
      };
    }
    for (const b of el.querySelectorAll<HTMLButtonElement>('[data-fee]')) {
      b.onclick = () => {
        fee = Number(b.dataset.fee);
        for (const x of el.querySelectorAll('[data-fee]')) x.classList.toggle('on', x === b);
      };
    }
    el.querySelector<HTMLButtonElement>('[data-x]')!.onclick = () => el.remove();
    el.querySelector<HTMLButtonElement>('[data-go]')!.onclick = () => {
      this.net.send({ t: 'race:open', fee, mode });
      el.remove();
    };
  }

  setView(v: RaceView | null) {
    const was = this.view;
    this.view = v;
    if (v && !was && !v.racers.some((r) => r.id === this.meId)) {
      this.toast(`${modeTitle(v.mode)}: ${v.host}님이 열었어요! 참가 버튼을 누르세요`, 'big');
      sfx.coin();
    }
    if (v?.phase === 'racing' && was?.phase !== 'racing' && this.inRace) {
      this.goAt = performance.now();
      this.flash('GO!', true);
      sfx.win(2);
    }
    // 술래가 바뀌면 알림
    const itNow = v?.phase === 'racing' && v.mode === 'tag' ? v.it : undefined;
    const itWas = was?.phase === 'racing' && was.mode === 'tag' ? was.it : undefined;
    if (itNow && itNow !== itWas && this.inRace) {
      const name = v!.racers.find((r) => r.id === itNow)?.name ?? '';
      if (itNow === this.meId) {
        this.flash('🚓 술래!');
        this.toast('🚓 내가 술래! 다른 차에 부딪혀 넘기세요', 'bad');
        sfx.horn(0.05);
      } else if (itWas === this.meId) {
        this.toast(`😮‍💨 ${name}님에게 넘겼어요! 도망가요`, 'big');
        sfx.coin();
      } else this.toast(`🚓 술래: ${name}님`);
    }
    this.paintBtn();
    this.paintPanel();
  }

  /** 구경꾼 화면: 선수별 배당·응원, 출발 전엔 걸기 버튼 */
  private paintBetPanel(v: RaceView) {
    const drift = v.mode === 'drift';
    const open = v.phase === 'lobby' || v.phase === 'countdown';
    const mine = v.bets.find((b) => b.id === this.meId);
    const pool = v.bets.reduce((t, b) => t + b.amount, 0);
    // 내 레벨로 걸 수 있는 금액만
    const amts = RACE_BET_AMOUNTS.filter((a) => a <= maxBet(this.level()));
    if (!amts.includes(this.betAmt)) this.betAmt = amts[amts.length - 1] ?? RACE_BET_AMOUNTS[0];
    const list = order(v);
    this.panel.classList.remove('hidden');
    this.panel.classList.toggle('drift', drift);
    this.panel.classList.add('bet');
    this.panel.innerHTML = `<b>💸 ${RACE_MODES[v.mode].name} 배팅</b><small>${open ? '우승자를 맞히면 건 만큼 나눠 가져요' : '출발! 응원하세요'} · 판돈 ${won(pool)}칩</small>
      ${open && !mine ? `<div class="bet-amts">${amts.map((a) => `<button class="${a === this.betAmt ? 'on' : ''}" data-amt="${a}">${won(a)}</button>`).join('')}</div>` : ''}
      <ol>${list.map((r) => {
        const fans = v.bets.filter((b) => b.on === r.id);
        const odds = betOdds(v.bets, r.id);
        const state = stateOf(v, r, false);
        const can = open && (!mine || mine.on === r.id);
        return `<li class="${mine?.on === r.id ? 'me' : ''} ${r.lap < 0 ? 'dnf' : ''}"><span>${esc(r.name)}<i>${fans.length ? `👥${fans.length} · ×${odds.toFixed(1)}` : '아직 아무도'}</i></span><em>${state}</em>${can ? `<button class="bet-go" data-on="${r.id}">걸기</button>` : ''}</li>`;
      }).join('')}</ol>
      ${mine ? `<div class="bet-mine">내 배팅: ${esc(v.racers.find((r) => r.id === mine.on)?.name ?? '')} · ${won(mine.amount)}칩 · 맞히면 약 ${won(Math.floor(mine.amount * betOdds(v.bets, mine.on)))}칩</div>` : ''}`;
    for (const b of this.panel.querySelectorAll<HTMLButtonElement>('[data-amt]')) {
      b.onclick = () => {
        this.betAmt = Number(b.dataset.amt);
        this.paintPanel();
      };
    }
    for (const b of this.panel.querySelectorAll<HTMLButtonElement>('[data-on]')) {
      b.onclick = () => this.net.send({ t: 'race:bet', on: b.dataset.on!, amount: this.betAmt });
    }
  }

  private paintPanel() {
    const v = this.view;
    if (v && !this.inRace && v.racers.length) return this.paintBetPanel(v);
    this.panel.classList.remove('bet');
    if (!v || !this.inRace) {
      this.panel.classList.add('hidden');
      return;
    }
    this.panel.classList.remove('hidden');
    const drift = v.mode === 'drift';
    const list = order(v);
    const title = v.phase === 'lobby' ? '참가자 모집 중' : v.phase === 'countdown' ? '곧 출발!' : v.mode === 'race' ? `레이스 · ${Math.min(RACE_LAPS, this.myLap + 1)}/${RACE_LAPS}바퀴` : `${RACE_MODES[v.mode].name}!`;
    this.panel.classList.toggle('drift', drift);
    this.panel.innerHTML = `<b>${modeTitle(v.mode).split(' ')[0]} ${title}</b><small>${v.fee ? `참가비 ${won(v.fee)}칩` : '명예 대결'}${timed(v.mode) && v.phase === 'racing' ? ' · <span data-left></span>' : ''}</small>
      <ol>${list.map((r) => `<li class="${r.id === this.meId ? 'me' : ''} ${r.lap < 0 ? 'dnf' : ''} ${v.it === r.id && v.mode === 'tag' ? 'it' : ''}"><span>${esc(r.name)}</span><em data-r="${r.id}">${stateOf(v, r)}</em></li>`).join('')}</ol>
      ${v.phase === 'lobby' ? '<button class="ghost small" data-leave>빠지기</button>' : ''}`;
    this.panel.querySelector<HTMLButtonElement>('[data-leave]')?.addEventListener('click', () => this.net.send({ t: 'race:leave' }));
  }

  /** 매 프레임: 카운트다운 숫자, 드리프트 배틀 남은 시간 */
  update() {
    const v = this.view;
    if (this.tagBattle && v) {
      // 술래 시간은 매 프레임 흐르니 글자만 바꾼다
      const it = v.racers.find((r) => r.id === v.it);
      const el = it && this.panel.querySelector<HTMLElement>(`[data-r="${it.id}"]`);
      if (it && el) el.textContent = stateOf({ ...v, itFor: (v.itFor ?? 0) + (performance.now() - this.recv) }, it);
    }
    if (this.driftBattle || this.tagBattle) {
      const s = Math.ceil(this.leftMs / 1000);
      const el = this.panel.querySelector<HTMLElement>('[data-left]');
      if (el && el.dataset.s !== String(s)) {
        el.dataset.s = String(s);
        el.textContent = `${s}초 남음`;
        el.classList.toggle('hurry', s <= 10);
        if (s <= 5 && s > 0) {
          this.flash(String(s));
          sfx.tick();
        }
      }
    }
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
    el.innerHTML = `<h3>🏆 ${resultTitle(results)} 결과</h3>${results.map((r) => `<div class="${r.id === this.meId ? 'me' : ''}"><span>${medal[r.place - 1] ?? `${r.place}위`}</span><b>${esc(r.name)}</b><em>${resultRec(r)}</em><i>${r.prize ? `+${won(r.prize)}칩` : fee ? '' : '명예'}</i></div>`).join('')}`;
    document.body.appendChild(el);
    const mine = results.find((r) => r.id === this.meId);
    if (mine?.place === 1) sfx.win(3);
    setTimeout(() => el.remove(), 6500);
  }
}
