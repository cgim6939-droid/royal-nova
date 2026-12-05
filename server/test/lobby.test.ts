// 실제 서버를 띄우고 WebSocket 클라이언트로 로그인 → 로비 → 방 흐름을 검증한다.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { startServer, type GameServer } from '../src/server.ts';
import type { ClientMsg, ServerMsg } from '../../shared/protocol.ts';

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

test('가입 → 방 만들기 → 다른 사람이 목록에서 보고 입장', async () => {
  const a = await new Client().open();
  a.send({ t: 'auth:register', username: 'alice', password: 'pw1234', nickname: '앨리스' });
  const ok = await a.next('auth:ok');
  assert.equal(ok.account.nickname, '앨리스');
  assert.equal(ok.account.chips, 1000);
  assert.deepEqual((await a.next('lobby:rooms')).rooms, []);

  const b = await new Client().open();
  b.send({ t: 'auth:register', username: 'bob', password: 'pw1234', nickname: '밥' });
  await b.next('auth:ok');
  await b.next('lobby:rooms');

  a.send({ t: 'lobby:create', options: { name: '앨리스네', maxPlayers: 2, password: '' } });
  const welcome = await a.next('welcome');
  assert.equal(welcome.room.name, '앨리스네');
  assert.equal(welcome.room.maxPlayers, 2);

  // 밥의 로비 목록이 실시간으로 바뀜
  const list = await b.next('lobby:rooms');
  assert.equal(list.rooms.length, 1);
  assert.equal(list.rooms[0].players, 1);
  assert.equal(list.rooms[0].host, '앨리스');

  b.send({ t: 'lobby:join', code: list.rooms[0].code });
  const bw = await b.next('welcome');
  assert.equal(bw.players.length, 2);

  // 정원 2명: 세 번째 사람은 못 들어감
  const c = await new Client().open();
  c.send({ t: 'auth:register', username: 'carol', password: 'pw1234', nickname: '캐롤' });
  await c.next('auth:ok');
  const rooms = await c.next('lobby:rooms');
  c.send({ t: 'lobby:join', code: rooms.rooms[0].code });
  assert.match((await c.next('lobby:error')).message, /가득/);

  // 밥이 나가면 로비로 돌아가고 칩 정보를 받음
  b.send({ t: 'room:leave' });
  await b.next('room:left');
  assert.equal((await b.next('profile')).account.chips, 1000);
  a.close(); b.close(); c.close();
});

test('비밀방은 비밀번호가 맞아야 들어감', async () => {
  const host = await new Client().open();
  host.send({ t: 'auth:register', username: 'host1', password: 'pw1234', nickname: '방장' });
  await host.next('auth:ok');
  host.send({ t: 'lobby:create', options: { name: '비밀', maxPlayers: 8, password: 'sesame' } });
  const w = await host.next('welcome');
  assert.equal(w.room.locked, true);

  const g = await new Client().open();
  g.send({ t: 'auth:register', username: 'guest1', password: 'pw1234', nickname: '손님' });
  await g.next('auth:ok');
  g.drain();
  g.send({ t: 'lobby:join', code: w.room.code });
  assert.equal((await g.next('lobby:error')).needPassword, true);
  g.send({ t: 'lobby:join', code: w.room.code, password: 'nope' });
  assert.match((await g.next('lobby:error')).message, /틀렸/);
  g.send({ t: 'lobby:join', code: w.room.code, password: 'sesame' });
  assert.equal((await g.next('welcome')).room.code, w.room.code);

  // 빠른 입장은 비밀방을 건너뛰고 새 방을 만든다
  const q = await new Client().open();
  q.send({ t: 'auth:register', username: 'quick1', password: 'pw1234', nickname: '빠름' });
  await q.next('auth:ok');
  q.send({ t: 'lobby:quick' });
  assert.notEqual((await q.next('welcome')).room.code, w.room.code);
  host.close(); g.close(); q.close();
});

test('로그인·자동 로그인·중복 접속·로그아웃', async () => {
  const a = await new Client().open();
  a.send({ t: 'auth:register', username: 'dave', password: 'secret1', nickname: '데이브' });
  const { token } = await a.next('auth:ok');

  const wrong = await new Client().open();
  wrong.send({ t: 'auth:login', username: 'dave', password: 'nope' });
  assert.match((await wrong.next('auth:error')).message, /틀렸/);

  // 같은 계정으로 다른 곳에서 로그인하면 예전 연결은 쫓겨남
  const b = await new Client().open();
  b.send({ t: 'auth:resume', token });
  await b.next('auth:ok');
  assert.match((await a.next('kicked')).message, /다른 곳/);

  b.send({ t: 'auth:logout' });
  await b.next('auth:loggedOut');
  const c = await new Client().open();
  c.send({ t: 'auth:resume', token });
  await c.next('auth:error'); // 로그아웃한 토큰은 안 됨

  // 5번 틀리면 잠깐 잠김
  for (let i = 0; i < 5; i++) {
    wrong.send({ t: 'auth:login', username: 'dave', password: 'bad' });
    await wrong.next('auth:error');
  }
  wrong.send({ t: 'auth:login', username: 'dave', password: 'secret1' });
  assert.match((await wrong.next('auth:error')).message, /너무 많/);
  wrong.close(); b.close(); c.close();
});

test('로그인 전에는 방에 못 들어감', async () => {
  const x = await new Client().open();
  x.send({ t: 'lobby:quick' });
  x.send({ t: 'auth:login', username: 'alice', password: 'pw1234' });
  const ok = await x.next('auth:ok'); // quick 은 무시되고 로그인만 처리됨
  assert.equal(ok.account.username, 'alice');
  x.close();
});
