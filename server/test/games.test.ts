// 새 게임들: 규칙 계산 + 가짜 방(host)으로 무작위 플레이를 돌려 칩이 새거나 멈추지 않는지 본다.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { blackjackValue } from '../../shared/cards.ts';
import { bestHand, compareHands } from '../../shared/holdem.ts';
import {
  KENO_PAY, PLINKO_PAY, crapsSettle, crashPoint, dealBaccarat, minesMultiplier, rouletteWins, slotWins,
} from '../../shared/games.ts';
import type { ServerMsg } from '../../shared/protocol.ts';
import type { GameHost } from '../src/room.ts';
import { Blackjack, Hilo, Keno, Mines, Plinko, Slots, Tower, VideoPoker } from '../src/games/solo.ts';
import { Baccarat, Crash, DragonTiger, HorseRace, MoneyWheel, Roulette } from '../src/games/rounds.ts';
import {
  TOWER_CFG, TOWER_FLOORS, VPOKER_PAY, WHEEL_KINDS, WHEEL_N, WHEEL_SEGMENTS, dragonPayout, dragonWinner, pokerHand, towerMultiplier,
  type TowerState, type VpokerState,
} from '../../shared/games.ts';
import { Holdem } from '../src/games/holdem.ts';
import type { HoldemView } from '../../shared/holdem.ts';

const C = (s: string) => {
  const r = { A: 14, K: 13, Q: 12, J: 11, T: 10 }[s[0]] ?? Number(s[0]);
  return { r, s: 'shdc'.indexOf(s[1]) };
};
const H = (s: string) => s.split(' ').map(C);

test('족보 비교', () => {
  assert.equal(bestHand(H('As Ks Qs Js Ts 2d 3c')).name, '스트레이트 플러시');
  assert.equal(bestHand(H('Ah 2d 3c 4s 5h 9d Kc')).name, '스트레이트');
  assert.equal(bestHand(H('Ah Ad Ac Kd Kc 2s 3s')).name, '풀하우스');
  assert.equal(bestHand(H('2h 2d 5c 5s 9h 9d Kc')).name, '투페어');
  // 같은 원페어면 키커로
  assert.equal(compareHands(bestHand(H('Ah Ad Kc 7s 4h 3d 2c')), bestHand(H('Ah Ad Qc 7s 4h 3d 2c'))), 1);
  // 휠 스트레이트 < 6하이 스트레이트
  assert.equal(compareHands(bestHand(H('Ah 2d 3c 4s 5h Jd Kc')), bestHand(H('6h 2d 3c 4s 5h Jd Kc'))), -1);
  assert.equal(compareHands(bestHand(H('Ah Kd 3c 4s 5h Jd 9c')), bestHand(H('Ac Kh 3c 4s 5h Jd 9c'))), 0);
});

test('규칙 계산', () => {
  assert.deepEqual(blackjackValue(H('Ah Kd')), { total: 21, soft: true });
  assert.equal(blackjackValue(H('Ah Ad 9c')).total, 21);
  assert.equal(minesMultiplier(3, 0), 1);
  assert.ok(minesMultiplier(3, 1) > 1 && minesMultiplier(3, 1) < 1.2);
  assert.ok(rouletteWins({ type: 'red' }, 1) && !rouletteWins({ type: 'red' }, 0));
  assert.ok(rouletteWins({ type: 'column', value: 1 }, 34) && rouletteWins({ type: 'dozen', value: 3 }, 25));
  assert.equal(crapsSettle('pass', 10, null, 7), 20);
  assert.equal(crapsSettle('pass', 10, null, 6), null);
  assert.equal(crapsSettle('pass', 10, 6, 6), 20);
  assert.equal(crapsSettle('dontpass', 10, null, 12), 10);
  assert.equal(crapsSettle('field', 10, null, 12), 30);
  assert.equal(crashPoint(0), 1);
  assert.equal(crashPoint(0.5), 1.88);
  assert.deepEqual(slotWins([[5, 5, 5], [5, 5, 5], [5, 5, 5]]).length, 5);
  for (const k of Object.keys(PLINKO_PAY)) assert.equal(PLINKO_PAY[k as 'low'].length, 13);
  assert.equal(Object.keys(KENO_PAY).length, 10);
  // 바카라: 3번째 카드 규칙이 끝까지 돈다
  let n = 0;
  for (let i = 0; i < 2000; i++) {
    const deck = [C('2h'), C('3d'), C('4c'), C('5s'), C('6h'), C('7d'), C('8c'), C('9s'), C('Td'), C('Ah')];
    const d = dealBaccarat(() => deck[(n++ * 7) % deck.length]);
    assert.ok(d.player.length >= 2 && d.player.length <= 3 && d.banker.length <= 3);
  }
});

/** 칩 장부가 있는 가짜 방 */
function fakeHost(players: string[], start = 100_000) {
  const chips = new Map(players.map((p) => [p, start]));
  const sent: { to: string; msg: ServerMsg }[] = [];
  const host: GameHost = {
    broadcast: (msg) => players.forEach((p) => sent.push({ to: p, msg })),
    system: () => {},
    spend: (p, a) => {
      const c = chips.get(p)!;
      if (!Number.isInteger(a) || a <= 0 || c < a) return false;
      chips.set(p, c - a);
      return true;
    },
    betCap: () => 1e12,
    botWin: (_p: string, n: number) => n,
    jackpot: () => 0,
    refund: (p, a) => host.credit(p, a),
    credit: (p, a) => {
      assert.ok(Number.isInteger(a) && a >= 0, `credit 정수 아님: ${a}`);
      chips.set(p, chips.get(p)! + a);
    },
    sendTo: (to, msg) => sent.push({ to, msg }),
    nameOf: (p) => p,
    onlineIds: () => players,
  };
  return { host, chips, sent, total: () => [...chips.values()].reduce((a, b) => a + b, 0) };
}

test('혼자 하는 게임 무작위 플레이', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { host, chips } = fakeHost(['a']);
    const games = { slots: new Slots(host), plinko: new Plinko(host), mines: new Mines(host), keno: new Keno(host), hilo: new Hilo(host), bj: new Blackjack(host) };
    for (let i = 0; i < 400; i++) {
      games.slots.action('a', 'spin', { amount: 50 });
      games.plinko.action('a', 'drop', { amount: 10, risk: ['low', 'mid', 'high'][i % 3] });
      games.keno.action('a', 'play', { amount: 10, picks: [1, 5, 9, 13, 17].slice(0, 1 + (i % 5)) });
      games.mines.action('a', 'start', { amount: 10, mines: 1 + (i % 10) });
      for (let k = 0; k < 3; k++) games.mines.action('a', 'reveal', { cell: (i * 7 + k * 3) % 25 });
      games.mines.action('a', 'cashout', {});
      games.hilo.action('a', 'start', { amount: 10 });
      const hs = games.hilo.state('a') as { card: { r: number } };
      games.hilo.action('a', hs.card.r >= 8 ? 'lo' : 'hi', {});
      games.hilo.action('a', 'cashout', {});
      games.bj.action('a', 'deal', { amount: 20 });
      for (let k = 0; k < 4; k++) games.bj.action('a', ['hit', 'stand', 'double', 'split'][(i + k) % 4], {});
      games.bj.action('a', 'stand', {});
      mock.timers.tick(5000);
    }
    // 잘못된 입력
    assert.ok(games.slots.action('a', 'spin', { amount: 7 }));
    assert.ok(games.keno.action('a', 'play', { amount: 10, picks: [] }));
    assert.ok(games.mines.action('a', 'start', { amount: 10, mines: 25 }));
    assert.ok(games.plinko.action('a', 'drop', { amount: -5, risk: 'low' }));
    const left = chips.get('a')!;
    assert.ok(left > 0 && Number.isInteger(left), `칩: ${left}`);
  } finally {
    mock.timers.reset();
  }
});

test('공유 라운드 게임: 베팅 → 진행 → 정산', async () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { host, chips, total } = fakeHost(['a', 'b']);
    const roulette = new Roulette(host);
    const bac = new Baccarat(host);
    const crash = new Crash(host);
    const horse = new HorseRace(host);
    const before = total();
    for (let round = 0; round < 30; round++) {
      roulette.action('a', 'bet', { type: 'red', amount: 100 });
      roulette.action('b', 'bet', { type: 'straight', value: round % 37, amount: 10 });
      bac.action('a', 'bet', { side: 'banker', amount: 100 });
      bac.action('b', 'bet', { side: 'tie', amount: 10 });
      crash.action('a', 'bet', { amount: 100, auto: 1.5 });
      crash.action('b', 'bet', { amount: 100 });
      horse.action('a', 'bet', { horse: round % 6, amount: 50 });
      await roulette.action('a', 'go', {});
      await bac.action('a', 'go', {});
      await crash.action('a', 'go', {});
      await horse.action('a', 'go', {});
      const idle = () => [roulette, bac, crash, horse].every((g) => (g.state() as { phase: string }).phase === 'betting');
      for (let t = 0; t < 1500 && (t < 20 || !idle()); t++) {
        mock.timers.tick(100);
        if (t === 15) crash.action('b', 'cashout', {});
      }
      assert.equal((roulette.state() as { phase: string }).phase, 'betting', `라운드 ${round} 룰렛이 베팅으로 안 돌아옴`);
      assert.equal((horse.state() as { phase: string }).phase, 'betting', `라운드 ${round} 경마`);
      assert.equal((crash.state() as { phase: string }).phase, 'betting', `라운드 ${round} 크래시`);
    }
    assert.notEqual(total(), before, '돈이 오가야 함');
    for (const c of chips.values()) assert.ok(Number.isInteger(c) && c >= 0);
    // 베팅 취소는 전액 환불
    const a0 = chips.get('a')!;
    roulette.action('a', 'bet', { type: 'odd', amount: 70 });
    roulette.action('a', 'clear', {});
    assert.equal(chips.get('a'), a0);
    roulette.dispose();
  } finally {
    mock.timers.reset();
  }
});

test('홀덤: 봇과 무작위로 150판, 칩 보존', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { host, chips } = fakeHost(['a', 'b'], 50_000);
    const h = new Holdem(host);
    assert.equal(h.action('a', 'sit', { amount: 2000 }), null);
    assert.equal(h.action('b', 'sit', { amount: 3000 }), null);
    h.action('a', 'bot', {});
    h.action('a', 'bot', {});
    const view = () => h.state('a') as HoldemView;
    const tableChips = () => view().seats.reduce((t, s) => t + (s ? s.stack : 0), 0) + view().pot;
    let hands = 0;
    let lastHand = 0;
    for (let step = 0; step < 60_000 && hands < 150; step++) {
      const v = view();
      if (v.hand !== lastHand) {
        lastHand = v.hand;
        hands++;
      }
      const seat = v.toAct >= 0 ? v.seats[v.toAct] : null;
      if (seat?.pid) {
        const r = (step * 2654435761) % 100;
        const act = r < 15 ? 'fold' : r < 55 ? 'call' : r < 75 ? 'check' : r < 95 ? 'raise' : 'allin';
        const err = h.action(seat.pid, act, { to: v.currentBet + v.minRaise * (1 + (r % 3)) });
        if (err) h.action(seat.pid, v.currentBet > (seat.bet ?? 0) ? 'call' : 'check', {});
      } else mock.timers.tick(500);
      // 사람이 다 잃으면 다시 앉힌다
      for (const p of ['a', 'b']) {
        if (!view().seats.some((s) => s?.pid === p) && chips.get(p)! >= 500) h.action(p, 'sit', { amount: 500 });
      }
    }
    assert.ok(hands >= 150, `판이 멈춤: ${hands}판`);
    // 중간에 일어나면 남은 스택을 돌려받는다
    h.action('a', 'stand', {});
    h.action('b', 'stand', {});
    for (let i = 0; i < 200; i++) mock.timers.tick(500);
    assert.ok(!view().seats.some((s) => s?.pid));
    for (const c of chips.values()) assert.ok(Number.isInteger(c) && c >= 0);
    assert.ok(tableChips() >= 0);
  } finally {
    mock.timers.reset();
  }
});

test('홀덤: 사람 둘만, 칩 총합이 그대로', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { host, total } = fakeHost(['a', 'b', 'c'], 10_000);
    const start = total();
    const h = new Holdem(host);
    h.action('a', 'sit', { amount: 1000 });
    h.action('b', 'sit', { amount: 1000 });
    h.action('c', 'sit', { amount: 300 });
    const view = () => h.state('a') as HoldemView;
    for (let step = 0; step < 20_000; step++) {
      const v = view();
      const seat = v.toAct >= 0 ? v.seats[v.toAct] : null;
      if (seat?.pid) {
        const r = (step * 40503) % 10;
        const err = h.action(seat.pid, r < 2 ? 'fold' : r < 5 ? 'call' : r < 7 ? 'check' : r < 9 ? 'raise' : 'allin', { to: v.currentBet + v.minRaise });
        if (err) h.action(seat.pid, 'call', {});
      } else mock.timers.tick(700);
      if (view().street === 'waiting' && step > 15_000) break;
    }
    for (const p of ['a', 'b', 'c']) h.action(p, 'stand', {});
    for (let i = 0; i < 40; i++) mock.timers.tick(500);
    assert.equal(total(), start, '사람끼리만 하면 칩 총합이 같아야 함');
  } finally {
    mock.timers.reset();
  }
});

test('머니 휠: 칸 구성과 정산', async () => {
  // 칸 수가 정의와 같고, 배수 × 칸 수가 전체 칸 수를 넘지 않는다 (집이 손해 보지 않음)
  assert.equal(WHEEL_SEGMENTS.length, WHEEL_N);
  for (const k of WHEEL_KINDS) {
    assert.equal(WHEEL_SEGMENTS.filter((x) => x === k.id).length, k.count);
    assert.ok(k.mult * k.count <= WHEEL_N, k.id);
  }
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { host, chips, sent } = fakeHost(['a']);
    const wheel = new MoneyWheel(host);
    assert.ok(wheel.action('a', 'bet', { kind: 'x5', amount: 10 }), '없는 칸은 거절');
    for (let round = 0; round < 40; round++) {
      const c0 = chips.get('a')!;
      wheel.action('a', 'bet', { kind: 'x2', amount: 100 });
      wheel.action('a', 'bet', { kind: 'x20', amount: 10 });
      await wheel.action('a', 'go', {});
      for (let t = 0; t < 120 && (wheel.state() as { phase: string }).phase !== 'betting'; t++) mock.timers.tick(100);
      const last = (wheel.state() as { last: { kind: string } }).last;
      const won = last.kind === 'x2' ? 200 : last.kind === 'x20' ? 200 : 0;
      assert.equal(chips.get('a'), c0 - 110 + won, `라운드 ${round}: ${last.kind}`);
    }
    assert.ok(sent.some((m) => (m.msg as { e?: { kind?: string } }).e?.kind === 'spin'));
    wheel.dispose();
  } finally {
    mock.timers.reset();
  }
});

test('비디오 포커: 족보 판정과 정산', () => {
  const H = (s: string) => pokerHand(s.split(' ').map(C));
  assert.equal(H('As Ks Qs Js Ts'), 'royal');
  assert.equal(H('9h 8h 7h 6h 5h'), 'sflush');
  assert.equal(H('Ah 2h 3h 4h 5h'), 'sflush');
  assert.equal(H('9s 9h 9d 9c 2s'), 'four');
  assert.equal(H('3s 3h 3d 2c 2s'), 'full');
  assert.equal(H('2d 7d 9d Jd Kd'), 'flush');
  assert.equal(H('Ac 2d 3h 4s 5c'), 'straight');
  assert.equal(H('Ts Jd Qh Ks Ac'), 'straight');
  assert.equal(H('Qs Kd Ah 2s 3c'), 'none', 'Q-K-A-2-3 은 스트레이트 아님');
  assert.equal(H('7s 7h 7d Kc 2s'), 'three');
  assert.equal(H('7s 7h 4d 4c 2s'), 'twopair');
  assert.equal(H('Js Jh 4d 8c 2s'), 'jacks');
  assert.equal(H('Ts Th 4d 8c 2s'), 'none', '10 페어는 본전도 아님');

  const { host, chips, total } = fakeHost(['a']);
  const vp = new VideoPoker(host);
  assert.equal(vp.action('a', 'draw', { held: [] }), '먼저 카드를 받으세요');
  const start = total();
  let paid = 0, bet = 0;
  for (let i = 0; i < 400; i++) {
    assert.equal(vp.action('a', 'deal', { amount: 10 }), null);
    bet += 10;
    assert.equal(vp.action('a', 'deal', { amount: 10 }), '먼저 카드를 바꾸세요');
    const s = vp.state('a') as VpokerState & { deck?: unknown };
    assert.equal(s.deck, undefined, '남은 덱은 보내지 않는다');
    assert.equal(s.cards.length, 5);
    const held = s.cards.map((_, k) => k % 2 === 0);
    const before = s.cards;
    vp.action('a', 'draw', { held });
    const after = vp.state('a') as VpokerState;
    held.forEach((h, k) => h && assert.deepEqual(after.cards[k], before[k], '잡은 카드는 그대로'));
    assert.equal(new Set(after.cards.map((c) => `${c.r}${c.s}`)).size, 5, '같은 카드가 두 번 나오지 않음');
    assert.equal(after.won, 10 * VPOKER_PAY[pokerHand(after.cards)]);
    paid += after.won;
  }
  assert.equal(total(), start - bet + paid);
  // 고르는 중에 나가면 지금 패로 정산
  vp.action('a', 'deal', { amount: 10 });
  const c0 = chips.get('a')!;
  vp.leave('a');
  const end = vp.state('a') as VpokerState;
  assert.equal(end.phase, 'done');
  assert.equal(chips.get('a'), c0 + end.won);
});

test('타워: 배수, 함정, 캐시아웃', () => {
  assert.equal(towerMultiplier('mid', 0), 1);
  assert.equal(towerMultiplier('mid', 1), 1.41);
  assert.ok(towerMultiplier('hard', 9) > 10_000);
  for (const lv of ['easy', 'mid', 'hard'] as const) for (let f = 1; f <= TOWER_FLOORS; f++) assert.ok(towerMultiplier(lv, f) > towerMultiplier(lv, f - 1));

  const { host, chips, total } = fakeHost(['a'], 1_000_000);
  const tw = new Tower(host);
  assert.equal(tw.action('a', 'start', { amount: 10, level: 'x' }), '난이도를 골라 주세요');
  let net = 0;
  for (let i = 0; i < 300; i++) {
    const lv = (['easy', 'mid', 'hard'] as const)[i % 3];
    assert.equal(tw.action('a', 'start', { amount: 10, level: lv }), null);
    net -= 10;
    assert.equal((tw.state('a') as TowerState & { trapSet?: unknown }).trapSet, undefined, '함정 위치는 숨긴다');
    const goal = 1 + (i % 5);
    for (let f = 0; f < goal; f++) {
      const s = tw.state('a') as TowerState;
      if (!s.active) break;
      tw.action('a', 'step', { col: i % TOWER_CFG[lv].cols });
    }
    const s = tw.state('a') as TowerState;
    if (s.active) {
      const c0 = chips.get('a')!;
      tw.action('a', 'cashout', {});
      assert.equal(chips.get('a'), c0 + Math.floor(10 * s.multiplier));
    }
    const done = tw.state('a') as TowerState;
    assert.ok(done.traps, '끝나면 함정 공개');
    if (done.result === 'win') net += Math.floor(10 * done.multiplier);
    else assert.ok(done.traps![done.path.length - 1].includes(done.path.at(-1)!), '진 판은 마지막 칸이 함정');
  }
  assert.equal(total(), 1_000_000 + net);
});

test('드래곤 타이거: 승부와 타이 절반 환불', async () => {
  assert.equal(dragonWinner(C('Ks'), C('As')), 'dragon', 'A는 가장 낮다');
  assert.equal(dragonWinner(C('2s'), C('Ah')), 'dragon');
  assert.equal(dragonWinner(C('7s'), C('7h')), 'tie');
  assert.equal(dragonPayout('dragon', 100, 'dragon'), 200);
  assert.equal(dragonPayout('tie', 100, 'tie'), 900);
  assert.equal(dragonPayout('tiger', 101, 'tie'), 50);
  assert.equal(dragonPayout('tiger', 100, 'dragon'), 0);
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { host, chips } = fakeHost(['a']);
    const dt = new DragonTiger(host);
    for (let round = 0; round < 60; round++) {
      const c0 = chips.get('a')!;
      dt.action('a', 'bet', { side: 'dragon', amount: 100 });
      dt.action('a', 'bet', { side: 'tie', amount: 10 });
      await dt.action('a', 'go', {});
      for (let t = 0; t < 100 && (dt.state() as { phase: string }).phase !== 'betting'; t++) mock.timers.tick(100);
      const w = (dt.state() as { last: { winner: 'dragon' | 'tiger' | 'tie' } }).last.winner;
      assert.equal(chips.get('a'), c0 - 110 + dragonPayout('dragon', 100, w) + dragonPayout('tie', 10, w), `라운드 ${round}: ${w}`);
    }
    dt.dispose();
  } finally {
    mock.timers.reset();
  }
});

test('윷놀이: 판 길·빽도·참먹이', async () => {
  const { movePath, dest, distLeft, HOME, DONE, throwSticks } = await import('../../shared/yut.ts');
  assert.deepEqual(movePath(HOME, 3), [1, 2, 3]);
  assert.deepEqual(movePath(3, 2), [4, 5]);
  assert.deepEqual(movePath(5, 3), [20, 21, 22]); // 모서리에 멈췄으면 지름길
  assert.deepEqual(movePath(4, 3), [5, 6, 7]); // 지나가면 바깥길
  assert.equal(dest(22, 2), 28); // 방에 멈췄으면 참먹이 쪽
  assert.equal(dest(22, 3), 0);
  assert.equal(dest(21, 3), 24); // 방을 지나가면 그대로
  assert.equal(dest(26, 2), 27);
  assert.equal(dest(19, 1), 0); // 참먹이에 멈춤
  assert.equal(dest(0, 1), DONE); // 한 칸 더 가야 남
  assert.equal(dest(18, 3), DONE); // 지나치면 남
  assert.equal(dest(HOME, -1), null);
  assert.equal(dest(5, -1), 4);
  assert.equal(dest(20, -1), 5);
  assert.equal(dest(1, -1), 0);
  assert.equal(distLeft(HOME), 21);
  assert.equal(distLeft(10), 7); // 25·26·방·27·28·참먹이·남
  // 던지기 분포: 빽도는 도 넷 중 하나
  const n: Record<number, number> = {};
  let r = 0;
  const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 16000; i++) n[throwSticks(rnd).result] = (n[throwSticks(rnd).result] ?? 0) + 1;
  for (const k of [-1, 1, 2, 3, 4, 5]) assert.ok(n[k] > 0, `결과 ${k} 안 나옴`);
});

test('윷놀이: 사람 둘 + 봇 하나 끝까지, 상금 계산', async () => {
  const { Yut } = await import('../src/games/yut.ts');
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { host, chips } = fakeHost(['a', 'b']);
    const g = new Yut(host);
    assert.equal(g.action('a', 'open', { fee: 1000 }), null);
    assert.equal(g.action('b', 'start', {}), '판을 연 사람이 시작할 수 있어요');
    assert.equal(g.action('b', 'join', {}), null);
    assert.equal(g.action('a', 'bot', {}), null);
    assert.equal(chips.get('a'), 99_000);
    assert.equal(g.action('a', 'start', {}), null);
    let guard = 0;
    while (g.state().phase === 'playing' && guard++ < 5000) {
      const s = g.state();
      const who = s.seats[s.turn].pid;
      if (!who) {
        mock.timers.tick(1200); // 봇 차례
        continue;
      }
      if (s.canThrow) g.action(who, 'throw', {});
      else if (s.pending.length) {
        const best = (g as unknown as { bestMove(i: number): { piece: number; k: number } | null }).bestMove(s.turn);
        if (best) g.action(who, 'move', best);
        else mock.timers.tick(2000);
      } else mock.timers.tick(2000);
    }
    const s = g.state();
    assert.equal(s.phase, 'over');
    const w = s.seats[s.winner!];
    assert.ok(w.pieces.every((p) => p === 99));
    if (w.pid) {
      // 사람 둘 몫 1,900 + 봇 몫 950
      assert.equal(s.prize, 2850);
      assert.equal(chips.get(w.pid), 99_000 + 2850);
    } else {
      assert.equal(chips.get('a'), 99_000);
      assert.equal(chips.get('b'), 99_000);
    }
    mock.timers.tick(10_000);
    assert.equal(g.state().phase, 'idle');
  } finally {
    mock.timers.reset();
  }
});

test('윷놀이: 모집 중 나가면 환불, 진행 중 기권하면 남은 사람이 이김', async () => {
  const { Yut } = await import('../src/games/yut.ts');
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { host, chips } = fakeHost(['a', 'b']);
    const g = new Yut(host);
    g.action('a', 'open', { fee: 500 });
    g.action('b', 'join', {});
    g.action('b', 'leave', {});
    assert.equal(chips.get('b'), 100_000);
    g.action('b', 'join', {});
    g.action('a', 'start', {});
    g.action('b', 'leave', {});
    const s = g.state();
    assert.equal(s.phase, 'over');
    assert.equal(s.seats[s.winner!].pid, 'a');
    assert.equal(chips.get('a'), 100_000 - 500 + 950);
    assert.equal(chips.get('b'), 99_500);
  } finally {
    mock.timers.reset();
  }
});

test('윷놀이: 황금칸이면 한 번 더, 함정칸이면 처음으로', async () => {
  const { Yut } = await import('../src/games/yut.ts');
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { host } = fakeHost(['a', 'b']);
    const g = new Yut(host);
    g.action('a', 'open', { fee: 0 });
    g.action('b', 'join', {});
    g.action('a', 'start', {});
    const s0 = g.state();
    assert.ok(s0.gold >= 0 && s0.trap >= 0 && s0.gold !== s0.trap);
    const raw = g as unknown as { gold: number; trap: number; pending: number[]; canThrow: boolean; turn: number; seats: { pid: string; pieces: number[] }[] };
    const who = raw.seats[raw.turn].pid;
    // 황금칸: 집에서 도(1) → 1번 칸
    raw.gold = 1;
    raw.trap = 3;
    raw.pending = [1, 2];
    raw.canThrow = false;
    assert.equal(g.action(who, 'move', { piece: 0, k: 0 }), null);
    assert.equal(g.state().canThrow, true);
    // 함정칸: 1번에서 개(2) → 3번 칸 → 처음으로
    raw.canThrow = false;
    assert.equal(g.action(who, 'move', { piece: 0, k: 0 }), null);
    assert.equal(raw.seats.find((s) => s.pid === who)!.pieces[0], -1);
  } finally {
    mock.timers.reset();
  }
});

test('황금 칩 러시: 예고 → 칩 → 줍기, 순간 이동은 못 줍는다', async () => {
  const { GoldRush } = await import('../src/goldrush.ts');
  const { goldSpots, goldSpotFree, GOLD } = await import('../../shared/goldrush.ts');
  // 자리는 장애물·테이블을 피하고 서로 떨어져 있다
  let r = 7;
  const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
  const spots = goldSpots(9, rnd);
  assert.equal(spots.length, 9);
  for (const [x, z] of spots) assert.ok(goldSpotFree(x, z));

  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const msgs: ServerMsg[] = [];
    const chips = new Map<string, number>();
    const g = new GoldRush({
      broadcast: (m) => msgs.push(m), sendTo: () => {}, system: () => {}, nameOf: (p) => p, onlineCount: () => 2,
      credit: (p, n) => chips.set(p, (chips.get(p) ?? 0) + n),
    }, { firstMs: 1000, everyMs: 60_000 });
    mock.timers.tick(1000);
    assert.equal((msgs.at(-1) as Extract<ServerMsg, { t: 'gold' }>).phase, 'warn');
    mock.timers.tick(GOLD.warnMs);
    const live = msgs.at(-1) as Extract<ServerMsg, { t: 'gold' }>;
    assert.equal(live.phase, 'live');
    assert.equal(live.coins.length, 5);
    assert.equal(live.coins.filter((c) => c.big).length, 1);
    const [c1, c2] = live.coins;
    // a: 멀리서 순간 이동 → 못 줍는다
    g.moved('a', c1.x + 30, c1.z);
    mock.timers.tick(100);
    g.moved('a', c1.x, c1.z);
    assert.equal(chips.get('a'), undefined);
    // 다음 이동(제자리)에서는 줍는다
    mock.timers.tick(100);
    g.moved('a', c1.x + 0.2, c1.z);
    assert.equal(chips.get('a'), c1.value);
    // b: 걸어서 다가와 줍기
    g.moved('b', c2.x + 2, c2.z);
    mock.timers.tick(400);
    g.moved('b', c2.x + 0.5, c2.z);
    assert.equal(chips.get('b'), c2.value);
    assert.equal(msgs.filter((m) => m.t === 'gold:take').length, 2);
    mock.timers.tick(GOLD.liveMs);
    const end = msgs.at(-1) as Extract<ServerMsg, { t: 'gold' }>;
    assert.equal(end.phase, 'end');
    assert.equal(end.board?.length, 2);
    g.dispose();
  } finally {
    mock.timers.reset();
  }
});

test('서킷 황금 칩 러시: 트랙 위에 깔리고, 빨리 달리며 지나가도 줍고, 레이스 중에는 쉰다', async () => {
  const { GoldRush } = await import('../src/goldrush.ts');
  const { goldTrackSpots, GOLD, GOLD_CIRCUIT } = await import('../../shared/goldrush.ts');
  const { trackNearest, TRACK_HALF } = await import('../../shared/track.ts');
  let r = 11;
  const rnd = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (const [x, z] of goldTrackSpots(16, rnd)) assert.ok(trackNearest(x, z).dist < TRACK_HALF, `트랙 위 (${x}, ${z}) ${JSON.stringify(trackNearest(x, z))}`);

  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const msgs: ServerMsg[] = [];
    const chips = new Map<string, number>();
    let racing = true;
    const g = new GoldRush({
      broadcast: (m) => msgs.push(m), sendTo: () => {}, system: () => {}, nameOf: (p) => p, onlineCount: () => 1,
      credit: (p, n) => chips.set(p, (chips.get(p) ?? 0) + n), mode: () => 'circuit', busy: () => racing,
    }, { firstMs: 1000, everyMs: 5000 });
    // 레이스 중이면 건너뛴다
    mock.timers.tick(1000);
    assert.equal(msgs.length, 0);
    racing = false;
    mock.timers.tick(5000);
    mock.timers.tick(GOLD.warnMs);
    const live = msgs.at(-1) as Extract<ServerMsg, { t: 'gold' }>;
    assert.equal(live.phase, 'live');
    assert.equal(live.coins.length, GOLD_CIRCUIT.base + 1);
    const c = live.coins[0];
    // 시속 100km 정도(28m/s)로 칩을 가로질러 지나간다: 보낸 위치 두 개 모두 칩에서 4m 떨어져 있어도 줍는다
    g.moved('a', c.x - 4, c.z);
    mock.timers.tick(300);
    g.moved('a', c.x + 4, c.z);
    assert.equal(chips.get('a'), c.value);
    g.dispose();
  } finally {
    mock.timers.reset();
  }
});
