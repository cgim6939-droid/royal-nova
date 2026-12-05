// 계정·세션·칩 저장 (Node 내장 SQLite)
// 비밀번호는 scrypt(솔트 포함)로 해시해서 저장하고, 로그인하면 세션 토큰을 발급한다.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { dirname } from 'node:path';
import { START_CHIPS } from '../../shared/protocol.ts';
import { randomAppearance, sanitizeAppearance, type Appearance, type Equipped, type Look, type Slot } from '../../shared/look.ts';
import { ITEM_BY_ID } from '../../shared/items.ts';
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
    // 서버 점검용으로 만들었던 테스트 계정 정리 (랭킹에 '점검'이 잔뜩 보이던 것)
    this.db.exec("DELETE FROM sessions WHERE account_id IN (SELECT id FROM accounts WHERE username LIKE 'probe%' AND nickname = '점검')");
    this.db.exec("DELETE FROM accounts WHERE username LIKE 'probe%' AND nickname = '점검'");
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
      .prepare('SELECT id, username, nickname, chips, appearance, equipped, inventory, businesses FROM accounts WHERE id = ?')
      .get(accountId) as { id: number; username: string; nickname: string; chips: number; appearance: string; equipped: string; inventory: string; businesses: string };
    const appearance = sanitizeAppearance(safeJson(r.appearance)) ?? this.fixAppearance(accountId);
    return {
      id: r.id,
      username: r.username,
      nickname: r.nickname,
      chips: r.chips,
      look: { appearance, equipped: (safeJson(r.equipped) ?? {}) as Equipped },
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

  buyItem(accountId: number, itemId: string): string | null {
    const item = ITEM_BY_ID[itemId];
    if (!item) return '없는 상품이에요';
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

  /** 사업을 열거나 한 단계 올린다 */
  buyBusiness(accountId: number, bizId: string): string | null {
    const def = BUSINESS_BY_ID[bizId];
    if (!def) return '없는 사업이에요';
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
