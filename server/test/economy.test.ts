import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { BUSINESSES, incomePerTick, nextLevelCost, offlineIncome, INCOME_TICK_MS } from '../../shared/economy.ts';
import { AccountStore } from '../src/db.ts';
import { startServer, type GameServer } from '../src/server.ts';
import type { ServerMsg } from '../../shared/protocol.ts';

test('사업 수익 계산', () => {
  assert.equal(incomePerTick({}), 0);
  assert.equal(incomePerTick({ resell: 1 }), 1);
  assert.equal(incomePerTick({ resell: 3, blog: 1 }), 6);
  assert.equal(nextLevelCost(BUSINESSES[0], 0), 600);
  assert.ok(nextLevelCost(BUSINESSES[0], 5) > nextLevelCost(BUSINESSES[0], 4), '레벨이 오를수록 비쌈');
  // 오프라인: 1시간이면 360틱 × 15%
  assert.equal(offlineIncome({ resell: 1, blog: 2 }, 3_600_000), Math.floor(7 * 360 * 0.15));
  // 2시간이 최대
  assert.equal(offlineIncome({ resell: 1 }, 10 * 3_600_000), offlineIncome({ resell: 1 }, 2 * 3_600_000));
  // 사업을 처음 열었을 때 본전 기간이 1.5~10시간 (돈이 너무 쉽게 벌리지 않게, 위로 갈수록 길게)
  let prev = 0;
  for (const b of BUSINESSES) {
    const payback = (b.cost / b.income) * INCOME_TICK_MS / 60_000;
    assert.ok(payback >= 90 && payback <= 600, `${b.name} 본전 ${payback.toFixed(1)}분`);
    assert.ok(payback >= prev, `${b.name}: 위 단계일수록 본전이 길어야 함`);
    prev = payback;
  }
});

test('상점·장착·사업 저장', () => {
  const s = new AccountStore(':memory:');
  const a = s.register('buyer', 'pw1234', '구매자');
  assert.ok(typeof a !== 'string');
  assert.equal(s.buyItem(a.id, 'cap'), null);
  assert.equal(s.getChips(a.id), 1000 - 800);
  assert.equal(s.buyItem(a.id, 'cap'), '이미 가지고 있어요');
  assert.equal(s.buyItem(a.id, 'crown'), '칩이 부족해요');
  assert.equal(s.equip(a.id, 'glasses', 'cap'), '그 칸에 낄 수 없어요');
  assert.equal(s.equip(a.id, 'hat', 'fedora'), '가지고 있지 않아요');
  assert.equal(s.equip(a.id, 'hat', 'cap'), null);
  assert.equal(s.profile(a.id).look.equipped.hat, 'cap');
  assert.equal(s.equip(a.id, 'hat', null), null);
  assert.equal(s.profile(a.id).look.equipped.hat, undefined);

  assert.equal(s.buyBusiness(a.id, 'blog'), '칩이 부족해요');
  s.credit(a.id, 10_000);
  assert.equal(s.buyBusiness(a.id, 'resell'), null);
  assert.equal(s.buyBusiness(a.id, 'resell'), null);
  assert.equal(s.profile(a.id).businesses.resell, 2);
  assert.equal(s.incomePerTick(a.id), 2);

  // 외형 검증
  assert.equal(s.setAppearance(a.id, { body: 'x' }), '잘못된 외형이에요');
  assert.equal(s.setAppearance(a.id, { body: 'f', skin: 0, hair: 'long', hairColor: 2, top: 3, bottom: 1 }), null);
  assert.equal(s.profile(a.id).look.appearance.hair, 'long');

  // 오프라인 수익: 1시간 전에 나갔다면
  s.touch(a.id, Date.now() - 3_600_000);
  const before = s.getChips(a.id);
  const got = s.claimOffline(a.id);
  assert.equal(got, Math.floor(2 * 360 * 0.15));
  assert.equal(s.getChips(a.id), before + got);
  assert.equal(s.claimOffline(a.id), 0, '두 번 받을 수 없음');
});

let server: GameServer;
before(async () => {
  server = await startServer({ port: 0, dbFile: ':memory:', incomeTickMs: 150 });
});
after(async () => {
  await server.close();
});

test('접속 중이면 주기마다 수익이 들어오고, 방 사람들도 칩 변화를 본다', async () => {
  const ws = new WebSocket(`ws://localhost:${server.port}/ws`);
  const inbox: ServerMsg[] = [];
  ws.on('message', (r) => inbox.push(JSON.parse(String(r))));
  await new Promise((r) => ws.once('open', r));
  const wait = async (pred: (m: ServerMsg) => boolean, ms = 2000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const i = inbox.findIndex(pred);
      if (i >= 0) return inbox.splice(i, 1)[0];
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`메시지가 안 옴. 받은 것: ${inbox.map((m) => m.t).join(',')}`);
  };

  ws.send(JSON.stringify({ t: 'auth:register', username: 'tycoon', password: 'pw1234', nickname: '사장님' }));
  const ok = (await wait((m) => m.t === 'auth:ok')) as Extract<ServerMsg, { t: 'auth:ok' }>;
  assert.equal(ok.account.income, 0);

  ws.send(JSON.stringify({ t: 'biz:buy', id: 'resell' }));
  const p = (await wait((m) => m.t === 'profile')) as Extract<ServerMsg, { t: 'profile' }>;
  assert.equal(p.account.businesses.resell, 1);
  assert.equal(p.account.income, 1);
  assert.equal(p.account.chips, 400);

  ws.send(JSON.stringify({ t: 'lobby:create', options: { name: '사장실', maxPlayers: 8, password: '' } }));
  await wait((m) => m.t === 'welcome');

  const inc = (await wait((m) => m.t === 'income')) as Extract<ServerMsg, { t: 'income' }>;
  assert.equal(inc.amount, 1);
  assert.equal(inc.chips, 401);
  // 방 안에서 받은 수익은 방 전체에 칩 변화로 퍼진다 (첫 수익은 로비에서 받았을 수도 있음)
  const ch = (await wait((m) => m.t === 'chips')) as Extract<ServerMsg, { t: 'chips' }>;
  assert.ok(ch.chips > 400, `칩 ${ch.chips}`);

  // 칩이 부족하면 못 산다 → 반다나(400)는 산다
  ws.send(JSON.stringify({ t: 'shop:buy', item: 'cap' }));
  assert.equal(((await wait((m) => m.t === 'profile:error')) as { message: string }).message, '칩이 부족해요');

  // 아이템 사고 장착하면 방에 외형 변경이 퍼진다
  ws.send(JSON.stringify({ t: 'shop:buy', item: 'bandana' }));
  await wait((m) => m.t === 'profile' && m.account.inventory.includes('bandana'));
  ws.send(JSON.stringify({ t: 'inv:equip', slot: 'hat', item: 'bandana' }));
  const look = (await wait((m) => m.t === 'look')) as Extract<ServerMsg, { t: 'look' }>;
  assert.equal(look.look.equipped.hat, 'bandana');
  // 새 칸(자랑템)도 장착된다
  ws.send(JSON.stringify({ t: 'inv:equip', slot: 'trophy', item: 'bandana' }));
  assert.equal(((await wait((m) => m.t === 'profile:error')) as { message: string }).message, '그 칸에 낄 수 없어요');

  ws.send(JSON.stringify({ t: 'shop:buy', item: 'nope' }));
  assert.equal(((await wait((m) => m.t === 'profile:error')) as { message: string }).message, '없는 상품이에요');
  ws.close();
});
