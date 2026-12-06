// 계정·세션·칩 저장 (Node 내장 SQLite)
// 비밀번호는 scrypt(솔트 포함)로 해시해서 저장하고, 로그인하면 세션 토큰을 발급한다.

import { TRACK_LENGTH } from '../../shared/track.ts';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { dirname } from 'node:path';
import { START_CHIPS, type RaceStatRow } from '../../shared/protocol.ts';
import { CARS, CAR_PAINTS, PAINT_COST } from '../../shared/cars.ts';
import { JACKPOT_SEED } from '../../shared/jackpot.ts';
import { randomAppearance, sanitizeAppearance, type Appearance, type Equipped, type Look, type Slot } from '../../shared/look.ts';
import { ITEM_BY_ID } from '../../shared/items.ts';
import { BIZ_UNLOCK, BOX_UNLOCK, RARITY_UNLOCK, lockedMsg } from '../../shared/limits.ts';
import { BOX_PRICE, COLLECTION_REWARD, GOODS, GOOD_BY_ID, MARKET_FEE, MARKET_MAX_MINE, MARKET_MAX_X, rollGood, type Listing } from '../../shared/boxes.ts';
import { BUSINESS_BY_ID, MAX_BUSINESS_LEVEL, incomePerTick, nextLevelCost, offlineIncome } from '../../shared/economy.ts';

export interface Account {
  id: number;
  username: string;
  nickname: string;
  chips: number;
}

export interface Profile extends Account {
  look: Look;
  inventory: string[];
  businesses: Record<string, number>;
}

const USERNAME_RE = /^[a-z0-9_]{3,16}$/;
const SESSION_DAYS = 30;

function hashPassword(password: string, salt = randomBytes(16)): string {
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(expected, actual);
}

export function validateSignup(username: string, password: string, nickname: string): string | null {
  if (!USERNAME_RE.test(username)) return '아이디는 영문 소문자·숫자·_ 로 3~16자예요';
  if (password.length < 4 || password.length > 64) return '비밀번호는 4~64자예요';
  if (!nickname || nickname.length > 12) return '닉네임은 1~12자예요';
  return null;
}

export class AccountStore {
  private db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        nickname TEXT NOT NULL,
        chips INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        last_login INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS goods (
        account_id INTEGER NOT NULL,
        good TEXT NOT NULL,
        qty INTEGER NOT NULL,
        PRIMARY KEY (account_id, good)
      );
      CREATE TABLE IF NOT EXISTS season (
        account_id INTEGER NOT NULL,
        season INTEGER NOT NULL,
        score INTEGER NOT NULL,
        PRIMARY KEY (account_id, season)
      );
      CREATE TABLE IF NOT EXISTS race_stats (account_id INTEGER PRIMARY KEY, races INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, podiums INTEGER NOT NULL DEFAULT 0, best INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS laps (account_id INTEGER PRIMARY KEY, ms INTEGER NOT NULL, car TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS season_paid (season INTEGER PRIMARY KEY, paid_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS market (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        seller_id INTEGER NOT NULL,
        good TEXT NOT NULL,
        price INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);
    // 예전 DB에 새 열 추가 (꾸미기·인벤토리·사업)
    const cols = new Set((this.db.prepare('PRAGMA table_info(accounts)').all() as { name: string }[]).map((c) => c.name));
    const add = (name: string, def: string) => !cols.has(name) && this.db.exec(`ALTER TABLE accounts ADD COLUMN ${name} ${def}`);
    add('appearance', "TEXT NOT NULL DEFAULT ''");
    add('equipped', "TEXT NOT NULL DEFAULT '{}'");
    add('inventory', "TEXT NOT NULL DEFAULT '[]'");
    add('businesses', "TEXT NOT NULL DEFAULT '{}'");
    add('last_seen', 'INTEGER NOT NULL DEFAULT 0');
    // 성장: 경험치, 출석, 일일 미션
    add('xp', 'INTEGER NOT NULL DEFAULT 0');
    add('daily', "TEXT NOT NULL DEFAULT '{}'");
    add('missions', "TEXT NOT NULL DEFAULT '{}'");
    add('collected', 'INTEGER NOT NULL DEFAULT 0');
    // 재미 요소: 업적용 누적 기록, 받은 업적, 마지막 무료 뽑기 날짜, 접속하면 보여 줄 알림
    add('stats', "TEXT NOT NULL DEFAULT '{}'");
    add('achv', "TEXT NOT NULL DEFAULT '[]'");
    add('freespin', "TEXT NOT NULL DEFAULT ''");
    add('daycaps', "TEXT NOT NULL DEFAULT '{}'");
    add('paint', "TEXT NOT NULL DEFAULT '{}'");
    add('notices', "TEXT NOT NULL DEFAULT '[]'");
    // 서버 점검용으로 만들었던 테스트 계정 정리 (랭킹에 '점검'이 잔뜩 보이던 것)
    this.db.exec("DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'probe%' AND nickname = '점검')");
    this.db.exec("DELETE FROM accounts WHERE username LIKE 'probe%' AND nickname = '점검'");
    this.db.exec('DELETE FROM goods WHERE account_id NOT IN (SELECT id FROM accounts)');
    this.db.exec('DELETE FROM market WHERE seller_id NOT IN (SELECT id FROM accounts)');
    this.db.exec('DELETE FROM race_stats WHERE account_id NOT IN (SELECT id FROM accounts)');
    // 서킷 트랙이 바뀌면 예전 트랙의 랩 기록은 비교가 안 되니 지운다 (트랙 길이로 버전을 정한다)
    this.db.exec('CREATE TABLE IF NOT EXISTS track_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    const track = String(Math.round(TRACK_LENGTH));
    const had = (this.db.prepare("SELECT v FROM track_meta WHERE k = 'track'").get() as { v: string } | undefined)?.v;
    if (had !== track) {
      this.db.exec('DELETE FROM laps');
      this.db.exec('UPDATE race_stats SET best = 0');
      this.db.prepare("INSERT INTO track_meta (k, v) VALUES ('track', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(track);
    }
  }

  /** 여러 줄을 한 번에: 중간에 실패하면 모두 되돌린다 */
  private tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private get(id: number): Account {
    return this.db.prepare('SELECT id, username, nickname, chips FROM accounts WHERE id = ?').get(id) as unknown as Account;
  }

  register(usernameRaw: string, password: string, nicknameRaw: string): Account | string {
    const username = usernameRaw.trim().toLowerCase();
    const nickname = nicknameRaw.trim();
    const err = validateSignup(username, password, nickname);
    if (err) return err;
    const exists = this.db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username);
    if (exists) return '이미 있는 아이디예요';
    const now = Date.now();
    const r = this.db
      .prepare(
        'INSERT INTO accounts (username, password_hash, nickname, chips, created_at, last_login, appearance, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(username, hashPassword(password), nickname, START_CHIPS, now, now, JSON.stringify(randomAppearance()), now);
    return this.get(Number(r.lastInsertRowid));
  }

  login(usernameRaw: string, password: string): Account | string {
    const username = usernameRaw.trim().toLowerCase();
    const row = this.db.prepare('SELECT id, password_hash FROM accounts WHERE username = ?').get(username) as
      | { id: number; password_hash: string }
      | undefined;
    // 아이디가 없어도 같은 시간이 걸리도록 해시를 한 번 계산한다
    const ok = row ? verifyPassword(password, row.password_hash) : (hashPassword(password), false);
    if (!row || !ok) return '아이디 또는 비밀번호가 틀렸어요';
    this.db.prepare('UPDATE accounts SET last_login = ? WHERE id = ?').run(Date.now(), row.id);
    return this.get(row.id);
  }

  createSession(accountId: number): string {
    const token = randomBytes(32).toString('hex');
    const expires = Date.now() + SESSION_DAYS * 86_400_000;
    this.db.prepare('INSERT INTO sessions (token, account_id, expires_at) VALUES (?, ?, ?)').run(token, accountId, expires);
    return token;
  }

  resume(token: string): Account | null {
    const row = this.db.prepare('SELECT account_id, expires_at FROM sessions WHERE token = ?').get(token) as
      | { account_id: number; expires_at: number }
      | undefined;
    if (!row) return null;
    if (row.expires_at < Date.now()) {
      this.endSession(token);
      return null;
    }
    return this.get(row.account_id);
  }

  endSession(token: string) {
    this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  /** 칩을 원자적으로 뺀다. 부족하면 null, 성공하면 남은 칩 */
  spend(accountId: number, amount: number): number | null {
    const row = this.db
      .prepare('UPDATE accounts SET chips = chips - ? WHERE id = ? AND chips >= ? RETURNING chips')
      .get(amount, accountId, amount) as { chips: number } | undefined;
    return row ? row.chips : null;
  }

  /** 칩을 원자적으로 더하고 새 잔액을 돌려준다 */
  credit(accountId: number, amount: number): number {
    const row = this.db
      .prepare('UPDATE accounts SET chips = chips + ? WHERE id = ? RETURNING chips')
      .get(amount, accountId) as { chips: number } | undefined;
    return row?.chips ?? 0;
  }

  /** 전체 랭킹: 칩 순, 사업 수익 순 */
  ranking(meId: number, limit = 30) {
    const rows = this.db.prepare('SELECT id, nickname, chips, businesses FROM accounts').all() as { id: number; nickname: string; chips: number; businesses: string }[];
    const list = rows.map((r) => ({ id: r.id, nickname: r.nickname, chips: r.chips, income: incomePerTick((safeJson(r.businesses) ?? {}) as Record<string, number>) }));
    const by = (key: 'chips' | 'income') => [...list].sort((a, b) => b[key] - a[key] || a.id - b.id);
    const chips = by('chips');
    const income = by('income').filter((r) => r.income > 0);
    return {
      chips: chips.slice(0, limit),
      income: income.slice(0, limit),
      myChipRank: chips.findIndex((r) => r.id === meId) + 1,
      myIncomeRank: income.findIndex((r) => r.id === meId) + 1,
      total: list.length,
    };
  }

  getChips(accountId: number): number {
    const row = this.db.prepare('SELECT chips FROM accounts WHERE id = ?').get(accountId) as { chips: number } | undefined;
    return row?.chips ?? 0;
  }

  // ───────── 프로필 · 꾸미기 · 인벤토리 · 사업 ─────────

  profile(accountId: number): Profile {
    const r = this.db
      .prepare('SELECT id, username, nickname, chips, appearance, equipped, inventory, businesses, paint FROM accounts WHERE id = ?')
      .get(accountId) as { id: number; username: string; nickname: string; chips: number; appearance: string; equipped: string; inventory: string; businesses: string; paint: string };
    const appearance = sanitizeAppearance(safeJson(r.appearance)) ?? this.fixAppearance(accountId);
    return {
      id: r.id,
      username: r.username,
      nickname: r.nickname,
      chips: r.chips,
      look: { appearance, equipped: (safeJson(r.equipped) ?? {}) as Equipped, paint: (safeJson(r.paint) ?? {}) as Record<string, number> },
      inventory: (safeJson(r.inventory) ?? []) as string[],
      businesses: (safeJson(r.businesses) ?? {}) as Record<string, number>,
    };
  }

  /** 예전 계정처럼 외형이 없으면 하나 만들어 준다 */
  private fixAppearance(accountId: number): Appearance {
    const a = randomAppearance();
    this.db.prepare('UPDATE accounts SET appearance = ? WHERE id = ?').run(JSON.stringify(a), accountId);
    return a;
  }

  setAppearance(accountId: number, raw: unknown): string | null {
    const a = sanitizeAppearance(raw);
    if (!a) return '잘못된 외형이에요';
    this.db.prepare('UPDATE accounts SET appearance = ? WHERE id = ?').run(JSON.stringify(a), accountId);
    return null;
  }

  /** level 을 주면 등급별 레벨 제한을 지킨다 (테스트는 생략 가능 = 제한 없음) */
  buyItem(accountId: number, itemId: string, level = 999): string | null {
    const item = ITEM_BY_ID[itemId];
    if (!item || item.hidden) return '없는 상품이에요';
    if (level < RARITY_UNLOCK[item.rarity]) return lockedMsg(RARITY_UNLOCK[item.rarity]);
    const p = this.profile(accountId);
    if (p.inventory.includes(itemId)) return '이미 가지고 있어요';
    if (this.spend(accountId, item.price) === null) return '칩이 부족해요';
    this.db.prepare('UPDATE accounts SET inventory = ? WHERE id = ?').run(JSON.stringify([...p.inventory, itemId]), accountId);
    return null;
  }

  equip(accountId: number, slot: Slot, itemId: string | null): string | null {
    const p = this.profile(accountId);
    const equipped = { ...p.look.equipped };
    if (itemId === null) {
      delete equipped[slot];
    } else {
      const item = ITEM_BY_ID[itemId];
      if (!item || item.slot !== slot) return '그 칸에 낄 수 없어요';
      if (!p.inventory.includes(itemId)) return '가지고 있지 않아요';
      equipped[slot] = itemId;
    }
    this.db.prepare('UPDATE accounts SET equipped = ? WHERE id = ?').run(JSON.stringify(equipped), accountId);
    return null;
  }

  /** 차에 색 칠하기: 가진 차(또는 렌터카)만, 출고 색으로 되돌리는 건 무료 */
  paintCar(accountId: number, carId: string, paint: number): string | null {
    if (!Number.isInteger(paint) || paint < 0 || paint >= CAR_PAINTS.length) return '없는 색이에요';
    const p = this.profile(accountId);
    if (carId !== 'rental' && (!CARS[carId] || !p.inventory.includes(carId))) return '가지고 있지 않은 차예요';
    const cur = p.look.paint?.[carId] ?? 0;
    if (cur === paint) return '이미 그 색이에요';
    if (paint !== 0 && this.spend(accountId, PAINT_COST) === null) return `칠하려면 ${PAINT_COST.toLocaleString()}칩이 필요해요`;
    const next = { ...p.look.paint, [carId]: paint };
    if (!paint) delete next[carId];
    this.db.prepare('UPDATE accounts SET paint = ? WHERE id = ?').run(JSON.stringify(next), accountId);
    return null;
  }

  /** 잭팟 판돈 (소수점까지 쌓고, 보여줄 땐 내린다) */
  jackpotPool(): number {
    const r = this.db.prepare("SELECT value FROM kv WHERE key = 'jackpot'").get() as { value: number } | undefined;
    return r ? r.value : JACKPOT_SEED;
  }
  addJackpot(amount: number) {
    if (!(amount > 0)) return;
    this.db.prepare("INSERT INTO kv (key, value) VALUES ('jackpot', ?) ON CONFLICT(key) DO UPDATE SET value = value + ?").run(JACKPOT_SEED + amount, amount);
  }
  /** 잭팟이 터졌다: 판돈을 돌려주고 시드부터 다시 */
  takeJackpot(): number {
    return this.tx(() => {
      const won = Math.floor(this.jackpotPool());
      this.db.prepare("INSERT INTO kv (key, value) VALUES ('jackpot', ?) ON CONFLICT(key) DO UPDATE SET value = ?").run(JACKPOT_SEED, JACKPOT_SEED);
      return won;
    });
  }

  /** 친구 레이스 한 판 결과 (place 0 = 기권/미완주) */
  addRaceResult(accountId: number, place: number, ms: number) {
    this.db.prepare('INSERT INTO race_stats (account_id) VALUES (?) ON CONFLICT(account_id) DO NOTHING').run(accountId);
    this.db
      .prepare('UPDATE race_stats SET races = races + 1, wins = wins + ?, podiums = podiums + ?, best = CASE WHEN ? > 0 AND (best = 0 OR ? < best) THEN ? ELSE best END WHERE account_id = ?')
      .run(place === 1 ? 1 : 0, place >= 1 && place <= 3 ? 1 : 0, ms, ms, ms, accountId);
  }

  raceStats(ids: number[]): (RaceStatRow & { id: number })[] {
    if (!ids.length) return [];
    return this.db
      .prepare(`SELECT a.id, a.nickname, COALESCE(r.races,0) AS races, COALESCE(r.wins,0) AS wins, COALESCE(r.podiums,0) AS podiums, COALESCE(r.best,0) AS best FROM accounts a LEFT JOIN race_stats r ON r.account_id = a.id WHERE a.id IN (${ids.map(() => '?').join(',')})`)
      .all(...ids) as unknown as (RaceStatRow & { id: number })[];
  }

  raceTop(limit = 10): (RaceStatRow & { id: number })[] {
    return this.db
      .prepare('SELECT a.id, a.nickname, r.races, r.wins, r.podiums, r.best FROM race_stats r JOIN accounts a ON a.id = r.account_id WHERE r.races > 0 ORDER BY r.wins DESC, r.podiums DESC, r.best ASC LIMIT ?')
      .all(limit) as unknown as (RaceStatRow & { id: number })[];
  }

  /** 사업을 열거나 한 단계 올린다 */
  buyBusiness(accountId: number, bizId: string, playerLevel = 999): string | null {
    const def = BUSINESS_BY_ID[bizId];
    if (!def) return '없는 사업이에요';
    if (playerLevel < (BIZ_UNLOCK[bizId] ?? 1)) return lockedMsg(BIZ_UNLOCK[bizId]);
    const p = this.profile(accountId);
    const level = p.businesses[bizId] ?? 0;
    if (level >= MAX_BUSINESS_LEVEL) return '최고 레벨이에요';
    if (this.spend(accountId, nextLevelCost(def, level)) === null) return '칩이 부족해요';
    this.db
      .prepare('UPDATE accounts SET businesses = ? WHERE id = ?')
      .run(JSON.stringify({ ...p.businesses, [bizId]: level + 1 }), accountId);
    return null;
  }

  incomePerTick(accountId: number): number {
    return incomePerTick(this.profile(accountId).businesses);
  }

  /** 접속할 때: 자리 비운 동안 번 돈을 지급하고 금액을 돌려준다 */
  claimOffline(accountId: number, now = Date.now()): number {
    const row = this.db.prepare('SELECT last_seen, businesses FROM accounts WHERE id = ?').get(accountId) as { last_seen: number; businesses: string };
    this.touch(accountId, now);
    if (!row.last_seen) return 0;
    const amount = offlineIncome((safeJson(row.businesses) ?? {}) as Record<string, number>, now - row.last_seen);
    if (amount > 0) this.credit(accountId, amount);
    return amount;
  }

  // ───────── 성장 ─────────

  getProgress(accountId: number): { xp: number; daily: unknown; missions: unknown } {
    const r = this.db.prepare('SELECT xp, daily, missions FROM accounts WHERE id = ?').get(accountId) as { xp: number; daily: string; missions: string } | undefined;
    return { xp: r?.xp ?? 0, daily: safeJson(r?.daily ?? ''), missions: safeJson(r?.missions ?? '') };
  }

  setProgress(accountId: number, p: { xp: number; daily: unknown; missions: unknown }) {
    this.db.prepare('UPDATE accounts SET xp = ?, daily = ?, missions = ? WHERE id = ?').run(Math.floor(p.xp), JSON.stringify(p.daily ?? {}), JSON.stringify(p.missions ?? {}), accountId);
  }

  // ───────── 랜덤 박스 · 수집품 · 온라인 장터 · 도감 ─────────

  goods(accountId: number): Record<string, number> {
    const rows = this.db.prepare('SELECT good, qty FROM goods WHERE account_id = ? AND qty > 0').all(accountId) as { good: string; qty: number }[];
    return Object.fromEntries(rows.map((r) => [r.good, r.qty]));
  }

  collected(accountId: number): boolean {
    const r = this.db.prepare('SELECT collected FROM accounts WHERE id = ?').get(accountId) as { collected: number } | undefined;
    return !!r?.collected;
  }

  private addGood(accountId: number, good: string, n: number) {
    this.db
      .prepare('INSERT INTO goods (account_id, good, qty) VALUES (?, ?, ?) ON CONFLICT(account_id, good) DO UPDATE SET qty = qty + excluded.qty')
      .run(accountId, good, n);
  }

  private takeGood(accountId: number, good: string, n: number): boolean {
    const r = this.db.prepare('UPDATE goods SET qty = qty - ? WHERE account_id = ? AND good = ? AND qty >= ?').run(n, accountId, good, n);
    return Number(r.changes) > 0;
  }

  /** 박스 n개를 연다. 성공하면 나온 수집품 id 목록 */
  openBoxes(accountId: number, n: number, level = 999): string | string[] {
    if (level < BOX_UNLOCK) return lockedMsg(BOX_UNLOCK);
    if (n !== 1 && n !== 10) return '1개나 10개씩 열 수 있어요';
    return this.tx(() => {
      if (this.spend(accountId, BOX_PRICE * n) === null) return '칩이 부족해요';
      const out: string[] = [];
      for (let i = 0; i < n; i++) {
        const g = rollGood(randomInt(1_000_000) / 1_000_000);
        this.addGood(accountId, g.id, 1);
        out.push(g.id);
      }
      return out;
    });
  }

  /** 고물상에 정가로 판다. 받은 칩 */
  sellGoods(accountId: number, good: string, qty: number): string | number {
    const def = GOOD_BY_ID[good];
    if (!def || !Number.isInteger(qty) || qty <= 0 || qty > 100_000) return '잘못된 요청이에요';
    return this.tx(() => {
      if (!this.takeGood(accountId, good, qty)) return '수집품이 모자라요';
      this.credit(accountId, def.value * qty);
      return def.value * qty;
    });
  }

  /** 장터에 하나 올린다 (올리는 동안 수집품은 장터가 맡아 둔다) */
  listGood(accountId: number, good: string, price: number): string | null {
    const def = GOOD_BY_ID[good];
    if (!def) return '없는 수집품이에요';
    if (!Number.isInteger(price) || price < def.value || price > def.value * MARKET_MAX_X)
      return `가격은 ${def.value.toLocaleString()}~${(def.value * MARKET_MAX_X).toLocaleString()}칩 사이로 정해 주세요`;
    const mine = this.db.prepare('SELECT COUNT(*) AS n FROM market WHERE seller_id = ?').get(accountId) as { n: number };
    if (mine.n >= MARKET_MAX_MINE) return `한 사람이 ${MARKET_MAX_MINE}개까지 올릴 수 있어요`;
    return this.tx(() => {
      if (!this.takeGood(accountId, good, 1)) return '수집품이 없어요';
      this.db.prepare('INSERT INTO market (seller_id, good, price, created_at) VALUES (?, ?, ?, ?)').run(accountId, good, price, Date.now());
      return null;
    });
  }

  cancelListing(accountId: number, id: number): string | null {
    return this.tx(() => {
      const row = this.db.prepare('DELETE FROM market WHERE id = ? AND seller_id = ? RETURNING good').get(id, accountId) as { good: string } | undefined;
      if (!row) return '이미 팔렸거나 없는 물건이에요';
      this.addGood(accountId, row.good, 1);
      return null;
    });
  }

  /** 장터에서 산다. 판 사람은 수수료를 뗀 칩을 받는다 (접속 중이 아니어도) */
  buyListing(accountId: number, id: number): string | { sellerId: number; good: string; price: number; got: number } {
    return this.tx(() => {
      const row = this.db.prepare('SELECT seller_id, good, price FROM market WHERE id = ?').get(id) as { seller_id: number; good: string; price: number } | undefined;
      if (!row) return '이미 팔렸어요';
      if (row.seller_id === accountId) return '내 물건은 살 수 없어요';
      if (this.spend(accountId, row.price) === null) return '칩이 부족해요';
      this.db.prepare('DELETE FROM market WHERE id = ?').run(id);
      const got = Math.floor(row.price * (1 - MARKET_FEE));
      this.credit(row.seller_id, got);
      this.addGood(accountId, row.good, 1);
      return { sellerId: row.seller_id, good: row.good, price: row.price, got };
    });
  }

  listings(meId: number, limit = 80): Listing[] {
    const rows = this.db
      .prepare('SELECT m.id, m.good, m.price, m.created_at, m.seller_id, a.nickname FROM market m JOIN accounts a ON a.id = m.seller_id ORDER BY m.created_at DESC LIMIT ?')
      .all(limit) as { id: number; good: string; price: number; created_at: number; seller_id: number; nickname: string }[];
    return rows.map((r) => ({ id: r.id, good: r.good, price: r.price, seller: r.nickname, mine: r.seller_id === meId, at: r.created_at }));
  }

  /** 도감: 7종을 하나씩 바치면 칩과 수집왕 배지 (한 번만) */
  claimCollection(accountId: number): string | null {
    if (this.collected(accountId)) return '이미 도감을 완성했어요';
    const have = this.goods(accountId);
    const missing = GOODS.filter((g) => !have[g.id]);
    if (missing.length) return `아직 없는 수집품: ${missing.map((g) => g.name).join(', ')}`;
    return this.tx(() => {
      for (const g of GOODS) if (!this.takeGood(accountId, g.id, 1)) throw new Error('도감 수집품 부족');
      this.credit(accountId, COLLECTION_REWARD.chips);
      const inv = this.profile(accountId).inventory;
      if (!inv.includes(COLLECTION_REWARD.trophy)) inv.push(COLLECTION_REWARD.trophy);
      this.db.prepare('UPDATE accounts SET inventory = ?, collected = 1 WHERE id = ?').run(JSON.stringify(inv), accountId);
      return null;
    });
  }

  // ───────── 업적 · 무료 뽑기 · 시즌 · 알림 ─────────

  getExtras(accountId: number): { stats: Record<string, unknown>; achv: string[]; freespin: string } {
    const r = this.db.prepare('SELECT stats, achv, freespin FROM accounts WHERE id = ?').get(accountId) as { stats: string; achv: string; freespin: string } | undefined;
    return {
      stats: ((r && safeJson(r.stats)) ?? {}) as Record<string, unknown>,
      achv: ((r && safeJson(r.achv)) ?? []) as string[],
      freespin: r?.freespin ?? '',
    };
  }

  setStats(accountId: number, stats: unknown, achv: string[]) {
    this.db.prepare('UPDATE accounts SET stats = ?, achv = ? WHERE id = ?').run(JSON.stringify(stats), JSON.stringify(achv), accountId);
  }

  /** 오늘 무료 뽑기를 했다고 적는다. 이미 했으면 false (동시에 두 번 눌러도 한 번만) */
  dayCapUsed(accountId: number, key: string, today: string): number {
    const r = this.db.prepare('SELECT daycaps FROM accounts WHERE id = ?').get(accountId) as { daycaps: string } | undefined;
    const all = ((r && safeJson(r.daycaps)) ?? {}) as Record<string, { d: string; n: number }>;
    return all[key]?.d === today ? all[key].n : 0;
  }

  /** 하루 한도가 있는 것(봇 수익, 선물)을 쓴다. 실제로 허락된 양을 돌려준다 */
  useDayCap(accountId: number, key: string, want: number, cap: number, today: string): number {
    return this.tx(() => {
      const r = this.db.prepare('SELECT daycaps FROM accounts WHERE id = ?').get(accountId) as { daycaps: string } | undefined;
      const all = ((r && safeJson(r.daycaps)) ?? {}) as Record<string, { d: string; n: number }>;
      const cur = all[key]?.d === today ? all[key].n : 0;
      const ok = Math.max(0, Math.min(want, cap - cur));
      all[key] = { d: today, n: cur + ok };
      this.db.prepare('UPDATE accounts SET daycaps = ? WHERE id = ?').run(JSON.stringify(all), accountId);
      return ok;
    });
  }

  markFreeSpin(accountId: number, today: string): boolean {
    const r = this.db.prepare('UPDATE accounts SET freespin = ? WHERE id = ? AND freespin <> ?').run(today, accountId, today);
    return Number(r.changes) > 0;
  }

  /** 수집품을 그냥 준다 (무료 뽑기 상품) */
  grantBoxes(accountId: number, n: number): string[] {
    return this.tx(() => {
      const out: string[] = [];
      for (let i = 0; i < n; i++) {
        const g = rollGood(randomInt(1_000_000) / 1_000_000);
        this.addGood(accountId, g.id, 1);
        out.push(g.id);
      }
      return out;
    });
  }

  addSeasonScore(accountId: number, season: number, delta: number) {
    if (!delta) return;
    this.db
      .prepare('INSERT INTO season (account_id, season, score) VALUES (?, ?, ?) ON CONFLICT(account_id, season) DO UPDATE SET score = score + excluded.score')
      .run(accountId, season, delta);
  }

  /** 랩 기록. 개인 최고면 true */
  addLap(accountId: number, ms: number, car: string): boolean {
    const r = this.db.prepare('SELECT ms FROM laps WHERE account_id = ?').get(accountId) as { ms: number } | undefined;
    if (r && r.ms <= ms) return false;
    this.db.prepare('INSERT INTO laps (account_id, ms, car, at) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET ms = excluded.ms, car = excluded.car, at = excluded.at').run(accountId, ms, car, Date.now());
    return true;
  }

  lapTop(limit = 10): { id: number; nickname: string; ms: number; car: string }[] {
    return this.db.prepare('SELECT l.account_id AS id, a.nickname, l.ms, l.car FROM laps l JOIN accounts a ON a.id = l.account_id ORDER BY l.ms, l.at LIMIT ?').all(limit) as { id: number; nickname: string; ms: number; car: string }[];
  }

  bestLap(accountId: number): number {
    return (this.db.prepare('SELECT ms FROM laps WHERE account_id = ?').get(accountId) as { ms: number } | undefined)?.ms ?? 0;
  }

  seasonTop(season: number, limit = 30): { id: number; nickname: string; score: number }[] {
    return this.db
      .prepare('SELECT s.account_id AS id, a.nickname, s.score FROM season s JOIN accounts a ON a.id = s.account_id WHERE s.season = ? AND s.score > 0 ORDER BY s.score DESC, s.account_id LIMIT ?')
      .all(season, limit) as { id: number; nickname: string; score: number }[];
  }

  seasonRank(accountId: number, season: number): { rank: number; score: number } {
    const me = this.db.prepare('SELECT score FROM season WHERE account_id = ? AND season = ?').get(accountId, season) as { score: number } | undefined;
    if (!me || me.score <= 0) return { rank: 0, score: me?.score ?? 0 };
    const r = this.db.prepare('SELECT COUNT(*) AS n FROM season WHERE season = ? AND (score > ? OR (score = ? AND account_id < ?))').get(season, me.score, me.score, accountId) as { n: number };
    return { rank: r.n + 1, score: me.score };
  }

  /** 끝난 시즌 중 아직 보상을 안 준 것들 */
  unpaidSeasons(before: number): number[] {
    const rows = this.db.prepare('SELECT DISTINCT season FROM season WHERE season < ? AND season NOT IN (SELECT season FROM season_paid)').all(before) as { season: number }[];
    return rows.map((r) => r.season).sort((a, b) => a - b);
  }

  markSeasonPaid(season: number): boolean {
    const r = this.db.prepare('INSERT OR IGNORE INTO season_paid (season, paid_at) VALUES (?, ?)').run(season, Date.now());
    return Number(r.changes) > 0;
  }

  /** 접속하지 않은 사람에게도 남겨 두는 알림 (시즌 보상 등) */
  pushNotice(accountId: number, text: string) {
    const r = this.db.prepare('SELECT notices FROM accounts WHERE id = ?').get(accountId) as { notices: string } | undefined;
    const list = ((r && safeJson(r.notices)) ?? []) as string[];
    list.push(text);
    this.db.prepare('UPDATE accounts SET notices = ? WHERE id = ?').run(JSON.stringify(list.slice(-10)), accountId);
  }

  takeNotices(accountId: number): string[] {
    return this.tx(() => {
      const r = this.db.prepare('SELECT notices FROM accounts WHERE id = ?').get(accountId) as { notices: string } | undefined;
      this.db.prepare("UPDATE accounts SET notices = '[]' WHERE id = ?").run(accountId);
      return ((r && safeJson(r.notices)) ?? []) as string[];
    });
  }

  grantItem(accountId: number, itemId: string) {
    const inv = this.profile(accountId).inventory;
    if (inv.includes(itemId)) return;
    this.db.prepare('UPDATE accounts SET inventory = ? WHERE id = ?').run(JSON.stringify([...inv, itemId]), accountId);
  }

  /** 마지막으로 접속해 있던 시각 (오프라인 수익 계산용) */
  touch(accountId: number, now = Date.now()) {
    this.db.prepare('UPDATE accounts SET last_seen = ? WHERE id = ?').run(now, accountId);
  }
}

function safeJson(s: string): unknown {
  try {
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}
