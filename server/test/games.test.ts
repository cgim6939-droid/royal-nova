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
import { Blackjack, Hilo, Keno, Mines, Plinko, Slots } from '../src/games/solo.ts';
import { Baccarat, Crash, HorseRace, MoneyWheel, Roulette } from '../src/games/rounds.ts';
import { WHEEL_KINDS, WHEEL_N, WHEEL_SEGMENTS } from '../../shared/games.ts';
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
  assert.equal(crashPoint(0.5), 1.98);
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
