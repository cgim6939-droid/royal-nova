import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { ServerMsg } from '../../shared/protocol.ts';
import { Fever } from '../src/fever.ts';
import { FEVER } from '../../shared/fever.ts';

test('피버 타임: 할 수 있는 테이블 하나에 1분 동안 당첨금 보너스, 끝나면 없음', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const msgs: ServerMsg[] = [];
    const mine: ServerMsg[] = [];
    const chips = new Map<string, number>();
    let games: ('slots' | 'holdem' | 'roulette')[] = [];
    const f = new Fever({
      broadcast: (m) => msgs.push(m), sendTo: (_p, m) => mine.push(m), system: () => {},
      credit: (p, n) => chips.set(p, (chips.get(p) ?? 0) + n), betCap: () => 100,
      playable: () => games, tableName: (g) => g,
    }, { firstMs: 1000, everyMs: 5000 });
    // 아무도 없으면 (할 수 있는 게임이 없으면) 건너뛴다
    mock.timers.tick(1000);
    assert.equal(msgs.length, 0);
    // 홀덤은 걸리지 않는다
    games = ['holdem', 'slots'];
    mock.timers.tick(5000);
    const on = msgs.at(-1) as Extract<ServerMsg, { t: 'fever' }>;
    assert.equal(on.game, 'slots');
    assert.equal(on.left, FEVER.liveMs);
    // 다른 테이블 당첨은 보너스 없음, 피버 테이블은 25% (한도까지)
    assert.equal(f.won('a', 'roulette', 200), 0);
    assert.equal(f.won('a', 'slots', 200), 50);
    assert.equal(f.won('a', 'slots', 10_000), 100);
    assert.equal(chips.get('a'), 150);
    assert.equal(mine.filter((m) => m.t === 'fever:bonus').length, 2);
    // 끝나면 꺼지고 보너스도 없다
    mock.timers.tick(FEVER.liveMs);
    assert.equal((msgs.at(-1) as Extract<ServerMsg, { t: 'fever' }>).game, null);
    assert.equal(f.won('a', 'slots', 200), 0);
    // 다음 피버는 바로 전 테이블을 피한다
    games = ['slots', 'roulette'];
    mock.timers.tick(5000);
    assert.equal((msgs.at(-1) as Extract<ServerMsg, { t: 'fever' }>).game, 'roulette');
    f.dispose();
  } finally {
    mock.timers.reset();
  }
});
