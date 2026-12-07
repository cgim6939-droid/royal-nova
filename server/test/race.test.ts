// 친구 레이스: 모집 → 카운트다운 → 경주 → 상금. 시계는 가짜로 돌린다.

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Race, type RaceHost } from '../src/race.ts';
import { CARS, betOdds, TAG_BATTLE_MS, TAG_IMMUNE_MS, TAG_START_MS, DRIFT_BATTLE_MS, DRIFT_MAX_PPS, RACE_COUNTDOWN_MS, RACE_JOIN_MS, RENTAL, minLapMs, racePrizes } from '../../shared/cars.ts';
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
    onResult: (p, prize, fee, place) => void prizes.push([p, prize, fee, place]),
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
    // 기권한 a 도 전적에 남는다 (0위)
    assert.deepEqual(prizes.map((p) => [p[0], p[3]]).sort(), [['a', 0], ['b', 1], ['c', 2]]);
  } finally {
    mock.timers.reset();
  }
});

test('차 칠하기와 레이스 전적 저장', async () => {
  const { AccountStore } = await import('../src/db.ts');
  const { PAINT_COST } = await import('../../shared/cars.ts');
  const s = new AccountStore(':memory:');
  const a = s.register('painter', 'pw1234', '페인터');
  const b = s.register('rival', 'pw1234', '라이벌');
  assert.ok(typeof a !== 'string' && typeof b !== 'string');
  // 렌터카는 누구나, 안 산 차는 못 칠한다
  assert.match(s.paintCar(a.id, 'car_sport', 3) ?? '', /가지고 있지 않은/);
  assert.equal(s.paintCar(a.id, 'rental', 99), '없는 색이에요');
  assert.match(s.paintCar(a.id, 'rental', 4) ?? '', /칩이 필요/);
  s.credit(a.id, 5000);
  const c0 = s.getChips(a.id);
  assert.equal(s.paintCar(a.id, 'rental', 4), null);
  assert.equal(s.getChips(a.id), c0 - PAINT_COST);
  assert.equal(s.profile(a.id).look.paint?.rental, 4);
  assert.equal(s.paintCar(a.id, 'rental', 4), '이미 그 색이에요');
  const before = s.getChips(a.id);
  assert.equal(s.paintCar(a.id, 'rental', 0), null); // 출고 색은 무료
  assert.equal(s.getChips(a.id), before);
  assert.equal(s.profile(a.id).look.paint?.rental, undefined);

  s.addRaceResult(a.id, 1, 40_000);
  s.addRaceResult(a.id, 3, 38_000);
  s.addRaceResult(a.id, 0, 0);
  s.addRaceResult(b.id, 2, 41_000);
  const [ra] = s.raceStats([a.id]);
  assert.deepEqual({ races: ra.races, wins: ra.wins, podiums: ra.podiums, best: ra.best }, { races: 3, wins: 1, podiums: 2, best: 38_000 });
  assert.deepEqual(s.raceTop().map((r) => r.nickname), ['페인터', '라이벌']);
});

test('전체 잭팟: 베팅 1%씩 쌓이고, 터지면 판돈을 주고 시드부터 다시', async () => {
  const { AccountStore } = await import('../src/db.ts');
  const { JACKPOT_SEED, jackpotChance } = await import('../../shared/jackpot.ts');
  const s = new AccountStore(':memory:');
  assert.equal(s.jackpotPool(), JACKPOT_SEED);
  s.addJackpot(1.5);
  s.addJackpot(2.25);
  assert.equal(s.jackpotPool(), JACKPOT_SEED + 3.75);
  s.addJackpot(1000);
  assert.equal(s.takeJackpot(), JACKPOT_SEED + 1003);
  assert.equal(s.jackpotPool(), JACKPOT_SEED);
  assert.equal(jackpotChance(100), 0.0001);
  assert.equal(jackpotChance(1e9), 0.01);
});

test('드리프트 배틀: 점수 상한 → 60초 뒤 점수 순 상금, 바퀴 보고는 무시', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { race, chips, prizes } = setup();
    assert.equal(race.open('a', 100, 'drift'), null);
    race.join('b');
    race.join('c');
    mock.timers.tick(RACE_JOIN_MS + 10);
    mock.timers.tick(RACE_COUNTDOWN_MS + 10);
    assert.equal(race.view()!.phase, 'racing');
    assert.equal(race.view()!.mode, 'drift');
    mock.timers.tick(2000);
    // 2초 만에 상한보다 많이 보내면 상한까지만
    race.drift('a', 1_000_000);
    assert.equal(race.view()!.racers.find((r) => r.id === 'a')!.score, 2 * DRIFT_MAX_PPS);
    race.drift('b', 1000);
    race.drift('b', 1200);
    race.drift('c', -50); // 무시
    race.lap('b', 1); // 드리프트 배틀엔 바퀴가 없다
    assert.equal(race.view()!.racers.find((r) => r.id === 'b')!.lap, 0);
    mock.timers.tick(DRIFT_BATTLE_MS);
    assert.equal(race.view(), null);
    // 3명: 상금 285 → 1등 a(3000) 199, 2등 b(2200) 86, c 는 0점이라 등수 없음
    assert.deepEqual(prizes.sort(), [['a', 199, 100, 1], ['b', 86, 100, 2], ['c', 0, 100, 0]]);
    assert.equal(chips.a, 900 + 199);
  } finally {
    mock.timers.reset();
  }
});

test('구경꾼 배팅: 맞힌 사람끼리 건 만큼 나누고, 참가자는 못 건다', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { race, chips, sent } = setup();
    chips.d = 1000;
    chips.e = 1000;
    race.open('a', 0);
    race.join('b');
    assert.match(race.bet('a', 'b', 100)!, /직접 달리는/);
    assert.match(race.bet('c', 'b', 300)!, /금액/);
    assert.equal(race.bet('c', 'a', 500), null);
    assert.equal(race.bet('d', 'a', 100), null);
    assert.equal(race.bet('e', 'b', 1000), null);
    assert.match(race.bet('e', 'a', 100)!, /이미/);
    assert.match(race.join('e')!, /배팅한/);
    // 배당: (a 에 건 600 + 틀린 1000의 95%) / 600
    assert.equal(betOdds(race.view()!.bets, 'a').toFixed(3), (1550 / 600).toFixed(3));
    mock.timers.tick(RACE_JOIN_MS + 10);
    mock.timers.tick(RACE_COUNTDOWN_MS + 10);
    // a(하이퍼카)가 3바퀴 완주
    const t = minLapMs(CARS.car_hyper);
    for (let l = 1; l < 3; l++) {
      mock.timers.tick(t);
      race.lap('a', l);
    }
    mock.timers.tick(t);
    assert.equal(race.finish('a', t * 3), null);
    race.leave('b');
    mock.timers.tick(2000);
    // 나눌 돈 1550: c 500/600 → 1291, d 100/600 → 258, e 는 잃음
    assert.equal(chips.c, 500 + 1291);
    assert.equal(chips.d, 900 + 258);
    assert.equal(chips.e, 0);
    assert.ok(sent.some((x) => x.to === 'e' && x.msg.t === 'race:betResult' && x.msg.won === 0));
  } finally {
    mock.timers.reset();
  }
});

test('구경꾼 배팅: 레이스가 취소되면 돌려준다', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { race, chips } = setup();
    race.open('a', 0);
    race.bet('c', 'a', 500);
    assert.equal(chips.c, 500);
    mock.timers.tick(RACE_JOIN_MS + 10); // 1명이라 취소
    assert.equal(chips.c, 1000);
  } finally {
    mock.timers.reset();
  }
});

test('구경꾼 배팅: 혼자 걸어 맞히면 본전 (수수료는 틀린 돈에서만)', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  try {
    const { race, chips } = setup();
    race.open('a', 0, 'drift');
    race.join('b');
    race.bet('c', 'a', 500);
    mock.timers.tick(RACE_JOIN_MS + 10);
    mock.timers.tick(RACE_COUNTDOWN_MS + 10);
    mock.timers.tick(1000);
    race.drift('a', 1000);
    mock.timers.tick(DRIFT_BATTLE_MS);
    assert.equal(chips.c, 1000);
  } finally {
    mock.timers.reset();
  }
});

test('술래잡기: 처음엔 못 잡고, 닿으면 술래가 넘어가고, 바로 되받기 금지, 술래 시간 짧은 순 상금', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const rnd = Math.random;
  Math.random = () => 0; // 첫 술래 = 처음 참가자 a
  try {
    const { race, prizes } = setup();
    assert.equal(race.open('a', 100, 'tag'), null);
    race.join('b');
    race.join('c');
    mock.timers.tick(RACE_JOIN_MS + 10);
    mock.timers.tick(RACE_COUNTDOWN_MS + 10);
    const v = race.view()!;
    assert.equal(v.mode, 'tag');
    assert.equal(v.it, 'a');
    // 출발 직후에는 닿아도 안 넘어간다
    race.moved('a', 100, 0);
    race.moved('b', 101, 0);
    race.moved('c', 150, 0);
    assert.equal(race.view()!.it, 'a');
    // 10초 뒤 b 와 닿는다 → b 가 술래 (a 는 술래 10초)
    mock.timers.tick(10_000);
    race.moved('a', 100, 0);
    race.moved('b', 102, 0);
    assert.equal(race.view()!.it, 'b');
    // 바로 되받기는 안 된다
    mock.timers.tick(TAG_IMMUNE_MS - 500);
    race.moved('b', 101, 0);
    assert.equal(race.view()!.it, 'b');
    // 순간 이동해서 c 에게 닿기 → 무시
    mock.timers.tick(1000);
    race.moved('b', 150, 1);
    assert.equal(race.view()!.it, 'b');
    // 끝까지 b 가 술래 → b 가 꼴찌, 술래를 안 한 c 가 1등
    mock.timers.tick(TAG_BATTLE_MS);
    assert.equal(race.view(), null);
    assert.deepEqual(prizes.sort(), [['a', 86, 100, 2], ['b', 0, 100, 3], ['c', 199, 100, 1]]);
    assert.ok(TAG_START_MS < 10_000);
  } finally {
    Math.random = rnd;
    mock.timers.reset();
  }
});

test('술래잡기: 술래가 나가면 다른 사람이 술래, 한 명만 남으면 끝', () => {
  mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const rnd = Math.random;
  Math.random = () => 0;
  try {
    const { race, prizes } = setup();
    race.open('a', 0, 'tag');
    race.join('b');
    race.join('c');
    mock.timers.tick(RACE_JOIN_MS + 10);
    mock.timers.tick(RACE_COUNTDOWN_MS + 10);
    race.leave('a');
    assert.equal(race.view()!.it, 'b');
    race.leave('c');
    mock.timers.tick(600);
    assert.equal(race.view(), null);
    assert.deepEqual(prizes.map((p) => p[0]).sort(), ['a', 'b', 'c']);
    assert.equal(prizes.find((p) => p[0] === 'b')![3], 1);
  } finally {
    Math.random = rnd;
    mock.timers.reset();
  }
});
