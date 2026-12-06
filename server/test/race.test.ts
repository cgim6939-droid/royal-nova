// 친구 레이스: 모집 → 카운트다운 → 경주 → 상금. 시계는 가짜로 돌린다.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Race, type RaceHost } from '../src/race.ts';
import { CARS, RACE_COUNTDOWN_MS, RACE_JOIN_MS, RENTAL, minLapMs, racePrizes } from '../../shared/cars.ts';
import type { ServerMsg } from '../../shared/protocol.ts';

function setup() {
  const chips: Record<string, number> = { a: 1000, b: 1000, c: 1000 };
  const sent: { to: string; msg: ServerMsg }[] = [];
  const all: ServerMsg[] = [];
  const prizes: [string, number, number, number][] = [];
  const host: RaceHost = {
    spend: (p, n) => (chips[p] >= n ? ((chips[p] -= n), true) : false),
    credit: (p, n) => void (chips[p] += n),
    refund: (p, n) => void (chips[p] += n),
    broadcast: (m) => void all.push(m),
    sendTo: (to, msg) => void sent.push({ to, msg }),
    system: () => {},
    nameOf: (p) => p.toUpperCase(),
    carOf: (p) => (p === 'a' ? CARS.car_hyper : RENTAL),
    betCap: () => 1000,
    onPrize: (p, prize, fee, place) => void prizes.push([p, prize, fee, place]),
  };
  return { race: new Race(host), chips, sent, all, prizes };
}

test('레이스 상금 나누기', () => {
  assert.deepEqual(racePrizes(100, 2), [190]);
  assert.deepEqual(racePrizes(100, 4), [266, 114]);
  assert.deepEqual(racePrizes(0, 5), [0, 0]);
});

test('2명이 안 모이면 취소하고 참가비를 돌려준다', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { race, chips } = setup();
    assert.equal(race.open('a', 500), null);
    assert.equal(chips.a, 500);
    assert.match(race.open('b', 100)!, /이미/);
    mock.timers.tick(RACE_JOIN_MS + 10);
    assert.equal(race.view(), null);
    assert.equal(chips.a, 1000);
  } finally {
    mock.timers.reset();
  }
});

test('3명 레이스: 그리드 → 출발 → 바퀴·완주 검사 → 1·2등 상금', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { race, chips, sent, prizes } = setup();
    race.open('a', 100);
    assert.equal(race.join('b'), null);
    assert.equal(race.join('c'), null);
    // 모집 중에 빠지면 돌려받고, 다시 들어온다
    race.leave('c');
    assert.equal(chips.c, 1000);
    race.join('c');
    mock.timers.tick(RACE_JOIN_MS + 10);
    assert.equal(race.view()!.phase, 'countdown');
    assert.equal(sent.filter((s) => s.msg.t === 'race:grid').length, 3);
    assert.match(race.join('a') ?? '', /없어요/);
    mock.timers.tick(RACE_COUNTDOWN_MS + 10);
    assert.equal(race.view()!.phase, 'racing');
    // 너무 빠른 바퀴는 무시
    race.lap('b', 1);
    assert.equal(race.view()!.racers.find((r) => r.id === 'b')!.lap, 0);
    const lapB = minLapMs(RENTAL) + 100;
    mock.timers.tick(lapB);
    race.lap('b', 1);
    race.lap('c', 1);
    mock.timers.tick(lapB);
    race.lap('b', 2);
    race.lap('c', 2);
    mock.timers.tick(lapB);
    // 서버 경과 시간보다 훨씬 긴 기록, 바퀴를 덜 돈 기록은 거절
    assert.match(race.finish('a', 5000) ?? '', /이상/);
    assert.equal(race.finish('b', lapB * 3), null);
    mock.timers.tick(500);
    assert.equal(race.finish('c', lapB * 3 + 400), null);
    // a 는 완주 못 함 → 'a' 가 기권하면 끝
    race.leave('a');
    mock.timers.tick(2000);
    assert.equal(race.view(), null);
    const [p1, p2] = racePrizes(100, 3);
    assert.equal(chips.b, 900 + p1);
    assert.equal(chips.c, 900 + p2);
    assert.equal(chips.a, 900);
    assert.deepEqual(prizes.map((p) => p[0]), ['b', 'c']);
  } finally {
    mock.timers.reset();
  }
});
