// 스마트폰 UI: 사업(10초마다 수익), 상점, 가방(인벤토리), 꾸미기.
// 메뉴와 게임 안 어디서나 열 수 있다. 게임 안에서 열면 내 캐릭터가 폰을 꺼내 든다.

import { won } from '../../../shared/format.ts';
import type { Net } from '../net.ts';
import type { AccountInfo } from '../../../shared/protocol.ts';
import { BUSINESSES, INCOME_TICK_MS, MAX_BUSINESS_LEVEL, OFFLINE_MAX_MS, OFFLINE_RATE, nextLevelCost } from '../../../shared/economy.ts';
import { ITEMS, ITEM_BY_ID, RARITY_COLOR, SLOTS, SLOT_LABEL, type ItemDef } from '../../../shared/items.ts';
import { CLOTH_COLORS, HAIR_COLORS, HAIR_STYLES, SKIN_TONES, type Appearance, type Slot } from '../../../shared/look.ts';
import { profile } from './profile.ts';
import { preview } from './preview.ts';
import { sfx } from './sound.ts';
import { BIZ_UNLOCK, BOX_UNLOCK, RARITY_UNLOCK } from '../../../shared/limits.ts';
import { ACHIEVEMENTS, SPIN_PRIZES, spinChance } from '../../../shared/extras.ts';
import { CARS, CAR_PAINTS, PAINT_COST, RENTAL, carOf, paintOf } from '../../../shared/cars.ts';
import { clearGhost, ghostList } from '../scene/ghost.ts';
import { BOX_BULK, BOX_PRICE, COLLECTION_REWARD, GOODS, GOOD_BY_ID, MARKET_FEE, MARKET_MAX_X, goodChance, type GoodDef } from '../../../shared/boxes.ts';

export type AppId = 'home' | 'biz' | 'shop' | 'bag' | 'style' | 'box' | 'market' | 'spin' | 'achv' | 'garage';

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const APPS: { id: Exclude<AppId, 'home'>; name: string; icon: string; color: string }[] = [
  { id: 'biz', name: '내 사업', icon: '💼', color: 'linear-gradient(135deg,#f6d365,#d4a017)' },
  { id: 'shop', name: '명품관', icon: '🛍️', color: 'linear-gradient(135deg,#ff6a88,#b8235a)' },
  { id: 'bag', name: '가방', icon: '🎒', color: 'linear-gradient(135deg,#6a85ff,#3a3fbf)' },
  { id: 'style', name: '꾸미기', icon: '👔', color: 'linear-gradient(135deg,#5ee7b0,#1f8a6a)' },
  { id: 'box', name: '랜덤 박스', icon: '🎁', color: 'linear-gradient(135deg,#c084fc,#6d28d9)' },
  { id: 'market', name: '온라인 장터', icon: '🏪', color: 'linear-gradient(135deg,#fdba74,#c2410c)' },
  { id: 'spin', name: '무료 뽑기', icon: '🎡', color: 'linear-gradient(135deg,#fde68a,#d97706)' },
  { id: 'achv', name: '업적', icon: '🏅', color: 'linear-gradient(135deg,#93c5fd,#1d4ed8)' },
  { id: 'garage', name: '차고', icon: '🚗', color: 'linear-gradient(135deg,#fca5a5,#7f1d1d)' },
];
type MarketTab = 'buy' | 'mine' | 'goods' | 'book';

const fmt = (n: number) => n.toLocaleString();
const short = won;

export class Phone {
  private el: HTMLElement;
  private screen: HTMLElement;
  private app: AppId = 'home';
  private shopSlot: Slot = 'outfit';
  private marketTab: MarketTab = 'buy';
  /** 방금 연 박스 결과 (연출이 끝날 때까지 보여 준다) */
  private reveal: string[] | null = null;
  private opening = false;
  /** 무료 뽑기 바퀴: 지금 각도, 돌아가는 중인지, 방금 나온 칸 */
  private wheelDeg = 0;
  private spinning = false;
  private spinWon: { index: number; goods: string[] } | null = null;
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
    profile.onError((m) => {
      this.opening = false;
      this.banner(`⚠️ ${m}`, true);
    });
    profile.onBox((goods) => this.showReveal(goods));
    profile.onSpin((index, goods) => this.spinTo(index, goods));
    profile.onRaceStats(() => {
      if (this.open && this.app === 'garage') this.render();
    });
    profile.onMarket((notice) => {
      if (notice) this.banner(notice);
      if (this.open && this.app === 'market') this.render();
    });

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
    if (app === 'market') this.net.send({ t: 'market:fetch' });
    if (app === 'garage') this.net.send({ t: 'race:stats' });
    if (app !== 'box') this.reveal = null;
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
      case 'box': return this.renderBox(a);
      case 'market': return this.renderMarket(a);
      case 'spin': return this.renderSpin(a);
      case 'achv': return this.renderAchv(a);
      case 'garage': return this.renderGarage(a);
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
      <div class="app-grid">${APPS.map((x) => {
        const badge = x.id === 'spin' && a.extras.freeSpin ? '<b class="app-badge">1</b>' : '';
        return `<button class="app-icon" data-go="${x.id}"><i style="background:${x.color}">${x.icon}${badge}</i><span>${x.name}</span></button>`;
      }).join('')}</div>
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
      const need = BIZ_UNLOCK[b.id] ?? 1;
      const lvLocked = a.progress.level < need;
      const can = a.chips >= cost && !max && !lvLocked;
      return `
        <div class="biz ${lv ? 'owned' : ''} ${prevOwned || lv ? '' : 'locked'}">
          <div class="biz-icon">${b.emoji}</div>
          <div class="biz-info">
            <div class="biz-name">${b.name} ${lv ? `<span class="lv">Lv.${lv}</span>` : ''}</div>
            <div class="biz-desc">${b.desc}</div>
            <div class="biz-inc">${lv ? `+${fmt(b.income * lv)} / 10초` : `레벨당 +${fmt(b.income)} / 10초`}</div>
          </div>
          <button class="biz-buy ${can ? 'primary' : ''}" data-biz="${b.id}" ${can ? '' : 'disabled'}>
            ${max ? 'MAX' : lvLocked ? `<small>🔒 잠김</small>Lv.${need}` : `<small>${lv ? '업그레이드' : '창업'}</small>${short(cost)}`}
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
    const need = RARITY_UNLOCK[item.rarity];
    const lvLocked = a.progress.level < need;
    const can = a.chips >= item.price && !lvLocked;
    const action = mode === 'shop'
      ? owned ? `<span class="tag">${worn ? '착용 중' : '보유'}</span>`
        : lvLocked ? `<button disabled>🔒 Lv.${need}</button>`
        : `<button class="${can ? 'primary' : ''}" data-buy="${item.id}" ${can ? '' : 'disabled'}>${short(item.price)}</button>`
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
    const items = ITEMS.filter((i) => i.slot === this.shopSlot && !i.hidden);
    this.screen.innerHTML = `
      ${this.header('🛍️ 명품관', `내 칩 ${fmt(a.chips)}`)}
      <button class="box-promo" data-go="box"><span>🎁</span><div><b>랜덤 박스</b><small>${BOX_PRICE}칩 · 꽝 없음 · 최대 1,000칩짜리 블랙 다이아</small></div><i>›</i></button>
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

  // ───────── 랜덤 박스 ─────────

  private goodCard(g: GoodDef, extra = '') {
    return `<div class="good" style="--gc:${g.color}"><span class="g-emoji">${g.emoji}</span><span class="g-name">${g.name}</span><span class="g-val">${fmt(g.value)}칩</span>${extra}</div>`;
  }

  private renderBox(a: AccountInfo) {
    const locked = a.progress.level < BOX_UNLOCK;
    const can1 = !locked && a.chips >= BOX_PRICE && !this.opening;
    const can10 = !locked && a.chips >= BOX_PRICE * BOX_BULK && !this.opening;
    const reveal = this.reveal
      ? `<div class="reveal ${this.reveal.length > 1 ? 'many' : ''}">${this.reveal
          .map((id, i) => {
            const g = GOOD_BY_ID[id];
            return `<div class="rv ${g.value >= 250 ? 'rare' : ''} ${g.value >= 1000 ? 'legend' : ''}" style="--gc:${g.color};--d:${i * 0.12}s"><span>${g.emoji}</span><b>${g.name}</b><small>${fmt(g.value)}칩</small></div>`;
          })
          .join('')}</div>
         <div class="rv-sum">합계 ${fmt(this.reveal.reduce((t, id) => t + GOOD_BY_ID[id].value, 0))}칩어치 · 박스 값 ${fmt(this.reveal.length * BOX_PRICE)}칩</div>`
      : `<div class="giftbox ${this.opening ? 'shake' : ''}"><div class="lid"></div><div class="body"></div><div class="ribbon"></div></div>`;
    this.screen.innerHTML = `
      ${this.header('🎁 랜덤 박스', `한 개 ${BOX_PRICE}칩 · 꽝 없음`)}
      <div class="box-stage">${reveal}</div>
      <div class="box-actions">
        ${locked ? `<p class="hint">🔒 Lv.${BOX_UNLOCK}부터 열 수 있어요</p>` : ''}
        <button class="${can1 ? 'primary' : ''}" data-open="1" ${can1 ? '' : 'disabled'}>1개 열기 · ${BOX_PRICE}칩</button>
        <button class="${can10 ? 'primary' : ''}" data-open="${BOX_BULK}" ${can10 ? '' : 'disabled'}>${BOX_BULK}개 열기 · ${fmt(BOX_PRICE * BOX_BULK)}칩</button>
      </div>
      <div class="bag-title">나오는 것 <span class="hint">비쌀수록 극악</span></div>
      <div class="odds">${GOODS.map((g) => `<div class="odd" style="--gc:${g.color}"><span>${g.emoji} ${g.name}</span><b>${fmt(g.value)}칩</b><em>${goodChance(g)}</em></div>`).join('')}</div>
      <div class="widget tip">💡 나온 수집품은 <b>온라인 장터</b>에서 고물상에 정가로 팔거나, 다른 사람에게 더 비싸게 팔 수 있어요.</div>
      <button class="ghost wide" data-go="market">🏪 온라인 장터로</button>`;
    this.bind();
    for (const b of this.screen.querySelectorAll<HTMLButtonElement>('[data-open]')) {
      b.onclick = () => {
        this.opening = true;
        this.reveal = null;
        this.net.send({ t: 'box:open', n: Number(b.dataset.open) });
        sfx.chip();
        this.render();
      };
    }
  }

  private showReveal(goods: string[]) {
    // 상자가 잠깐 흔들린 뒤 열린다
    setTimeout(() => {
      this.opening = false;
      this.reveal = goods;
      const best = Math.max(...goods.map((id) => GOOD_BY_ID[id].value));
      if (best >= 250) sfx.win(best / 50);
      else sfx.tick();
      if (this.open && this.app === 'box') this.render();
    }, 650);
  }

  // ───────── 온라인 장터 ─────────

  private renderMarket(a: AccountInfo) {
    const tabs: [MarketTab, string][] = [['buy', '사기'], ['mine', '내 판매'], ['goods', '내 수집품'], ['book', '도감']];
    let body = '';
    const list = profile.listings;
    if (this.marketTab === 'buy') {
      const others = list.filter((l) => !l.mine);
      body = others.length
        ? `<div class="mk-list">${others.map((l) => {
            const g = GOOD_BY_ID[l.good];
            const can = a.chips >= l.price;
            return `<div class="mk" style="--gc:${g.color}"><span class="g-emoji">${g.emoji}</span><div><b>${g.name}</b><small>${l.seller} · 정가 ${fmt(g.value)}</small></div>
              <button class="${can ? 'primary' : ''}" data-buyl="${l.id}" ${can ? '' : 'disabled'}>${short(l.price)}</button></div>`;
          }).join('')}</div>`
        : '<div class="empty-bag">아직 올라온 물건이 없어요</div>';
    } else if (this.marketTab === 'mine') {
      const mine = list.filter((l) => l.mine);
      body = mine.length
        ? `<div class="mk-list">${mine.map((l) => {
            const g = GOOD_BY_ID[l.good];
            return `<div class="mk" style="--gc:${g.color}"><span class="g-emoji">${g.emoji}</span><div><b>${g.name}</b><small>${fmt(l.price)}칩에 판매 중 · 팔리면 +${fmt(Math.floor(l.price * (1 - MARKET_FEE)))}</small></div>
              <button class="ghost" data-cancel="${l.id}">내리기</button></div>`;
          }).join('')}</div>`
        : '<div class="empty-bag">판매 중인 물건이 없어요<br/><small>내 수집품에서 올릴 수 있어요</small></div>';
    } else if (this.marketTab === 'goods') {
      const owned = GOODS.filter((g) => (a.goods[g.id] ?? 0) > 0);
      const total = owned.reduce((t, g) => t + g.value * a.goods[g.id], 0);
      body = owned.length
        ? `<div class="mk-sum">전부 고물상에 팔면 <b>${fmt(total)}칩</b> <button class="ghost" data-sellall>전부 팔기</button></div>
           <div class="mk-list">${owned.map((g) => `<div class="mk" style="--gc:${g.color}"><span class="g-emoji">${g.emoji}</span><div><b>${g.name} ×${a.goods[g.id]}</b><small>고물상 ${fmt(g.value)}칩</small></div>
              <div class="mk-btns"><button class="ghost" data-sell="${g.id}">팔기</button><button class="primary" data-list="${g.id}">장터에</button></div></div>`).join('')}</div>`
        : `<div class="empty-bag">수집품이 없어요<br/><button class="primary" data-go="box">🎁 랜덤 박스 열기</button></div>`;
    } else {
      const have = GOODS.filter((g) => (a.goods[g.id] ?? 0) > 0).length;
      body = `
        <div class="book-head">${a.collected ? '📜 도감 완성! 수집왕 배지를 받았어요' : `${have} / ${GOODS.length}종 모음`}</div>
        <div class="book">${GOODS.map((g) => this.goodCard(g, (a.goods[g.id] ?? 0) > 0 || a.collected ? '' : '<i class="g-lock">?</i>')).join('')}</div>
        <p class="hint">7종을 하나씩 바치면 <b>${fmt(COLLECTION_REWARD.chips)}칩</b>과 자랑템 <b>📜 수집왕 배지</b>를 줘요 (한 번만)</p>
        ${a.collected ? '' : `<button class="${have === GOODS.length ? 'primary' : ''} wide" data-claim ${have === GOODS.length ? '' : 'disabled'}>도감 완성하기</button>`}`;
    }
    this.screen.innerHTML = `
      ${this.header('🏪 온라인 장터', `내 칩 ${fmt(a.chips)} · 수수료 ${MARKET_FEE * 100}%`)}
      <nav class="ptabs">${tabs.map(([t, n]) => `<button data-mtab="${t}" class="${t === this.marketTab ? 'on' : ''}">${n}</button>`).join('')}</nav>
      ${body}`;
    this.bind();
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-mtab]')) {
      b.onclick = () => {
        this.marketTab = b.dataset.mtab as MarketTab;
        if (this.marketTab === 'buy' || this.marketTab === 'mine') this.net.send({ t: 'market:fetch' });
        this.render();
      };
    }
    for (const b of this.screen.querySelectorAll<HTMLButtonElement>('[data-buyl]')) b.onclick = () => { b.disabled = true; this.net.send({ t: 'market:buy', id: Number(b.dataset.buyl) }); sfx.chip(); };
    for (const b of this.screen.querySelectorAll<HTMLButtonElement>('[data-cancel]')) b.onclick = () => { b.disabled = true; this.net.send({ t: 'market:cancel', id: Number(b.dataset.cancel) }); };
    for (const b of this.screen.querySelectorAll<HTMLButtonElement>('[data-sell]')) b.onclick = () => { this.net.send({ t: 'goods:sell', good: b.dataset.sell!, qty: 1 }); sfx.chip(); };
    this.screen.querySelector<HTMLButtonElement>('[data-sellall]')?.addEventListener('click', () => {
      for (const g of GOODS) if ((a.goods[g.id] ?? 0) > 0) this.net.send({ t: 'goods:sell', good: g.id, qty: a.goods[g.id] });
      sfx.win(1);
    });
    for (const b of this.screen.querySelectorAll<HTMLButtonElement>('[data-list]')) {
      b.onclick = () => {
        const g = GOOD_BY_ID[b.dataset.list!];
        const raw = prompt(`${g.emoji} ${g.name} 판매 가격 (${fmt(g.value)} ~ ${fmt(g.value * MARKET_MAX_X)}칩)`, String(g.value * 2));
        if (raw === null) return;
        const price = Math.floor(Number(raw.replace(/[^0-9]/g, '')));
        if (!price) return this.banner('⚠️ 가격을 숫자로 적어 주세요', true);
        this.net.send({ t: 'market:list', good: g.id, price });
      };
    }
    this.screen.querySelector<HTMLButtonElement>('[data-claim]')?.addEventListener('click', () => {
      this.net.send({ t: 'collection:claim' });
      sfx.win(5);
    });
  }

  // ───────── 일일 무료 뽑기 ─────────

  private renderSpin(a: AccountInfo) {
    // 도는 중에 칩·수익 갱신으로 다시 그리면 바퀴가 결과로 툭 튄다: 멈출 때까지 그대로 둔다
    if (this.spinning && this.spinWon && this.screen.querySelector('.wheel')) return;
    const n = SPIN_PRIZES.length;
    const seg = 360 / n;
    const grad = SPIN_PRIZES.map((p, i) => `${p.color} ${i * seg}deg ${(i + 1) * seg}deg`).join(',');
    const labels = SPIN_PRIZES.map((p, i) => `<span class="wl" style="transform:rotate(${(i + 0.5) * seg}deg) translateY(-96px) rotate(${-(i + 0.5) * seg}deg)">${p.kind === 'box' ? '🎁' : p.kind === 'xp' ? '✨' : '🪙'}<b>${p.label}</b></span>`).join('');
    const can = a.extras.freeSpin && !this.spinning;
    const won = this.spinWon && !this.spinning ? SPIN_PRIZES[this.spinWon.index] : null;
    const goods = this.spinWon?.goods.length ? `<div class="spin-goods">${this.spinWon.goods.map((id) => GOOD_BY_ID[id].emoji).join(' ')}</div>` : '';
    this.screen.innerHTML = `
      ${this.header('🎡 무료 뽑기', '하루 한 번 · 매일 0시에 다시')}
      <div class="wheel-wrap">
        <div class="wheel-pin"></div>
        <div class="wheel" style="background:conic-gradient(${grad});transform:rotate(${this.wheelDeg}deg)">${labels}<div class="wheel-hub">NOVA</div></div>
      </div>
      ${won ? `<div class="spin-won">🎉 <b>${won.label}</b> 당첨!${goods}</div>` : ''}
      <button class="${can ? 'primary' : ''} wide spin-btn" data-spin ${can ? '' : 'disabled'}>${this.spinning ? '돌아가는 중…' : a.extras.freeSpin ? '🎡 돌리기 (무료)' : '오늘은 이미 돌렸어요'}</button>
      <div class="odds">${SPIN_PRIZES.map((p) => `<div class="odd" style="--gc:${p.color === '#3a3f52' ? '#9aa3b8' : p.color}"><span>${p.label}</span><b></b><em>${spinChance(p)}</em></div>`).join('')}</div>`;
    this.bind();
    this.screen.querySelector<HTMLButtonElement>('[data-spin]')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).disabled = true;
      this.spinning = true;
      this.spinWon = null;
      this.net.send({ t: 'spin:free' });
      sfx.chip();
      // 서버가 거절하면 (이미 돌림) 풀어 준다
      setTimeout(() => {
        if (this.spinning && !this.spinWon) {
          this.spinning = false;
          if (this.open && this.app === 'spin') this.render();
        }
      }, 3000);
    });
  }

  private spinTo(index: number, goods: string[]) {
    const seg = 360 / SPIN_PRIZES.length;
    // 바늘은 12시 방향: 칸 가운데가 위로 오게 여러 바퀴 돌린다
    const target = 360 - (index + 0.5) * seg;
    const base = this.wheelDeg - (this.wheelDeg % 360);
    this.wheelDeg = base + 360 * 6 + target;
    this.spinWon = { index, goods };
    const wheel = this.screen.querySelector<HTMLElement>('.wheel');
    if (wheel && this.open && this.app === 'spin') {
      wheel.style.transition = 'transform 4.2s cubic-bezier(.12,.75,.15,1)';
      wheel.style.transform = `rotate(${this.wheelDeg}deg)`;
    }
    sfx.spin(4);
    setTimeout(() => {
      this.spinning = false;
      const p = SPIN_PRIZES[index];
      sfx.win((p.kind === 'chips' && p.amount >= 200) || (p.kind === 'box' && p.amount >= 10) ? 3 : 1);
      if (this.open && this.app === 'spin') this.render();
      else this.banner(`🎡 무료 뽑기: ${p.label} 당첨!`);
    }, 4300);
  }

  // ───────── 업적 ─────────

  private renderAchv(a: AccountInfo) {
    const got = new Set(a.extras.achv);
    const rows = ACHIEVEMENTS.map((x) => {
      const v = Math.min(x.target, a.extras.stats[x.stat] ?? 0);
      const done = got.has(x.id);
      const pct = done ? 100 : Math.floor((v / x.target) * 100);
      return `<div class="achv ${done ? 'done' : ''}">
        <span class="a-icon">${done ? x.icon : '🔒'}</span>
        <div class="a-body"><b>${x.name}</b><small>${x.desc}</small>
          <div class="a-bar"><i style="width:${pct}%"></i></div>
          <small class="a-prog">${done ? '달성!' : `${fmt(v)} / ${fmt(x.target)}`}</small></div>
        <span class="a-rew">${done ? '✓' : `+${short(x.reward)}`}</span>
      </div>`;
    }).join('');
    this.screen.innerHTML = `
      ${this.header('🏅 업적', `${got.size} / ${ACHIEVEMENTS.length} 달성 · 달성하면 칩이 바로 들어와요`)}
      <div class="achv-list">${rows}</div>`;
    this.bind();
  }

  // ───────── 차고: 차 고르기 · 칠하기 · 레이스 전적 · 고스트 ─────────

  private renderGarage(a: AccountInfo) {
    const cur = carOf(a.look.equipped.car);
    const owned = [RENTAL, ...Object.values(CARS).filter((c) => c.id !== 'rental' && a.inventory.includes(c.id))];
    const paint = a.look.paint ?? {};
    const kmh = (c: typeof RENTAL) => Math.round(c.speed * 3.6);
    const cars = owned.map((c) => `<button class="g-car ${c.id === cur.id ? 'on' : ''}" data-car="${c.id}">
        <i style="background:${paintOf(c, paint)}"></i><b>${c.name}</b><small>최고 ${kmh(c)}km/h</small>${c.id === cur.id ? '<em>타는 중</em>' : ''}</button>`).join('');
    const sel = paint[cur.id] ?? 0;
    const swatches = CAR_PAINTS.map((p, i) => `<button class="g-paint ${i === sel ? 'on' : ''}" data-paint="${i}" title="${p.name}" style="background:${p.color || cur.color}">${i === 0 ? '<span>출고</span>' : ''}</button>`).join('');
    const st = profile.raceStats;
    const sec = (ms: number) => (ms ? `${(ms / 1000).toFixed(2)}초` : '-');
    const row = (r: NonNullable<typeof st>['me'], i?: number) => `<tr class="${r.me ? 'me' : ''}"><td>${i !== undefined ? i + 1 : ''}</td><td>${esc(r.nickname)}</td><td>${r.wins}</td><td>${r.podiums}</td><td>${r.races}</td><td>${sec(r.best)}</td></tr>`;
    const table = (rows: NonNullable<typeof st>['me'][], rank = false) =>
      rows.length ? `<table class="g-stats"><tr><th></th><th>이름</th><th>🥇</th><th>입상</th><th>판</th><th>최고</th></tr>${rows.map((r, i) => row(r, rank ? i : undefined)).join('')}</table>` : '<p class="hint">아직 기록이 없어요</p>';
    const ghosts = ghostList();
    this.screen.innerHTML = `
      ${this.header('🚗 차고', '차를 고르고 칠하고, 레이스 전적을 봐요')}
      <div class="g-sec"><h4>내 차</h4><div class="g-cars">${cars}</div>
        <p class="hint">새 차는 상점의 '차' 칸에서 사요. 메뉴의 🏎️ 노바 서킷에서 타요.</p></div>
      <div class="g-sec"><h4>🎨 ${esc(cur.name)} 칠하기 <small>${CAR_PAINTS[sel].name}</small></h4>
        <div class="g-paints">${swatches}</div>
        <p class="hint">한 번 칠할 때 ${fmt(PAINT_COST)}칩 · 출고 색으로 돌리기는 무료 · 친구들에게도 보여요</p></div>
      <div class="g-sec"><h4>🏁 레이스 전적</h4>
        ${st ? `<div class="g-me"><div><b>${st.me.wins}</b><small>우승</small></div><div><b>${st.me.podiums}</b><small>입상</small></div><div><b>${st.me.races}</b><small>참가</small></div><div><b>${sec(st.me.best)}</b><small>최고 기록</small></div></div>
        <h5>지금 방 친구들</h5>${table(st.room)}
        <h5>전체 우승 순위</h5>${table(st.top, true)}` : '<p class="hint">불러오는 중…</p>'}</div>
      <div class="g-sec"><h4>👻 고스트 기록 <small>이 기기에 저장</small></h4>
        ${ghosts.length ? ghosts.map((g) => `<div class="g-ghost"><span>${carOf(g.car).name}</span><b>${sec(g.ms)}</b><button class="small ghost" data-unghost="${g.car}">지우기</button></div>`).join('') : '<p class="hint">혼자 서킷을 한 바퀴 돌면 최고 기록이 고스트로 남아요. 다음 바퀴부터 반투명 차가 그 기록대로 같이 달려요.</p>'}</div>`;
    this.bind();
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-car]')) {
      b.onclick = () => {
        const id = b.dataset.car!;
        this.net.send({ t: 'inv:equip', slot: 'car', item: id === 'rental' ? null : id });
        sfx.chip();
      };
    }
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-paint]')) {
      b.onclick = () => {
        const i = Number(b.dataset.paint);
        if (i === sel) return;
        if (i && a.chips < PAINT_COST) return this.banner(`칠하려면 ${fmt(PAINT_COST)}칩이 필요해요`, true);
        this.net.send({ t: 'car:paint', car: cur.id, paint: i });
        sfx.coin();
      };
    }
    for (const b of this.screen.querySelectorAll<HTMLElement>('[data-unghost]')) {
      b.onclick = () => {
        clearGhost(b.dataset.unghost);
        this.render();
      };
    }
  }
}
