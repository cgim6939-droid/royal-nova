// 게임 서버: 연결마다 [로그인 전 → 로비 → 방 안] 상태를 거친다.
// HTTP로는 빌드된 클라이언트 정적 파일을 제공한다.

import { JACKPOT_CUT, jackpotChance } from '../../shared/jackpot.ts';
import { createServer, type Server } from 'node:http';
import { GOOD_BY_ID } from '../../shared/boxes.ts';
import { backupStatus } from './backup.ts';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { MAX_PLAYERS, type AccountInfo, type ClientMsg, type RaceStatRow, type RoomKind, type ServerMsg } from '../../shared/protocol.ts';
import { INCOME_TICK_MS, incomePerTick } from '../../shared/economy.ts';
import { SLOTS } from '../../shared/items.ts';
import { AccountStore, type Account } from './db.ts';
import { Room } from './room.ts';
import { Progress } from './progress.ts';
import type { ProgressEvent } from '../../shared/progress.ts';
import { Extras } from './extras.ts';
import { carOf, minLapMs } from '../../shared/cars.ts';
import { seasonEndsIn, seasonOf } from '../../shared/extras.ts';
import { initPhysics } from './physics/dice.ts';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 O/0, I/1 제외
const MAX_LOGIN_FAILS = 5;
const LOCKOUT_MS = 30_000;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.json': 'application/json',
};

interface Conn {
  ws: WebSocket;
  account: Account | null;
  token: string | null;
  room: Room | null;
  playerId: string | null;
}

export interface GameServer {
  port: number;
  close(): Promise<void>;
}

export async function startServer(opts: { port: number; dbFile: string; staticDir?: string; incomeTickMs?: number }): Promise<GameServer> {
  await initPhysics();
  const store = new AccountStore(opts.dbFile);
  const rooms = new Map<string, Room>();
  /** 계정 하나당 연결 하나 */
  const online = new Map<number, Conn>();
  const conns = new Set<Conn>();
  /** 아이디별 로그인 실패 기록 (무차별 대입 방지) */
  const fails = new Map<string, { count: number; until: number }>();

  const send = (c: Conn, m: ServerMsg) => c.ws.readyState === c.ws.OPEN && c.ws.send(JSON.stringify(m));
  const tickMs = opts.incomeTickMs ?? INCOME_TICK_MS;
  const tickStart = Date.now();
  const nextIncomeIn = () => tickMs - ((Date.now() - tickStart) % tickMs);
  const accountInfo = (a: Account): AccountInfo => {
    const p = store.profile(a.id);
    return {
      username: p.username, nickname: p.nickname, chips: p.chips, look: p.look, inventory: p.inventory,
      businesses: p.businesses, income: incomePerTick(p.businesses), nextIncomeIn: nextIncomeIn(), progress: progress.info(a.id),
      goods: store.goods(a.id), collected: store.collected(a.id), extras: extras.info(a.id),
    };
  };
  // 성장: 레벨업·미션 완료 등은 바로 알리고, 경험치 막대 같은 잔잔한 변화는 1초에 한 번만 보낸다
  const dirty = new Set<number>();
  const onProgress = (accountId: number, events: ProgressEvent[], chipsChanged: boolean) => {
    const up = events.filter((e) => e.kind === 'levelup').pop();
    if (up && up.kind === 'levelup') extras.onLevel(accountId, up.level);
    const c = online.get(accountId);
    if (!c?.account) return;
    if (events.some((e) => e.kind === 'levelup')) {
      const level = progress.level(accountId);
      for (const r of rooms.values()) r.setLevel(accountId, level);
    }
    if (chipsChanged) refresh(c);
    if (events.length) {
      send(c, { t: 'progress', p: progress.info(accountId), events });
      dirty.delete(accountId);
    } else dirty.add(accountId);
  };
  const progress = new Progress(store, onProgress);
  const announce = (text: string) => {
    for (const r of rooms.values()) r.system(text);
  };
  const extras = new Extras(store, progress, (accountId, events, chipsChanged) => {
    const c = online.get(accountId);
    if (!c?.account) return;
    if (chipsChanged) refresh(c);
    send(c, { t: 'progress', p: progress.info(accountId), events });
  }, announce);
  // 끝난 시즌 보상: 켜질 때와 10분마다
  const paySeasons = () => {
    for (const id of extras.paySeasons()) {
      const c = online.get(id);
      if (!c?.account) continue;
      refresh(c);
      for (const text of store.takeNotices(id)) send(c, { t: 'notice', text });
    }
  };
  paySeasons();
  const sendLaps = (c: Conn, last?: number, record?: boolean) => {
    if (!c.account) return;
    const me = c.account.id;
    const top = store.lapTop(10).map((r) => ({ nickname: r.nickname, ms: r.ms, car: r.car, me: r.id === me }));
    send(c, { t: 'laps', top, best: store.bestLap(me), last, record });
  };
  const seasonTimer = setInterval(paySeasons, 10 * 60_000);
  // 잭팟 판돈: 바뀌었으면 3초마다 모두에게 (로비 포함)
  let jackpotDirty = false;
  const jackpotTimer = setInterval(() => {
    if (!jackpotDirty) return;
    jackpotDirty = false;
    const pool = Math.floor(store.jackpotPool());
    for (const c2 of online.values()) send(c2, { t: 'jackpot', pool });
  }, 3000);
  const progressTimer = setInterval(() => {
    for (const id of dirty) {
      const c = online.get(id);
      if (c?.account) send(c, { t: 'progress', p: progress.info(id) });
    }
    dirty.clear();
  }, 1000);
  /** 칩이나 프로필이 바뀌면 본인에게 새 프로필을, 방에는 칩·외형을 알린다 */
  const refresh = (c: Conn, lookChanged = false) => {
    if (!c.account) return;
    const info = accountInfo(c.account);
    send(c, { t: 'profile', account: info });
    c.room?.syncChips(c.account.id, info.chips);
    if (lookChanged) c.room?.setLook(c.account.id, info.look);
  };

  const roomList = () =>
    [...rooms.values()]
      .filter((r) => r.size > 0)
      .map((r) => r.summary())
      .sort((a, b) => b.players - a.players || a.name.localeCompare(b.name));

  /** 로비에 있는 사람 모두에게 방 목록을 다시 보낸다 */
  const pushRooms = () => {
    const msg: ServerMsg = { t: 'lobby:rooms', rooms: roomList() };
    for (const c of conns) if (c.account && !c.room) send(c, msg);
  };

  function newCode(): string {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      if (!rooms.has(c)) return c;
    }
  }

  function signedIn(c: Conn, account: Account, token: string) {
    // 같은 계정이 다른 곳에 접속해 있으면 그쪽을 내보낸다
    const prev = online.get(account.id);
    if (prev && prev !== c) {
      send(prev, { t: 'kicked', message: '다른 곳에서 같은 계정으로 로그인했어요' });
      leaveRoom(prev);
      prev.account = null;
      prev.ws.close(4000, '다른 곳에서 로그인했어요');
    }
    online.set(account.id, c);
    c.account = account;
    c.token = token;
    const away = store.claimOffline(account.id);
    send(c, { t: 'auth:ok', token, account: accountInfo(account) });
    send(c, { t: 'jackpot', pool: Math.floor(store.jackpotPool()) });
    send(c, { t: 'lobby:rooms', rooms: roomList() });
    if (away > 0) send(c, { t: 'income', amount: away, chips: store.getChips(account.id), nextIncomeIn: nextIncomeIn(), offline: true });
    for (const text of store.takeNotices(account.id)) send(c, { t: 'notice', text });
  }

  function enterRoom(c: Conn, room: Room) {
    const result = room.join(c.ws, c.account!.id, c.account!.nickname, store.profile(c.account!.id).look, progress.level(c.account!.id));
    if (typeof result === 'string') {
      send(c, { t: 'lobby:error', message: result });
      cleanup(room);
      return;
    }
    c.room = room;
    c.playerId = result.id;
    pushRooms();
  }

  function leaveRoom(c: Conn) {
    if (!c.room || !c.playerId) return;
    const room = c.room;
    room.leave(c.playerId, c.ws);
    c.room = null;
    c.playerId = null;
    cleanup(room);
    pushRooms();
  }

  /** 빈 방은 진행 중인 게임이 끝나면 닫는다 */
  function cleanup(room: Room) {
    if (room.size > 0 || rooms.get(room.code) !== room) return;
    if (room.canClose()) {
      room.dispose();
      rooms.delete(room.code);
      pushRooms();
    } else {
      setTimeout(() => cleanup(room), 5000);
    }
  }

  function createRoom(c: Conn, name: string, maxPlayers: number, password: string, code?: string, kind: RoomKind = 'casino'): Room {
    const room = new Room(code && !rooms.has(code) ? code : newCode(), name, maxPlayers, password, c.account!.nickname, store, (accountId, kind, game, amount) => {
      if (kind === 'bet') {
        store.addJackpot(amount * JACKPOT_CUT);
        jackpotDirty = true;
        progress.onBet(accountId, game, amount);
        extras.onBet(accountId, game, amount);
      } else {
        progress.onWin(accountId, game, amount);
        extras.onWin(accountId, game, amount);
      }
    });
    room.kind = kind;
    room.onJackpot = (accountId, nickname, bet) => {
      if (Math.random() >= jackpotChance(bet)) return 0;
      const amount = store.takeJackpot();
      jackpotDirty = true;
      for (const r2 of rooms.values()) r2.system(`💎 ${nickname}님이 슬롯에서 전체 잭팟 ${amount.toLocaleString()}칩을 터뜨렸어요!`);
      for (const c2 of online.values()) send(c2, { t: 'jackpot:win', name: nickname, amount, you: c2.account?.id === accountId });
      return amount;
    };
    room.onDuel = (w, l, amount, pot) => extras.onDuel(w, l, amount, pot);
    room.onRace = (id, prize, fee, place, ms) => {
      store.addRaceResult(id, place, ms);
      extras.onRace(id, prize, fee, place);
    };
    rooms.set(room.code, room);
    return room;
  }

  function handle(c: Conn, msg: ClientMsg) {
    // ───── 로그인 전 ─────
    if (!c.account) {
      if (msg.t === 'auth:register') {
        const r = store.register(String(msg.username ?? ''), String(msg.password ?? ''), String(msg.nickname ?? ''));
        if (typeof r === 'string') return send(c, { t: 'auth:error', message: r });
        return signedIn(c, r, store.createSession(r.id));
      }
      if (msg.t === 'auth:login') {
        const key = String(msg.username ?? '').trim().toLowerCase();
        const f = fails.get(key);
        if (f && f.until > Date.now()) {
          return send(c, { t: 'auth:error', message: `로그인 시도가 너무 많아요. ${Math.ceil((f.until - Date.now()) / 1000)}초 뒤에 다시 해주세요` });
        }
        const r = store.login(key, String(msg.password ?? ''));
        if (typeof r === 'string') {
          const count = (f?.count ?? 0) + 1;
          fails.set(key, { count: count >= MAX_LOGIN_FAILS ? 0 : count, until: count >= MAX_LOGIN_FAILS ? Date.now() + LOCKOUT_MS : 0 });
          return send(c, { t: 'auth:error', message: r });
        }
        fails.delete(key);
        return signedIn(c, r, store.createSession(r.id));
      }
      if (msg.t === 'auth:resume') {
        const a = typeof msg.token === 'string' ? store.resume(msg.token) : null;
        if (!a) return send(c, { t: 'auth:error', message: '' }); // 조용히 로그인 화면으로
        return signedIn(c, a, msg.token);
      }
      return;
    }

    // ───── 로그인 후 ─────
    if (msg.t === 'auth:logout') {
      leaveRoom(c);
      store.touch(c.account.id);
      if (c.token) store.endSession(c.token);
      online.delete(c.account.id);
      c.account = null;
      c.token = null;
      return send(c, { t: 'auth:loggedOut' });
    }

    // ───── 프로필 · 상점 · 사업 (로비와 방 어디서나) ─────
    const fail = (err: string | null) => {
      if (err) send(c, { t: 'profile:error', message: err });
      return err;
    };
    switch (msg.t) {
      case 'profile:appearance':
        if (!fail(store.setAppearance(c.account.id, msg.appearance))) refresh(c, true);
        return;
      case 'shop:buy':
        if (!fail(store.buyItem(c.account.id, String(msg.item), progress.level(c.account.id)))) refresh(c);
        return;
      case 'inv:equip':
        if (!SLOTS.includes(msg.slot)) return void fail('잘못된 칸이에요');
        if (!fail(store.equip(c.account.id, msg.slot, msg.item === null ? null : String(msg.item)))) refresh(c, true);
        return;
      case 'biz:buy':
        if (!fail(store.buyBusiness(c.account.id, String(msg.id), progress.level(c.account.id)))) {
          refresh(c);
          progress.onBusiness(c.account.id);
        }
        return;
      case 'box:open': {
        const r = store.openBoxes(c.account.id, Math.floor(Number(msg.n)), progress.level(c.account.id));
        if (typeof r === 'string') return void fail(r);
        refresh(c);
        send(c, { t: 'box:result', goods: r });
        extras.onBox(c.account.id, r);
        // 정말 드문 게 나오면 모두에게 자랑
        const best = r.map((id) => GOOD_BY_ID[id]).sort((a, b) => b.value - a.value)[0];
        if (best && best.value >= 500) {
          const text = `🎁 ${c.account.nickname}님이 랜덤 박스에서 ${best.emoji} ${best.name}을(를) 뽑았어요!`;
          for (const r2 of rooms.values()) r2.system(text);
        }
        return;
      }
      case 'goods:sell': {
        const r = store.sellGoods(c.account.id, String(msg.good), Math.floor(Number(msg.qty)));
        if (typeof r === 'string') return void fail(r);
        refresh(c);
        return;
      }
      case 'market:fetch':
        send(c, { t: 'market', listings: store.listings(c.account.id) });
        return;
      case 'market:list':
        if (!fail(store.listGood(c.account.id, String(msg.good), Math.floor(Number(msg.price))))) {
          refresh(c);
          send(c, { t: 'market', listings: store.listings(c.account.id), notice: '장터에 올렸어요' });
        }
        return;
      case 'market:cancel':
        if (!fail(store.cancelListing(c.account.id, Math.floor(Number(msg.id))))) {
          refresh(c);
          send(c, { t: 'market', listings: store.listings(c.account.id), notice: '판매를 취소했어요' });
        }
        return;
      case 'market:buy': {
        const r = store.buyListing(c.account.id, Math.floor(Number(msg.id)));
        if (typeof r === 'string') {
          fail(r);
          send(c, { t: 'market', listings: store.listings(c.account.id) });
          return;
        }
        refresh(c);
        extras.onSale(r.sellerId);
        const g = GOOD_BY_ID[r.good];
        send(c, { t: 'market', listings: store.listings(c.account.id), notice: `${g.emoji} ${g.name}을(를) 샀어요` });
        const seller = online.get(r.sellerId);
        if (seller?.account) {
          refresh(seller);
          send(seller, { t: 'market', listings: store.listings(r.sellerId), notice: `💰 ${g.name}이(가) 팔렸어요 +${r.got.toLocaleString()}칩` });
        }
        return;
      }
      case 'collection:claim':
        if (!fail(store.claimCollection(c.account.id))) {
          refresh(c);
          for (const r2 of rooms.values()) r2.system(`📜 ${c.account.nickname}님이 랜덤 박스 도감을 완성했어요!`);
        }
        return;
      case 'daily:claim':
        if (!fail(progress.claimDaily(c.account.id))) extras.onDaily(c.account.id, progress.info(c.account.id).daily.streak);
        return;
      case 'car:paint':
        if (!fail(store.paintCar(c.account.id, String(msg.car), Number(msg.paint)))) refresh(c, true);
        return;
      case 'race:stats': {
        const here = c.room ? c.room.accountIds() : [c.account.id];
        const ids = [...new Set([c.account.id, ...here])];
        const mark = (r: RaceStatRow & { id: number }): RaceStatRow => ({ nickname: r.nickname, races: r.races, wins: r.wins, podiums: r.podiums, best: r.best, me: r.id === c.account!.id, here: here.includes(r.id) });
        const rows = store.raceStats(ids).map(mark);
        send(c, { t: 'raceStats', me: rows.find((r) => r.me)!, top: store.raceTop(10).map(mark), room: rows.sort((a, b) => b.wins - a.wins || b.podiums - a.podiums) });
        return;
      }
      case 'lap:top':
        sendLaps(c);
        return;
      case 'lap': {
        if (c.room?.kind !== 'circuit') return; // 랩은 서킷 방에서만
        const id = c.account.id;
        const ms = Math.floor(Number(msg.ms));
        const car = carOf(store.profile(id).look.equipped.car);
        // 차 성능으로 불가능한 기록은 버린다
        if (!Number.isFinite(ms) || ms < minLapMs(car) || ms > 600_000) return;
        const record = store.addLap(id, ms, car.id);
        extras.onLap(id);
        if (record) c.room?.system(`🏁 ${c.account.nickname}님 노바 서킷 개인 최고 ${(ms / 1000).toFixed(2)}초 (${car.name})`);
        sendLaps(c, ms, record);
        return;
      }
      case 'spin:free': {
        const r = extras.freeSpin(c.account.id);
        if (typeof r === 'string') return void fail(r);
        refresh(c);
        send(c, { t: 'spin:result', index: r.index, goods: r.goods });
        return;
      }
      case 'mission:claim':
        fail(progress.claimMission(c.account.id, Math.floor(Number(msg.i))));
        return;
    }

    // ───── 랭킹 (어디서나) ─────
    if (msg.t === 'lobby:ranking') {
      const r = store.ranking(c.account.id);
      const my = store.seasonRank(c.account.id, seasonOf());
      const row = (key: 'chips' | 'income') => (x: { id: number; nickname: string; chips: number; income: number }, i: number) => ({
        rank: i + 1,
        nickname: x.nickname,
        value: x[key],
        online: online.has(x.id),
        me: x.id === c.account!.id,
      });
      return send(c, {
        t: 'ranking',
        ranking: {
          chips: r.chips.map(row('chips')), income: r.income.map(row('income')), myChipRank: r.myChipRank, myIncomeRank: r.myIncomeRank,
          season: store.seasonTop(seasonOf(), 30).map((x, i) => ({ rank: i + 1, nickname: x.nickname, value: x.score, online: online.has(x.id), me: x.id === c.account!.id })),
          seasonNo: seasonOf(), seasonEndsIn: seasonEndsIn(), mySeasonRank: my.rank, mySeasonScore: my.score,
          total: r.total, online: online.size,
        },
      });
    }

    // ───── 로비 ─────
    if (!c.room) {
      if (msg.t === 'lobby:create') {
        const o = msg.options ?? ({} as never);
        const name = String(o.name ?? '').trim().slice(0, 20) || `${c.account.nickname}의 카지노`;
        const max = Math.round(Number(o.maxPlayers));
        const maxPlayers = Number.isFinite(max) ? Math.min(MAX_PLAYERS, Math.max(2, max)) : MAX_PLAYERS;
        const password = String(o.password ?? '').slice(0, 20);
        return enterRoom(c, createRoom(c, name, maxPlayers, password));
      }
      if (msg.t === 'lobby:join') {
        const code = String(msg.code ?? '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room && msg.rejoin && /^[A-Z0-9]{4,8}$/.test(code)) {
          // 서버가 재시작돼서 방이 사라졌다: 같은 코드·이름으로 다시 연다 (친구들도 같은 코드로 돌아온다)
          const name = String(msg.rejoin.name ?? '').trim().slice(0, 20) || `${c.account.nickname}의 카지노`;
          const max = Math.round(Number(msg.rejoin.maxPlayers));
          const maxPlayers = Number.isFinite(max) ? Math.min(MAX_PLAYERS, Math.max(2, max)) : MAX_PLAYERS;
          const kind: RoomKind = msg.rejoin.kind === 'circuit' ? 'circuit' : 'casino';
          return enterRoom(c, createRoom(c, name, maxPlayers, String(msg.password ?? '').slice(0, 20), code, kind));
        }
        if (!room) return send(c, { t: 'lobby:error', message: '방이 없어졌어요' });
        if (!room.checkPassword(msg.password)) {
          return send(c, { t: 'lobby:error', message: msg.password ? '비밀번호가 틀렸어요' : '비밀번호를 입력하세요', needPassword: true });
        }
        return enterRoom(c, room);
      }
      if (msg.t === 'lobby:quick') {
        const open = [...rooms.values()]
          .filter((r) => r.kind === 'casino' && r.checkPassword(undefined) && r.size > 0 && r.size < r.maxPlayers)
          .sort((a, b) => b.size - a.size)[0];
        return enterRoom(c, open ?? createRoom(c, `${c.account.nickname}의 카지노`, MAX_PLAYERS, ''));
      }
      if (msg.t === 'lobby:circuit') {
        const open = [...rooms.values()]
          .filter((r) => r.kind === 'circuit' && r.checkPassword(undefined) && r.size > 0 && r.size < r.maxPlayers)
          .sort((a, b) => b.size - a.size)[0];
        return enterRoom(c, open ?? createRoom(c, `${c.account.nickname}의 서킷`, MAX_PLAYERS, '', undefined, 'circuit'));
      }
      return;
    }

    // ───── 방 안 ─────
    if (msg.t === 'room:leave') {
      leaveRoom(c);
      send(c, { t: 'room:left' });
      send(c, { t: 'profile', account: accountInfo(c.account) });
      send(c, { t: 'lobby:rooms', rooms: roomList() });
      return;
    }
    if (c.playerId) c.room.handle(c.playerId, msg);
  }

  // ───── HTTP (정적 파일) ─────
  const http: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, online: online.size, backup: backupStatus }));
      return;
    }
    const dir = opts.staticDir;
    if (!dir) {
      res.writeHead(404).end();
      return;
    }
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    let file = join(dir, rel || 'index.html');
    if (!file.startsWith(dir)) {
      res.writeHead(403).end();
      return;
    }
    try {
      if (!(await stat(file)).isFile()) file = join(dir, 'index.html');
    } catch {
      file = join(dir, 'index.html');
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('클라이언트가 아직 빌드되지 않았어요. 개발 중이면 Vite 주소(5173/5174)를 여세요.');
    }
  });

  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: 16 * 1024 });
  wss.on('connection', (ws) => {
    const c: Conn = { ws, account: null, token: null, room: null, playerId: null };
    conns.add(c);
    ws.on('message', (raw) => {
      let msg: ClientMsg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (typeof msg !== 'object' || msg === null || typeof msg.t !== 'string') return;
      try {
        handle(c, msg);
      } catch (e) {
        console.error('메시지 처리 오류', msg.t, e);
      }
    });
    // 연결 유지: 주기적으로 핑을 보내서 중간 프록시가 조용한 연결을 끊지 않게 하고, 죽은 연결은 정리한다
    let alive = true;
    ws.on('pong', () => (alive = true));
    const pinger = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 25_000);
    ws.on('close', () => {
      clearInterval(pinger);
      conns.delete(c);
      leaveRoom(c);
      if (c.account && online.get(c.account.id) === c) {
        online.delete(c.account.id);
        store.touch(c.account.id);
      }
    });
  });

  // ───── 사업 수익: 접속 중인 모든 사람에게 10초마다 ─────
  const incomeTimer = setInterval(() => {
    for (const c of online.values()) {
      if (!c.account) continue;
      const amount = store.incomePerTick(c.account.id);
      store.touch(c.account.id);
      if (amount <= 0) continue;
      const chips = store.credit(c.account.id, amount);
      send(c, { t: 'income', amount, chips, nextIncomeIn: tickMs });
      c.room?.syncChips(c.account.id, chips);
    }
  }, tickMs);

  await new Promise<void>((r) => http.listen(opts.port, r));
  const addr = http.address();
  return {
    port: typeof addr === 'object' && addr ? addr.port : opts.port,
    close: () =>
      new Promise((r) => {
        clearInterval(incomeTimer);
        clearInterval(progressTimer);
        clearInterval(seasonTimer);
        clearInterval(jackpotTimer);
        for (const room of rooms.values()) room.dispose();
        for (const c of conns) c.ws.terminate();
        wss.close();
        http.close(() => r());
      }),
  };
}
