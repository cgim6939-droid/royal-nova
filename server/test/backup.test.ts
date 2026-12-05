// 백업: 가짜 Upstash REST 서버로 복원 → 변경 → 업로드 → 다시 복원 왕복을 확인한다.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { restore, startBackup } from '../src/backup.ts';
import { AccountStore } from '../src/db.ts';

test('Upstash 백업 왕복', async () => {
  const kv = new Map<string, string>();
  let sets = 0;
  const fake = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer tok') {
        res.writeHead(401).end(JSON.stringify({ error: 'unauthorized' }));
        return;
      }
      const [cmd, key, val] = JSON.parse(body) as string[];
      let result: unknown = null;
      if (cmd === 'GET') result = kv.get(key) ?? null;
      if (cmd === 'SET') (kv.set(key, val), sets++, (result = 'OK'));
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result }));
    });
  });
  await new Promise<void>((r) => fake.listen(0, r));
  const port = (fake.address() as { port: number }).port;
  const env = { KV_REST_API_URL: `http://127.0.0.1:${port}`, KV_REST_API_TOKEN: 'tok' };
  const dir = mkdtempSync(join(tmpdir(), 'bk-'));
  try {
    // 1) 백업이 없으면 새 DB로
    const a = join(dir, 'a.db');
    assert.equal(await restore(a, env), false);
    const store = new AccountStore(a);
    const b = startBackup(a, { env, everyMs: 1e9 });
    const r = store.register('alice', 'pw1234', '앨리스');
    assert.equal(typeof r, 'object');
    assert.equal(await b.flush(), true);
    assert.equal(await b.flush(), false, '안 바뀌었으면 다시 올리지 않는다');
    assert.equal(sets, 1);
    // 안 바뀐 채로 여러 번 불러도 멈추지 않고 (예전엔 여기서 무한 대기 → 메모리 폭발), 바뀌면 다시 올린다
    const quick = await Promise.race([b.flush(), new Promise((r) => setTimeout(() => r('멈춤'), 2000))]);
    assert.equal(quick, false, '세 번째 flush가 끝나야 한다');
    store.register('bob', 'pw1234', '밥');
    assert.equal(await b.flush(), true);
    assert.equal(sets, 2);
    b.stop();

    // 2) 다른 서버(새 파일)에서 복원하면 계정이 그대로
    const c = join(dir, 'c.db');
    assert.equal(await restore(c, env), true);
    assert.deepEqual(readFileSync(c), readFileSync(a));
    const store2 = new AccountStore(c);
    const login = store2.login('alice', 'pw1234');
    assert.equal(typeof login, 'object', '복원된 DB로 로그인된다');

    // 3) 설정이 없으면 아무것도 안 한다
    writeFileSync(join(dir, 'x.db'), 'x');
    assert.equal(await restore(join(dir, 'x.db'), {}), false);
    assert.equal(await startBackup(join(dir, 'x.db'), { env: {} }).flush(), false);
  } finally {
    fake.close();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows: 열린 DB 파일은 지울 수 없다
    }
  }
});
