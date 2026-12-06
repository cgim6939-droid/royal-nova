import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountStore } from '../src/db.ts';
import { BOX_PRICE, GOODS, MARKET_FEE, rollGood } from '../../shared/boxes.ts';
import { GAME_UNLOCK, maxBet } from '../../shared/limits.ts';
import { rollMissions } from '../../shared/progress.ts';

test('랜덤 박스: 꽝 없음, 비쌀수록 드묾, 기대값은 박스 값보다 한참 낮음', () => {
  const total = GOODS.reduce((t, g) => t + g.weight, 0);
  assert.equal(total, 100_000);
  for (let i = 1; i < GOODS.length; i++) {
    assert.ok(GOODS[i].value > GOODS[i - 1].value && GOODS[i].weight < GOODS[i - 1].weight, GOODS[i].name);
  }
  const ev = GOODS.reduce((t, g) => t + (g.value * g.weight) / total, 0);
  assert.ok(ev < BOX_PRICE * 0.5, `기대값 ${ev}`);
  assert.equal(GOODS[0].value, 10);
  assert.equal(GOODS.at(-1)!.value, 1000);
  assert.equal(rollGood(0).id, GOODS[0].id);
  assert.equal(rollGood(0.999999).id, GOODS.at(-1)!.id);
});

test('박스 열기 · 고물상 · 장터 거래 · 도감', () => {
  const s = new AccountStore(':memory:');
  const a = s.register('boxer', 'pw1234', '박스') as { id: number };
  const b = s.register('buyer', 'pw1234', '손님') as { id: number };
  assert.equal(s.openBoxes(a.id, 1, 1), 'Lv.2부터 할 수 있어요');
  assert.equal(s.openBoxes(a.id, 3), '1개나 10개씩 열 수 있어요');
  const got = s.openBoxes(a.id, 10) as string[];
  assert.equal(got.length, 10);
  assert.equal(s.getChips(a.id), 1000 - BOX_PRICE * 10);
  const goods = s.goods(a.id);
  assert.equal(Object.values(goods).reduce((t, n) => t + n, 0), 10);

  // 고물상: 정가로
  const one = got[0];
  const value = GOODS.find((g) => g.id === one)!.value;
  const before = s.getChips(a.id);
  assert.equal(s.sellGoods(a.id, one, 1), value);
  assert.equal(s.getChips(a.id), before + value);
  assert.equal(s.sellGoods(a.id, one, 999), '수집품이 모자라요');

  // 장터: 정가보다 싸게는 못 올림, 팔리면 수수료 5%
  const left = Object.keys(s.goods(a.id))[0];
  const lv = GOODS.find((g) => g.id === left)!.value;
  assert.match(s.listGood(a.id, left, lv - 1) as string, /사이로/);
  assert.equal(s.listGood(a.id, left, lv * 3), null);
  const [listing] = s.listings(b.id);
  assert.equal(listing.mine, false);
  assert.equal(s.buyListing(a.id, listing.id), '내 물건은 살 수 없어요');
  const sellerBefore = s.getChips(a.id);
  const buyerBefore = s.getChips(b.id);
  const r = s.buyListing(b.id, listing.id);
  assert.equal(typeof r, 'object');
  assert.equal(s.getChips(b.id), buyerBefore - lv * 3);
  assert.equal(s.getChips(a.id), sellerBefore + Math.floor(lv * 3 * (1 - MARKET_FEE)));
  assert.equal(s.goods(b.id)[left], 1);
  assert.equal(s.buyListing(b.id, listing.id), '이미 팔렸어요');

  // 올렸다 내리면 돌아온다
  const k = Object.keys(s.goods(a.id))[0];
  const n0 = s.goods(a.id)[k];
  s.listGood(a.id, k, GOODS.find((g) => g.id === k)!.value);
  const mine = s.listings(a.id).find((l) => l.mine)!;
  assert.equal(s.cancelListing(b.id, mine.id), '이미 팔렸거나 없는 물건이에요');
  assert.equal(s.cancelListing(a.id, mine.id), null);
  assert.equal(s.goods(a.id)[k], n0);

  // 도감: 모자라면 안 되고, 다 모으면 한 번만
  assert.match(s.claimCollection(a.id) as string, /아직 없는/);
  for (const g of GOODS) (s as unknown as { addGood(id: number, g: string, n: number): void }).addGood(a.id, g.id, 1);
  const c0 = s.getChips(a.id);
  assert.equal(s.claimCollection(a.id), null);
  assert.equal(s.getChips(a.id), c0 + 3000);
  assert.ok(s.profile(a.id).inventory.includes('collector'));
  assert.equal(s.claimCollection(a.id), '이미 도감을 완성했어요');
  // 비매품은 상점에서 못 산다
  assert.equal(s.buyItem(b.id, 'collector'), '없는 상품이에요');
});

test('레벨 제한: 베팅 한도, 게임·사업·상품 잠금, 미션은 열린 게임만', () => {
  assert.equal(maxBet(1), 200);
  assert.ok(maxBet(10) > maxBet(5) && maxBet(50) > maxBet(20));
  assert.equal(GAME_UNLOCK.slots, 1);
  assert.ok(GAME_UNLOCK.tower > GAME_UNLOCK.mines && GAME_UNLOCK.crash > 10);
  const s = new AccountStore(':memory:');
  const a = s.register('lowlv', 'pw1234', '뉴비') as { id: number };
  s.credit(a.id, 10_000_000);
  assert.equal(s.buyBusiness(a.id, 'blog', 1), 'Lv.3부터 할 수 있어요');
  assert.equal(s.buyBusiness(a.id, 'resell', 1), null);
  assert.equal(s.buyItem(a.id, 'crown', 1), 'Lv.25부터 할 수 있어요');
  assert.equal(s.buyItem(a.id, 'bandana', 1), null);
  for (let i = 0; i < 200; i++) {
    for (const m of rollMissions(1, Math.random)) {
      if (m.k === 'play') assert.ok(GAME_UNLOCK[m.g!] <= 1, m.g);
      if (m.k === 'variety') assert.ok(m.target <= 4);
    }
  }
});
