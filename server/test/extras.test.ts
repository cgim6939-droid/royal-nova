// 재미 요소: 무료 뽑기(하루 한 번), 업적, 주간 시즌 점수와 보상, 칩 내기 대결.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { startServer, type GameServer } from '../src/server.ts';
import { AccountStore } from '../src/db.ts';
import { Progress } from '../src/progress.ts';
import { Extras } from '../src/extras.ts';
import type { ClientMsg, ServerMsg } from '../../shared/protocol.ts';
import { ACHIEVEMENTS, SEASON_REWARDS, SPIN_PRIZES, duelPot, rollSpin, seasonEndsIn, seasonOf } from '../../shared/extras.ts';

let server: GameServer;
before(async () => {
  server = await startServer({ port: 0, dbFile: ':memory:' });
});
after(async () => {
  await server.close();
});

class Client {
  private ws!: WebSocket;
  private inbox: ServerMsg[] = [];
  private waiters: { t: string; resolve: (m: ServerMsg) => void }[] = [];

  async open() {
    this.ws = new WebSocket(`ws://localhost:${server.port}/ws`);
    this.ws.on('message', (raw) => {
      const m = JSON.parse(String(raw)) as ServerMsg;
      const i = this.waiters.findIndex((w) => w.t === m.t);
      if (i >= 0) this.waiters.splice(i, 1)[0].resolve(m);
      else this.inbox.push(m);
    });
    await new Promise((r) => this.ws.once('open', r));
    return this;
  }
  send(m: ClientMsg) {
    this.ws.send(JSON.stringify(m));
  }
  /** 받은 메시지 중 t 가 같은 첫 메시지를 기다린다 */
  next<T extends ServerMsg['t']>(t: T, timeout = 3000): Promise<Extract<ServerMsg, { t: T }>> {
    const i = this.inbox.findIndex((m) => m.t === t);
    if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0] as Extract<ServerMsg, { t: T }>);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${t} 메시지가 안 옴`)), timeout);
      this.waiters.push({ t, resolve: (m) => { clearTimeout(timer); resolve(m as Extract<ServerMsg, { t: T }>); } });
    });
  }
  drain() {
    this.inbox = [];
  }
  close() {
    this.ws.close();
  }
}


function setup() {
  const store = new AccountStore(':memory:');
  const events: { id: number; kinds: string[] }[] = [];
  const progress = new Progress(store, () => {});
  const announced: string[] = [];
  const extras = new Extras(store, progress, (id, ev) => events.push({ id, kinds: ev.map((e) => e.kind) }), (t) => announced.push(t));
  return { store, progress, extras, events, announced };
}

test('무료 뽑기 칸·확률과 시즌 시간 계산', () => {
  assert.equal(rollSpin(0), 0);
  assert.equal(rollSpin(0.99999), SPIN_PRIZES.length - 1);
  const total = SPIN_PRIZES.reduce((t, p) => t + p.weight, 0);
  const evChips = SPIN_PRIZES.filter((p) => p.kind === 'chips').reduce((t, p) => t + (p.amount * p.weight) / total, 0);
  assert.ok(evChips < 100, `무료 뽑기 칩 기대값 ${evChips}`);
  // 2026-12-06(일) 은 시즌 1, 다음 날 월요일 0시(KST)부터 시즌 2
  const sun = Date.UTC(2026, 11, 6, 10);
  assert.equal(seasonOf(sun), 1);
  assert.equal(seasonOf(Date.UTC(2026, 11, 6, 15, 0, 1)), 2);
  assert.equal(seasonEndsIn(Date.UTC(2026, 11, 6, 14, 0, 0)), 3_600_000);
  assert.equal(duelPot(100), 190);
});

test('무료 뽑기는 하루 한 번, 업적은 달성 즉시 보상', () => {
  const { store, extras, events } = setup();
  const a = store.register('spinner', 'pw1234', '뽑기') as { id: number };
  assert.equal(extras.info(a.id).freeSpin, true);
  const r = extras.freeSpin(a.id);
  assert.equal(typeof r, 'object');
  assert.equal(extras.info(a.id).freeSpin, false);
  assert.match(extras.freeSpin(a.id) as string, /이미/);
  assert.equal(extras.info(a.id).stats.spins, 1);

  const before = store.getChips(a.id);
  extras.onBet(a.id, 'slots', 50);
  const first = ACHIEVEMENTS.find((x) => x.id === 'first_bet')!;
  assert.ok(extras.info(a.id).achv.includes('first_bet'));
  assert.equal(store.getChips(a.id), before + first.reward);
  assert.ok(events.some((e) => e.kinds.includes('achv')));
  // 같은 업적은 두 번 주지 않는다
  extras.onBet(a.id, 'slots', 50);
  assert.equal(store.getChips(a.id), before + first.reward);
  extras.onWin(a.id, 'slots', 12_000);
  const info = extras.info(a.id);
  assert.ok(info.achv.includes('big1k') && info.achv.includes('big10k') && !info.achv.includes('big100k'));
});

test('시즌: 순이익으로 순위, 끝나면 상위에게 보상과 1위 메달, 홀덤은 제외', () => {
  const { store, extras, announced } = setup();
  const ids = ['s1', 's2', 's3'].map((u) => (store.register(u + 'user', 'pw1234', u) as { id: number }).id);
  const now = seasonOf();
  store.addSeasonScore(ids[0], now - 1, 5000);
  store.addSeasonScore(ids[1], now - 1, 9000);
  store.addSeasonScore(ids[2], now - 1, -300);
  extras.onBet(ids[2], 'holdem', 10_000);
  assert.equal(store.seasonRank(ids[2], now).score, 0);
  const c0 = ids.map((id) => store.getChips(id));
  const touched = extras.paySeasons();
  assert.deepEqual(touched.sort(), [ids[0], ids[1]].sort());
  assert.equal(store.getChips(ids[1]), c0[1] + SEASON_REWARDS[0]);
  assert.equal(store.getChips(ids[0]), c0[0] + SEASON_REWARDS[1]);
  assert.equal(store.getChips(ids[2]), c0[2]);
  assert.ok(store.profile(ids[1]).inventory.includes('season_champ'));
  assert.match(store.takeNotices(ids[1])[0], /1위/);
  assert.deepEqual(store.takeNotices(ids[1]), []);
  assert.ok(announced.some((t) => t.includes('1위')));
  // 두 번 주지 않는다
  assert.deepEqual(extras.paySeasons(), []);
});

test('대결: 신청 → 수락 → 둘 다 걸고 이긴 쪽이 판돈, 거절과 한도', async () => {
  const join = async (u: string) => {
    const c = await new Client().open();
    c.send({ t: 'auth:register', username: u, password: 'pw1234', nickname: u });
    await c.next('auth:ok');
    return c;
  };
  const a = await join('dua');
  const b = await join('dub');
  a.send({ t: 'lobby:create', options: { name: '결투장', maxPlayers: 4, password: '' } });
  const wa = await a.next('welcome');
  b.send({ t: 'lobby:join', code: wa.room.code });
  const wb = await b.next('welcome');
  const bId = wb.you;

  // Lv.1 한도(200)를 넘으면 거절
  a.send({ t: 'duel:ask', to: bId, amount: 500 });
  assert.match((await a.next('error')).message, /200칩까지/);

  // 거절
  a.send({ t: 'duel:ask', to: bId, amount: 100 });
  await a.next('duel:pending');
  const inv1 = await b.next('duel:invite');
  b.send({ t: 'duel:answer', id: inv1.id, accept: false });
  assert.match((await a.next('duel:closed')).reason, /거절/);

  // 수락
  a.send({ t: 'duel:ask', to: bId, amount: 100 });
  const inv = await b.next('duel:invite');
  assert.equal(inv.amount, 100);
  b.send({ t: 'duel:answer', id: inv.id, accept: true });
  const res = (await a.next('duel:result')).result;
  assert.notEqual(res.a.roll, res.b.roll);
  assert.equal(res.pot, 190);
  assert.equal(res.winner, res.a.roll > res.b.roll ? res.a.id : res.b.id);
  // 칩: 이긴 쪽 1000 - 100 + 190, 진 쪽 900 (업적 '결투의 맛' 150칩은 이긴 쪽에 따로)
  await new Promise((r) => setTimeout(r, 200));
  a.send({ t: 'lobby:ranking' });
  const rk = (await a.next('ranking')).ranking;
  const total = rk.chips.reduce((t, x) => t + x.value, 0);
  assert.equal(total, 1000 + 1000 - 200 + 190 + 150);
  assert.ok(rk.season.length >= 1 && rk.season[0].value === 90);
  a.close();
  b.close();
});

test('노바 서킷 랩: 차 성능으로 불가능한 기록은 버리고, 개인 최고면 방에 알린다', async () => {
  const c = await new Client().open();
  c.send({ t: 'auth:register', username: 'racer', password: 'pw1234', nickname: '레이서' });
  await c.next('auth:ok');
  // 도박장에서는 랩도 레이스도 안 된다
  c.send({ t: 'lobby:create', options: { name: '도박장', maxPlayers: 4, password: '' } });
  assert.equal((await c.next('welcome')).room.kind, 'casino');
  c.send({ t: 'lap', ms: 60_000 });
  c.send({ t: 'race:open', fee: 0 });
  assert.match((await c.next('error')).message, /노바 서킷/);
  c.send({ t: 'room:leave' });
  await c.next('room:left');
  c.send({ t: 'lobby:circuit' });
  const w = await c.next('welcome');
  assert.equal(w.room.kind, 'circuit');
  assert.ok(w.players[0].x > 40, '서킷 주차장에서 시작');
  // 렌터카(13m/s)로 1초 랩은 불가능 → 무시
  c.send({ t: 'lap', ms: 1000 });
  c.send({ t: 'lap', ms: 60_000 });
  const first = await c.next('laps');
  assert.equal(first.last, 60_000);
  assert.equal(first.record, true);
  assert.equal(first.best, 60_000);
  assert.equal(first.top[0].nickname, '레이서');
  // 입장 알림들 다음에 기록 알림
  let sys = await c.next('system');
  while (/들어왔어요/.test(sys.text)) sys = await c.next('system');
  assert.match(sys.text, /개인 최고 60\.00초/);
  c.send({ t: 'lap', ms: 65_000 });
  const slower = await c.next('laps');
  assert.equal(slower.record, false);
  assert.equal(slower.best, 60_000);
  c.close();
});
