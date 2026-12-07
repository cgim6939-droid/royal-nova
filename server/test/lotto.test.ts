import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { ServerMsg } from '../../shared/protocol.ts';
import { Lotto } from '../src/lotto.ts';
import { LOTTO, lottoPrize } from '../../shared/lotto.ts';

function setup() {
  const msgs: [string, ServerMsg][] = [];
  const chips = new Map<string, number>([['a', 1000], ['b', 1000], ['c', 50]]);
  const l = new Lotto({
    sendTo: (p, m) => msgs.push([p, m]), onlineIds: () => ['a', 'b', 'c'], system: () => {},
    spend: (p, n) => ((chips.get(p) ?? 0) >= n ? (chips.set(p, chips.get(p)! - n), true) : false),
    credit: (p, n) => chips.set(p, (chips.get(p) ?? 0) + n), nameOf: (p) => p,
  }, { firstMs: 1000, everyMs: 10_000 });
  return { msgs, chips, l };
}

test('행운 추첨: 두 명 이상 사면 한 명이 판돈+보너스를 받는다', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { msgs, chips, l } = setup();
    assert.equal(l.buy('a'), '지금은 추첨권을 팔지 않아요');
    mock.timers.tick(1000);
    assert.equal(l.buy('a'), null);
    assert.equal(l.buy('a'), null);
    assert.equal(l.buy('b'), null);
    assert.equal(l.buy('c'), '칩이 부족해요');
    for (let i = 0; i < 3; i++) l.buy('a');
    assert.match(l.buy('a')!, /5장까지/);
    const mine = msgs.filter(([p, m]) => p === 'a' && m.t === 'lotto').at(-1)![1] as Extract<ServerMsg, { t: 'lotto' }>;
    assert.deepEqual([mine.v.mine, mine.v.tickets, mine.v.buyers], [5, 6, 2]);
    const prize = lottoPrize(6, 2);
    assert.equal(prize, 600 + LOTTO.seed + 60);
    mock.timers.tick(LOTTO.sellMs);
    const draw = msgs.find(([, m]) => m.t === 'lotto:draw')![1] as Extract<ServerMsg, { t: 'lotto:draw' }>;
    assert.equal(draw.amount, prize);
    // 연출이 끝나야 칩을 준다
    assert.equal(chips.get('a')! + chips.get('b')!, 2000 - 600);
    mock.timers.tick(LOTTO.drawMs);
    assert.equal(chips.get('a')! + chips.get('b')!, 2000 - 600 + prize);
    assert.equal(chips.get(draw.winner), 1000 - (draw.winner === 'a' ? 500 : 100) + prize);
    assert.equal(l.busy(), false);
    l.dispose();
  } finally {
    mock.timers.reset();
  }
});

test('행운 추첨: 혼자 샀으면 취소하고 돌려준다, 방이 닫히면 돌려준다', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { chips, l } = setup();
    mock.timers.tick(1000);
    l.buy('a');
    l.buy('a');
    mock.timers.tick(LOTTO.sellMs);
    assert.equal(chips.get('a'), 1000);
    assert.equal(l.busy(), false);
    mock.timers.tick(10_000);
    l.buy('b');
    l.dispose();
    assert.equal(chips.get('b'), 1000);
  } finally {
    mock.timers.reset();
  }
});
