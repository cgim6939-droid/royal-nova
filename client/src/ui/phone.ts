// 스마트폰 UI: 사업(10초마다 수익), 상점, 가방(인벤토리), 꾸미기.
// 메뉴와 게임 안 어디서나 열 수 있다. 게임 안에서 열면 내 캐릭터가 폰을 꺼내 든다.

import type { Net } from '../net.ts';
import type { AccountInfo } from '../../../shared/protocol.ts';
import { BUSINESSES, INCOME_TICK_MS, MAX_BUSINESS_LEVEL, OFFLINE_MAX_MS, OFFLINE_RATE, nextLevelCost } from '../../../shared/economy.ts';
import { ITEMS, ITEM_BY_ID, RARITY_COLOR, SLOTS, SLOT_LABEL, type ItemDef } from '../../../shared/items.ts';
import { CLOTH_COLORS, HAIR_COLORS, HAIR_STYLES, SKIN_TONES, type Appearance, type Slot } from '../../../shared/look.ts';
import { profile } from './profile.ts';
import { preview } from './preview.ts';
import { sfx } from './sound.ts';

export type AppId = 'home' | 'biz' | 'shop' | 'bag' | 'style';

const APPS: { id: Exclude<AppId, 'home'>; name: string; icon: string; color: string }[] = [
  { id: 'biz', name: '내 사업', icon: '💼', color: 'linear-gradient(135deg,#f6d365,#d4a017)' },
  { id: 'shop', name: '명품관', icon: '🛍️', color: 'linear-gradient(135deg,#ff6a88,#b8235a)' },
  { id: 'bag', name: '가방', icon: '🎒', color: 'linear-gradient(135deg,#6a85ff,#3a3fbf)' },
  { id: 'style', name: '꾸미기', icon: '👔', color: 'linear-gradient(135deg,#5ee7b0,#1f8a6a)' },
];

const fmt = (n: number) => n.toLocaleString();
const short = (n: number) => (n >= 1_000_000 ? `${+(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${+(n / 1000).toFixed(1)}K` : fmt(n));

export class Phone {
  private el: HTMLElement;
  private screen: HTMLElement;
  private app: AppId = 'home';
  private shopSlot: Slot = 'outfit';
  private draft: Appearance | null = null;
  private raf = 0;
  open = false;
  onOpenChange: ((open: boolean) => void) | null = null;

  constructor(private net: Net) {
    this.el = document.getElementById('phone')!;
    this.el.innerHTML = `
      <div class="phone-frame">
        <div class="phone-island"></div>
        <div class="phone-status"><span class="clock"></span><span class="icons">5G <i class="bars"></i> <i class="batt"></i></span></div>
        <div class="phone-banner hidden"></div>
        <div class="phone-screen"></div>
        <button class="phone-home" aria-label="홈"></button>
      </div>
      <button class="phone-close" aria-label="닫기">✕</button>`;
    this.screen = this.el.querySelector('.phone-screen')!;
    this.el.querySelector<HTMLButtonElement>('.phone-home')!.onclick = () => this.go('home');
    this.el.querySelector<HTMLButtonElement>('.phone-close')!.onclick = () => this.setOpen(false);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });

    profile.on(() => this.open && this.render());
    profile.onIncome((amount, offline) => this.banner(offline ? `💤 자리 비운 동안 +${fmt(amount)}칩` : `💰 사업 수익 +${fmt(amount)}칩`));
    profile.onError((m) => this.banner(`⚠️ ${m}`, true));

    addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      if (e.code === 'KeyP') this.toggle();
      else if (e.code === 'KeyI') this.toggle('bag');
      else if (e.key === 'Escape' && this.open) {
        e.stopImmediatePropagation();
        if (this.app !== 'home') this.go('home');
        else this.setOpen(false);
      }
    }, true);
  }

  toggle(app?: AppId) {
    if (this.open && (!app || app === this.app)) return this.setOpen(false);
    if (app) this.app = app;
    this.setOpen(true);
  }

  setOpen(open: boolean, app?: AppId) {
    if (app) this.app = app;
    if (open === this.open) {
      if (open) this.render();
      return;
    }
    this.open = open;
    this.el.classList.toggle('hidden', !open);
    document.body.classList.toggle('phone-open', open);
    if (open) {
      sfx.tick();
      this.render();
      const loop = () => {
        this.tick();
        this.raf = requestAnimationFrame(loop);
      };
      loop();
    } else {
      cancelAnimationFrame(this.raf);
      this.draft = null;
    }
    this.onOpenChange?.(open);
  }

  private go(app: AppId) {
    this.app = app;
    this.draft = null;
    sfx.tick();
    this.render();
  }

  private banner(text: string, bad = false) {
    const b = this.el.querySelector<HTMLElement>('.phone-banner')!;
    b.textContent = text;
    b.classList.toggle('bad', bad);
    b.classList.remove('hidden');
    b.style.animation = 'none';
    void b.offsetWidth;
    b.style.animation = '';
    clearTimeout((b as unknown as { _t: number })._t);
    (b as unknown as { _t: number })._t = window.setTimeout(() => b.classList.add('hidden'), 2600);
  }

  /** 매 프레임: 시계·수익 게이지 */
  private tick() {
    const now = new Date();
    this.el.querySelector('.clock')!.textContent = `${now.getHours()}:${String(now.getMinutes()).padStart(2, '0')}`;
    const p = profile.incomeProgress(INCOME_TICK_MS);
    for (const ring of this.el.querySelectorAll<SVGCircleElement>('.ring-fill')) {
      ring.style.strokeDashoffset = String(100 - p * 100);
    }
    for (const s of this.el.querySelectorAll('.secs-left')) s.textContent = `${profile.secondsLeft()}초`;
    const bar = this.el.querySelector<HTMLElement>('.biz-bar i');
    if (bar) bar.style.width = `${p * 100}%`;
  }

  private render() {
    const a = profile.account;
    if (!a) return;
    this.screen.className = `phone-screen app-${this.app}`;
    switch (this.app) {
      case 'home': return this.renderHome(a);
      case 'biz': return this.renderBiz(a);
      case 'shop': return this.renderShop(a);
      case 'bag': return this.renderBag(a);
      case 'style': return this.renderStyle(a);
    }
  }

  private header(title: string, sub = '') {
    return `<div class="app-head"><button class="back" data-go="home">‹</button><div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div></div>`;
  }

  private bind() {
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-go]')) b.onclick = () => this.go(b.dataset.go as AppId);
  }

  private ring(size = 54) {
    return `<svg class="ring" viewBox="0 0 36 36" width="${size}" height="${size}"><circle cx="18" cy="18" r="15.9" class="ring-bg"/><circle cx="18" cy="18" r="15.9" class="ring-fill" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg>`;
  }

  // ───────── 홈 ─────────

  private renderHome(a: AccountInfo) {
    const owned = Object.values(a.businesses).filter((l) => l > 0).length;
    this.screen.innerHTML = `
      <div class="widget wallet">
        <div class="w-label">내 지갑</div>
        <div class="w-chips"><span class="chip-icon"></span>${fmt(a.chips)}</div>
        <div class="w-row">
          <div class="w-ring">${this.ring(46)}<span class="secs-left"></span></div>
          <div><div class="w-inc">${a.income > 0 ? `10초마다 <b>+${fmt(a.income)}</b>` : '사업을 시작해 보세요'}</div>
          <div class="w-sub">사업 ${owned}개 · 분당 ${fmt(a.income * 6)}칩</div></div>
        </div>
      </div>
      <div class="app-grid">${APPS.map((x) => `<button class="app-icon" data-go="${x.id}"><i style="background:${x.color}">${x.icon}</i><span>${x.name}</span></button>`).join('')}</div>
      <div class="widget tip">💡 사업을 키우면 접속하지 않아도 최대 ${OFFLINE_MAX_MS / 3_600_000}시간 동안 수익의 ${OFFLINE_RATE * 100}%가 쌓여요.</div>`;
    this.bind();
  }

  // ───────── 사업 ─────────

  private renderBiz(a: AccountInfo) {
    const rows = BUSINESSES.map((b, i) => {
      const lv = a.businesses[b.id] ?? 0;
      const cost = nextLevelCost(b, lv);
      const prevOwned = i === 0 || (a.businesses[BUSINESSES[i - 1].id] ?? 0) > 0;
      const max = lv >= MAX_BUSINESS_LEVEL;
      const can = a.chips >= cost && !max;
      return `
        <div class="biz ${lv ? 'owned' : ''} ${prevOwned || lv ? '' : 'locked'}">
          <div class="biz-icon">${b.emoji}</div>
          <div class="biz-info">
            <div class="biz-name">${b.name} ${lv ? `<span class="lv">Lv.${lv}</span>` : ''}</div>
            <div class="biz-desc">${b.desc}</div>
            <div class="biz-inc">${lv ? `+${fmt(b.income * lv)} / 10초` : `레벨당 +${fmt(b.income)} / 10초`}</div>
          </div>
          <button class="biz-buy ${can ? 'primary' : ''}" data-biz="${b.id}" ${can ? '' : 'disabled'}>
            ${max ? 'MAX' : `<small>${lv ? '업그레이드' : '창업'}</small>${short(cost)}`}
          </button>
        </div>`;
    }).join('');
    this.screen.innerHTML = `
      ${this.header('💼 내 사업', '10초마다 수익이 자동으로 들어와요')}
      <div class="biz-total">
        <div><div class="w-label">10초 수익</div><div class="big">+${fmt(a.income)}</div></div>
        <div class="w-ring">${this.ring(50)}<span class="secs-left"></span></div>
      </div>
      <div class="biz-bar"><i></i></div>
      <div class="biz-list">${rows}</div>`;
    this.bind();
    for (const b of this.screen.querySelectorAll<HTMLButtonElement>('[data-biz]')) {
      b.onclick = () => {
        this.net.send({ t: 'biz:buy', id: b.dataset.biz! });
        sfx.chip();
        b.disabled = true;
      };
    }
  }

  // ───────── 상점 ─────────

  private itemCard(item: ItemDef, a: AccountInfo, mode: 'shop' | 'bag') {
    const owned = a.inventory.includes(item.id);
    const worn = a.look.equipped[item.slot] === item.id;
    const can = a.chips >= item.price;
    const action = mode === 'shop'
      ? owned ? `<span class="tag">${worn ? '착용 중' : '보유'}</span>` : `<button class="${can ? 'primary' : ''}" data-buy="${item.id}" ${can ? '' : 'disabled'}>${short(item.price)}</button>`
      : `<span class="tag ${worn ? 'on' : ''}">${worn ? '착용 중' : '착용'}</span>`;
    return `
      <div class="item ${worn ? 'worn' : ''}" ${mode === 'bag' ? `data-equip="${item.id}"` : ''} style="--rar:${RARITY_COLOR[item.rarity]}">
        <div class="item-emoji">${item.emoji}</div>
        <div class="item-name">${item.name}</div>
        <div class="item-desc">${item.desc}</div>
        ${action}
      </div>`;
  }

  private renderShop(a: AccountInfo) {
    const items = ITEMS.filter((i) => i.slot === this.shopSlot);
    this.screen.innerHTML = `
      ${this.header('🛍️ 명품관', `내 칩 ${fmt(a.chips)}`)}
      <nav class="ptabs">${SLOTS.map((s) => `<button data-slot="${s}" class="${s === this.shopSlot ? 'on' : ''}">${SLOT_LABEL[s]}</button>`).join('')}</nav>
      <div class="items">${items.map((i) => this.itemCard(i, a, 'shop')).join('')}</div>`;
    this.bind();
    for (const b of this.screen.querySelectorAll<HTMLButtonElement>('[data-slot]')) {
      b.onclick = () => {
        this.shopSlot = b.dataset.slot as Slot;
        this.render();
      };
    }
    for (const b of this.screen.querySelectorAll<HTMLButtonElement>('[data-buy]')) {
      b.onclick = () => {
        const id = b.dataset.buy!;
        this.net.send({ t: 'shop:buy', item: id });
        // 사자마자 입어보기
        this.net.send({ t: 'inv:equip', slot: ITEM_BY_ID[id].slot, item: id });
        sfx.win(1);
        b.disabled = true;
      };
    }
  }

  // ───────── 가방 ─────────

  private renderBag(a: AccountInfo) {
    const owned = a.inventory.map((id) => ITEM_BY_ID[id]).filter(Boolean);
    const slots = SLOTS.map((s) => {
      const id = a.look.equipped[s];
      const it = id ? ITEM_BY_ID[id] : null;
      return `<button class="slot ${it ? 'filled' : ''}" data-unequip="${it ? s : ''}" style="--rar:${it ? RARITY_COLOR[it.rarity] : 'transparent'}">
        <span class="slot-emoji">${it ? it.emoji : '＋'}</span><span class="slot-name">${it ? it.name : SLOT_LABEL[s]}</span></button>`;
    }).join('');
    const worth = owned.reduce((s, i) => s + i.price, 0);
    this.screen.innerHTML = `
      ${this.header('🎒 가방', `아이템 ${owned.length}개 · 가치 ${short(worth)}칩`)}
      <div class="slots">${slots}</div>
      <div class="bag-title">보유 아이템 <span class="hint">눌러서 입기 / 벗기</span></div>
      ${owned.length ? `<div class="items">${owned.map((i) => this.itemCard(i, a, 'bag')).join('')}</div>`
        : `<div class="empty-bag">가방이 비었어요<br/><button class="primary" data-go="shop">명품관 가기</button></div>`}`;
    this.bind();
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-equip]')) {
      b.onclick = () => {
        const item = ITEM_BY_ID[b.dataset.equip!];
        const worn = a.look.equipped[item.slot] === item.id;
        this.net.send({ t: 'inv:equip', slot: item.slot, item: worn ? null : item.id });
        sfx.tick();
      };
    }
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-unequip]')) {
      if (!b.dataset.unequip) {
        b.onclick = () => this.go('shop');
        continue;
      }
      b.onclick = () => {
        this.net.send({ t: 'inv:equip', slot: b.dataset.unequip as Slot, item: null });
        sfx.tick();
      };
    }
  }

  // ───────── 꾸미기 ─────────

  private renderStyle(a: AccountInfo) {
    const d = (this.draft ??= { ...a.look.appearance });
    const swatches = (key: 'skin' | 'hairColor' | 'top' | 'bottom', colors: string[]) =>
      `<div class="swatches">${colors.map((c, i) => `<button class="sw ${d[key] === i ? 'on' : ''}" data-k="${key}" data-v="${i}" style="background:${c}"></button>`).join('')}</div>`;
    const outfitNote = a.look.equipped.outfit ? `<p class="hint">지금 ${ITEM_BY_ID[a.look.equipped.outfit].name}을(를) 입고 있어서 옷 색은 가려져요</p>` : '';
    this.screen.innerHTML = `
      ${this.header('👔 꾸미기', '끌어서 돌려보기 · 두 번 눌러 포즈')}
      <div class="style-stage"></div>
      <div class="style-opts">
        <div class="opt"><label>체형</label><div class="pills">
          <button class="${d.body === 'm' ? 'on' : ''}" data-body="m">남</button><button class="${d.body === 'f' ? 'on' : ''}" data-body="f">여</button></div></div>
        <div class="opt"><label>헤어</label><div class="pills wrap">${HAIR_STYLES.map((h) => `<button class="${d.hair === h.id ? 'on' : ''}" data-hair="${h.id}">${h.name}</button>`).join('')}</div></div>
        <div class="opt"><label>피부</label>${swatches('skin', SKIN_TONES)}</div>
        <div class="opt"><label>머리색</label>${swatches('hairColor', HAIR_COLORS)}</div>
        <div class="opt"><label>상의</label>${swatches('top', CLOTH_COLORS)}</div>
        <div class="opt"><label>하의</label>${swatches('bottom', CLOTH_COLORS)}</div>
        ${outfitNote}
      </div>
      <div class="style-actions"><button class="ghost" data-random>🎲 랜덤</button><button class="primary" data-save>저장하기</button></div>`;
    this.bind();
    preview.mount(this.screen.querySelector('.style-stage')!, { appearance: d, equipped: a.look.equipped });
    const update = () => this.render();
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-body]')) b.onclick = () => { d.body = b.dataset.body as 'm' | 'f'; update(); };
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-hair]')) b.onclick = () => { d.hair = b.dataset.hair as Appearance['hair']; update(); };
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-k]')) b.onclick = () => { d[b.dataset.k as 'skin'] = Number(b.dataset.v); update(); };
    this.screen.querySelector<HTMLElement>('[data-random]')!.onclick = () => {
      d.skin = Math.floor(Math.random() * SKIN_TONES.length);
      d.hair = HAIR_STYLES[Math.floor(Math.random() * HAIR_STYLES.length)].id;
      d.hairColor = Math.floor(Math.random() * HAIR_COLORS.length);
      d.top = Math.floor(Math.random() * CLOTH_COLORS.length);
      d.bottom = Math.floor(Math.random() * CLOTH_COLORS.length);
      update();
    };
    this.screen.querySelector<HTMLElement>('[data-save]')!.onclick = () => {
      this.net.send({ t: 'profile:appearance', appearance: d });
      preview.emote('celebrate');
      sfx.win(1);
      this.banner('✨ 저장했어요');
      this.draft = null;
    };
  }
}
