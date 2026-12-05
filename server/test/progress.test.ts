import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AccountStore } from '../src/db.ts';
import { Progress } from '../src/progress.ts';
import { levelFromXp, levelReward, rollMissions, xpToNext, kstDate, prevDate } from '../../shared/progress.ts';
import type { ProgressEvent } from '../../shared/progress.ts';

function setup() {
  const store = new AccountStore(':memory:');
  const a = store.register('grow', 'pw1234', '성장') as { id: number; chips: number };
  const events: ProgressEvent[] = [];
  const p = new Progress(store, (_id, e) => events.push(...e));
  return { store, a, p, events };
}

test('레벨 계산: 경험치 경계', () => {
  assert.equal(levelFromXp(0).level, 1);
  assert.equal(levelFromXp(xpToNext(1) - 1).level, 1);
  assert.equal(levelFromXp(xpToNext(1)).level, 2);
  assert.equal(levelFromXp(xpToNext(1) + xpToNext(2)).level, 3);
});

test('미션은 종류가 겹치지 않게 3개', () => {
  for (let i = 0; i < 50; i++) {
    const m = rollMissions(1 + (i % 30));
    assert.equal(m.length, 3);
    assert.equal(new Set(m.map((x) => x.k)).size, 3);
    for (const x of m) assert.ok(x.target > 0 && x.reward > 0);
  }
});

test('베팅하면 경험치가 쌓이고, 레벨업하면 칩 보상', () => {
  const { store, a, p, events } = setup();
  const before = store.getChips(a.id);
  // 큰 베팅 한 번이면 1→2 레벨 (sqrt(40000)/2=100 ≥ 100)
  p.onBet(a.id, 'roulette', 40_000);
  const lv = events.find((e) => e.kind === 'levelup');
  assert.ok(lv && lv.kind === 'levelup' && lv.level === 2);
  assert.equal(store.getChips(a.id), before + levelReward(2));
  assert.equal(p.info(a.id).level, 2);
});

test('미션 진행과 보상 받기, 올클리어 보너스', () => {
  const { store, a, p } = setup();
  // 미션을 직접 정해 둔다
  const s = store.getProgress(a.id);
  store.setProgress(a.id, {
    xp: s.xp,
    daily: {},
    missions: {
      date: kstDate(),
      games: [],
      bonus: false,
      list: [
        { k: 'wager', target: 1000, prog: 0, reward: 500, xp: 10, claimed: false },
        { k: 'play', g: 'slots', target: 2, prog: 0, reward: 300, xp: 10, claimed: false },
        { k: 'bigwin', target: 800, prog: 0, reward: 700, xp: 10, claimed: false },
      ],
    },
  });
  assert.match(p.claimMission(a.id, 0) ?? '', /아직/);
  p.onBet(a.id, 'slots', 600);
  p.onBet(a.id, 'slots', 600);
  p.onWin(a.id, 'slots', 500); // 800 미만: 큰 당첨 아님
  let info = p.info(a.id);
  assert.equal(info.missions.list[0].prog, 1000);
  assert.equal(info.missions.list[1].prog, 2);
  assert.equal(info.missions.list[2].prog, 0);
  p.onWin(a.id, 'slots', 900);
  info = p.info(a.id);
  assert.equal(info.missions.list[2].prog, 800);

  assert.match(p.claimMission(a.id, 3) ?? '', /먼저/);
  const chips = store.getChips(a.id);
  for (const i of [0, 1, 2]) assert.equal(p.claimMission(a.id, i), null);
  assert.match(p.claimMission(a.id, 0) ?? '', /이미/);
  assert.ok(store.getChips(a.id) >= chips + 1500);
  assert.equal(p.claimMission(a.id, 3), null);
  assert.equal(p.info(a.id).missions.bonus.claimed, true);
});

test('출석: 하루 한 번, 연속이면 다음 날 보상', () => {
  const { store, a, p } = setup();
  assert.equal(p.claimDaily(a.id), null);
  assert.match(p.claimDaily(a.id) ?? '', /이미/);
  assert.equal(p.info(a.id).daily.streak, 1);
  // 어제 받은 것으로 바꾸면 오늘은 2일차
  const s = store.getProgress(a.id);
  store.setProgress(a.id, { ...s, daily: { last: prevDate(kstDate()), streak: 1 } });
  const info = p.info(a.id);
  assert.equal(info.daily.canClaim, true);
  assert.equal(info.daily.day, 2);
  const before = store.getChips(a.id);
  assert.equal(p.claimDaily(a.id), null);
  assert.equal(store.getChips(a.id), before + info.daily.rewards[1]);
  // 이틀 이상 빠지면 1일차부터
  store.setProgress(a.id, { ...store.getProgress(a.id), daily: { last: '2000-01-01', streak: 5 } });
  assert.equal(p.info(a.id).daily.day, 1);
});

test('홀덤 캐시아웃·환불은 당첨으로 치지 않는다', () => {
  const { a, p } = setup();
  p.onWin(a.id, 'holdem', 100_000);
  assert.equal(p.info(a.id).xp, 0);
});
