import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { ServerMsg } from '../../shared/protocol.ts';
import { Bar, resetBarMemory } from '../src/bar.ts';
import { BAR } from '../../shared/world.ts';
import { BAR_RULES, drinkOf, eulReul } from '../../shared/drinks.ts';

test('바: 바 앞에서만 주문, 한 턴 쏘기는 사람 수만큼, 콤프는 최근에 건 사람에게 무료 한 잔', () => {
  mock.timers.enable({ apis: ['Date'] });
  resetBarMemory();
  try {
    const all: ServerMsg[] = [];
    const mine: [string, ServerMsg][] = [];
    const chips = new Map([['a', 1000], ['b', 1000], ['c', 100]]);
    const pos = new Map([['a', { x: BAR.x + 2, z: BAR.z }], ['b', { x: 0, z: 0 }], ['c', { x: BAR.x + 1, z: BAR.z + 1 }]]);
    const bar = new Bar({
      broadcast: (m) => all.push(m), sendTo: (p, m) => mine.push([p, m]), system: () => {},
      spend: (p, n) => (chips.get(p)! >= n ? (chips.set(p, chips.get(p)! - n), true) : false),
      nameOf: (p) => p, onlineIds: () => ['a', 'b', 'c'], posOf: (p) => pos.get(p) ?? null, open: () => true, key: (p) => p,
    });
    assert.equal(bar.order('b', 'beer', false), '바 앞에서 주문할 수 있어요');
    assert.equal(eulReul('생맥주'), '생맥주를');
    assert.equal(eulReul('샴페인'), '샴페인을');
    assert.equal(bar.order('a', 'nope', false), '없는 음료예요');
    assert.equal(bar.order('a', 'mojito', false), null);
    assert.equal(chips.get('a'), 1000 - 120);
    // 너무 빨리 또 주문
    assert.match(bar.order('a', 'beer', false)!, /만드는 중/);
    mock.timers.tick(BAR_RULES.cooldownMs);
    // 한 턴 쏘기: 3명 × 40
    assert.equal(bar.order('a', 'beer', true), null);
    assert.equal(chips.get('a'), 880 - 120);
    assert.deepEqual((all.at(-1) as Extract<ServerMsg, { t: 'drink' }>).ids, ['a', 'b', 'c']);
    // 칩 부족
    assert.equal(bar.order('c', 'martini', false), '칩이 부족해요');
    // 콤프: 최근에 300칩 이상 건 사람은 200칩 이하 한 잔이 무료 (10분에 한 번)
    bar.bet('c', 150);
    bar.bet('c', 150);
    assert.equal(bar.order('c', 'martini', false), null);
    assert.equal(chips.get('c'), 100);
    const ok = mine.filter(([p, m]) => p === 'c' && m.t === 'drink:ok').at(-1)![1] as Extract<ServerMsg, { t: 'drink:ok' }>;
    assert.equal(ok.comp, true);
    mock.timers.tick(BAR_RULES.cooldownMs);
    assert.equal(bar.order('c', 'martini', false), '칩이 부족해요');
    // 샴페인은 콤프 안 됨
    assert.equal(drinkOf('champagne')!.price > BAR_RULES.compMax, true);
    // 들어온 사람에게 들고 있는 음료를 알려준다
    mine.length = 0;
    bar.sendState('b');
    assert.equal(mine.filter(([, m]) => m.t === 'drink').length, 3);
  } finally {
    mock.timers.reset();
  }
});
